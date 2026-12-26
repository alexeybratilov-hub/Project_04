# PROJECT_CONTEXT — Технический контекст проекта «ОТ-База»

> Этот файл фиксирует фактическое состояние кодовой базы, архитектуры, сборочного конвейера и ключевых решений для быстрого и безопасного входа следующего агента в проект в соответствии с `AGENTS.md`.

## 1. Назначение и архитектура проекта

**«ОТ-База»** — портативное десктоп- и веб-приложение для ведения баз данных по охране труда с поддержкой нескольких изолированных юридических лиц (кроме общей нормативной базы), мастер-таблицами и зависимыми столбцами, генерацией документов DOCX/PDF по тегам, а также опциональной ИИ-студией (локальные LLM и облачные API).

### Технологический стек
- **Frontend**: React 19, TypeScript, Vite 8 (`vite.config.ts`, `vite.offline.config.ts`), Tailwind CSS v4 (`@tailwindcss/vite`), `lucide-react`, `motion`.
- **Шрифты**: `Manrope` + `JetBrains Mono` подключаются локально через `@fontsource-variable/*` (без внешних CDN — приложение должно выглядеть одинаково офлайн).
- **Документы и таблицы**: собственный OOXML-парсер и генератор `ooxmlWorkbookService.ts` на базе `fflate` (импорт/экспорт `.xlsx`/`.xlsm`/`.csv` с поддержкой Win-1251, без уязвимого пакета `xlsx`), `docx` (генерация Word `.docx`), `jspdf` (генерация PDF со встроенным кириллическим шрифтом `DejaVuSans` в `src/data/cyrillicFont.ts`), `fflate` (также разбор OOXML для `.docx`-шаблонов и сборка `.zip`-пакетов в `zipExportService.ts`). `docx`, `jspdf` и шрифты PDF загружаются лениво (`await import()`) и не попадают в стартовый бандл.
- **Нативный Windows-рантайм**: `launcher.c` + `resources.rc` -> кросс-компиляция `x86_64-w64-mingw32-gcc` в 64-битный GUI PE `public/download/OT-Baza.exe` и пакет `public/download/OT-Baza-Windows.zip`.
- **Тестирование**: Vitest 5.1 (`pnpm test` -> `vitest run`; в ограниченной среде `npx vitest run --pool=threads`), TypeScript strict (`pnpm lint` -> `tsc --noEmit`).

### Режимы хранения и работы
1. **`native-fs` (запуск через `OT-Baza.exe`)**:
   - `OT-Baza.exe` запускает локальный HTTP-сервер строго на `127.0.0.1:<ephemeral_port>` с одноразовым 128-битным токеном `#token=...` (очищается из URL после чтения) и открывает Edge/Chrome в `--app` режиме (или системный браузер).
   - Защита от дублей: именованный `Mutex` по FNV1a-хэшу каталога приложения + `.ot_runtime.json`.
   - Защита HTTP: проверка `Host`, `Origin`, `Sec-Fetch-Site`, постоянное по времени сравнение `X-OT-Token`, строгий whitelist директорий (`normatives`, `documents`, `templates`) и санитизация путей (`IsSafeSubpath`, запрет `..`, резервных имён Windows).
   - Единый источник правды: `./data/ot_database.json` с монотонным счётчиком ревизий (`409 Conflict` при рассинхроне), атомарной записью через `.tmp` + `FlushFileBuffers` + `MoveFileExW` и ротацией бэкапов в `./data/backups/`.
   - Однократная миграция пользовательских данных из `localStorage['ot_base_database_v1']` при первом запуске в `native-fs` с очисткой `localStorage` во избежание split-brain.
   - Обработка ошибок диска/USB (включая извлечение флешки) с отображением явного баннера ошибки сохранения в `App.tsx` и `TitleBar.tsx`.
   - Heartbeat (`/api/heartbeat`) и автоматическое завершение процесса при закрытии браузера (`/api/shutdown` + grace timeout).
2. **`web-preview` (обычный браузер / dev-сервер / PWA)**:
   - Хранение в `localStorage` с обработкой `QuotaExceededError`, явной индикацией режима в интерфейсе и межвкладочным обнаружением конфликтов записи (`WEB_REVISION_KEY` + `BroadcastChannel` + `storage`-события, статус `WEB_TAB_CONFLICT` с `RecoveryBanner`).

---

## 2. Карта файлов и модулей

### Корень проекта и сборка
- `AGENTS.md` — мастер-инструкция мультидисциплинарной команды (обязательный порядок аудита, совещаний, дизайн-системы, целостности данных и отчётности).
- `DECISIONS.md` — зафиксированные архитектурные решения (портативный `OT-Baza.exe`, логика `DataGrid`, `DejaVuSans`, этапы 5–6, технический аудит, модули и обязательства).
- `ROADMAP.md` — поэтапный план работ (этапы 0–11, трек дизайна D-1–D-6, модульный этап 12).
- `TASKS.md` — трекер задач `T-01`–`T-49`, модульный трек `M-01`–`M-10` и дизайн-трек `D-1`–`D-6`.
- `HANDOFF.md` — точка передачи дел: фактическое состояние, инварианты, что проверено и что осталось, ограничения среды.
- `AGENT_HANDOFF_PROMPT.md` — готовый стартовый промпт для передачи дел следующему агенту.
- `launcher.c`, `resources.rc`, `build_native_windows.py` — исходник Win64 HTTP-сервера/лаунчера и полный скрипт сборки (`app.html` -> `OT-Baza.exe` -> `OT-Baza-Windows.zip` -> `dist/`).
- `package.json`, `tsconfig.json`, `vite.config.ts`, `vite.offline.config.ts`.

### Нативный портативный клиент (`native/`, WinForms, без web-движка)
- `native/PortablePaths.cs` — где лежат данные: настоящая проба записи рядом с EXE, резервная папка `%LOCALAPPDATA%\OT-Baza`, имя `Mutex` для одного экземпляра, отчёт `--portable-check`.
- `native/Store.cs` — база `data/ot_database.json`: чтение/запись, атомарная замена с повтором, `ot_database_prev.json` + дневные копии с ротацией, каталог пользовательских модулей.
- `native/Program.cs` — вход: `--portable-check`, `--selftest` (41 проверка), `--import-test`, замок единственного экземпляра, запуск окна.
- `native/MainForm.cs`, `native/Views.cs`, `native/Card.cs`, `native/Dialogs.cs`, `native/Glass.cs`, `native/Preview.cs` — оболочка Liquid Glass, таблицы, карточка работника, модалки, просмотр DOCX.
- `native/OrganizationForm.cs` — организации (несколько юрлиц, переключение, реквизиты); `native/Store.cs` — `CreateOrganization` / `SetActiveEntity` / `EnsureModuleTabs`.
- `native/TemplatesForm.cs` — шаблоны документов: встроенные и свои, редактор с тегами, формирование DOCX по работнику.
- `native/NormsView.cs` — экран «Нормативная база»: требования, события, сроки/периодичность, нормативные основания, поиск.
- `native/GitReadiness.cs` + `native/ReadinessView.cs` — самопроверка готовности к проверке ГИТ: 9 направлений, 100 баллов, экспорт PDF/CSV.
- `native/DocxTemplateService.cs` — подстановка тегов в готовые `.docx`-бланки (по абзацу, а не по прогону);
- `native/PdfFont.cs` + `native/PdfWriter.cs` — PDF с кириллицей: разбор TrueType, встраивание шрифта (CIDFontType2/Identity-H/ToUnicode), A4, таблицы, страницы;
- `native/XlsxReader.cs` / `native/XlsxWriter.cs` — импорт и экспорт Excel без библиотек; `native/DateText.cs` — нормализация дат к ISO; `native/CsvExport.cs` — экранирование CSV (в т.ч. защита от формул).
- `native/DocxService.cs` — генерация DOCX по шаблонам (`{Тег}`, `[ТАБЛИЦА]…[/ТАБЛИЦА]`) в `documents/<Категория>/`.
- `native/Obligations.cs`, `native/Employees.cs`, `native/modules.json` — правила обязательств, чтение карточек, каталог модулей (встроен ресурсом в EXE).

### Типы и данные (`src/types/`, `src/data/`)
- `src/types/database.ts`:
  - `DatabaseState`: `activeEntityId`, `entities: LegalEntity[]`, общая `normativeDocs: AttachedDoc[]`, зеркала активного юрлица (`tabs`, `tags`, `templates`, `generatedDocs`, `employeeObligations`, `employeeEvents`, `auditLog`, `llmConfig`, `llmLogs`, `settings`).
  - `LegalEntity` + `LegalEntityProfile` (13 реквизитов предприятия), `AuditLogEntry` / `AuditLogAction` / `AuditLogFieldChange`.
  - `Tab`, `Column` (`text | number | date | select | boolean | link | relation | deadline_control`, `width`, `relation: { masterTabId, masterColumnId }`), `Row`.
  - `DocumentTemplate` (`tabId`, `category`, `namingPattern`, `contentTemplate`, `tableRepeatField`, `isArchived`, `archivedAt`, `archivedFromTabName`).
  - `GeneratedDocRecord` (`category`, `format`, `dateFormatted`, `relativePath`, `isArchived`, `archiveDateFolder`, `sourceTabId`, `sourceTabName`).
  - `LLMConfig` (`providerId`, `providerKind`, `apiFormat: 'ollama' | 'openai' | 'anthropic' | 'gemini'`, `endpoint`, `model`, `apiKey`, `status`, `errorMessage`).
- `src/data/initialDatabase.ts`, `public/initial_db.json` — стартовая структура и пресеты.
- `src/data/builtInTemplates.ts` — 10 встроенных шаблонов (8 индивидуальных + 2 групповых протокола/листа ознакомления, динамические теги реквизитов юрлица).
- `src/data/builtInNormativeDocs.ts` — встроенные нормативные акты.
- `src/data/occupationNorms.ts` — справочник отраслевых связок `Должность → Вредные факторы (29н) → Нормы СИЗ (766н)`.
- `src/data/llmProviders.ts` — пресеты локальных серверов (Ollama, LM Studio, vLLM/LocalAI, Custom Local) и облачных API (OpenAI, Claude, Gemini, DeepSeek, OpenRouter, Groq, Custom API).
- `src/data/cyrillicFont.ts` — локальный `DejaVuSans` (Regular + Bold) в base64 для `jsPDF`.

### Сервисы (`src/services/`) и тесты (`src/services/__tests__/`)
- `localApiClient.ts` — HTTP-клиент к локальному API (`GET/PUT /api/database`, `/api/files/*`, `POST /api/files-move/documents`, `/api/heartbeat`, `/api/shutdown`).
- `storageService.ts` + `storageService.test.ts` — загрузка/сохранение БД, нормализация, клонирование/создание юрлиц, синхронизация зеркал, однократная миграция, защита JSON от prototype pollution (`parseSafeJson`), шифрованные резервные копии (`PBKDF2-SHA256` + `AES-256-GCM`) и журнал аудита (`MAX_AUDIT_LOG_ENTRIES = 1000`).
- `integrityService.ts` + `integrityService.test.ts` — аудит связей Мастер↔Подчинённая, проверка влияния удаления строк/столбцов/вкладок (`getTabDeleteImpact` с учётом шаблонов и документов), каскадная очистка висячих `relation` и тегов, генерация уникальных ID.
- `ooxmlWorkbookService.ts` — чистый TypeScript OOXML-парсер и генератор `.xlsx`/`.xlsm`/`.csv` на базе `fflate` (без зависимости `xlsx`).
- `excelService.ts` + `excelService.test.ts` — экспорт/импорт Excel и CSV (включая Win-1251), пресет импорта **1С:ЗУП** с автосозданием должностей, позиционная вставка из буфера Excel (`parseInlineClipboardPaste`), обратимый одноколоночный импорт/экспорт `deadline_control`.
- `documentGenerator.ts` + `documentGenerator.test.ts` — подстановка тегов юрлица и таблиц, экспорт `.docx` и кириллических `.pdf`, групповые документы с разметкой `[ТАБЛИЦА]...[/ТАБЛИЦА]`.
- `zipExportService.ts` — сборка `.zip`-архивов пакетов документов с санитизацией и дедупликацией путей.
- `gitReadinessService.ts` + `gitReadinessService.test.ts` — оценка готовности к проверке ГИТ по 9 категориям (100 баллов), ранжирование пробелов и экспорт отчёта в DOCX/PDF/XLSX.
- `deadlineService.ts` + `src/services/deadline/*` (`types.ts`, `calendar.ts`, `cellEvaluation.ts`, `columnConversion.ts`, `notifications.ts`) + `deadlineService.test.ts` — расчёт сроков, рабочие дни, производственный календарь РФ (`RF_PRODUCTION_CALENDAR_2026`/`2027`), дедупликация/snooze уведомлений и очистка `snoozedNotificationKeys` при удалении строк/вкладок/юрлиц.
- `documentStorageService.ts` + `documentStorageService.test.ts` — единый дисковый слой для шаблонов (`templates/`) и документов (`documents/` + `АРХИВ/`) поверх `workspaceFolderService` (`file-handle`) и `localApiClient` (`native-fs`).
- `generatedDocsService.ts` + `generatedDocsService.test.ts` — регистрация сформированных документов, автоматическая архивация дублей в `<Категория>/АРХИВ/<дд.мм.гггг>/`.
- `ollamaService.ts` + `llmProviders.test.ts` — проверка подключения, обезличивание ПДн (152-ФЗ) с локальной ре-гидратацией ответа и генерация по 4 форматам (`ollama`, `openai`, `anthropic`, `gemini`).
- `portablePackageService.ts` + `portablePackageService.test.ts` — экспорт портативного комплекта и HTML/DOCX вспомогательные функции.

### Хуки и интерфейс (`src/hooks/`, `src/components/`, `src/components/ui/`)
- Хуки приложения (`src/hooks/`): `usePersistenceEngine.ts` (очередь записи, heartbeat, кросс-вкладочная синхронизация `web-preview`, File System Access API), `useGeneratedDocsActions.ts` (сериализованный реестр и архивация документов), `useObligationActions.ts` (модули, события жизненного цикла, карточка работника, пакетная генерация/ZIP).
- Главная оболочка: `App.tsx`, `src/components/app/{RecoveryBanner.tsx, AppConfirmDialogs.tsx}`, `TitleBar.tsx`, `MenuBar.tsx`, `TabBar.tsx`, `StatusBar.tsx`.
- Таблица и навигация по связям: `DataGrid.tsx` + `src/components/datagrid/{dataGridCellUtils.ts, DataGridToolbar.tsx, DataGridPagination.tsx, DataGridDialogs.tsx}` (`sticky left` + `sticky right-0` действия, быстрые фильтры сроков/битых связей, клавиатурная навигация `Tab`/`Shift+Tab`, просмотр длинных и узких ячеек, индикация дублей мастер-ключей, безопасный `boolean` и `'link'`), `RelationCombobox.tsx` (портальный поисковый выбор значений мастера), `ImportHintCard.tsx`, `MasterJumpDialog.tsx`.
- Дизайн-система (`src/components/ui/`): `AppModal.tsx`, `AppButton.tsx`, `AppInput.tsx`, `FormField.tsx`, `InlineConfirm.tsx`, `StatusBanner.tsx`, `ConfirmDialog.tsx`, `ToastProvider.tsx`, `ErrorBoundary.tsx`, `modalStack.ts`, `zIndex.ts`. Все 14 модальных окон (плюс `MasterJumpDialog` и `TagCatalogDrawer` как оверлеи) унифицированы на этих примитивах с поддержкой focus-trap, LIFO `Escape` и `dirty-guard`; `FormField` сам связывает label с контролом (`useId` + `aria-describedby`).
- Модальные окна управления структурой и данными:
  - `LegalEntityModal.tsx` — карточка юрлица (создание, редактирование 13 реквизитов, клонирование).
  - `NewTabModal.tsx`, `ColumnEditorModal.tsx`, `MasterDependenciesModal.tsx`, `RelationsSchemaModal.tsx`.
  - `ExcelImportModal.tsx` — импорт из файлов `.xlsx`/`.xls`/`.csv`.
  - `TemplatesModal.tsx` — каталог шаблонов (`Документы -> Шаблоны` по разделам и кнопка `«Шаблоны»` во вкладках для конкретной таблицы + архив).
  - `GeneratedDocsModal.tsx` — реестр сгенерированных документов по категориям + архив `АРХИВ/дд.мм.гггг`.
  - `TagsModal.tsx`, `NormativeDocsModal.tsx`, `LLMStudioModal.tsx`, `BackupModal.tsx` (обычные и AES-256-GCM бэкапы), `AuditLogModal.tsx` (журнал изменений с диффом полей), `WindowsPortableModal.tsx` (инструкции по Authenticode/SmartScreen), `HelpModal.tsx`.

---

## 3. Текущий статус

Функционально реализованы задачи `T-01`–`T-50` (включая «Контроль сроков» и перенос БД), модульный трек `M-01`–`M-12`, дизайн-трек `D-1`–`D-5` (веб-интерфейс и модалки/таблицы доведены в рамках цикла P0–P3), продуктовый/ИБ-пакет `P-01`–`P-06`, улучшения P0–P3 (2026-11-29), а также защита вкладок `web-preview`, выравнивание пароля бэкапов и модульная декомпозиция `deadlineService`/`DataGrid`/`App` (2026-11-30). Актуальная проверка (2026-11-30): **341 тест в 35 файлах** (`npx vitest run --pool=threads`), `tsc --noEmit` — 0 ошибок при `strict: true`, `vite build` и `build_native_windows.py --skip-native` (`dist/`, `dist-offline/`, `public/app.html`) проходят.

Стартовый (web) бандл ≈ 1.35 МБ (≈ 390 КБ gzip); шрифты PDF (`cyrillicFont`, 1.96 МБ) и `jspdf`/`docx` вынесены в отдельные ленивые чанки.

**Портативный сценарий (2026-11-27):** нативный клиент — `ОТ-База.exe` (≈258 КБ, `anycpu`) — переносится на флешке и запускается на любом ПК с Windows 10/11 без установки, прав администратора и интернета. Все данные, документы и бэкапы лежат рядом с EXE; при запрете записи — резервная папка с предупреждением. Основной функционал (сроки, нормативка, списки, шаблоны, импорт/экспорт Excel и CSV) работает без ИИ и без сети. Проверки: `--selftest` 77/77, `--portable-check` exit 0, `--layout-check` 0 нарушений.

Оставшиеся незакрытые пункты:
1. **Windows-релиз**: `OT-Baza.exe` / `OT-Baza-Windows.zip` не собираются в headless Linux (нет MinGW-w64) и намеренно **не хранятся в git**; актуальный однофайловый `public/app.html` уже пересобран (`build_native_windows.py --skip-native`), а компиляцию нативных бинарников `.exe` / `.zip` нужно выполнять на Windows (`build_native_windows.py` / `build_desktop_exe.ps1` / `build_web_exe.ps1`).
2. **UX/UI Redesign `D-6`**: живая браузерная матрица 18 комбинаций (`1920×1080`, `1600×900`, `1366×768` × `100%/125%/150%` × `light/dark`) и проверка диалога `File System Access` после доработок не выполнялись в headless-среде.
3. **Крупные модули (обновлено 2026-11-30)**: `deadlineService.ts` (5 строк), `DataGrid.tsx` (2929 строк) и `App.tsx` (2540 строк) декомпозированы на профильные подмодули/хуки; `DashboardView.tsx` (1030 строк) остаётся цельным bento-экраном без необходимости принудительного дробления.

---

## 4. Команды сборки и верификации

```bash
pnpm lint                          # tsc --noEmit (strict)
pnpm test                          # vitest run (341 тест, 35 файлов; в песочнице: npx vitest run --pool=threads)
pnpm build                         # vite build (dist/ + PWA)
pnpm check                         # lint + test + build

python build_native_windows.py --skip-native   # dist-offline/ + public/app.html + dist/
python build_native_windows.py                 # + OT-Baza.exe и ZIP (нужен MinGW-w64)
```

`public/app.html` (офлайн-однофайловик) и `dist/` — генерируемые артефакты, в git не хранятся. После любого изменения `src/*` или `launcher.c` их нужно пересобрать, чтобы скачиваемые файлы соответствовали коду.

---

## 5. Направление UX/UI Redesign (этапы `D-1` — `D-6`)

В рамках этапа **D-1** спроектирован переход интерфейса «ОТ-База» к стилю **Apple Liquid Glass** («Полупрозрачная оболочка — кристально чёткие данные») с главным экраном **Dashboard**, гибридной навигацией (единая верхняя панель `44px` + сворачиваемый левый сайдбар `236px` / `60px`) и интерактивными виджетами предпросмотра вкладок при наведении при сохранении всех моделей данных и бизнес-логики (`T-01`–`T-49`).

Полная спецификация вынесена в отдельные документы:
- `DESIGN_SYSTEM.md` — трёхслойная модель (`Canvas / Glass Chrome / Crisp Data`), токены Light/Dark, типографика, режим `reduced`, `z-index` и доступность.
- `UX_CONCEPT.md` — аудит текущего UX, информационная архитектура Dashboard, правила гибридной навигации и матрица виджетов предпросмотра вкладок.
- `UI_ACCEPTANCE.md` — критерии приёмки для этапов `D-1`–`D-6` и матрица проверки разрешений/DPI/тем.
- `docs/d1_liquid_glass_prototype.html` — статический интерактивный визуальный прототип концепции (вне `src/` и `public/`).


---

## 6. Технический аудит 2026-11-25: что исправлено

Аудит проведён по 5 направлениям (архитектура и данные, фронтенд, нативный C-слой, UX/доступность, документация/гигиена репозитория).

**Сохранность данных**
- Импорт Excel: даты больше не сдвигаются на −1 день (`toISOString()` заменён на локальные компоненты даты); пустой заголовок в строке шапки больше не сдвигает колонки, дубли заголовков разводятся суффиксом `(2)`.
- Импорт/вставка не подменяют невалидные значения: нечисло в числовом столбце и текст в дате отклоняются с отчётом о расхождениях (`convertCellToColumnType`), вместо прежней подстановки `0`/`false`/сырого текста.
- Миграция `localStorage → диск` очищает браузерную копию только после подтверждённой записи.
- `restoreDatabaseSafely` / `resetDatabaseAsync` дожидаются очереди сохранений (`saveQueueRef`), чтобы отложенная запись не откатила восстановление.
- Реестр сгенерированных документов обновляется мержем по `id` от актуального состояния, а не перезаписью снимка, взятого до `await`.
- Документы привязаны к вкладке по `sourceTabId` (с fallback на имя для старых записей) — переименование вкладки больше не «осиротляет» документы.

**Нативный слой (`launcher.c`)**
- Браузер запускается только по абсолютному пути из известных каталогов Edge/Chrome (устранён planting `msedge.exe` рядом с программой) и без наследования рабочего каталога приложения (`lpDirectory = NULL`).
- Teardown дожидается завершения клиентских потоков (счётчик `g_activeClients`, инкремент в accept-потоке) — больше нет `DeleteCriticalSection`/`WSACleanup` под живым потоком.
- Добавлен `SO_EXCLUSIVEADDRUSE` до `bind` (с блокировкой старта при ошибке) и `SecureZeroMemory` для токена при выходе.

**UI/UX и доступность**
- `Ctrl+V` больше не вставляет строки в таблицу за открытой модалкой.
- `Ctrl+S` / `Ctrl+N` / `Ctrl+F` работают в русской раскладке (`e.code`) и не срабатывают при открытой модалке или в полях ввода.
- Добавлен `ErrorBoundary` с кнопкой «Скачать копию данных (JSON)».
- `FormField` связывает подпись и контрол (`htmlFor`/`id`, `aria-invalid`, `aria-describedby`, `role="alert"`).
- Исправлен невалидный Tailwind-класс `py-0.2`.

**Сборка, зависимости, репозиторий**
- Добавлена отсутствовавшая зависимость `fflate` (без неё чистый клон не проходил `tsc`).
- Включён `strict` + `noUnusedLocals`/`noUnusedParameters` в `tsconfig.json`; удалён неиспользуемый алиас `@/*`.
- Удалены мёртвые зависимости (`@google/genai`, `dotenv`, `express`, `motion`, `autoprefixer`, `esbuild`, `tsx`), build-пакеты перенесены в `devDependencies`; манифест переименован в `ot-baza@1.4.0`.
- Шрифты переведены на локальные `@fontsource-variable/*` — внешний Google Fonts CDN удалён.
- Из git убраны генерируемые артефакты (≈25 МБ): `dist-offline/`, `public/app.html`, `public/download/*.exe|.zip`, `resources.o`, `test_*.exe`, `test_launcher.js`, `bun.lock`, `metadata.json`, копии AI Studio-инструкций и неиспользуемые концепт-рендеры.
- `build_native_windows.py` переписан: проверка Node/MinGW, режим `--skip-native`, сборка `dist/` до упаковки, SHA-256 артефактов, ZIP больше не кладёт демо-БД в `data/`.
- Кнопки скачивания `.exe`/`.zip` проверяют наличие файла и отключаются, если Windows-сборки нет в поставке.

---

## 7. Дизайн v1: Liquid Glass + Bento (2026-11-25)

Реализован первый срез визуальной системы, объединяющий «жидкое стекло» и bento-сетку.

**Токены и утилиты (`src/index.css`)**
- Трёхслойная модель сохранена: `Canvas` (градиентный фон с цветными блобами) → `Glass Chrome` (`.lg-chrome`) → `Crisp Data` (`.lg-data-surface`).
- Палитра Light/Dark через CSS-переменные (`--lg-surface`, `--lg-border`, `--lg-inner-highlight`, `--lg-shadow-*`, `--lg-blur`), радиусы `--lg-radius-card` (22px) и `--lg-radius-chrome` (16px).
- Утилиты `.lg-card`, `.lg-card-interactive`, `.lg-data-surface`; при `prefers-reduced-transparency` стекло заменяется плотной подложкой, при `prefers-reduced-motion` отключаются трансформации.

**Оболочка**
- `TitleBar`, `MenuBar`, `TabBar`, `StatusBar` переведены на полупрозрачные поверхности с `backdrop-blur`; корневой контейнер приложения прозрачный, чтобы работал canvas.
- Таблицы (`DataGrid`) и `DeadlineControlView` остаются на непрозрачной подложке — читаемость данных не sacrificed.

**Главная (bento) — `DashboardView.tsx` + `SYSTEM_DASHBOARD_TAB_ID`**
- Новая закреплённая системная вкладка «Главная», открывается при старте; вторая системная вкладка («Контроль сроков») сохранена.
- `TabBar` переведён на список системных вкладок (`SYSTEM_TAB_IDS`), клавиатурная навигация учитывает обе.
- Карточки: герой-карточка рабочего пространства, 4 KPI, лента ближайших/просроченных событий (реальные данные `deadlineService.collectDeadlineEvents`), организации с переключением, быстрые действия (шаблоны, документы, бэкап, сроки), недавние документы, обзор таблиц с переходом.
- Все показатели берутся из `DatabaseState` и `deadlineService` — дублирующей логики и фейковых цифр нет.

**Не входит в v1 (следующие шаги)**: гибридная навигация с сайдбаром и превью вкладок (D-4), полная гармонизация 14 модалок и таблиц (D-5), матрица 18 комбинаций и `visualEffects: 'glass' | 'reduced'` в настройках (D-2/D-6).

---

## 8. Модульная архитектура и обязательства (2026-11-25)

**Модель.** `ModuleDefinition` (`src/data/modules.ts`) описывает этап: `id`, `title`, `tabId`, `base`. Вкладка хранит `moduleId`; `settings.installedModules` перечисляет включённые модули. `moduleService` умеет `installModule` (создаёт отсутствующую вкладку клонированием эталонной структуры из `INITIAL_TABS`, добавляет шаблоны модуля, включает его) и `disableModule` (скрывает вкладку, данные остаются). `getVisibleTabs` — единственный источник видимых вкладок для `App`/`TabBar`.

**Совместимость.** Если в старой базе нет `installedModules`, нормализация выводит набор из фактически присутствующих вкладок — обновление ничего не прячет. Новая база (`INITIAL_DATABASE_STATE`, `public/initial_db.json`) стартует с `['staffing', 'employees']`.

**Обязательства.** `EmployeeObligation` хранится в `DatabaseState.employeeObligations` и зеркалируется в `LegalEntity` (как `generatedDocs`). Матрица `HIRE_OBLIGATION_RULES` задаёт требования: модуль, вид (`deadline`/`document`), смещение от даты приёма, периодичность и норму. `ensureHireObligations` идемпотентна (ключ `obl_<rowId>_<ruleId>`), `completeObligation` создаёт следующую периодическую задачу, `rescheduleObligationsForHireDate` пересчитывает только незакрытые сроки, `detectControlViolations` формирует контрольные точки «документ не оформлен к сроку».

**Генерация пакета.** Для документа-обязательства из карточки работника: шаблон по `templateId` → при необходимости создаётся связанная строка в таблице модуля (`buildLinkedRow`: связи на «Сотрудников» заполняются ФИО, даты — датой приёма) → `documentGenerator.resolveTemplateTagsDetailed` + `generateDocx` → регистрация в реестре (`generatedDocId`) → отметка «Выполнено» остаётся за пользователем.

**UI.** «Сотрудники» — отдельный экран модуля (`EmployeesView`) с прогрессом пакета, поиском и массовым расчётом; карточка работника (`EmployeeCardModal`) — редактирование реквизитов, чек-лист по модулям, генерация документов; «Модули этапов» (`ModulesModal`) — включение/отключение этапов; «Главная» — блок «Пакеты документов» и контрольные точки.

---

## 9. События жизненного цикла, матрица по условиям труда и файловое хранение (2026-11-25)

**События.** `EmployeeEvent` (`type`: `hire` | `transfer` | `dismissal` | `incident`, `date`, `note`) хранится в `DatabaseState.employeeEvents` и зеркалируется в юрлицо. `ensureEventObligations` создаёт требования по правилам события; id обязательства включает `eventId`, поэтому повторное событие даёт новый пакет, а повторная регистрация того же события — идемпотентна. `EMPLOYEE_EVENT_LABELS` — подписи, `getLatestEvent`/`isEmployeeDismissed` — статус работника.

**Матрица.** `ObligationRule` получил `event`, `condition` (`positionMatches`, `excludePositionMatches`, `soutClassIn`) и `periodicityBySoutClass`. `resolveEmployeeContext` определяет должность и класс условий труда по штатному расписанию; `ruleApplies` фильтрует требования; `resolvePeriodicity` выбирает периодичность (2.0 — 24 мес., 3.x — 12 мес.; обучение руководителей — 36 мес.).

**Шаблоны.** Добавлены встроенные текстовые шаблоны: приказ о приёме, приказ о переводе, приказ об увольнении, акт о несчастном случае. Для дат события используется системный тег `{Дата_события}` (резолвер `documentGenerator` + опция `eventDateIso`). Теги `{Дата_приёма}` и `{СНИЛС}` добавлены в `INITIAL_TAGS` и автоматически достраиваются при нормализации, если во вкладке «Сотрудники» есть соответствующие столбцы.

**Файлы.** В `handleRecordGeneratedDoc` при подключённой рабочей папке документ дополнительно пишется в `documents/<Категория>/<файл>` через `workspaceFolderService.writeBinaryFile`; ошибка записи показывается предупреждением, но не отменяет регистрацию документа.

**Проверки.** 196 тестов (21 файл), `tsc --noEmit` — 0 ошибок, `vite build`. Сквозные браузерные сценарии: приём → 8 требований → пакет из 4 документов; перевод +3 требования; увольнение +3 и баннер «уволен»; рабочая папка получает `data/ot_database.json`, бэкап и `documents/<Категория>/*.docx`.

---

## 10. Дизайн v2: гибридная навигация, превью вкладок и режим эффектов (2026-11-25)

- **Сайдбар** (`src/components/Sidebar.tsx`): стеклянная левая панель 236 px / 64 px (свёрнуто), разделы «Обзор» (Главная, Контроль сроков со счётчиком) и «Этапы» (включённые модули), внизу — «Модули этапов», «Рабочая папка» и переключатель эффектов. Свёрнутость хранится в `AppSettings.sidebarCollapsed`.
- **Превью вкладок** (`src/components/TabPreviewPopover.tsx`): портал с реальными данными вкладки, задержка открытия 280 мс и закрытия 180 мс (с отменой при входе курсора в поповер), закрытие по `Escape`/уходу, прижатие к границам окна.
- **Режим эффектов**: `AppSettings.visualEffects: 'glass' | 'reduced'`; атрибут `data-visual-effects` на `<html>` отключает `backdrop-filter`, тени и hover-трансформации. Системные `prefers-reduced-transparency`/`prefers-reduced-motion` действуют независимо.
- **Модалки**: панель `AppModal` переведена на полупрозрачную подложку (`bg-white/95`, `backdrop-blur-xl`), радиус 16 px, усиленный оверлей с размытием; содержимое осталось на плотной поверхности.
- Проверки: `tsc --noEmit` — 0 ошибок, 196 тестов, `vite build`; браузерные проверки — сайдбар 236→64 px, навигация, превью с реальными данными, `data-visual-effects="reduced"`, отсутствие горизонтального переполнения на 1440×950 и 1366×768, 0 ошибок консоли.

---

## 11. Продуктовые доработки, готовность к ГИТ и B2B/ИБ-усиление (2026-11-26)

- **152-ФЗ в ИИ-студии (`ollamaService.ts`, `LLMStudioModal.tsx`)**: перед отправкой промпта в облачную модель ПДн (ФИО, СНИЛС, ИНН, контакты) подменяются детерминированными токенами `[ФИО_1]` и др., а полученный ответ локально ре-гидратируется (`rehydrateAnonymizedText`) без отправки исходных ПДн во внешние API.
- **Связка `Должность → Факторы 29н → СИЗ 766н` (`src/data/occupationNorms.ts`, `obligationService.ts`, `EmployeeCardModal.tsx`)**: справочник типовых должностей с автоподстановкой факторов и норм и пересчётом требований в карточке работника.
- **Пакетный ZIP-экспорт и групповые документы (`zipExportService.ts`, `documentGenerator.ts`, `builtInTemplates.ts`)**: выгрузка выбранных/пакетных документов в один `.zip`-архив с санитизацией путей и два групповых шаблона (`tpl_group_protocol_knowledge`, `tpl_group_lna_signoff`) с поддержкой `[ТАБЛИЦА]...[/ТАБЛИЦА]` в DOCX и PDF.
- **Пресет импорта 1С:ЗУП (`excelService.ts`, `ExcelImportModal.tsx`)**: автоматическое сопоставление кадровых колонок 1С и досоздание недостающих должностей в штатном расписании.
- **Готовность к проверке ГИТ и календарь РФ 2026–2027 (`gitReadinessService.ts`, `DashboardView.tsx`, `deadlineService.ts`, `DeadlineControlView.tsx`)**: скоринг по 9 направлениям (100 баллов), ранжирование пробелов с переходами к проблемным разделам, экспорт отчёта в DOCX/PDF/XLSX и предзагрузка праздников РФ 2026–2027.
- **Отказ от `xlsx` и ИБ-защита (`ooxmlWorkbookService.ts`, `storageService.ts`, `BackupModal.tsx`, `AuditLogModal.tsx`, `WindowsPortableModal.tsx`, `HelpModal.tsx`)**: уязвимая зависимость `xlsx@0.18.5` удалена (0 уязвимостей по `pnpm audit --prod`), импорт/экспорт `.xlsx`/`.xlsm`/`.csv` переведён на `ooxmlWorkbookService.ts` поверх `fflate`, парсинг JSON защищён от `__proto__`/`constructor`/`prototype`, бэкапы поддерживают шифрование `PBKDF2-SHA256` (210 000 итераций) + `AES-256-GCM`, добавлен журнал аудита изменений (до 1000 записей с экспортом в `.xlsx`) и документация по подписи Windows EXE (`signtool.exe`).
- **Проверки**: `pnpm test` — **196/196 тестов** (21 файл), `pnpm lint` — 0 ошибок, `pnpm build` — успешно, `pnpm audit --prod` — 0 уязвимостей.

---

## 12. Комплексные улучшения P0–P3 в веб-клиенте (2026-11-29)

- **Единый дисковый слой документов (`documentStorageService.ts`, `workspaceFolderService.ts`)**: работа с файлами шаблонов (`.docx`) и сформированных документов (`documents/<Категория>/`, `АРХИВ/<дд.мм.гггг>/`) вынесена в единый сервис, прозрачно обслуживающий `native-fs` и браузерную рабочую папку (`file-handle`).
- **Эргономика и производительность `DataGrid` (`DataGrid.tsx`, `RelationCombobox.tsx`)**:
  - `sticky left` первого содержательного столбца, быстрые фильтры сроков (просрочено / скоро) и записей с битыми связями, клавиатурные переходы `Tab`/`Shift+Tab` при редактировании, видимые действия строки.
  - Портальный поисковый комбобокс `RelationCombobox` (`createPortal` + позиционирование от `getBoundingClientRect()`) с навигацией стрелками и строгим выбором значений Мастера.
  - Мемоизация расчёта отображения сроков (`deadlineDisplayByCellKey`), детектор дублирующихся мастер-ключей (`дубль`), `isCellLikelyTruncated` для просмотра текста узких столбцов.
- **Скролл модалок, навигация и визуальная согласованность (`AppModal`, `index.css`, `TitleBar`, `TabBar`, `StatusBar`, `Sidebar`, `DashboardView`, `NormativeDocsModal`)**: устранены вложенные скроллы в `bodyScroll`-модалках, синхронизированы переходы `Sidebar`/`DashboardView`, добавлен `.lg-bar-blur` для полного отключения blur на панелях в режиме `reduced`, статические бейджи-пилюли приведены к компактным чипам `rounded-md`, удалены локальные дубли base64-функций в `NormativeDocsModal`.
- **Очистка `snoozedNotificationKeys` и справка (`deadlineService.ts`, `App.tsx`, `HelpModal.tsx`)**: удаление строк (`executeRowDelete`), вкладок (`confirmExecuteDeleteTab`) и юрлиц (`handleDeleteEntity`) очищает соответствующие ключи уведомлений; обновлена пользовательская справка.
- **Проверки**: `npx vitest run --pool=threads` — **334/334 теста (34 файла)**, `tsc --noEmit` — 0 ошибок, `vite build` — успешно.

---

## 13. Защита вкладок `web-preview`, политика паролей бэкапа и модульная декомпозиция (2026-11-30)

- **Кросс-вкладочная защита `web-preview` (`storageService.ts`, `usePersistenceEngine.ts`, `RecoveryBanner.tsx`)**: монотонный счётчик ревизий `ot_base_database_rev_v1` + `BroadcastChannel` + `storage`-события предотвращают тихую перезапись `localStorage` при открытии базы в двух вкладках браузера; при рассинхроне выдаётся `WEB_TAB_CONFLICT` с баннером выбора «Загрузить актуальную версию» или «Перезаписать принудительно».
- **Парольная политика бэкапов (`storageService.ts`, `BackupModal.tsx`)**: константа `MIN_BACKUP_PASSPHRASE_LENGTH = 6` объединена для UI и крипто-сервиса при полной обратной совместимости чтения старых архивов (`decryptDatabaseBackup`).
- **Декомпозиция при неизменном внешнем API**:
  - `src/services/deadlineService.ts` (5 строк) → `src/services/deadline/{types.ts, calendar.ts, cellEvaluation.ts, columnConversion.ts, notifications.ts}`.
  - `src/components/DataGrid.tsx` (2929 строк) → `src/components/datagrid/{dataGridCellUtils.ts, DataGridToolbar.tsx, DataGridPagination.tsx, DataGridDialogs.tsx}`.
  - `src/App.tsx` (2540 строк) → `src/hooks/{usePersistenceEngine.ts, useGeneratedDocsActions.ts, useObligationActions.ts}` и `src/components/app/{RecoveryBanner.tsx, AppConfirmDialogs.tsx}`.
- **Сборка и проверки**: пересобран однофайловый `public/app.html` (`build_native_windows.py --skip-native`, 6 004 482 байт), добавлен `RecoveryBanner.test.ts` (5 тестов); `npx vitest run --pool=threads` — **341/341 тест (35 файлов)**, `tsc --noEmit` — 0 ошибок, `vite build` — успешно.



## 14. Обновление 22.12.2026: адаптивность, дашборд, АВТОМАТИЗАЦИЯ

- **UI:** `AppModal` переносит заголовок/подзаголовок вместо `truncate`; дашборд переписан (`DashboardView.tsx`) на сервис `dashboardScopeService.ts` с областью `entity | all`. Доступны KPI, «Требует внимания», конвейер приёмa, готовность, организации и документы; «все юрлица» суммирует показатели и не удваивает общие НПА.
- **Профиль должности/сотрудника:** в `initialDatabase.ts` добавлены колонки `pos_category`, `pos_eb_group`, `pos_briefing_program`, `pos_internship_program`, `pos_harmfulness`, `pos_med_periodicity`, `pos_psych`, `pos_sout_card`, `pos_risk_card`, а также `emp_list_no`, `emp_birth_date`, `emp_manager`, `emp_phone`, `emp_gender`, `emp_briefing_date`, `emp_knowledge_check`, `emp_med_type`, `emp_pso`, `emp_med_referral_date`, `emp_med_exam_date`, `emp_eb_group`, `emp_note`; у медосмотров — `med_kind`, `med_referral_date`, `med_exam_date`, `med_provider`. Старые базы получают колонки аддитивно (`ensureKnownTabColumns` в `storageService.ts`).
- **Модули и правила:** новый модуль `training` («Обучение и стажировка», вкладка `tab_training`, 10 колонок); правила `internship` (при programu стажировки) и `psych_exam` (при psych-коде), периодicityFromProfile для медосмотров; `resolveEmployeeContext` читает новые поля должности. `native/modules.json` не расширялся — нативный WinForms-клиент не входит в объём этого обновления.
- **АВТОМАТИЗАЦИЯ:** `automationImportService.ts` (листы СПИСОК + ДАННЫЕ, даты, дубли, отчёт, идемпотентное применение), кнопка в `ExcelImportModal.tsx`; `templateContextService.ts` (алиасы {{...}} и вычисляемые теги), `automationDocxTemplates.ts` (10 встроенных DOCX). Исправлен баг OOXML-парсера с самозакрывающимися `<c .../>`/`<xf .../>` (сдвиг колонок в `Exel.xlsm`).
- **Локальные данные:** `D:/project_04/local-data/ot_database.automation.json` (вне git): 50 сотрудников после склейки дублей, 25 должностей; источник `D:/project_04/АВТОМАТИЗАЦИЯ/Exel.xlsm` не изменяется.
- **Проверки:** `pnpm lint` — 0 ошибок; `pnpm test` (threads) — 40 файлов / 378 тестов; `pnpm build` — успешно; нативный selftest — 77 OK (не менялся).


## 15. Обновление 22.12.2026: переносной ZIP и WebView2 EXE для флешки

- `src/services/portableArchiveService.ts`: `createPortableArchive(state, now?)` (fflate ZIP: `ot_database.json` через `sanitizeDatabaseForExport`, `settings.json`, `manifest.json`, `README.txt`, `documents/<entityId>/<relativePath>`; документы читаются через `documentStorageService.readDocumentBlob`, недоступные попадают в `missingDocuments`), `inspectPortableArchive` (проверка manifest/format/version, `inspectDatabaseBackupText`, защита путей), `restorePortableArchiveDocuments`, `attachPortableDocumentsToState` (fallback dataBase64 для браузера).
- `BackupModal.tsx`: блок «Архив для переноса „одной кнопкой“», dropzone принимает `.json` и `.zip`, предпросмотр показывает документы архива; после restore документы пишутся на диск или прикладываются в реестр. `DashboardView`/`App`: quick-action «Архив для переноса».
- `build_desktop_exe.ps1` сохранён в UTF-8 с BOM (Windows PowerShell 5.1 корректно читает кириллицу); актуальный `public/app.html` собирается `pnpm run build:desktop-html`.
- Артефакты (вне git): `release/OT-Baza-Portable/ОТ-База.exe` (3,6 МБ), `data/ot_database.json` (50 сотрудников/25 должностей), `README.txt`, `WebView2-Runtime/MicrosoftEdgeWebView2Setup.exe`, ZIP `release/OT-Baza-Portable-2026-12-22.zip`. EXE проверен через WebView2 remote debugging: UI загрузился, архив собран (440 726 байт).
- Тесты: `portableArchiveService.test.ts` — 6. Итого 39 файлов / 370 тестов. Сборка: `pnpm lint` 0, `pnpm test` 370, `pnpm build`, `build:desktop-html`, `build_desktop_exe.ps1` — успешно.


## 16. Обновление 22.12.2026: самодостаточный архив v2 и чистка «Файл»

- `MenuBar.tsx`: убраны мёртвые кнопки скачивания EXE/ZIP и состояние `windowsAssets`; отдельная «Рабочая папка…» объединена с Portable в одну строку «Рабочая папка и Portable…» (открывает WindowsPortableModal; WorkspaceFolderModal остался доступен из сайдбара/дашборда). Удалён неиспользуемый проп `onOpenWorkspaceModal` у MenuBar.
- `launcher_desktop.cs`: `DesktopBridge.GetClientFileName()`/`GetClientExecutableBase64()`; `workspaceFolderService.ts`: чтение клиентского EXE (`readClientExecutable`) и установщика WebView2 (`readWebView2Installer`).
- `portableArchiveService.ts` v2: ZIP с одной папкой `ОТ-База-Портативная/`, содержит EXE, установщик WebView2, `data/ot_database.json`, `documents/` (активное юрлицо — рабочие пути; остальные — `documents/_entities/<entityId>/`), `settings.json`, `manifest.json`, `README.txt`; manifest version 2 с полями clientIncluded/clientFileName/clientSizeBytes/webView2InstallerIncluded/warnings. `inspectPortableArchive` поддерживает v2 и v1. В браузерном режиме без EXE — предупреждение; функциональность импорта сохранена.
- Тесты: `portableArchiveService.test.ts` — 9 (v2, без клиента, два юрлица, legacy v1, path traversal); `clientExecutableRead.test.ts` — 2; `FileMenuContract.test.ts` — 3. Итого 40 файлов / 378 тестов.
- Сборка 22.12.2026 16:33: WebView2 EXE 3 801 600 байт (SHA-256 accc87bc0b8a8176023047e2a9aa0cf8d81e9cbb5163969690383c7733500ef1), флеш-ZIP `release/OT-Baza-Portable-2026-12-22.zip` 3 709 353 байт. Smoke: EXE → ZIP 3 758 259 байт → распаковка → запуск EXE из распакованного архива → 50 сотрудников, 25 должностей, документ «Проверка архива» без импорта.
- В git: только исходники/тесты/документация; артефакты release, локальная база и тестовые документы — вне репозитория.

## 17. Обновление 24.12.2026: нативная Rust-версия (v2.0.0)

Нативный десктоп переписан на Rust в каталоге `rust/` (пакет `ot-baza` 2.0.0, edition 2021, GUI `eframe/egui`). Прежний C#/WinForms-рантайм (`native/`), лаунчеры (`launcher*.c`, `launcher*.cs`) и веб-клиент (`src/`) оставлены в репозитории без изменений; предыдущая версия зафиксирована тегом `v1.4.0` и веткой `backup/pre-rust` (коммит `082942ea85c0909291b8ed7dcc894826d6e87401`).

- **Структура `rust/`:** `Cargo.toml`, `Cargo.lock`, `README.md` (RU/EN), `assets/modules.json`, `assets/initial_db.json`, `src/{main.rs, app.rs, catalog.rs, model.rs, store.rs, dates.rs, obligations.rs, csv_export.rs, readiness.rs, xlsx_io.rs, documents.rs, pdf_gen.rs}`. Каталог модулей и стартовая БД встроены через `include_str!`.
- **Зависимости:** `eframe 0.31` (egui/glow, default_fonts, persistence), `serde 1`, `serde_json 1`, `chrono 0.4`, `uuid 1` (v4), `rfd 0.15`, `zip 2.6.1`, `quick-xml 0.37`, `calamine 0.30`, `rust_xlsxwriter 0.79`, `printpdf 0.7`, `anyhow 1`, `open 5`. Игнорируются `rust/target/`, `rust/build.log`, `rust/release-dist/`.
- **Хранилище (`store.rs`):** `data/ot_database.json` рядом с EXE; если папка недоступна для записи — `%LOCALAPPDATA%\OT-Baza\data\ot_database.json`. При отсутствии файла создаётся из встроенного `initial_db.json`; для активной и каждой организации добавляются недостающие вкладки модулей из `modules.json`. Запись атомарная: `ot_database.json.tmp` → переименование. Бэкап: `data/backups/ot_database_ГГГГ-ММ-ДД.json`, хранится до 30 копий. Формат JSON совместим с веб-версией, неизвестные поля сохраняются.
- **Экраны (`app.rs`):** Главная (дашборд: счётчики, просроченные/скоро сроки, быстрый переход), Сроки и обязательства (`obligations.rs`: расчёт по колонкам `date` с признаками «след/срок/очередн/контрол» и `deadline_control` c `deadlineConfig`: periodicityValue/Unit days|months|years, warningValue; статусы overdue/soon/ok), Готовность к проверке (`readiness.rs`), Организации (создание, переключение активной, удаление кроме последней, изоляция данных), универсальные таблицы модулей (поиск, добавление/редактирование/удаление строк, импорт XLSX, экспорт XLSX/CSV), Шаблоны/документы (сводка организации в DOCX/PDF, открытие папки данных), Профиль организации (реквизиты).
- **Документы и таблицы:** `documents.rs` — простой DOCX (заголовок + строки, OOXML вручную, zip); `pdf_gen.rs` — printpdf Helvetica с транслитерацией кириллицы; `xlsx_io.rs` — экспорт через rust_xlsxwriter, импорт через calamine (первый лист, сопоставление по заголовкам, fallback по позициям); `csv_export.rs` — `;` + UTF-8 BOM.
- **Тесты:** `cargo test` — 3 passed (0 failed): `dates::tests::months`, `dates::tests::parse_formats`, `obligations::tests::compute_next_months`. Сборка: `cargo check` и `cargo build --release` (GNU-тулчейн `stable-x86_64-pc-windows-gnu` + MinGW-w64) — успешно.
- **Ограничения паритета:** это перенос основных экранов/операций, а не полный паритет WinForms. Нет: подстановки тегов в готовые `.docx`-шаблоны (есть простая генерация), встроенного кириллического шрифта PDF, ИИ-студии, редактора шаблонов/тегов, реестра нормативов, журнала аудита, расширенного движка обязательств, импорта CSV. Веб-сборка и тесты веб-части (378 тестов / 40 файлов) не затрагивались.
- **Релиз:** `v2.0.0` на GitHub с ассетом `ot-baza-windows-x64.zip` (release-EXE, README RU/EN, THIRD_PARTY_NOTICES, SHA256SUMS); `v1.4.0` — релиз только с исходниками (бинарь и рабочие архивы с ПДн не публикуются).

## 18. Обновление 24.12.2026: паритет функциональности Rust-версии (v2.1.0)

Пакет `ot-baza` обновлён до 2.1.0. Закрыты ограничения v2.0.0; веб-часть `src/` и прежний `native/` не изменялись.

- **Зависимости:** добавлены `regex 1`, `encoding_rs 0.8`, `ureq 2` (json + tls), `base64 0.22`. Шрифт `rust/assets/DejaVuSans.ttf` (759 720 байт) извлечён из `src/data/cyrillicFont.ts` (DejaVu Sans Regular, лицензия Bitstream Vera/PD); `rust/assets/normative_docs.json` — 5 встроенных нормативных документов из `src/data/builtInNormativeDocs.ts`.
- **Теги (`tags.rs`):** `normalize_key` (скобки, регистр, ё→е, пробелы→`_`), `TagContext::build` (профиль организации и синонимы, системные `Сегодня`/`Дата_события`/`Дата_проведения`/`Номер`/`Номер_записи`, колонки строки и алиасы сотрудника, пользовательские теги `entity.tags`), `apply_text_tags` (поддерживает `{Тег}` и `{{Тег}}`, неизвестные не трогает), `list_tags`.
- **DOCX (`docx.rs`, `documents.rs`):** импорт `.docx`-шаблона (`inspect_docx`: теги и предпросмотр, копия в `data/templates/`), рендер готовых `.docx` (`render_docx_bytes`: части `word/document.xml`, `header*/footer*`, `footnotes/endnotes`; замены в абзацах с сохранением прогонов-владельцев символов, декодирование/экранирование XML, неизвестные теги без изменений), сборка простого DOCX (`build_simple_docx`), генерация по текстовому/`.docx`-шаблону (`generate_from_template`: категория, шаблон имени файла с тегами, дедупликация ` (2)`, запись в `documents/<Категория>/` и `entity.generatedDocs`), сохранение текста LLM (`save_text_document`), список/поиск шаблонов (`list_templates`, `find_template`; пользовательская копия перекрывает встроенный шаблон).
- **PDF (`pdf_gen.rs`):** `printpdf::PdfDocument::add_external_font` со встроенным `DejaVuSans.ttf` (`include_bytes!`), кириллица без транслитерации; перенос по словам, многостраничность; `generate_simple_pdf_bytes` для тестов.
- **CSV (`csv_import.rs`):** декодирование UTF-8/BOM или Windows-1251 (`encoding_rs`), определение разделителя `;`/`,`/tab, парсер с кавычками и переносами, сопоставление колонок по имени/id или по позиции, `merge_rows_into_tab`; кнопка «Импорт CSV» в модуле.
- **Обязательства (`obligations_engine.rs`):** `register_event` (события hire/transfer/dismissal/incident, правила `catalog.rules` с `positionMatches` и `periodicityBySoutClass`; класс СОУТ ищется по должности в штатном расписании; id `obl_<row>_<rule>_<event>` идемпотентны), `complete_obligation` (статус done, `completedAt`, для периодических — следующее требование `..._next_<dueDate>`), `reopen_obligation`, `skip_obligation`, `due_label`, `days_left`, `status_label`, `event_label`, `term_label`. Экран «Обязательства» (`ui_obligations.rs`): регистрация события, KPI, фильтры, поиск, действия, генерация документа по `templateId`.
- **Аудит (`audit.rs`):** `append_audit`, `diff_row`, `filter_audit`, `clear_audit`, `action_label`; хранятся последние 1000 записей `entity.auditLog`; изменения пишутся в `commit_edit_row`, `delete_row`, импорте XLSX/CSV, профиле, шаблонах/тегах, вложениях нормативов, обязательствах, генерации документов и LLM. Экран `ui_audit.rs`.
- **Шаблоны/теги (`ui_templates.rs`):** подвкладки «Шаблоны», «Теги», «Сформированные документы»; редактор шаблона (название, категория, таблица, шаблон имени, текст, палитра тегов, предпросмотр/теги `.docx`), импорт `.docx`, CRUD тегов, генерация выбранной записи и реестр `generatedDocs` с открытием файла и снятием с учёта. `ui_generated_docs_full` использует тот же экран документов.
- **Нормативы (`ui_normatives.rs`):** «Требования и основания» (правила каталога: событие, модуль, срок/периодичность, основание, шаблон; поиск) и «Документы» (5 встроенных из `normative_docs.json` + `entity.tabs[].attachedDocs`: прикрепление файла в `data/normatives/` с метаданными, просмотр сниппета, открытие, удаление).
- **LLM (`llm.rs`, `ui_llm.rs`):** 11 пресетов (ollama, lmstudio, vllm, custom_local, openai, anthropic, gemini, deepseek, openrouter, groq, custom_api), `normalize_config`/`load_config`/`save_config` (конфиг в `db.llmConfig`), `check_connection` (GET `/api/tags`, `/models`; ключи/заголовки по формату), `generate_text` (POST `/api/generate`, `/chat/completions`, `/messages`, `:generateContent`), тайм-ауты; маскирование ПДн (`mask_free_text_pii`, `mask_pii_column_value`, `extract_pii_context`, `rehydrate_pii`, `build_prompt`; по умолчанию включено для `providerKind == api`), журнал `entity.llmLogs`. UI: подвкладки Генерация/Настройки/История, асинхронные проверка соединения и генерация через поток + канал (`request_repaint_after`), сохранение ответа/записи истории в DOCX. API-ключ хранится в `data/ot_database.json`.
- **Проверки:** `cargo test` — **36 passed, 0 failed** (даты 2, DOCX 3, документы 5, PDF 1, CSV 5, обязательства 6, аудит 2, теги 4, LLM 6, нормативы 1, UI-smoke 1); `cargo check` и `cargo build --release` успешны (GNU-тулчейн `stable-x86_64-pc-windows-gnu` + MinGW-w64). UI-smoke рендерит все экраны и подвкладки через `egui::Context::run` без паники.
- **Ограничения:** встроенные данные — 7 модулей, 7 текстовых шаблонов, 18 правил, 5 текстовых сниппетов нормативов; оригинальные файлы нормативов не встроены; DOCX из текста — абзацы без сложной вёрстки; PDF — простой линейный макет; реальные LLM-запросы требуют сервера/сети/ключа (автотесты — mock-HTTP).

## 19. Обновление 26.12.2026: автоматизация СИЗ, МО/ПСО, СОУТ и нормокомплект (v2.2.0)

Пакет `ot-baza` обновлён до **2.2.0**. Добавлены модули `excel_import.rs`, `docgen.rs`, `builtin_templates.rs`, `ppe.rs`, `medical.rs`, `sout.rs`, `reminders.rs`, `normative_kit.rs`, `cli.rs` и экраны `ui_ppe.rs`, `ui_health.rs`, `ui_docgen.rs`, `ui_norm_kit.rs`; расширены `xlsx_io.rs` (многолистовая выгрузка), `tags.rs` (вычисляемые теги), `docx.rs` (рендер встроенных бланков из памяти), `store.rs` (профильные поля и массивы `ppeItems`, `ppeMovements`, `medRecords`, `update_entity`), `app.rs`.
- Импорт `Exel.xlsm` (`СПИСОК` + `ДАННЫЕ`) только читает книгу; первый импорт в демо-организацию заменяет списки, повторный — обновляет по ключу.
- Пакетная генерация DOCX 1:1 с макросом: Вводный, СЛ, Лист_ИТР/Рабочие/Офис, МО, ПСО; отдельные папки для периодического/внеочередного МО; имена и очистка флага как в макросе.
- 8 встроенных обезличенных DOCX-бланков в `rust/assets/templates/`; персональные данные и реквизиты заказчика заменены тегами профиля.
- СИЗ: складской движок и экран; медосмотры/ПСО и СОУТ — специализированные экраны; напоминания — раздел + окно при запуске; Excel — все таблицы одним файлом.
- LLM «Нормокомплект»: 33 вида (включая документы по должностям), фоновая очередь с прогрессом/остановкой, маскирование реквизитов для облака и восстановление маркеров, сохранение в `documents/Нормокомплект/<год>/<категория>/`.
- Проверки: `cargo test` — **50 passed**; `cargo build --release`; ручной CLI-smoke на рабочей книге в изолированной папке (данные не в git). CLI: `--cli --data-dir ... --import ... --generate-marked --export-all ... --summary`.
