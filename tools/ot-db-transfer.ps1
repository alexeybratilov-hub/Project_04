# Перенос базы «ОТ-База» между веб-версией и портативным клиентом.
#
# Схема базы у веб-версии и у нативного клиента одна и та же
# (version, lastSaved, activeEntityId, entities, normativeDocs, tabs, tags,
# templates, generatedDocs, llmConfig, llmLogs, settings, employeeObligations,
# employeeEvents), поэтому перенос — это обмен файлом data/ot_database.json,
# а не конвертация форматов.
#
# Использование (Windows PowerShell 5.1 и PowerShell 7):
#   powershell -ExecutionPolicy Bypass -File .\tools\ot-db-transfer.ps1 `
#       -Source "C:\temp\ot_database.json" -Target "E:\ОТ-База"
#   powershell -ExecutionPolicy Bypass -File .\tools\ot-db-transfer.ps1 `
#       -Source "C:\temp\ot_database.json" -Target "E:\ОТ-База" -WhatIf
#
# -Source — файл JSON с базой (экспорт из веб-версии или data/ot_database.json).
# -Target — папка, в которой лежит «ОТ-База.exe» (данные кладутся в <Target>\data\).
# -WhatIf — только проверка: файл валидируется и печатается план, запись не идёт.
#
# Коды возврата:
#   0 — перенос выполнен (для -WhatIf: файл валиден и запись не требовалась);
#   2 — файл-источник не является корректной базой «ОТ-База» (ничего не записано);
#   3 — каталог назначения отсутствует или недоступен для записи;
#   4 — файл-источник не найден (или передан каталог вместо файла).

[CmdletBinding(PositionalBinding = $false)]
param(
    [string]$Source,
    [string]$Target,
    [switch]$WhatIf
)

$ErrorActionPreference = 'Stop'

$EXIT_OK = 0
$EXIT_BAD_SOURCE = 2
$EXIT_BAD_TARGET = 3
$EXIT_NO_SOURCE_FILE = 4

# Обязательные ключи базы: без них файл не является базой «ОТ-База».
$REQUIRED_KEYS = @('version', 'tabs', 'entities', 'settings')
$DB_FILE_NAME = 'ot_database.json'
# Префикс намеренно не начинается с даты: нативный клиент ротирует по маске
# ot_database_20*.json, и наши копии не должны попадать под эту ротацию.
$BACKUP_PREFIX = 'ot_database_before-transfer_'
$CURRENT_FMT_VERSION = '1.3.0'
$PROBE_FILE_NAME = '.ot-db-transfer-probe'

function Write-Head([string]$Text) {
    Write-Host ''
    Write-Host $Text
}

function Write-Field([string]$Label, [string]$Value) {
    Write-Host ('  {0,-22}{1}' -f ($Label + ':'), $Value)
}

function Write-Plan([string]$Text) {
    Write-Host ('  - ' + $Text)
}

function Stop-Transfer([int]$Code, [string]$Message) {
    Write-Host ''
    Write-Host ('ОШИБКА: ' + $Message)
    exit $Code
}

function Show-Usage {
    Write-Host ''
    Write-Host 'Использование:'
    Write-Host '  powershell -ExecutionPolicy Bypass -File .\tools\ot-db-transfer.ps1 `'
    Write-Host '      -Source "<файл JSON с базой>" -Target "<папка с ОТ-База.exe>" [-WhatIf]'
    Write-Host ''
    Write-Host '  -WhatIf — только проверка файла и печать плана, без записи.'
}

function Get-KeyNameList($Object) {
    return @($Object.PSObject.Properties | ForEach-Object { $_.Name })
}

function Get-ArrayItems($Value) {
    # JSON-массив после ConvertFrom-Json — Object[]; пустой массив в Windows
    # PowerShell 5.1 превращается в $null, поэтому «пусто» проверяется отдельно.
    if ($null -eq $Value) { return @() }
    if ($Value -is [System.Array]) { return @($Value) }
    return @($Value)
}

function Get-TabRowsCount($Tabs) {
    $count = 0
    foreach ($tab in (Get-ArrayItems $Tabs)) {
        if ($null -eq $tab) { continue }
        $count += @(Get-ArrayItems $tab.rows).Count
    }
    return $count
}

function Test-DatabaseFile {
    # Возвращает объект: Ok, Error, Warnings, Summary. Ничего не пишет на диск.
    param([string]$Path)

    $result = [pscustomobject]@{
        Ok       = $false
        Error    = ''
        Warnings = @()
        Summary  = $null
    }

    $raw = Get-Content -LiteralPath $Path -Raw -Encoding UTF8
    if ($null -eq $raw) { $raw = '' }

    $parsed = $null
    try {
        $parsed = $raw | ConvertFrom-Json
    }
    catch {
        $result.Error = 'файл не является корректным JSON: ' + $_.Exception.Message
        return $result
    }

    # Массив, строка, число, true/false и null — не база.
    if ($null -eq $parsed -or $parsed -is [System.Array] -or $parsed -is [string] -or $parsed -is [System.ValueType]) {
        $result.Error = 'корневая структура файла должна быть JSON-объектом базы (массив, строка или null не подходят)'
        return $result
    }

    $keys = Get-KeyNameList $parsed
    $missing = @()
    foreach ($required in $REQUIRED_KEYS) {
        if (@($keys | Where-Object { $_ -eq $required }).Count -eq 0) { $missing += $required }
    }
    if ($missing.Count -gt 0) {
        $result.Error = 'в файле нет обязательных ключей базы: ' + ($missing -join ', ')
        return $result
    }

    foreach ($name in @('tabs', 'entities')) {
        $value = $parsed.$name
        if ($null -eq $value) {
            $result.Error = 'ключ «' + $name + '» пуст — это не база с данными'
            return $result
        }
        if (-not ($value -is [System.Array])) {
            $result.Error = 'ключ «' + $name + '» должен быть массивом'
            return $result
        }
        if (@($value).Count -eq 0) {
            $result.Error = 'ключ «' + $name + '» — пустой массив, базу без данных не переносим'
            return $result
        }
    }

    $warnings = @()
    $entities = @(Get-ArrayItems $parsed.entities)
    $topTabs = @(Get-ArrayItems $parsed.tabs)

    $entityNames = @()
    $entityIds = @()
    $tabsCount = 0
    $rowsCount = 0
    $generatedDocsCount = 0

    foreach ($entity in $entities) {
        if ($null -eq $entity) { continue }
        $entityId = [string]$entity.id
        if ($entityId) { $entityIds += $entityId }

        $name = ''
        if ($null -ne $entity.profile) {
            $name = [string]$entity.profile.shortName
            if (-not $name) { $name = [string]$entity.profile.fullName }
        }
        if (-not $name) { $name = $entityId }
        if ($name) { $entityNames += $name }

        $entityTabs = @(Get-ArrayItems $entity.tabs)
        if ($entityTabs.Count -eq 0) {
            $warnings += ('у организации «' + $name + '» нет таблиц')
        }
        $tabsCount += $entityTabs.Count
        $rowsCount += (Get-TabRowsCount $entityTabs)
        $generatedDocsCount += @(Get-ArrayItems $entity.generatedDocs).Count
    }

    if ($entities.Count -eq 0) {
        # Старый формат v1: таблицы лежат в корне файла.
        $tabsCount = $topTabs.Count
        $rowsCount = (Get-TabRowsCount $topTabs)
        $generatedDocsCount += @(Get-ArrayItems $parsed.generatedDocs).Count
    }

    $normativeDocsCount = @(Get-ArrayItems $parsed.normativeDocs).Count

    $activeEntityId = [string]$parsed.activeEntityId
    if (-not $activeEntityId) {
        $warnings += 'ключ activeEntityId пуст — после переноса откроется первая организация из списка'
    }
    elseif (@($entityIds | Where-Object { $_ -eq $activeEntityId }).Count -eq 0) {
        $warnings += ('activeEntityId «' + $activeEntityId + '» не найден среди организаций — откроется первая')
    }

    $version = [string]$parsed.version
    if ($version) {
        $majorText = ($version -split '\.')[0]
        $major = 0
        if ([int]::TryParse($majorText, [ref]$major) -and $major -gt 1) {
            $warnings += ('версия файла ' + $version + ' новее, чем понимает эта версия программы (' + $CURRENT_FMT_VERSION + ')')
        }
        elseif ($version -ne $CURRENT_FMT_VERSION) {
            $warnings += ('версия файла ' + $version + ', текущая версия программы ' + $CURRENT_FMT_VERSION + ' — данные совместимы')
        }
    }

    $result.Ok = $true
    $result.Warnings = $warnings
    $result.Summary = [pscustomobject]@{
        Version            = $version
        EntitiesCount      = $entities.Count
        EntityNames        = $entityNames
        TabsCount          = $tabsCount
        RowsCount          = $rowsCount
        NormativeDocsCount = $normativeDocsCount
        GeneratedDocsCount = $generatedDocsCount
    }
    return $result
}

function Show-DatabaseSummary($Summary) {
    Write-Head 'Сводка базы:'
    Write-Field 'Версия' ($Summary.Version)
    Write-Field 'Организаций' ([string]$Summary.EntitiesCount)
    if ($Summary.EntityNames.Count -gt 0) {
        Write-Field 'Названия' ($Summary.EntityNames -join '; ')
    }
    Write-Field 'Вкладок' ([string]$Summary.TabsCount)
    Write-Field 'Строк всего' ([string]$Summary.RowsCount)
    Write-Field 'Документы' ('нормативных — ' + $Summary.NormativeDocsCount + ', сформированных — ' + $Summary.GeneratedDocsCount)
}

function Show-Warnings($Warnings) {
    if ($null -eq $Warnings -or $Warnings.Count -eq 0) { return }
    Write-Host ''
    Write-Host 'Предупреждения (перенос не блокируются, но проверьте данные после запуска):'
    foreach ($warning in $Warnings) {
        Write-Host ('  ! ' + $warning)
    }
}

function Assert-WritableDirectory([string]$Directory) {
    try {
        if (-not (Test-DirectoryExists $Directory)) {
            New-Item -ItemType Directory -Path $Directory -Force | Out-Null
        }
        $probe = Join-Path $Directory $PROBE_FILE_NAME
        Set-Content -LiteralPath $probe -Value 'ot-db-transfer' -Encoding ASCII -Force
        Remove-Item -LiteralPath $probe -Force
    }
    catch {
        Stop-Transfer $EXIT_BAD_TARGET ('каталог назначения недоступен для записи: ' + $Directory + ' (' + $_.Exception.Message + ')')
    }
}

function Get-Sha256([string]$Path) {
    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash
}

# Test-Path -PathType в Windows PowerShell 5.1 работает только с -Path, но не
# с -LiteralPath, поэтому существование проверяется напрямую через .NET.
function Test-FileExists([string]$Path) {
    return [System.IO.File]::Exists($Path)
}

function Test-DirectoryExists([string]$Path) {
    return [System.IO.Directory]::Exists($Path)
}

# --- 1. Параметры и источник -------------------------------------------------

Write-Host 'ОТ-База — перенос базы в портативный клиент'

if (-not $Source) {
    Show-Usage
    Stop-Transfer $EXIT_NO_SOURCE_FILE 'не указан файл-источник (-Source)'
}
if (-not $Target) {
    Show-Usage
    Stop-Transfer $EXIT_BAD_TARGET 'не указан каталог назначения (-Target)'
}

if (-not (Test-Path -LiteralPath $Source)) {
    Stop-Transfer $EXIT_NO_SOURCE_FILE ('файл-источник не найден: ' + $Source)
}
if (Test-DirectoryExists $Source) {
    Stop-Transfer $EXIT_NO_SOURCE_FILE ('источник — каталог, нужен файл JSON с базой: ' + $Source)
}
$sourcePath = (Resolve-Path -LiteralPath $Source).Path

if (-not (Test-DirectoryExists $Target)) {
    Stop-Transfer $EXIT_BAD_TARGET ('каталог назначения не найден (там должна лежать папка с «ОТ-База.exe»): ' + $Target)
}
$targetRoot = (Resolve-Path -LiteralPath $Target).Path
$dataDirectory = Join-Path $targetRoot 'data'
$backupDirectory = Join-Path $dataDirectory 'backups'
$targetDbPath = Join-Path $dataDirectory $DB_FILE_NAME

Write-Head 'Файл-источник:'
Write-Field 'Путь' $sourcePath
$sourceInfo = Get-Item -LiteralPath $sourcePath
Write-Field 'Размер' ([string]$sourceInfo.Length + ' байт')
Write-Field 'SHA256' (Get-Sha256 $sourcePath)
Write-Field 'Каталог назначения' $targetRoot
Write-Field 'Целевая база' $targetDbPath

# --- 2. Валидация источника (до любой записи) --------------------------------

$validation = Test-DatabaseFile -Path $sourcePath
if (-not $validation.Ok) {
    Stop-Transfer $EXIT_BAD_SOURCE ('файл не принят как база «ОТ-База»: ' + $validation.Error + '. Ничего не записано.')
}
Show-DatabaseSummary $validation.Summary
Show-Warnings $validation.Warnings

$sourceHash = Get-Sha256 $sourcePath

# Нельзя «перенести» базу в тот же файл: это не перенос, а затирание копии.
if ((Test-FileExists $targetDbPath) -and ((Get-Sha256 $targetDbPath) -eq $sourceHash)) {
    Write-Host ''
    Write-Host 'Источник и целевая база совпадают по содержимому — перенос не требуется, файл не тронут.'
    exit $EXIT_OK
}
if ([System.String]::Equals($sourcePath, $targetDbPath, [System.StringComparison]::OrdinalIgnoreCase)) {
    Stop-Transfer $EXIT_BAD_SOURCE 'источник — та же самая целевая база; укажите другой файл. Ничего не записано.'
}

# --- 3. -WhatIf: только план --------------------------------------------------

if ($WhatIf) {
    Write-Head 'Режим -WhatIf: проверка без записи.'
    Write-Plan ('файл валиден, к переносу готов: ' + $sourcePath)
    if (-not (Test-DirectoryExists $dataDirectory)) {
        Write-Plan ('каталог данных будет создан: ' + $dataDirectory)
    }
    if (Test-FileExists $targetDbPath) {
        Write-Plan ('будет создана резервная копия в ' + $backupDirectory + ' (' + $BACKUP_PREFIX + 'ГГГГ-ММ-ДД_ЧЧммсс.json)')
        Write-Plan ('будет заменена база ' + $targetDbPath)
    }
    else {
        Write-Plan ('целевой базы нет — она будет создана: ' + $targetDbPath)
    }
    Write-Plan 'права записи в режиме -WhatIf не проверяются (ничего не создаётся)'
    Write-Host ''
    Write-Host 'Итог: файл не записан (режим -WhatIf).'
    exit $EXIT_OK
}

# --- 4. Запись: проверка прав, резервная копия, атомарная замена -------------

Assert-WritableDirectory $dataDirectory

$backupPath = ''
if (Test-FileExists $targetDbPath) {
    $targetHashBefore = Get-Sha256 $targetDbPath
    Assert-WritableDirectory $backupDirectory
    $backupPath = Join-Path $backupDirectory ($BACKUP_PREFIX + (Get-Date -Format 'yyyy-MM-dd_HHmmss') + '.json')
    try {
        Copy-Item -LiteralPath $targetDbPath -Destination $backupPath -Force
    }
    catch {
        Stop-Transfer $EXIT_BAD_TARGET ('не удалось создать резервную копию: ' + $_.Exception.Message + '. База не заменена.')
    }
    $backupHash = Get-Sha256 $backupPath
    if ($backupHash -ne $targetHashBefore) {
        Stop-Transfer $EXIT_BAD_TARGET ('резервная копия не совпала с прежней базой (SHA256 ' + $backupHash + ' вместо ' + $targetHashBefore + '). База не заменена.')
    }
    Write-Head 'Резервная копия прежней базы:'
    Write-Field 'Путь' $backupPath
    Write-Field 'SHA256' $backupHash
}
else {
    Write-Host ''
    Write-Host 'Целевой базы не было — это первый перенос, резервная копия не нужна.'
}

$tempPath = $targetDbPath + '.tmp'
try {
    Copy-Item -LiteralPath $sourcePath -Destination $tempPath -Force
    Move-Item -LiteralPath $tempPath -Destination $targetDbPath -Force
}
catch {
    if (Test-Path -LiteralPath $tempPath) {
        Remove-Item -LiteralPath $tempPath -Force -ErrorAction SilentlyContinue
    }
    Stop-Transfer $EXIT_BAD_TARGET ('не удалось записать базу: ' + $_.Exception.Message)
}

$writtenHash = Get-Sha256 $targetDbPath
if ($writtenHash -ne $sourceHash) {
    $hint = ''
    if ($backupPath) { $hint = ' Прежняя база сохранена: ' + $backupPath }
    Stop-Transfer $EXIT_BAD_TARGET ('записанный файл не совпал с источником (SHA256 ' + $writtenHash + ' вместо ' + $sourceHash + ').' + $hint)
}

Write-Head 'База записана:'
Write-Field 'Путь' $targetDbPath
Write-Field 'SHA256' $writtenHash

Write-Head 'Что дальше:'
Write-Plan 'закройте «ОТ-База.exe», если она открыта, и запустите её заново — база читается при старте'
Write-Plan 'проверьте, что на месте: «ОТ-База.exe --portable-check» печатает число записей'
Write-Plan ('если данные не те: закройте программу и верните файл из ' + $backupDirectory)
exit $EXIT_OK
