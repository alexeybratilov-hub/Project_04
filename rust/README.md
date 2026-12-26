# ОТ-База — нативная Rust-версия / Native Rust version

> Версия `v2.2.0` (2026-12-26). Нативное десктоп-приложение для Windows с GUI на `eframe/egui`: один `ot-baza.exe`, без браузера, Node.js и WebView2. Веб-версия (`src/`, React/TypeScript) остаётся в репозитории без изменений.

## Русский

### Что нового в v2.2.0
- **СИЗ: приём, учёт, выдача.** Номенклатура (категория, модель, единица, норма, срок носки, минимальный остаток, основание) и складской журнал: приход, выдача сотруднику, возврат, списание. Остаток считается как «приход + возврат − выдача»; списание уменьшает задолженность сотрудника (износ/утрата) и остаток склада не меняет. Выдача без остатка, возврат/списание сверх выданного запрещены с понятной ошибкой. Экран «СИЗ: приём, учёт, выдача»: остатки и номенклатура (плюс типовой набор СИЗ для техника), движения с фильтром/поиском, «СИЗ у сотрудников» (на руках, последняя и следующая выдача, статус срока). Напоминания о плановой выдаче.
- **Медосмотры и МО, ПСО.** Экран «Медосмотры и МО» по сотрудникам: требуется ли МО (по факторам/периодичности должности), периодичность из текста («1 раз в год» → 12 мес., «1 раз в 2 года» → 24 мес. и т.п.), вид МО, даты направления и проведения, следующий срок, статусы «Требуется направление / Направление выдано / Направление не закрыто (>30 дн.) / Просрочено / Скоро / В норме / Не требуется»; отдельно ПСО (психиатрическое освидетельствование по 342н, срок 60 мес.). Действия: сформировать направление МО/ПСО (встроенный DOCX-бланк), отметить прохождение осмотра (результат, следующий срок). Журнал направлений и осмотров (`medRecords`).
- **СОУТ и гарантии.** Экран «СОУТ и гарантии»: класс условий труда, вредность/факторы, карта СОУТ, карта рисков, дата оценки, следующая СОУТ (60 мес.), статус и гарантии/компенсации (при классе 3.x — сокращённое время, дополнительный отпуск, доплата, молоко/ЛПП по ст. 92, 117, 147 ТК РФ). Данные редактируются в карточке должности штатного расписания; переход в редактирование — из строки экрана.
- **Импорт Exel.xlsm.** «📥 Импорт Exel.xlsm» читает лист `СПИСОК` (№, ФИО, подразделение, должность, дата приёма, дата рождения, руководитель, ГЕНЕРАЦИЯ, дата инструктажа, проверка знаний, СНИЛС, телефон, Вид МО, ПСО, пол, даты направления/проведения МО, стаж, группа по ЭБ) и лист `ДАННЫЕ` (статус ИТР/Офис/Рабочий, должность, группа ЭБ, программа инструктажа, программа стажировки, вредность/факторы, периодичность МО, психиатрия, карта СОУТ, карта рисков) в активную организацию. Исходная книга не изменяется. Первый импорт в организацию с демонстрационными строками заменяет списки; повторный — обновляет по ключу ФИО+дата рождения+дата приёма+должность, не дублируя строки.
- **Пакетная генерация DOCX (1:1 с макросом).** Экран «Пакетная генерация документов» и команда `--generate-marked`: для строк с `ГЕНЕРАЦИЯ = да` (или по кнопке для строки/для всех) собирается пакет: `Вводный`; при заполненной программе стажировки — `СЛ`; лист ознакомления по статусу должности (`Лист_ИТР`, `Лист_Рабочие` или `Лист_Офис`); при вредности/факторах — `МО`; при ПСО — `ПСО`. Если Вид МО = «периодический» или «внеочередной» — формируется только `МО` в папку `documents/периодический МО` или `documents/внеочередной МО`; иначе — `documents/инструктажи`. Имена файлов: `№_Шаблон_ФИО_Должность_Год.docx` с санитизацией как в макросе. После успешной генерации флаг ГЕНЕРАЦИЯ очищается, дата инструктажа = дата генерации. Предупреждения показываются отдельно.
- **8 встроенных обезличенных DOCX-бланков:** Вводный, СЛ (распоряжения о стажировке/допуске + стажировочный лист), Лист_ИТР, Лист_Рабочие, Лист_Офис, МО, ПСО, ТЕХНИКИ_СИЗ. Структура и теги сохранены, реальные ФИО/названия организации/медорганизации заменены тегами. Поддержаны теги `{{ФИО}}`, `{{ДР}}`, `{{должность}}`, `{{подразделение}}`, `{{прием}}`, `{{№}}`, `{{руководитель}}`, `{{программа инструктажа}}`, `{{программа стажировки}}`, `{{ВИДМО}}`, `{{ФАКТОРЫ}}`, `{{СНИЛС}}`, `{{СТАЖ}}` (полных лет), `{{ПСО}}`, `{{ТЕЛ}}`, `{{ПОЛ}}`, `{{проверка знаний}}`, `{{СОУТ}}`, `{{РИСК}}`, `{{дата}}`, `{{дата_стажировки}}` (следующий рабочий день пн–пт после приёма, без производственного календаря), `{{год}}`, `{{Город}}`, `{{Должность_руководителя}}`, `{{ФИО_руководителя_кратко}}`, `{{Должность_специалиста_ОТ}}`, `{{ФИО_специалиста_ОТ}}`, `{{ФИО_специалиста_ОТ_кратко}}`, `{{Медорганизация}}`, `{{Адрес_медорганизации}}`, `{{Условия_оплаты_медосмотра}}` и др. Значение «нет»/пусто для факторов, программ и психиатрии трактуется как отсутствие требования. Для Вид МО «нет»/пусто в направлении выводится осмысленный вид: «предварительный» при приёме ≤ 30 дней назад, иначе «периодический».
- **Напоминания о сроках.** Раздел «🔔 Напоминания»: просроченные и ближайшие (≤ 30 дней) сроки СИЗ, МО/ПСО, СОУТ, обязательства по событиям работников и сроки из таблиц; фильтры по статусу/виду и переход в нужный раздел. При запуске приложения однократно показывается окно с просроченными/ближайшими напоминаниями (если они есть). Это встроенные напоминания, без системных push-уведомлений и фоновой службы.
- **Excel: все таблицы одним файлом.** «📊 Экспорт всех таблиц в Excel» / `--export-all`: многолистовой XLSX — все вкладки модулей, «СИЗ остатки», «СИЗ движения», «СИЗ у сотрудников», «Медосмотры — контроль», «СОУТ и гарантии», «Напоминания», «Обязательства», «Документы». Заголовки выделены, есть автофильтр, закрепление шапки, ширины колонок; лист «СИЗ остатки» проверен на реальных данных. Экспорт текущей вкладки в XLSX/CSV сохранён.
- **LLM-режим «Нормокомплект».** В LLM-студии добавлена вкладка «Нормокомплект»: 33 вида нормативных документов (положения СУОТ, обучения, медосмотров, стажировки, разработки инструкций, расследования НС, службы ОТ, СИЗ, смывающих средств, микротравм, рисков, первой помощи, пожарной безопасности; программы вводного/первичного инструктажа, стажировки, ИОТ; приказы; планы; перечни рабочих мест СОУТ, нормы СИЗ, контингент МО, перечень ЛНА). Три вида (`ИОТ`, программы инструктажа/стажировки) автоматически разворачиваются по должностям штатного расписания. Последовательная фоновая очередь с прогрессом, текущим документом, журналом, кнопкой «Остановить после текущего»; при двух ошибках подряд очередь останавливается, чтобы не тратить запросы. Документы сохраняются в `documents/Нормокомплект/<год>/<категория>/<имя>.docx`, регистрируются в реестре и журнале `llmLogs`.
- **Защита ПДн в нормокомплекте.** Для облачных API и не-loopback адресов обезличивание реквизитов организации включается принудительно: наименование, адрес, ИНН/КПП/ОГРН и ФИО руководителя заменяются маркерами, которые восстанавливаются локально после ответа. Персональные данные работников в промпт не включаются. Для локального сервера обезличивание можно выключить. Без ключа/URL показывается понятная ошибка без запуска очереди.
- **Несколько юрлиц.** Создание, переключение, удаление организаций (кроме единственной); таблицы, СИЗ, медосмотры, СОУТ, шаблоны, документы и настройки изолированы по организациям. Фоновый нормокомплект сохраняет результаты в ту организацию, для которой был запущен, даже если пользователь переключился.
- **CLI для проверки и автоматизации:** `ot-baza.exe --cli --data-dir <папка> [--import <Exel.xlsm> [--replace]] [--generate-marked] [--generate-all] [--export-all <файл.xlsx>] [--summary]`.

### Сборка и запуск
Требуется stable Rust и компоновщик:
- **GNU-вариант (использован для релиза):** `rustup toolchain install stable-x86_64-pc-windows-gnu` + MinGW-w64 (`gcc`, `windres` в `PATH`), затем `rustup default stable-x86_64-pc-windows-gnu`.
- **MSVC-вариант (альтернатива):** `stable-x86_64-pc-windows-msvc` + Visual Studio Build Tools с C++ и Windows SDK.

```bash
cd rust
cargo test             # 50 тестов: движки, импорт, DOCX, PDF, Excel, LLM (mock), UI-smoke всех экранов и подвкладок
cargo build --release  # -> target/release/ot-baza.exe
cargo run --release    # запуск GUI
```

Готовый архив `ot-baza-windows-x64.zip` приложен к GitHub Release `v2.2.0`.

### Хранение данных
- Основной файл: `data/ot_database.json` рядом с `ot-baza.exe` (портативно); если папка рядом с EXE недоступна для записи — `%LOCALAPPDATA%\OT-Baza\data\ot_database.json`.
- Формат JSON совместим с v2.1/v2.0 и веб-версией; новые поля и массивы (`ppeItems`, `ppeMovements`, `medRecords`, расширенные колонки сотрудников/должностей) добавляются аддитивно при открытии базы.
- Документы: `documents/<Категория>/`; шаблоны: `templates/`; нормативы: `normatives/`; ежедневные резервные копии: `data/backups/ot_database_ГГГГ-ММ-ДД.json` (до 30 копий); атомарная запись `.tmp` → переименование.
- Нормокомплект LLM: `documents/Нормокомплект/<ГГГГ>/<категория>/`.

### Настройка профиля для шаблонов
Перед генерацией документов откройте «⚙ Профиль / настройки» и заполните: краткое и полное наименование, реквизиты, город, ФИО и должность руководителя, ФИО и должность специалиста по ОТ, медицинскую организацию, её адрес и условия оплаты медосмотра. Эти поля подставляются во встроенные бланки. Встроенные бланки обезличены — персональных данных и реквизитов конкретного заказчика в репозитории нет.

### Ограничения и примечания
- Приложение не заменяет юридическую экспертизу: нормы и сроки — расчётные ориентиры, проверяйте актуальность НПА. LLM-тексты требуют проверки специалистом.
- Периодичность МО извлекается из текста («1 раз в год/2 года/6 месяцев»), ПСО — 60 мес.; при отсутствии данных применяется 12 мес. для требуемого МО. Это эвристика, а не заключение врача.
- Напоминания — встроенные (раздел + окно при запуске); системных уведомлений и службы планировщика нет. Производственный календарь для `{{дата_стажировки}}` не учитывается: только пн–пт.
- «Личная карточка учёта выдачи СИЗ (техники)» — встроенный обезличенный бланк из комплекта; складской учёт ведётся в разделе «СИЗ: приём, учёт, выдача» и выгружается в Excel.
- Встроенные шаблоны DOCX сохраняют исходную вёрстку Word; текст нормокомплекта LLM сохраняется простыми абзацами DOCX. PDF — простой линейный макет.
- Реальные запросы к LLM требуют доступного сервера/сети/API-ключа; автотесты используют mock-HTTP. API-ключ хранится в `data/ot_database.json` — не передавайте файл базы третьим лицам.
- Импорт Exel.xlsm рассчитан на структуру листов `СПИСОК` и `ДАННЫЕ` (заголовки распознаются по названиям, при их отсутствии — по позициям книги). Строки без должности пропускаются с предупреждением; строка «Бала» в рабочей книге пропущена.
- Windows 10/11 x64; другие ОС не проверялись. Сборка — GNU-тулчейн, зависимости зафиксированы в `Cargo.lock`.

### Проверка v2.2.0
- `cargo test` — **50 passed, 0 failed**, включая UI-smoke всех экранов и подвкладок, движок СИЗ (запрет отрицательных остатков, возврат/списание), медосмотры (периодичность, направления, осмотр), СОУТ, напоминания, многолистовой XLSX, импорт синтетической книги, пакетную генерацию DOCX, мок-HTTP LLM-нормокомплекта с восстановлением маркеров.
- Ручной smoke в изолированной папке на рабочей книге заказчика: импортировано 52 сотрудника и 25 должностей (строка без должности пропущена), по флагу ГЕНЕРАЦИЯ сформировано 4 файла для новой должности (Вводный, СЛ, Лист ознакомления, ПСО), экспорт всех таблиц — 15 листов; персональные данные и сгенерированные документы в git не включались.

## English

### What's new in v2.2.0
- **PPE intake, accounting and issue.** Item catalogue (category, model, unit, norm, wear period, minimum stock, legal basis) and warehouse ledger: receipt, issue to employee, return, write-off. Stock = receipts + returns − issues; a write-off reduces the employee's outstanding balance (wear/loss) and does not change stock (already reduced at issue). Issues beyond stock and returns/write-offs beyond outstanding are rejected with a clear error. Screen “СИЗ: приём, учёт, выдача”: stock and catalogue (plus a typical technician PPE kit), movements with filters/search, employee PPE (on hand, last/next issue, due status). Reminders for planned issues.
- **Medical exams and psychiatric assessments.** “Медосмотры и МО” screen: whether an exam is required (from position factors/periodicity), periodicity parsed from Russian text (“1 раз в год” → 12 months, “1 раз в 2 года” → 24 months, etc.), exam type, referral/exam dates, next due, statuses (“required / referral issued / referral not closed (>30 days) / overdue / soon / OK / not required”); separate psychiatric assessment (PSO, 60 months). Actions: generate referral DOCX (MO/PSO), mark exam completed (result, next date). Referral/exam history (`medRecords`).
- **SOUT and guarantees.** “СОУТ и гарантии”: working-condition class, hazards/factors, SOUT card, risk card, assessment date, next assessment (60 months), status and guarantees/compensation (class 3.x: reduced hours, extra leave, pay increase, milk/nutrition under Labour Code arts. 92, 117, 147). Edited via the staffing position card; jump to editing from a row.
- **Exel.xlsm import.** Reads sheet `СПИСОК` (No., name, department, position, hire date, birth date, manager, GENERATION flag, briefing date, knowledge check, SNILS, phone, exam type, PSO, gender, referral/exam dates, length of service, electrical safety group) and sheet `ДАННЫЕ` (status ITR/Office/Worker, position, electrical group, induction programme, internship programme, hazard/factors, exam periodicity, psychiatry, SOUT card, risk card) into the active legal entity. The source workbook is never modified. First import into an organisation with demo rows replaces the lists; subsequent imports update by name + birth date + hire date + position without duplicates.
- **Batch DOCX generation (1:1 with the macro).** “Пакетная генерация документов” screen and `--generate-marked`: rows marked `ГЕНЕРАЦИЯ = да` (or a single row / all rows on demand) produce: Вводный; СЛ when an internship programme exists; the local-acts acknowledgement sheet by position status (`Лист_ИТР`, `Лист_Рабочие` or `Лист_Офис`); МО when hazard/factors exist; ПСО when required. For exam type “периодический”/“внеочередной” only МО is generated into `documents/периодический МО` / `documents/внеочередной МО`; otherwise into `documents/инструктажи`. File names: `No_Template_Name_Position_Year.docx` sanitised as in the macro. After success the flag is cleared and the briefing date is set to the generation date. Warnings are shown separately.
- **8 built-in anonymised DOCX forms:** Вводный, СЛ, Лист_ИТР, Лист_Рабочие, Лист_Офис, МО, ПСО, ТЕХНИКИ_СИЗ. Layout and tags are preserved; real names, company and medical organisation are replaced with tags. Supported tags include `{{ФИО}}`, `{{ДР}}`, `{{должность}}`, `{{подразделение}}`, `{{прием}}`, `{{№}}`, `{{руководитель}}`, `{{программа инструктажа}}`, `{{программа стажировки}}`, `{{ВИДМО}}`, `{{ФАКТОРЫ}}`, `{{СНИЛС}}`, `{{СТАЖ}}` (full years), `{{ПСО}}`, `{{ТЕЛ}}`, `{{ПОЛ}}`, `{{проверка знаний}}`, `{{СОУТ}}`, `{{РИСК}}`, `{{дата}}`, `{{дата_стажировки}}` (next Mon–Fri working day after hire, no holiday calendar), `{{год}}`, `{{Город}}`, `{{Должность_руководителя}}`, `{{ФИО_руководителя_кратко}}`, `{{Должность_специалиста_ОТ}}`, `{{ФИО_специалиста_ОТ}}`, `{{ФИО_специалиста_ОТ_кратко}}`, `{{Медорганизация}}`, `{{Адрес_медорганизации}}`, `{{Условия_оплаты_медосмотра}}` and others. “нет”/empty means no requirement for factors, programmes and psychiatry. For exam type “нет”/empty the referral uses a sensible type: “предварительный” for hires within 30 days, otherwise “периодический”.
- **Deadline reminders.** “🔔 Напоминания” screen: overdue and upcoming (≤ 30 days) PPE issue, MO/PSO, SOUT, employee obligations and table deadlines; filters and navigation. A one-time startup window lists overdue/upcoming reminders. These are in-app reminders; no system push notifications or background service.
- **All tables in one Excel workbook.** “📊 Экспорт всех таблиц в Excel” / `--export-all`: multi-sheet XLSX with all module tabs plus “СИЗ остатки”, “СИЗ движения”, “СИЗ у сотрудников”, “Медосмотры — контроль”, “СОУТ и гарантии”, “Напоминания”, “Обязательства”, “Документы”. Styled headers, autofilter, frozen header, column widths. Per-tab XLSX/CSV export remains.
- **LLM “Normative kit” mode.** New LLM Studio tab: 33 normative document types (OSH management regulation, training, medical exams, internship, instruction development, accident investigation, OSH specialist service, PPE, washing agents, microtraumas, risks, first aid, fire safety; induction/on-the-job briefing programmes, internship programme, OSH instructions; orders; plans; SOUT workplace list, PPE norms, medical contingent, LNA list). Three types (OSH instructions, briefing/internship programmes) expand per staffing-table position. Sequential background queue with progress, current document, event log and “Stop after current”; the queue stops after two consecutive errors to avoid wasting requests. Documents are saved to `documents/Нормокомплект/<year>/<category>/<name>.docx` and registered in `generatedDocs` and `llmLogs`.
- **PII protection for the normative kit.** For cloud APIs and non-loopback endpoints organisation details are anonymised mandatorily: name, address, INN/KPP/OGRN and director's name become markers restored locally after the response. Employee personal data are not included in prompts. Local servers may disable anonymisation. Missing key/URL produces a clear error without starting the queue.
- **Multiple legal entities.** Create/switch/delete organisations (the last one cannot be deleted); tables, PPE, medical records, SOUT, templates, documents and settings are isolated per entity. A background normative batch saves into the entity it was started for even after switching.
- **CLI:** `ot-baza.exe --cli --data-dir <dir> [--import <Exel.xlsm> [--replace]] [--generate-marked] [--generate-all] [--export-all <file.xlsx>] [--summary]`.

### Build & run
Requires stable Rust and a linker:
- **GNU (used for the release):** `rustup toolchain install stable-x86_64-pc-windows-gnu` + MinGW-w64 (`gcc`, `windres` in `PATH`), then `rustup default stable-x86_64-pc-windows-gnu`.
- **MSVC (alternative):** `stable-x86_64-pc-windows-msvc` + Visual Studio Build Tools with C++ and Windows SDK.

```bash
cd rust
cargo test             # 50 tests: engines, import, DOCX, PDF, Excel, LLM (mock), UI smoke of all screens/sub-tabs
cargo build --release  # -> target/release/ot-baza.exe
cargo run --release    # start the GUI
```

The prebuilt Windows x64 archive `ot-baza-windows-x64.zip` is attached to GitHub Release `v2.2.0`.

### Data storage
- Main file: `data/ot_database.json` next to `ot-baza.exe` (portable); fallback `%LOCALAPPDATA%\OT-Baza\data\ot_database.json`.
- JSON format compatible with v2.1/v2.0 and the web app; new fields and arrays (`ppeItems`, `ppeMovements`, `medRecords`, extended employee/position columns) are added additively when opening the database.
- Documents: `documents/<Category>/`; templates: `templates/`; normative files: `normatives/`; daily backups: `data/backups/ot_database_YYYY-MM-DD.json` (up to 30 copies); atomic save `.tmp` → rename.
- LLM normative kit: `documents/Нормокомплект/<YYYY>/<category>/`.

### Profile configuration for templates
Before generating documents open “⚙ Профиль / настройки” and fill in: short and full name, registration details, city, director's full name and position, OSH specialist's full name and position, medical organisation, its address and payment terms. These values are substituted into the built-in forms. Built-in forms are anonymised: no personal data or customer details are stored in the repository.

### Limitations & notes
- The app does not replace legal review: norms and terms are calculated guidance; verify current legislation. LLM output requires specialist review.
- Exam periodicity is parsed from Russian text (“1 раз в год/2 года/6 месяцев”); PSO is 60 months; required MO without a recognised period defaults to 12 months. This is a heuristic, not a medical opinion.
- Reminders are in-app (screen + startup window); no system notifications or scheduler service. `{{дата_стажировки}}` ignores the production calendar: Mon–Fri only.
- “Personal PPE issue card (technicians)” is a built-in anonymised form from the source kit; warehouse accounting lives in the “СИЗ: приём, учёт, выдача” screen and is exported to Excel.
- Built-in DOCX templates preserve original Word layout; LLM normative text is saved as simple DOCX paragraphs. PDF is a simple linear layout.
- Live LLM calls need a reachable server/network/API key; automated tests use mock HTTP. The API key is stored in `data/ot_database.json` — do not share the database file.
- The Exel.xlsm importer expects sheets `СПИСОК` and `ДАННЫЕ` (headers are matched by name, falling back to the workbook's column positions). Rows without a position are skipped with a warning.
- Windows 10/11 x64 only; other platforms are untested. The release is built with the GNU toolchain; dependencies are pinned in `Cargo.lock`.

### Verification of v2.2.0
- `cargo test` — **50 passed, 0 failed**, including UI smoke of all screens/sub-tabs, PPE engine (no negative stock, returns/write-offs), medical exams (periodicity, referrals, completion), SOUT, reminders, multi-sheet XLSX export, synthetic workbook import, batch DOCX generation, mock-HTTP LLM normative kit with marker rehydration.
- Manual isolated-folder smoke on the customer's workbook: 52 employees and 25 positions imported (the position-less row skipped), 4 files generated for the flagged new position (Вводный, СЛ, acknowledgement sheet, ПСО), all-tables export produced 15 sheets; personal data and generated documents were not committed to git.
