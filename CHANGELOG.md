# История изменений / Changelog

Формат основан на [Keep a Changelog](https://keepachangelog.com/), версии — [SemVer](https://semver.org/).
Bilingual: русский раздел, затем English.

---

## [2.2.1] — 2026-12-27 — Исправления по живому прогону Windows / Fixes from the live Windows run

### Русский
**Исправлено**
- **Адаптивное окно:** размер по `monitor_size` (94 %×88 %, 980–1400 × 600–860) с центрированием; при масштабе 200 % видны верхняя панель с «Сохранить» и нижние панели. Старт 1200×700, минимум 960×600.
- **«Медосмотры и МО»:** кнопки действий в одну строку — строки таблицы нормальной высоты (было ~186 px).
- **«Напоминания»:** карточки вместо сжатой сетки; «Нормокомплект» прокручивается целиком (прогресс/журнал видны); таблица пакетной генерации ограничена 360 px — отчёт под ней виден.
- **Фантомные сроки:** общий `collect_deadlines` пропускает legacy-колонки модулей `employees`, `staffing`, `medical`, `ppe`, `sout`; «Дата последнего МО» больше не считается сроком из-за подстроки «след». Дашборд и напоминания используют единый движок (1 реальное просроченное направление вместо 8–9 фантомных).
- **СИЗ:** ошибка операции очищается при смене вида/СИЗ/сотрудника.

**Проверено вживую (изолированная папка, Windows, 200 %)**
- Импорт `Exel.xlsm` через GUI: 52 сотрудника, 25 должностей; профиль заполнен реальными реквизитами карточки предприятия; пакетная генерация 52 строк → 143 файла (135 инструктажей + 8 периодических МО), 0 предупреждений, 0 незаполненных тегов.
- СИЗ через GUI: приход 10, выдача 2, возврат 1 → остаток 9, у сотрудника 1; выдача 100 отклонена; Excel-выгрузка совпала (15 листов).
- Медосмотр через GUI: направление МО DOCX, отметка осмотра → следующий 27.12.2028, журнал 2 записи; 144 документа в реестре.
- Второе юрлицо создано (0 записей), переключение и удаление проверены.
- Локальный Ollama: 9B Qwen не загрузилась за 180 с (CPU), HY-MT 1.8B прошла конвейер (DOCX + реестр + `llmLogs`), но текст переводческой модели не подходит для нормативки; тестовый артефакт вынесен в `_live_test_20261227/` и удалён из рабочей БД.
- `cargo test` — **51 passed, 0 failed** (+1 регрессионный тест); `cargo build --release`.

### English
**Fixed**
- **Monitor-aware window** sized to 94 %×88 % of `monitor_size` (clamped 980–1400 × 600–860) and centred; at 200 % the top bar with Save and bottom panels are visible. Defaults 1200×700, minimum 960×600.
- **Medical exams:** one-line action buttons → normal table row height; **Reminders** are cards; normative kit scrolls as a whole; batch-generation table is height-capped so the report stays visible.
- **Phantom deadlines:** generic deadline collection skips legacy columns of `employees`, `staffing`, `medical`, `ppe`, `sout`; “Дата последнего МО” is no longer matched by “след”. Dashboard and Reminders share one engine (1 real overdue referral instead of 8–9 phantoms).
- **PPE:** operation error clears when changing kind/item/employee.

**Live-verified (isolated folder, Windows, 200 %)**
- GUI `Exel.xlsm` import: 52 employees, 25 positions; profile filled from the company card; 52 rows → 143 files (135 briefings + 8 periodic MO), 0 warnings, 0 unresolved tags.
- GUI PPE: receipt 10, issue 2, return 1 → stock 9, employee holds 1; issue 100 rejected; 15-sheet Excel matches.
- GUI medical exam: MO referral DOCX, completion → next date 2028-12-27, journal 2 records; 144 registered documents.
- Second legal entity created (0 records), switched and deleted.
- Local Ollama: 9B Qwen did not load within 180 s on CPU; HY-MT 1.8B passed the pipeline (DOCX + registry + `llmLogs`) but is a translation model and unsuitable for normative text; test artifact archived in `_live_test_20261227/` and removed from the working DB.
- `cargo test` — **51 passed, 0 failed** (+1 regression test); `cargo build --release`.

---

## [2.2.0] — 2026-12-26 — Автоматизация СИЗ, медосмотров, СОУТ, шаблонов и нормокомплекта / PPE, medical, SOUT, templates and normative kit

### Русский
**Добавлено**
- **Импорт `Exel.xlsm`:** лист `СПИСОК` → сотрудники (все колонки книги), лист `ДАННЫЕ` → должности (статус, группа ЭБ, программы инструктажа/стажировки, вредность, периодичность МО, психиатрия, карты СОУТ/рисков). Исходная книга только читается; первый импорт заменяет демо-список, повторный — обновляет по ключу без дублей.
- **Пакетная генерация DOCX 1:1 с макросом `GenerateInstructionDocs`:** Вводный; СЛ при программе стажировки; лист ознакомления по статусу (ИТР/Рабочие/Офис); МО при вредности; ПСО при требовании; для Вид МО «периодический»/«внеочередной» — только МО в отдельные папки. Папки `documents/инструктажи`, `documents/периодический МО`, `documents/внеочередной МО`; имена файлов `№_Шаблон_ФИО_Должность_Год.docx`; очистка флага ГЕНЕРАЦИЯ и дата инструктажа после успеха; предупреждения.
- **8 встроенных обезличенных DOCX-бланков** (Вводный, СЛ, Лист_ИТР, Лист_Рабочие, Лист_Офис, МО, ПСО, ТЕХНИКИ_СИЗ) и полный контекст тегов: `{{прием}}`, `{{ДР}}`, `{{СТАЖ}}`, `{{дата_стажировки}}` (следующий рабочий день пн–пт), `{{ВИДМО}}`, `{{ФАКТОРЫ}}`, `{{СОУТ}}`, `{{РИСК}}`, программы, руководитель, СНИЛС, телефон, пол, проверка знаний, реквизиты профиля и медорганизации. ПДн/реквизиты заказчика в репозиторий не включены.
- **СИЗ: приём, учёт, выдача:** номенклатура и типовой набор, приход/выдача/возврат/списание, контроль отрицательных остатков и задолженности, остатки ниже минимума, сроки следующей выдачи, журнал движений, экран «СИЗ у сотрудников».
- **Медосмотры и МО / ПСО:** контроль по сотрудникам, разбор периодичности («1 раз в год/2 года/6 месяцев»), статусы, направление DOCX, отметка осмотра, следующая дата, журнал `medRecords`.
- **СОУТ и гарантии:** класс, факторы, карты СОУТ/рисков, даты оценки и следующей СОУТ (60 мес.), статусы, гарантии и компенсации; редактирование через карточку должности.
- **Напоминания о сроках:** СИЗ, МО/ПСО, СОУТ, обязательства, сроки таблиц; просроченные и ≤ 30 дней; фильтры и переходы; окно при запуске.
- **Excel-экспорт всей базы:** многолистовой XLSX (вкладки модулей + «СИЗ остатки», «СИЗ движения», «СИЗ у сотрудников», «Медосмотры — контроль», «СОУТ и гарантии», «Напоминания», «Обязательства», «Документы»), автофильтр, закрепление шапки, ширины колонок.
- **LLM «Нормокомплект»:** 33 вида нормативных документов, включая ИОТ и программы инструктажей/стажировки по должностям; фоновая очередь с прогрессом, остановкой после текущего и fail-fast после двух ошибок подряд; сохранение в `documents/Нормокомплект/<год>/<категория>/`, реестр и `llmLogs`; принудительное обезличивание реквизитов организации для облачных API с локальным восстановлением маркеров; ПДн работников не отправляются.
- **CLI:** `--cli --data-dir <папка> [--import <Exel.xlsm> [--replace]] [--generate-marked] [--generate-all] [--export-all <файл.xlsx>] [--summary]`.

**Изменено**
- Версия пакета `ot-baza` — 2.2.0; включена feature `dates` у `calamine` (без новых внешних крейтов); формат базы расширен аддитивно.
- `cargo test` — **50 passed, 0 failed** (+14 тестов); `cargo build --release` — успешно.
- Документация RU+EN: `rust/README.md`, `CHANGELOG.md`, `docs/RELEASES/v2.2.0.md`, `README.md`, проектные документы.

**Ограничения**
- Периодичность МО и Вид МО — расчётные эвристики; ПСО 60 мес.; юридическая/медицинская экспертиза не заменяются.
- Напоминания встроенные, без системных push; `{{дата_стажировки}}` — только пн–пт.
- Встроенные DOCX-бланки обезличены: перед генерацией заполните новые поля профиля (город, руководитель, специалист по ОТ, медорганизация, условия оплаты).
- Реальные LLM-вызовы требуют сервер/сеть/ключ; автотесты — mock-HTTP.

### English
**Added**
- **`Exel.xlsm` import:** `СПИСОК` → employees (all workbook columns), `ДАННЫЕ` → positions (status, electrical group, induction/internship programmes, hazards, exam periodicity, psychiatry, SOUT/risk cards). Read-only source; first import replaces demo rows, repeated imports update by key without duplicates.
- **Batch DOCX generation 1:1 with `GenerateInstructionDocs`:** Вводный; СЛ when internship programme exists; acknowledgement sheet by status; МО for hazards; ПСО when required; for periodic/unscheduled exam type only МО in dedicated folders; flag cleared and briefing date updated; warnings.
- **8 built-in anonymised DOCX forms** and full tag context (`{{прием}}`, `{{ДР}}`, `{{СТАЖ}}`, `{{дата_стажировки}}`, `{{ВИДМО}}`, `{{ФАКТОРЫ}}`, `{{СОУТ}}`, `{{РИСК}}`, programmes, manager, SNILS, phone, gender, knowledge check, company/medical fields). No customer PII in the repository.
- **PPE intake/accounting/issue**, **medical exam and PSO control**, **SOUT and guarantees**, **in-app deadline reminders with startup window**, **all-tables multi-sheet Excel export**, **LLM normative kit (33 document types, per-position expansion, background queue, anonymisation and rehydration, history)**, **CLI**.
**Changed**
- Package version 2.2.0; `calamine` `dates` feature enabled (no new crates); additive database format. `cargo test` — **50 passed, 0 failed**; `cargo build --release` — OK.
**Limitations**
- MO periodicity/exam type are heuristics; PSO 60 months; no legal/medical advice. Reminders are in-app only; internship day skips weekends only. Built-in DOCX forms need profile fields filled. Live LLM needs server/network/key; tests use mock HTTP.

---

## [2.1.0] — 2026-12-24 — Паритет функциональности: документы, обязательства, нормативы, аудит, LLM / Feature parity: documents, obligations, registry, audit, LLM

### Русский
**Добавлено**
- **DOCX-шаблоны с тегами:** подстановка в готовые `.docx`-бланки Word (XML документа, колонтитулы, сноски; учёт разрыва тегов между `<w:r>`-прогонами; неизвестные теги без изменений), импорт `.docx`-шаблонов с извлечением тегов и предпросмотром, текстовые шаблоны с синонимами/системными/пользовательскими тегами, шаблоны имён файлов, генерация в `documents/<Категория>/` и реестр `generatedDocs`.
- **Редактор шаблонов и тегов:** CRUD текстовых и импортированных шаблонов, CRUD пользовательских тегов (`entity.tags`), палитра тегов.
- **Кириллический PDF:** собственный рендер через `printpdf` с встроенным шрифтом DejaVu Sans (`assets/DejaVuSans.ttf`), без транслитерации.
- **Движок обязательств:** события работников (приём/перевод/увольнение/несчастный случай), правила из `modules.json`, учёт должности и класса СОУТ, сроки и периодичность, идемпотентные id, закрытие/пропуск/возврат, автоматическое следующее периодическое требование, экран «Обязательства» и генерация документа по требованию.
- **Нормативная база:** экран требований (18 правил: событие, модуль, срок, основание, поиск) и документов (5 встроенных сниппетов + вложения таблиц: импорт в `data/normatives/`, просмотр, открытие, удаление).
- **Журнал изменений (аудит):** создание/изменение/удаление строк с «было → стало», импорт, шаблоны/теги, обязательства, документы, профиль; до 1000 записей, поиск, фильтр, очистка.
- **Импорт CSV:** разделители `;`, `,`, tab; кавычки и многострочные поля; UTF-8 (BOM) и Windows-1251; сопоставление по заголовкам или позиции; отчёт в статусе и аудит.
- **LLM-студия:** Ollama, LM Studio, vLLM/LocalAI, локальные и внешние OpenAI-совместимые API, OpenAI, DeepSeek, OpenRouter, Groq, Anthropic, Gemini; проверка подключения/список моделей, выбор модели, промпт из записи и нормативов, фоновая генерация, маскирование ПДн для облачных API с восстановлением маркеров, сохранение в DOCX, журнал `llmLogs`.
- **Дашборд:** счётчики обязательств в работе и просроченных.

**Изменено**
- Зависимости Rust: добавлены `regex`, `encoding_rs`, `ureq` (json+tls), `base64`; версия пакета `ot-baza` — 2.1.0.
- Проверки: `cargo test` — **36 passed** (включая headless UI-smoke всех экранов и подвкладок); `cargo build --release` — успешно.
- Документация RU+EN: `rust/README.md`, `CHANGELOG.md`, `docs/RELEASES/v2.1.0.md`, проектные документы.

**Исправлено по независимому ревью**
- DOCX: вложенные абзацы (текстовые поля/надписи) больше не обрывают обработку остатка абзаца.
- LLM: раздельные маркеры адреса организации и работника; категории маскирования ИНН/паспорта/даты рождения согласованы с восстановлением; не-loopback endpoint приравнивается к облачному API (маскирование + ключ); результат фоновой генерации не пишется в журнал другой организации после переключения.
- CSV: при наличии заголовков несопоставленные колонки остаются пустыми (без подстановки по позиции).
- Обязательства: повторная регистрация того же события (работник + тип + дата) идемпотентна; eventId — UUID.
- Имена файлов: зарезервированные имена устройств Windows обезвреживаются (`nul.txt` → `nul_.txt`).
- Добавлено 6 регрессионных тестов; итого **36 passed**.

**Ограничения**
- Встроенные данные — из `modules.json` (7 модулей, 7 шаблонов, 18 правил) и 5 текстовых сниппетов нормативных документов; оригинальные файлы нормативов и дополнительные шаблоны пользователь добавляет сам.
- Генерация DOCX из простого текста — абзацы без сложной вёрстки; PDF — простой линейный макет. LLM-вызовы требуют доступного сервера/сети/ключа (автотесты — на mock-HTTP).

### English
**Added**
- **DOCX templates with tags:** substitution in ready Word `.docx` forms (document XML, headers/footers, footnotes; handles tags split across `<w:r>` runs; unknown tags untouched), `.docx` template import with tag detection and preview, text templates with aliases/system/custom tags, file naming patterns, generation into `documents/<Category>/` and the `generatedDocs` registry.
- **Templates & tags editor:** CRUD for text and imported templates, custom tags CRUD (`entity.tags`), tag palette.
- **Cyrillic PDF:** new renderer via `printpdf` with embedded DejaVu Sans (`assets/DejaVuSans.ttf`), no transliteration.
- **Obligations engine:** employee events (hire/transfer/dismissal/accident), rules from `modules.json`, position and SOUT class resolution, due dates and periodicity, idempotent ids, complete/skip/reopen, automatic next periodic task, Obligations screen and document generation by requirement.
- **Normative registry:** requirements screen (18 rules: event, module, term, legal basis, search) and documents screen (5 built-in snippets + per-tab attachments: import into `data/normatives/`, view, open, delete).
- **Audit log:** row create/update/delete with old → new field values, imports, templates/tags, obligations, documents, profile changes; up to 1000 entries, search, filter, clear.
- **CSV import:** `;`, `,`, tab delimiters; quotes and multi-line fields; UTF-8 (BOM) and Windows-1251; header or positional mapping; summary in the status bar and audit entry.
- **LLM studio:** Ollama, LM Studio, vLLM/LocalAI, local and external OpenAI-compatible APIs, OpenAI, DeepSeek, OpenRouter, Groq, Anthropic, Gemini; connection test/model list, model selection, prompt from the row and normative docs, background generation, PII masking for cloud APIs with marker rehydration, save to DOCX, `llmLogs` history.
- **Dashboard:** pending and overdue obligation counters.

**Changed**
- Rust dependencies: added `regex`, `encoding_rs`, `ureq` (json+tls), `base64`; `ot-baza` package version is 2.1.0.
- Verification: `cargo test` — **36 passed** (including a headless UI smoke over all screens and sub-tabs); `cargo build --release` — OK.
- RU+EN documentation: `rust/README.md`, `CHANGELOG.md`, `docs/RELEASES/v2.1.0.md`, project docs.

**Fixed after independent review**
- DOCX: nested paragraphs (text boxes/shapes) no longer truncate processing of the rest of the paragraph.
- LLM: distinct markers for organization vs employee address; INN/passport/birth-date masking categories now align with rehydration; non-loopback endpoints are treated as cloud APIs (masking + key); background generation results are not logged into a different organization after switching.
- CSV: with headers present, unmatched columns stay empty (no positional mis-assignment).
- Obligations: repeated registration of the same event (employee + type + date) is idempotent; eventId is a UUID.
- File names: Windows reserved device names are neutralised (`nul.txt` → `nul_.txt`).
- 6 regression tests added; **36 passed** in total.

**Limitations**
- Built-in data comes from `modules.json` (7 modules, 7 templates, 18 rules) and 5 text snippets of normative documents; original normative files and extra templates are user-provided.
- DOCX from plain text produces paragraphs without complex layout; PDF is a simple linear layout. Live LLM calls require a reachable server/network/key (automated tests use mock HTTP).

---

## [2.0.0] — 2026-12-24 — Нативная Rust-версия / Native Rust rewrite

### Русский
**Добавлено**
- Новый нативный Rust-проект `rust/` (GUI `eframe/egui`, версия пакета 2.0.0): одно приложение `ot-baza.exe` без браузера, Node.js и WebView2.
- Хранилище `data/ot_database.json` (совместимый формат), атомарная запись через `.tmp` + переименование, ежедневные бэкапы в `data/backups/` (до 30 копий), переносимый путь рядом с EXE с запасным `%LOCALAPPDATA%\OT-Baza`.
- Экраны: Дашборд, Сроки и обязательства, Готовность к проверке, Организации (создание/переключение/удаление), универсальные таблицы модулей (поиск, добавление, редактирование, удаление), Шаблоны/документы (сводка DOCX и PDF, открытие папки данных), Профиль организации.
- Импорт XLSX (первый лист, по заголовкам), экспорт XLSX и CSV (UTF-8 BOM, `;`).
- Юнит-тесты `cargo test`: 3 теста (форматы дат, прибавление месяцев, расчёт следующего срока).
- Двуязычная документация: `rust/README.md`, `CHANGELOG.md`, `docs/RELEASES/v2.0.0.md`.

**Изменено**
- Нативная Windows-версия развивается как Rust-приложение; прежние C#/WinForms-исходники (`native/`), лаунчеры и веб-часть (`src/`) сохранены в репозитории без изменений.

**Ограничения**
- Паритет основных экранов/операций, не полный пиксельный/функциональный паритет WinForms: DOCX — простой документ без вставки тегов в готовые `.docx`-шаблоны; PDF — Helvetica с транслитерацией кириллицы; нет LLM-студии, редактора шаблонов, реестра нормативов, журнала аудита и импорта CSV.
- Предыдущая версия сохранена: тег `v1.4.0`, ветка `backup/pre-rust`, релиз `v1.4.0` (только исходники).

### English
**Added**
- New native Rust project `rust/` (GUI `eframe/egui`, package version 2.0.0): a single `ot-baza.exe` with no browser, Node.js or WebView2 dependency.
- `data/ot_database.json` storage (compatible format), atomic save via `.tmp` + rename, daily backups in `data/backups/` (up to 30 copies), portable path next to the EXE with `%LOCALAPPDATA%\OT-Baza` fallback.
- Screens: Dashboard, Deadlines & obligations, Inspection readiness, Organizations (create/switch/delete), generic module tables (search, add, edit, delete), Templates/documents (DOCX and PDF summary, open data folder), Organization profile.
- XLSX import (first sheet, by headers), XLSX and CSV export (UTF-8 BOM, `;`).
- Unit tests `cargo test`: 3 tests (date formats, month addition, next-deadline calculation).
- Bilingual docs: `rust/README.md`, `CHANGELOG.md`, `docs/RELEASES/v2.0.0.md`.

**Changed**
- The native Windows version now ships as a Rust application; previous C#/WinForms sources (`native/`), launchers and the web app (`src/`) remain in the repository unchanged.

**Limitations**
- Core screens/operations parity only, not full WinForms parity: DOCX is a simple document without tag substitution in ready `.docx` templates; PDF uses Helvetica with Cyrillic transliteration; no LLM studio, template editor, normative acts registry, audit log or CSV import yet.
- Previous version preserved as tag `v1.4.0`, branch `backup/pre-rust`, and source-only release `v1.4.0`.

---

## [1.4.0] — 2026-12-24 — Предыдущая версия / Previous baseline

### Русский
- Зафиксирована веб-версия React/TypeScript/Vite (пакет `ot-baza@1.4.0`) и прежний нативный рантайм (C# WinForms `native/`, `launcher.c`, `launcher_desktop.cs`, `launcher_web.cs`).
- Сохранена тегом `v1.4.0` и веткой `backup/pre-rust` перед Rust-переписыванием. Бинарные артефакты в git не хранятся; рабочие архивы с персональными данными не публикуются.

### English
- Baseline of the React/TypeScript/Vite web app (`ot-baza@1.4.0`) and the previous native runtime (C# WinForms `native/`, `launcher.c`, `launcher_desktop.cs`, `launcher_web.cs`).
- Preserved as tag `v1.4.0` and branch `backup/pre-rust` before the Rust rewrite. Binary artifacts are not stored in git; working archives containing personal data are not published.
