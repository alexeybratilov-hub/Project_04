# ОТ-База — нативная Rust-версия / Native Rust version

> Версия `v2.0.0`. Нативное десктоп-приложение с GUI на `eframe/egui`. Заменяет прежний нативный рантайм (C# WinForms в `native/` и лаунчеры). Веб-версия (`src/`, React/TypeScript) остаётся в репозитории без изменений.

## Русский

### Что это
Автономное Windows-приложение для ведения базы по охране труда: организации, таблицы модулей (штатное расписание, сотрудники, инструктажи, медосмотры, СИЗ и др.), контроль сроков, готовность к проверке, генерация DOCX/PDF, импорт XLSX, экспорт XLSX и CSV. Один исполняемый файл, без браузера, Node.js и WebView2.

### Сборка и запуск
Требуется Rust (stable) и компоновщик: MSVC Build Tools либо GNU-тулчейн (`stable-x86_64-pc-windows-gnu` + MinGW-w64).

```bash
cd rust
cargo test            # юнит-тесты (3 теста: даты, расчёт сроков)
cargo build --release # -> target/release/ot-baza.exe
cargo run --release   # запуск GUI
```

Готовый релизный архив для Windows x64: `ot-baza-windows-x64.zip` в GitHub Releases (тег `v2.0.0`).

### Хранение данных
- Основной файл: `data/ot_database.json` рядом с `ot-baza.exe` (портативно). Если папка рядом с EXE недоступна для записи — `%LOCALAPPDATA%\OT-Baza\data\ot_database.json`.
- Формат JSON совместим с веб-версией и прежней нативной версией; неизвестные поля сохраняются.
- При первом запуске создаётся база из встроенного `initial_db.json`, а вкладки базовых модулей — из `modules.json`.
- Запись атомарная: `ot_database.json.tmp` → переименование в `ot_database.json`.
- Ежедневная резервная копия: `data/backups/ot_database_ГГГГ-ММ-ДД.json`, хранится до 30 последних копий.

### Экраны и возможности
- **Главная (дашборд)**: число модулей и записей, просроченные/ближайшие сроки, быстрый переход к модулям.
- **Сроки и обязательства**: расчёт по колонкам-датам и колонкам «Контроль сроков» (периодичность: дни/месяцы/годы, порог предупреждения), статусы «ПРОСРОЧЕНО / СКОРО / ОК».
- **Готовность к проверке**: оценка заполненности профиля организации и базовых модулей.
- **Организации**: список, создание, переключение активной, удаление (кроме единственной). Данные организаций изолированы.
- **Модули**: универсальная таблица с поиском, добавлением, редактированием и удалением записей; импорт XLSX (первый лист, сопоставление по заголовкам), экспорт XLSX и CSV (UTF-8 BOM, разделитель `;`).
- **Шаблоны и документы**: генерация сводки по организации в DOCX и PDF, счётчик шаблонов в каталоге, открытие папки данных.
- **Профиль организации**: редактирование реквизитов (названия, ИНН, КПП, ОГРН, ОКПО, ОКВЭД, адрес, контакты, руководитель, банк).

### Ограничения текущей версии (честно)
- Это перенос **основных экранов и операций** прежней нативной версии, а не полный пиксельный паритет WinForms.
- Генерация DOCX — простой документ (заголовок + строки), без подстановки тегов в готовые `.docx`-шаблоны Word.
- PDF формируется встроенным шрифтом Helvetica: кириллица транслитерируется/заменяется, без встроенного кириллического шрифта.
- Нет ИИ-студии (LLM), редактора шаблонов/тегов, реестра нормативных актов, журнала аудита, расширенного движка правил обязательств и импорта CSV.
- Windows 10/11 x64; другие ОС не проверялись.

## English

### What it is
A self-contained Windows desktop app for occupational safety records: organizations, module tables (staffing, employees, briefings, medical checks, PPE, etc.), deadline control, inspection readiness, DOCX/PDF generation, XLSX/CSV import and export. A single executable with a native GUI (`eframe/egui`) — no browser, Node.js or WebView2 required.

### Build & run
Requires stable Rust and a linker: MSVC Build Tools, or the GNU toolchain (`stable-x86_64-pc-windows-gnu` + MinGW-w64).

```bash
cd rust
cargo test            # unit tests (3 tests: dates, deadline calculation)
cargo build --release # -> target/release/ot-baza.exe
cargo run --release   # start the GUI
```

A prebuilt Windows x64 archive (`ot-baza-windows-x64.zip`) is attached to GitHub Releases under tag `v2.0.0`.

### Data storage
- Main file: `data/ot_database.json` next to `ot-baza.exe` (portable). If that folder is not writable, `%LOCALAPPDATA%\OT-Baza\data\ot_database.json` is used.
- JSON format is compatible with the web and previous native versions; unknown fields are preserved.
- First launch seeds the database from the embedded `initial_db.json` and module tabs from `modules.json`.
- Atomic save: `ot_database.json.tmp` → renamed to `ot_database.json`.
- Daily backup: `data/backups/ot_database_YYYY-MM-DD.json`, up to 30 latest copies are kept.

### Screens & features
- **Dashboard**: module/record counts, overdue/upcoming deadlines, quick navigation.
- **Deadlines & obligations**: derived from date and "deadline control" columns (periodicity days/months/years, warning threshold); statuses `overdue / soon / ok`.
- **Inspection readiness**: completeness check of the organization profile and base modules.
- **Organizations**: list, create, switch active, delete (except the last one); organization data is isolated.
- **Modules**: generic table with search, add/edit/delete rows; XLSX import (first sheet, header matching), XLSX and CSV export (UTF-8 BOM, `;` separator).
- **Templates & documents**: organization summary generation to DOCX and PDF, template catalog count, open data folder.
- **Organization profile**: edit company details (names, INN, KPP, OGRN, OKPO, OKVED, address, contacts, director, bank).

### Known limitations
- This is a port of the **core screens and operations** of the previous native version, not a pixel-perfect WinForms parity.
- DOCX output is a simple document (title + lines); tag substitution inside ready Word `.docx` templates is not implemented yet.
- PDF uses built-in Helvetica with basic Cyrillic transliteration; no embedded Cyrillic font.
- No LLM studio, template/tag editor, normative acts registry, audit log, advanced obligation rule engine, or CSV import yet.
- Windows 10/11 x64 only; other platforms are untested.
