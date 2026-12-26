# ОТ-База — нативная Rust-версия / Native Rust version

> Версия `v2.1.0`. Нативное десктоп-приложение с GUI на `eframe/egui`. Функционально заменяет прежний нативный рантайм (C# WinForms в `native/` и лаунчеры). Веб-версия (`src/`, React/TypeScript) остаётся в репозитории без изменений.

## Русский

### Что это
Автономное Windows-приложение для ведения базы по охране труда: организации, таблицы модулей (штатное расписание, сотрудники, инструктажи, медосмотры, СИЗ и др.), контроль сроков, обязательства по событиям работников, готовность к проверке, шаблоны и теги, генерация DOCX/PDF, реестр нормативов, журнал изменений, импорт/экспорт XLSX и CSV, локальная ИИ-студия (Ollama / OpenAI-совместимые API и др.). Один исполняемый файл `ot-baza.exe` — без браузера, Node.js и WebView2.

### Сборка и запуск
Требуется stable Rust и компоновщик:
- **GNU-вариант (используется при подготовке релиза):** `rustup toolchain install stable-x86_64-pc-windows-gnu` + MinGW-w64 (`gcc`, `windres` в `PATH`), затем `rustup default stable-x86_64-pc-windows-gnu`.
- **MSVC-вариант (альтернатива):** `stable-x86_64-pc-windows-msvc` + Visual Studio Build Tools с компонентом C++ и Windows SDK.

```bash
cd rust
cargo test            # 36 тестов (даты, DOCX, PDF, CSV, обязательства, аудит, LLM, UI-smoke)
cargo build --release # -> target/release/ot-baza.exe
cargo run --release   # запуск GUI
```

Готовый релизный архив для Windows x64: `ot-baza-windows-x64.zip` в GitHub Releases (тег `v2.1.0`).

### Хранение данных
- Основной файл: `data/ot_database.json` рядом с `ot-baza.exe` (портативно). Если папка рядом с EXE недоступна для записи — `%LOCALAPPDATA%\OT-Baza\data\ot_database.json`.
- Формат JSON совместим с веб-версией и прежней нативной версией; неизвестные поля сохраняются.
- Документы: `documents/<Категория>/` (DOCX), шаблоны: `templates/`, нормативы: `normatives/`, ежедневные резервные копии: `data/backups/ot_database_ГГГГ-ММ-ДД.json` (до 30 копий).
- При первом запуске создаётся база из встроенного `initial_db.json`, а вкладки базовых модулей — из `modules.json`.
- Запись атомарная: `ot_database.json.tmp` → переименование в `ot_database.json`.

### Экраны и возможности
- **Главная (дашборд):** счётчики модулей и записей, сроки, обязательства в работе и просроченные, ближайшие сроки, быстрый переход.
- **Контроль сроков:** расчёт по колонкам-датам и колонкам «Контроль сроков» (дни/месяцы/годы, порог предупреждения), статусы «ПРОСРОЧЕНО / СКОРО / ОК».
- **Обязательства:** регистрация событий работника (приём, перевод, увольнение, несчастный случай) → требования по правилам каталога (`modules.json`): сроки, периодичность, класс СОУТ по должности из штатного расписания, нормативное основание, ограничения по должности (`positionMatches`). Идемпотентность по (работник + тип события + дата): повторная регистрация не дублирует события и требования; закрытие (для периодических — автоматическое следующее требование), пропуск, возврат в работу, генерация документа по `templateId`.
- **Готовность к проверке:** оценка заполненности профиля и базовых модулей.
- **Нормативная база:** экран «Требования и основания» (18 правил: событие, модуль, срок/периодичность, основание) с поиском; экран «Документы» — 5 встроенных нормативных документов (текст-сниппет) + вложенные документы таблиц (импорт файла в `data/normatives/`, просмотр, открытие, удаление).
- **Организации:** список, создание, переключение активной, удаление (кроме единственной). Данные организаций изолированы.
- **Модули:** универсальная таблица с поиском, добавлением, редактированием, удалением строк; импорт XLSX (первый лист, по заголовкам), импорт CSV (`;`, `,`, tab; кавычки; UTF-8/Windows-1251; по заголовкам или позиции), экспорт XLSX и CSV (UTF-8 BOM, `;`).
- **Шаблоны и документы:**
  - текстовые шаблоны с тегами `{…}` (синонимы профиля/сотрудника, системные `{Сегодня}`, `{Дата_события}`, `{Номер}`, пользовательские теги из `entity.tags`, теги колонок);
  - импорт и рендер готовых `.docx`-бланков Word: подстановка выполняется в XML (`word/document.xml`, колонтитулы, сноски) по тексту абзаца, поэтому теги, разорванные Word на несколько `<w:r>`-прогонов, находятся и заменяются; неизвестные теги остаются как есть; форматирование прогонов сохраняется;
  - редактор шаблонов (название, категория, таблица, шаблон имени файла, текст/предпросмотр, палитра тегов, вставка тегов в текст), CRUD пользовательских тегов;
  - генерация DOCX по выбранной записи в `documents/<Категория>/` с дедупликацией имён и записью в реестр `generatedDocs`; реестр документов с поиском, открытием и снятием с учёта.
- **PDF:** встроенный шрифт DejaVu Sans (кириллица отображается и копируется, без транслитерации); сводка по организации и документы.
- **Журнал изменений:** аудит действий по активной организации (создание/изменение/удаление строк с полями «было → стало», импорт, шаблоны/теги, обязательства, генерация документов), хранение последних 1000 записей, поиск, фильтр, очистка.
- **LLM-студия:** провайдеры Ollama, LM Studio, vLLM/LocalAI, произвольный локальный/внешний OpenAI-совместимый API, OpenAI, DeepSeek, OpenRouter, Groq, Anthropic, Gemini; настройки endpoint/модели/ключа/температуры/тайм-аута, проверка подключения и список моделей, сборка промпта из записи, прикреплённых нормативов и указаний, генерация в фоне, маскирование ПДн для облачных API и восстановление маркеров после ответа, сохранение результата в DOCX, история `llmLogs` с полным ответом и промптом. Любой не-loopback endpoint (даже у «локального» пресета) приравнивается к облачному API: маскирование по умолчанию и требование ключа.
- **Профиль организации:** редактирование реквизитов.

### Ограничения и примечания
- Функциональный паритет с веб-версией по перечисленным возможностям; интерфейс нативный `egui`, не пиксельная копия веб-версии/WinForms.
- Встроенные данные: 7 модулей, 7 текстовых шаблонов и 18 правил обязательств из `modules.json`; 5 встроенных нормативных документов — текстовые фрагменты (исходные файлы .docx/.pdf не встроены); остальные шаблоны и документы пользователь добавляет сам.
- Генерация DOCX из простого текста создаёт абзацы (без сложной вёрстки Word); `.docx`-бланки сохраняют исходное оформление. PDF — простой линейный макет (заголовок, абзацы, перенос, многостраничность).
- Реальные запросы к LLM требуют доступного сервера/сети/API-ключа; при недоступности показывается ошибка, приложение не падает. Автотесты используют локальный mock-HTTP. API-ключ хранится в `data/ot_database.json` — не передавайте файл базы третьим лицам.
- Windows 10/11 x64; другие ОС не проверялись.

## English

### What it is
A self-contained Windows desktop app for occupational safety records: organizations, module tables (staffing, employees, briefings, medical checks, PPE, etc.), deadline control, employee obligations, inspection readiness, templates and tags, DOCX/PDF generation, normative registry, audit log, XLSX/CSV import/export, and a local LLM studio (Ollama / OpenAI-compatible APIs and more). A single `ot-baza.exe` with a native GUI (`eframe/egui`) — no browser, Node.js or WebView2 required.

### Build & run
Requires stable Rust and a linker:
- **GNU (used to prepare the release):** `rustup toolchain install stable-x86_64-pc-windows-gnu` + MinGW-w64 (`gcc`, `windres` in `PATH`), then `rustup default stable-x86_64-pc-windows-gnu`.
- **MSVC (alternative):** `stable-x86_64-pc-windows-msvc` + Visual Studio Build Tools with the C++ workload and Windows SDK.

```bash
cd rust
cargo test            # 36 tests (dates, DOCX, PDF, CSV, obligations, audit, LLM, UI smoke)
cargo build --release # -> target/release/ot-baza.exe
cargo run --release   # start the GUI
```

A prebuilt Windows x64 archive (`ot-baza-windows-x64.zip`) is attached to GitHub Releases under tag `v2.1.0`.

### Data storage
- Main file: `data/ot_database.json` next to `ot-baza.exe` (portable). Fallback: `%LOCALAPPDATA%\OT-Baza\data\ot_database.json`.
- JSON format is compatible with the web and previous native versions; unknown fields are preserved.
- Documents: `documents/<Category>/` (DOCX); templates: `templates/`; normative files: `normatives/`; daily backups: `data/backups/ot_database_YYYY-MM-DD.json` (up to 30 copies).
- First launch seeds the database from the embedded `initial_db.json` and module tabs from `modules.json`.
- Atomic save: `ot_database.json.tmp` → renamed to `ot_database.json`.

### Screens & features
- **Dashboard:** module/record counts, overdue/upcoming deadlines, pending/overdue obligations, quick navigation.
- **Deadlines:** derived from date and "deadline control" columns (periodicity days/months/years, warning threshold); statuses overdue/soon/ok.
- **Obligations:** employee lifecycle events (hire, transfer, dismissal, accident) generate requirements from catalog rules (`modules.json`): due dates, periodicity, SOUT class resolved from the staffing table, legal basis, position filters (`positionMatches`). Idempotent by (employee + event type + date): a repeated registration does not duplicate events or requirements; complete (periodic rules create the next task automatically), skip, reopen; generate a document by `templateId`.
- **Inspection readiness:** completeness check of the organization profile and base modules.
- **Normative registry:** "Requirements & grounds" screen (18 rules with event, module, term/periodicity, legal basis, search) and "Documents" screen — 5 built-in normative documents (text snippets) plus per-tab attachments (import file into `data/normatives/`, view, open, delete).
- **Organizations:** list, create, switch active, delete (except the last one); organization data is isolated.
- **Modules:** generic table with search, add/edit/delete rows; XLSX import (first sheet, header matching); CSV import (`;`, `,`, tab; quotes; UTF-8/Windows-1251; by headers or position); XLSX and CSV export (UTF-8 BOM, `;`).
- **Templates & documents:**
  - text templates with `{…}` tags (profile/employee aliases, system `{Сегодня}`, `{Дата_события}`, `{Номер}`, custom `entity.tags`, column tags);
  - import and render of ready Word `.docx` forms: substitution is done in the XML (`word/document.xml`, headers/footers, footnotes) over paragraph text, so tags split by Word across several `<w:r>` runs are found and replaced; unknown tags stay untouched; run formatting is preserved;
  - template editor (name, category, table, file naming pattern, content/preview, tag palette and insertion), custom tags CRUD;
  - DOCX generation for a selected row into `documents/<Category>/` with duplicate-safe names and a `generatedDocs` registry entry; document registry with search, open and unregister.
- **PDF:** embedded DejaVu Sans font (Cyrillic is displayed and copyable, no transliteration); organization summary and documents.
- **Audit log:** actions on the active organization (row create/update/delete with field old → new values, imports, templates/tags, obligations, document generation), last 1000 entries kept, search, filter, clear.
- **LLM studio:** providers Ollama, LM Studio, vLLM/LocalAI, custom local/external OpenAI-compatible API, OpenAI, DeepSeek, OpenRouter, Groq, Anthropic, Gemini; endpoint/model/key/temperature/timeout settings; connection test and model list; prompt built from the row, attached normative docs and instructions; background generation; PII masking for cloud APIs and local rehydration of markers; save result to DOCX; history `llmLogs` with full output and prompt. Any non-loopback endpoint (even with a "local" preset) is treated as a cloud API: masking on by default and an API key is required.
- **Organization profile:** edit company details.

### Limitations & notes
- Functional parity with the web app for the listed areas; native `egui` UI, not a pixel-perfect copy of the web/WinForms UI.
- Built-in data: 7 modules, 7 text templates and 18 obligation rules from `modules.json`; 5 built-in normative documents are text snippets (original .docx/.pdf files are not embedded); other templates and documents are user-provided.
- DOCX from plain text produces paragraphs (no complex Word layout); `.docx` forms keep their original formatting. PDF is a simple linear layout (title, paragraphs, wrapping, multi-page).
- Live LLM calls need a reachable server/network/API key; failures are shown as errors without crashing the app. Automated tests use a local mock HTTP server. The API key is stored in `data/ot_database.json` — do not share the database file.
- Windows 10/11 x64; other platforms are untested.
