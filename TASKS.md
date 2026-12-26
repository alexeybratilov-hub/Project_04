# TASKS — Рабочий трекер задач ОТ-База

| ID | Приоритет | Задача | Файлы | Статус |
|---|---|---|---|---|
| T-01 | P0 | Создать документацию (`DECISIONS.md`, `ROADMAP.md`, `TASKS.md`, `HANDOFF.md`) | `*.md` | Выполнено |
| T-02 | P0 | Добавить `vitest` (strict devDependency) и настроить `npm test` | `package.json` | Выполнено |
| T-03 | P0 | Реализовать встроенный HTTP-сервер 127.0.0.1 в `launcher.c` (Host/Origin/Token, Mutex, `CRITICAL_SECTION`, ревизии, атомарная запись, бэкапы, файловые маршруты, ошибки USB, shutdown) | `launcher.c`, `build_native_windows.py` | Выполнено |
| T-04 | P0 | Реализовать `localApiClient.ts` и перевести `storageService.ts` на `./data/ot_database.json` как единый источник правды + безопасную миграцию из `localStorage` | `src/services/localApiClient.ts`, `src/services/storageService.ts` | Выполнено |
| T-05 | P0 | Сохранять бинарные нормативные документы на диск (`./normatives/` / `dataBase64`) и добавить скачивание/открытие | `src/components/NormativeDocsModal.tsx`, `src/services/localApiClient.ts` | Выполнено |
| T-06 | P0 | Отображать реальный статус сохранения (сохранение / сохранено / конфликт / ошибка USB) в интерфейсе вместо статичного бейджа | `src/components/TitleBar.tsx`, `src/App.tsx` | Выполнено |
| T-07 | P0 | Исправить устаревшее локальное состояние при переключении сущностей/вкладок/строк в модалках | `TagsModal.tsx`, `TemplateGeneratorModal.tsx`, `LLMStudioModal.tsx`, `WindowsPortableModal.tsx` | Выполнено |
| T-08 | P0 | Внедрить `integrityService.ts`: проверка и очистка зависимостей при удалении строк/колонок/вкладок, аудит связей, уникальные ID | `src/services/integrityService.ts`, `src/App.tsx`, `ColumnEditorModal.tsx`, `RelationsSchemaModal.tsx` | Выполнено |
| T-09 | P0 | Исправить заглушки в `MenuBar`/`App` (`onDeleteSelectedRows`, `Ctrl+F`, `Ctrl+S`, вкладка настроек Ollama, кнопка аудита связей) | `src/App.tsx`, `src/components/MenuBar.tsx` | Выполнено |
| T-10 | P1 | Подключить локальный кириллический шрифт `DejaVuSans` в `jsPDF` для генерации PDF без искажений | `src/data/cyrillicFont.ts`, `src/services/documentGenerator.ts` | Выполнено |
| T-11 | P1 | Убрать хардкод `ООО «Промтехсервис»` из встроенных шаблонов и офлайн-генератора Ollama; исправить распознавание тегов юрлица | `builtInTemplates.ts`, `ollamaService.ts`, `LLMStudioModal.tsx`, `TagsModal.tsx` | Выполнено |
| T-12 | P1 | Улучшить `DataGrid.tsx`: доступный выбор в `relation` (без `<Lock />`), кнопка перехода к мастеру, без молчаливого сброса зависимых полей, мемоизация и пагинация для 5000+ строк, фильтры, плотность, `sticky left`, `Esc`-откат | `src/components/DataGrid.tsx` | Выполнено |
| T-13 | P1 | Стандартизировать UI-примитивы (`src/components/ui/`), удалить `alert`/`confirm` и несуществующие классы `slate-850`/`750`, убрать фиктивные кнопки окна | `src/index.css`, `src/components/ui/*`, модалки | Выполнено |
| T-14 | P1 | Исправить баги `excelService.ts` (пустые строки как number, поддержка CSV Win-1251) и `documentGenerator.ts` (многокритериальный lookup) | `src/services/excelService.ts`, `src/services/documentGenerator.ts` | Выполнено |
| T-15 | P0/P1 | Написать и прогнать автотесты Vitest, собрать бандлы и `OT-Baza.exe` / `OT-Baza-Windows.zip` | `src/services/__tests__/*` | Выполнено |
| T-16 | P1 | Рефакторинг LLM-подключения: выпадающий список локальных и API-провайдеров с пресетами моделей и ключом API (`ollama`, `openai`, `anthropic`, `gemini`) | `src/data/llmProviders.ts`, `src/services/ollamaService.ts`, `src/types/database.ts` | Выполнено |
| T-17 | P0 | Исправить сброс окна настроек при тесте LLM, выделить ошибку теста красным, добавить статус LLM в верхнюю панель (`MenuBar`) | `src/components/LLMStudioModal.tsx`, `src/components/MenuBar.tsx`, `src/components/StatusBar.tsx` | Выполнено |
| T-18 | P1 | Переименовать кнопку `«Печать документов»` -> `«Генерация документов»` и обновить подсказки об автономной теговой генерации | `src/components/DataGrid.tsx`, `src/components/HelpModal.tsx`, `src/services/portablePackageService.ts` | Выполнено |
| T-19 | P0/P1 | Реализовать экран `«Сгенерированные документы»` по категориям и автоархивацию повторных файлов в `АРХИВ/дд.мм.гггг` в БД и в `launcher.c` (`./documents/`) | `src/services/generatedDocsService.ts`, `src/components/GeneratedDocsModal.tsx`, `src/components/TemplateGeneratorModal.tsx`, `src/services/localApiClient.ts`, `launcher.c`, `src/App.tsx` | Выполнено |
| T-20 | P0 | Добавить автотесты Stage 5 (провайдеры LLM + автоархивация `АРХИВ/дд.мм.гггг`), пересобрать `OT-Baza.exe` / `OT-Baza-Windows.zip` | `src/services/__tests__/llmProviders.test.ts`, `src/services/__tests__/generatedDocsService.test.ts` | Выполнено |
| T-21 | P0/P1 | Заменить генератор шаблонов на `TemplatesModal`: меню «Документы -> Шаблоны» (по разделам) и кнопка «Шаблоны» во вкладках (по конкретной таблице) | `src/components/TemplatesModal.tsx`, `src/components/MenuBar.tsx`, `src/components/DataGrid.tsx`, `src/App.tsx`, `src/types/database.ts`, `src/data/builtInTemplates.ts` | Выполнено |
| T-22 | P0 | Добавить при удалении таблицы предупреждение о потере связей и шаблонов + выбор: «Да — переместить в архив» / «Нет — удалить всё» | `src/services/integrityService.ts`, `src/App.tsx` | Выполнено |
| T-23 | P0/P1 | Убрать кнопку/модалку «Вставить массивом»; реализовать прямую вставку `Ctrl+V` из Excel (1 столбец или вся таблица при совпадении числа столбцов) со сдвигом нижних строк | `src/services/excelService.ts`, `src/components/DataGrid.tsx`, `src/components/ImportHintCard.tsx` | Выполнено |
| T-24 | P0 | Добавить автотесты Stage 6 (прямая вставка Excel, архивация шаблонов таблицы), обновить `OT-Baza.exe` / `OT-Baza-Windows.zip` | `src/services/__tests__/excelService.test.ts`, `src/services/__tests__/integrityService.test.ts` | Выполнено |
| T-25 | P0 | Полное сопоставление связей при каскаде и генерации документов (полный кортеж полей, отказ от одноколоночного fallback, уведомление о неоднозначности), фикс `{Подразделение}` в `tpl_med_referral` | `integrityService.ts`, `documentGenerator.ts`, `builtInTemplates.ts`, `public/initial_db.json`, `App.tsx`, `TemplatesModal.tsx`, `integrityService.test.ts`, `documentGenerator.test.ts` | Выполнено |
| T-26 | P0 | Подтверждения удаления архивных документов и используемых тегов; многоступенчатый безопасный импорт/восстановление БД с проверкой, бэкапом и откатом | `GeneratedDocsModal.tsx`, `BackupModal.tsx`, `TagsModal.tsx`, `storageService.ts`, `integrityService.ts`, `App.tsx`, `storageService.test.ts`, `integrityService.test.ts` | Выполнено |
| T-27 | P0 | Аудит и защита цепочки сохранения (`React state → DatabaseState → JSON → revision → backup`), исключение лишних записей при смене юрлица, черновики «Сохранить/Отмена» в `ColumnEditorModal` и `TagsModal` | `App.tsx`, `storageService.ts`, `ColumnEditorModal.tsx`, `TagsModal.tsx`, `storageService.test.ts` | Выполнено |
| T-28 | P0 | `launcher.c` (64-битные тики, полноценный JSON-парсер, JSON-экранирование, длинные пути/кириллица) и исключение API-ключей LLM из экспортов по умолчанию | `launcher.c`, `storageService.ts`, `BackupModal.tsx`, `portablePackageService.ts`, `storageService.test.ts`, `portablePackageService.test.ts` | Выполнено |
| T-29 | P1 | Дизайн-система `src/components/ui/` (`AppModal`, `AppButton`, `AppInput`, `FormField`, `InlineConfirm`, `StatusBanner`, шкала `z-index`, focus-trap) для всех 15 модалок | `src/components/ui/*`, `src/index.css`, модалки | Выполнено |
| T-30 | P1 | Оптимизация рабочего пространства `1366×768` / `1920×1080` и масштаба `125%`/`150%` (1-рядный `TabBar`, адаптивный тулбар `DataGrid`, компактная `ImportHintCard`) | `TabBar.tsx`, `TitleBar.tsx`, `MenuBar.tsx`, `StatusBar.tsx`, `ImportHintCard.tsx`, `DataGrid.tsx`, `types/database.ts` | Выполнено |
| T-31 | P1 | Эргономика `DataGrid.tsx` (`sticky right-0` действия, просмотр длинных ячеек, безопасный `boolean`, фикс ресайза, настройки в `AppSettings`, поддержка `'link'`, фикс `HelpModal`) | `DataGrid.tsx`, `ColumnEditorModal.tsx`, `NewTabModal.tsx`, `HelpModal.tsx`, `storageService.ts` | Выполнено |
| T-32 | P2 | Унификация форм и `dirty-guard` (черновик, сохранить, отмена, защита закрытия) для `LegalEntityModal`, `NewTabModal`, `TemplatesModal` без сжатия 2-панельного пространства | `LegalEntityModal.tsx`, `NewTabModal.tsx`, `TemplatesModal.tsx` | Выполнено |
| T-33 | P2 | Просмотр/экспорт `fullOutput` в журнале `LLMStudioModal`, свой тип документа, точный авто-маппинг и дубли в `ExcelImportModal`, актуализация текста UTF-8/Win-1251 | `LLMStudioModal.tsx`, `ExcelImportModal.tsx`, `ImportHintCard.tsx` | Выполнено |
| T-34 | P3 | Клавиатурная доступность `MenuBar`/`TabBar` (`ARIA`, стрелки), восстановление из архива в `GeneratedDocsModal`, очистка `highlightTimerRef`, русские типы колонок | `MenuBar.tsx`, `TabBar.tsx`, `GeneratedDocsModal.tsx`, `generatedDocsService.ts`, `App.tsx`, `database.ts`, `ColumnEditorModal.tsx`, `NewTabModal.tsx` | Выполнено |
| T-35 | P3 | Финальный аудит (Этап F `AGENTS.md`), фикс бэкапа перед сбросом демо-БД, актуализация документации, `lint`/`test`/`build`, Playwright- и GCC-проверки, пересборка `public/app.html` (`OT-Baza.exe` / `.zip` требуют MinGW-w64) | `*.md`, `storageService.ts`, `BackupModal.tsx`, `App.tsx`, `public/app.html` | Выполнено |
| T-36 | P1 | Улучшение пакетного отчёта генерации документов: отображение конкретной записи (`rowIdentifier` / № строки), проблемного тега и причины ошибки для каждого документа пакета, изоляция сбоев по строкам и сохранение отчёта на экране после завершения пакета | `src/components/BatchGenerationReportPanel.tsx`, `src/services/documentGenerator.ts`, `src/components/TemplatesModal.tsx`, `src/services/__tests__/documentGenerator.test.ts` | Выполнено |
| T-37 | P0 | Надёжность сохранения БД и связи с нативным сервером (lock-free heartbeat, ротация бэкапов после коммита, защита `F5` через `sessionStorage`, `CloseClientSocket`, таймауты watchdog при сне/троттлинге, классификация ошибок, авто-восстановление без затирания ревизий) | `launcher.c`, `localApiClient.ts`, `storageService.ts`, `App.tsx`, `TitleBar.tsx`, `localApiClient.test.ts` | Реализация и автотесты приняты; живая проверка нативного Windows-сервера отложена до закрытия Windows-релиза |
| T-38 | P1 | Перенос и изоляция заголовков столбцов в таблице (`overflow-hidden`, `maxWidth`, `MIN_COLUMN_WIDTH = 88`, перенос длинных слов `[overflow-wrap:anywhere]`, 3-строчный clamp, вертикальное размещение иконок при узком столбце) | `src/components/DataGrid.tsx`, `src/components/__tests__/DataGrid.test.ts` | Выполнено |
| T-39 | P1 | Drag-and-Drop загрузка файлов в модалках (`ExcelImportModal`, `NormativeDocsModal`, `BackupModal`) + глобальная защита от открытия перетащенных файлов в браузере | `useFileDropZone.ts`, `ExcelImportModal.tsx`, `NormativeDocsModal.tsx`, `BackupModal.tsx`, `App.tsx`, `useFileDropZone.test.ts` | Выполнено |
| T-40 | P1 | Безопасное inline-переименование заголовков столбцов (без срабатывания сортировки, `Enter`/`Escape`, запрет пустых и дублей, сохранение в БД, предупреждение о тегах/шаблонах/связях, перенос длинных названий) | `integrityService.ts`, `DataGrid.tsx`, `App.tsx`, `integrityService.test.ts` | Выполнено. Реализация и автоматизированные проверки приняты. Нативное сохранение через OT-Baza.exe на Windows отложено до закрытия Windows-релиза. |
| T-41 | P1 | Excel-like выделение ячеек, диапазонов и столбцов (`mousedown`/`mousemove` диапазон, клик по селектору столбца без поломки сортировки и переименования, `Ctrl+C` в TSV без сброса выделения, редактирование по двойному клику/`F2`/`Enter`) | `dataGridSelection.ts`, `DataGrid.tsx`, `dataGridSelection.test.ts` | Выполнено |
| T-42 | P1 | Перемещение столбцов таблицы перетаскиванием (Drag-and-Drop за ручку заголовка, визуальный индикатор позиции вставки, запрет системных колонок, сохранение порядка и ширины в БД, ремаппинг выделения) | `reorderUtils.ts`, `DataGrid.tsx`, `App.tsx`, `reorderUtils.test.ts` | Выполнено |
| T-43 | P1 | Стабилизация Drag-and-Drop переупорядочивания вкладок в `TabBar` (устойчивый `dragleave` над дочерними узлами, индикатор слота в начале/середине/конце, сохранение порядка в БД, сохранение контекстного меню) | `TabBar.tsx`, `App.tsx`, `reorderUtils.ts`, `reorderUtils.test.ts` | Выполнено |
| T-44 | P1 | Поддержка готовых `.docx`-шаблонов (загрузка через `TemplatesModal` / Drag-and-Drop, хранение в `./templates/` или `dataBase64`, обработка OOXML через `fflate` с поддержкой split-run, таблиц и колонтитулов, диагностика ошибок и предупреждений, Каталог тегов с копированием в 1 клик, явное ограничение PDF без Word/LibreOffice) | `database.ts`, `docxTemplateService.ts`, `documentGenerator.ts`, `integrityService.ts`, `TagCatalogDrawer.tsx`, `TemplatesModal.tsx`, `App.tsx`, `docxTemplateService.test.ts`, `documentGenerator.test.ts`, `integrityService.test.ts` | Выполнено (оставшиеся нативные Windows-проверки `./templates/` и Word/LibreOffice перенесены в финальный чек-лист `HANDOFF.md`) |
| T-45 | P1 | Ядро «Контроля сроков»: типы `deadline_control` / `DeadlineColumnConfig` / `DeadlineCellValue` / `DeadlineAppSettings`, календарные/рабочие расчёты с `holidays`, 5 статусов и разделение `lastExecution`, приоритет и сброс `manualNextDate`, дедупликация/`snooze`, чистая конверсия типов с превью, совместимость и нормализация старых БД/бэкапов | `src/types/database.ts`, `src/services/deadlineService.ts`, `src/services/storageService.ts`, `src/services/__tests__/deadlineService.test.ts`, `src/services/__tests__/storageService.test.ts` | Выполнено (принято) |
| T-46 | P1 | Интеграция «Контроля сроков» в `DataGrid` (двухстрочное отображение, `DeadlineCellPopover`, поиск/сортировка/TSV, быстрое создание столбца, `NewTabModal`), Excel (одноколоночный обратимый экспорт/импорт/вставка `Ctrl+V`/дедупликация) и генератор документов (подстановка `next_date` в текст/DOCX/PDF, `TagCatalog`, паритет идентификации строк без `[object Object]`) | `src/services/deadlineService.ts`, `src/components/DeadlineCellPopover.tsx`, `src/components/DataGrid.tsx`, `src/components/dataGridSelection.ts`, `src/components/NewTabModal.tsx`, `src/services/excelService.ts`, `src/components/ExcelImportModal.tsx`, `src/services/documentGenerator.ts`, `src/services/docxTemplateService.ts`, `src/App.tsx`, тесты `dataGridSelection`/`DataGrid`/`excelService`/`documentGenerator` | Выполнено (принято) |
| T-47 | P1 | Настройки столбца «Контроль сроков» в `ColumnEditorModal` (`DeadlineConfigFields` с шаблонами периодичности и предупреждений, режим `Вручную` и `365 дней`, валидация целого `>= 0`) + безопасная смена типа с превью (полный учёт потери `actualDate`/`manualNextDate`/`note`/`_rawOriginal`, пользовательские варианты `select`, блокировка `relation`, строгий предконверсионный backup в `native-fs` и `web-preview`, подтверждение асинхронной записи до фиксации состояния и закрытия модалки) | `src/services/deadlineService.ts`, `src/services/storageService.ts`, `src/components/DeadlineConfigFields.tsx`, `src/components/ColumnEditorModal.tsx`, `src/App.tsx`, `src/services/__tests__/deadlineService.test.ts`, `src/services/__tests__/storageService.test.ts`, `src/components/__tests__/ColumnEditorModal.test.ts` | Выполнено (принято) |
| T-48 | P1 | Системная вкладка «Контроль сроков» (`SYSTEM_DEADLINE_TAB_ID` в `TabBar`), экран `DeadlineControlView` (5 статусов, совместные фильтры, сброс, редактор `holidays`, переход к записи по `id` с переключением юрлица и подсветкой, «Выполнено», защита удаления/переименования/D&D, пустые состояния) | `src/services/deadlineService.ts`, `src/components/TabBar.tsx`, `src/components/StatusBar.tsx`, `src/components/DeadlineControlView.tsx`, `src/App.tsx`, `src/services/__tests__/deadlineService.test.ts`, `src/components/__tests__/DeadlineControlView.test.ts` | Выполнено (принято) |
| T-49 | P1 | Индикатор и popover уведомлений сроков в `MenuBar` («Ближайшие и просроченные события», top-10), агрегированный однократный стартовый toast с кнопкой перехода, сессионная дедупликация (`shownToastKeysRef`), эскалация/смена плановой даты, «Скрыть на сегодня» (`snoozedNotificationKeys`), `notificationsEnabled` и проверка на разрешениях/масштабах/темах | `src/services/deadlineService.ts`, `src/components/ui/ToastProvider.tsx`, `src/components/ui/index.ts`, `src/components/MenuBar.tsx`, `src/App.tsx`, `src/services/__tests__/deadlineService.test.ts`, `src/components/__tests__/MenuBarNotifications.test.ts` | Выполнено (проверено автотестами и в браузере; ожидает приёмки) |
| T-50 | P1 | **Перенос базы между web-версией и портативным клиентом** (обмен файлом `ot_database.json`, без конвертации): скрипт с валидацией до записи, сводкой (юрлица/вкладки/строки/документы), предупреждениями, резервной копией с датой в имени и атомарной заменой (`.tmp` + `Move-Item`), коды `0`/`2`/`3`/`4`; раздел README для специалиста по ОТ (шаг за шагом, откат, обратный перенос); автотест совместимости формата (web-сид, web-экспорт, нативная запись, отказ мусору) | `tools/ot-db-transfer.ps1`, `README.md`, `src/services/__tests__/dbTransferCompat.test.ts` | Выполнено (lint 0 · тесты 32 файла / 319 тестов · build 0 · `--portable-check` «было 34 → стало 35») |
| D-1 | P1 | **UX/UI Redesign — Исследование и концепция**: целевой аудит интерфейса, дизайн-система Liquid Glass, архитектура Dashboard и интерактивных превью вкладок, гибридная навигация (Topbar `44px` + Sidebar `236px`/`60px`), визуальные макеты и HTML-прототип | `DESIGN_SYSTEM.md`, `UX_CONCEPT.md`, `UI_ACCEPTANCE.md`, `docs/d1_liquid_glass_prototype.html`, `ROADMAP.md`, `TASKS.md`, `PROJECT_CONTEXT.md`, `AGENTS.md`, `AGENT_HANDOFF_PROMPT.md`, `HANDOFF.md` | Выполнено |
| D-2 | P1 | **UX/UI Redesign — Дизайн-система**: CSS-токены Liquid Glass (`Light`/`Dark`), `visualEffects: 'glass' \| 'reduced'` в `AppSettings`, обновление примитивов `src/components/ui/*`, проверка контрастности и unit-тестов | `src/index.css`, `src/types/database.ts`, `src/services/storageService.ts`, `src/components/ui/*` | Выполнено (см. D-2v1, D-2v2) |
| D-3 | P1 | **UX/UI Redesign — Главный экран Dashboard**: `DashboardView` (`SYSTEM_DASHBOARD_TAB_ID`), 4 реальных KPI, центральная лента предупреждений по `deadlineService.ts` с переходами к записям, фильтры юрлиц/периода, виджеты распределения и быстрых действий | `src/components/DashboardView.tsx`, `src/App.tsx`, `src/services/deadlineService.ts`, тесты | Выполнено (см. D-3v1) |
| D-4 | P1 | **UX/UI Redesign — Гибридная навигация и Tab Hover Preview**: единая стеклянная шапка `44px`, сворачиваемый сайдбар `236px`/`60px` (поиск, группировка, D&D `T-43`, `F2`, до 20 вкладок, системные вкладки) и портальный `TabPreviewPopover` (`280ms`, pointer-bridge, viewport clamp) | `src/components/TitleBar.tsx`, `src/components/MenuBar.tsx`, `src/components/TabBar.tsx`, `src/components/TabPreviewPopover.tsx`, `src/App.tsx`, тесты | Выполнено (см. D-4v1, D-4v2) |
| D-5 | P1 | **UX/UI Redesign — Гармонизация экранов и таблиц**: обновление `DataGrid`, `DeadlineControlView`, `DeadlineCellPopover`, `ImportHintCard`, `StatusBar` и всех модальных окон под токены Liquid Glass с сохранением высокой читаемости таблиц и 5000+ строк | `src/components/DataGrid.tsx`, `src/components/DeadlineControlView.tsx`, `src/components/*Modal.tsx`, `src/components/StatusBar.tsx` | Выполнено в веб-клиенте (D-5v1 + цикл P0–P3; живая матрица D-6 — отдельно) |
| D-6 | P1 | **UX/UI Redesign — Финальная проверка**: `vitest`, `tsc`, `vite build`, офлайн-бандл и браузерная матрица 18 комбинаций (`1920×1080`, `1600×900`, `1366×768` × `100%/125%/150%` × `light/dark`) + `reduced`-режим + 20 вкладок | Весь контур `src/*`, `ROADMAP.md`, `TASKS.md`, `HANDOFF.md` | В работе: осталась матрица 18 комбинаций |



---

## Технический аудит и стабилизация (2026-11-25) — выполнено

Проведён полный аудит пятью ролями (архитектура/данные, фронтенд, нативный C, UX/доступность, документация/гигиена репозитория). Сводка — `PROJECT_CONTEXT.md` §6.

| ID | Приоритет | Работа | Статус |
|---|---|---|---|
| A-01 | P0 | Импорт Excel: сдвиг дат на −1 день (`toISOString` на локальной полуночи) | Выполнено + тест |
| A-02 | P1 | Импорт Excel: пустой заголовок сдвигал колонки; дубли заголовков | Выполнено + тест |
| A-03 | P1 | Миграция `localStorage → диск`: очистка копии только после `ok` | Выполнено |
| A-04 | P1 | Единая очередь записи перед restore/reset (`saveQueueRef`) | Выполнено |
| A-05 | P1 | `sourceTabId` в `GeneratedDocRecord` (привязка документов к вкладке) | Выполнено + тест |
| A-06 | P1 | Реестр документов: мерж по `id` вместо записи устаревшего снимка | Выполнено |
| A-08 | P1 | Строгая конверсия типов при импорте/вставке (без `0`/`false`) | Выполнено + тест |
| N-01 | P1 | `launcher.c`: запуск браузера по абсолютному пути, `lpDirectory = NULL` | Выполнено, статический ревью |
| N-02 | P1 | `launcher.c`: teardown ждёт клиентские потоки (`g_activeClients`) | Выполнено, статический ревью |
| N-05 | P2 | `SO_EXCLUSIVEADDRUSE` + обработка ошибки | Выполнено |
| N-22 | P3 | `SecureZeroMemory` для сессионного токена | Выполнено |
| F-01 | P0 | `Ctrl+V` не вставляет строки за открытой модалкой | Выполнено |
| F-02 | P1 | `Ctrl+S/N/F` работают в русской раскладке и не срабатывают в модалках | Выполнено |
| F-04 | P1 | `ErrorBoundary` с выгрузкой JSON-копии | Выполнено |
| F-11 | P1 | `FormField`: `htmlFor`/`id`, `aria-invalid`, `aria-describedby` | Выполнено |
| D-01 | P1 | `fflate` отсутствовал в `package.json` | Выполнено |
| D-02 | P1 | `strict` + `noUnusedLocals`/`noUnusedParameters` в `tsconfig.json` | Выполнено |
| D-03 | P2 | Удалены мёртвые зависимости, build-пакеты → `devDependencies` | Выполнено |
| D-04 | P2 | Шрифты локально (`@fontsource-variable/*`), Google Fonts CDN удалён | Выполнено |
| D-05 | P2 | Ленивая загрузка `jspdf`/`docx`/PDF-шрифтов: бандл 3.9 → 1.35 МБ | Выполнено |
| R-01 | P2 | Из git убраны 25 МБ артефактов, `.gitignore` расширен | Выполнено |
| R-02 | P2 | `build_native_windows.py`: `--skip-native`, проверки, SHA-256, без демо-БД в ZIP | Выполнено |
| R-03 | P1 | Нет `README` / `THIRD_PARTY_NOTICES` / `CHANGELOG` | README и notices добавлены |

| D-2v1 | P1 | **Дизайн v1 (частично D-2)**: токены Liquid Glass Light/Dark, утилиты `.lg-chrome`/`.lg-card`/`.lg-data-surface`, reduced-режимы, стеклянная оболочка (TitleBar/MenuBar/TabBar/StatusBar) | `src/index.css`, `TitleBar.tsx`, `MenuBar.tsx`, `TabBar.tsx`, `StatusBar.tsx`, `App.tsx` | Выполнено (v1) |
| D-3v1 | P1 | **Главная — bento-дашборд**: `DashboardView`, `SYSTEM_DASHBOARD_TAB_ID`, KPI, лента сроков, организации, быстрые действия, недавние документы, обзор таблиц; стартовый экран | `src/components/DashboardView.tsx`, `src/services/systemTabs.ts`, `TabBar.tsx`, `App.tsx` | Выполнено (v1) |
| D-4..D-6 | P1 | Сайдбар и TabPreviewPopover, гармонизация всех модалок/таблиц, `visualEffects` в настройках, финальная матрица 18 комбинаций | — | Выполнено частично (см. D-4v1, D-4v2, D-5v1) |

| M-01 | P0 | **Модульная архитектура**: `ModuleDefinition`, `moduleService` (install/disable), `Tab.moduleId`, `settings.installedModules`, миграция старых баз без сокрытия данных, старт с двух базовых модулей | `src/data/modules.ts`, `src/services/moduleService.ts`, `src/types/database.ts`, `src/services/storageService.ts`, `src/data/initialDatabase.ts`, `public/initial_db.json` | Выполнено |
| M-02 | P0 | **Матрица обязательств**: 7 требований при приёме (инструктажи, проверка знаний, медосмотр, СИЗ) со сроками от даты приёма, периодичностью и нормативной базой; идемпотентный расчёт, пересчёт при смене даты | `src/services/obligationService.ts`, `src/services/__tests__/modulesAndObligations.test.ts` | Выполнено |
| M-03 | P0 | **Карточка работника**: чек-лист по модулям, статусы (просрочено/скоро/выполнено), «Сформировать пакет» (DOCX по шаблонам + связанные строки), «Выполнено» с созданием следующей периодической задачи | `src/components/EmployeeCardModal.tsx`, `src/App.tsx` | Выполнено |
| M-04 | P1 | **Экран модуля «Сотрудники»**: таблица с прогрессом пакета, поиск, массовый расчёт, переход в карточку | `src/components/EmployeesView.tsx`, `src/App.tsx` | Выполнено |
| M-05 | P1 | **Экран «Модули этапов»**: включение/отключение этапов с сохранением данных и счётчиками записей | `src/components/ModulesModal.tsx`, `src/components/TabBar.tsx`, `src/App.tsx` | Выполнено |
| M-06 | P1 | **Главная**: блок «Пакеты документов» (без пакета / просрочено), быстрые действия «Сотрудники» и «Модули», контрольные точки | `src/components/DashboardView.tsx` | Выполнено |

| M-07 | P0 | **События жизненного цикла**: приём/перевод/увольнение/несчастный случай, правила событий, идемпотентность, статус «уволен», исключение из расчёта пакетов | `src/types/database.ts`, `src/data/modules.ts`, `src/services/obligationService.ts`, `src/components/EmployeeCardModal.tsx`, `EmployeesView.tsx`, `DashboardView.tsx`, `src/App.tsx` | Выполнено |
| M-08 | P0 | **Матрица по должности и классу условий труда**: условия применимости, обучение руководителей (36 мес.), периодичность медосмотра 24/12 мес., резолв класса из штатного расписания | `src/data/modules.ts`, `src/services/obligationService.ts` | Выполнено |
| M-09 | P1 | **Новые встроенные шаблоны**: приказ о приёме, приказ о переводе, приказ об увольнении, акт о несчастном случае; системный тег `{Дата_события}`, теги `{Дата_приёма}` и `{СНИЛС}` | `src/data/builtInTemplates.ts`, `src/services/documentGenerator.ts`, `src/data/initialDatabase.ts`, `public/initial_db.json` | Выполнено |
| M-10 | P1 | **Автосохранение документов в рабочую папку**: `documents/<Категория>/<файл>.docx` при подключённой File System Access папке | `src/App.tsx`, `src/services/workspaceFolderService.ts` | Выполнено |

| D-2v2 | P1 | **Режим эффектов**: `visualEffects: 'glass' \| 'reduced'` в `AppSettings`, `data-visual-effects` на `<html>`, отключение blur/теней/hover, переключатель в сайдбаре | `src/types/database.ts`, `src/services/storageService.ts`, `src/index.css`, `src/components/Sidebar.tsx`, `src/App.tsx` | Выполнено |
| D-4v1 | P1 | **Гибридная навигация**: стеклянный сайдбар 236/64 px, разделы «Обзор»/«Этапы», счётчик сроков, «Модули этапов» и «Рабочая папка», сохранение свёрнутости | `src/components/Sidebar.tsx`, `src/App.tsx` | Выполнено |
| D-4v2 | P1 | **TabPreviewPopover**: превью вкладки с реальными данными, 280/180 мс, pointer-bridge, `Escape`, прижатие к границам окна | `src/components/TabPreviewPopover.tsx`, `src/components/TabBar.tsx` | Выполнено |
| D-5v1 | P2 | **Стекло в модалках**: полупрозрачная панель `AppModal`, радиус 16 px, размытый оверлей | `src/components/ui/AppModal.tsx` | Выполнено |

| M-11 | P1 | **Одиночный EXE-лаунчер**: `launcher_web.cs` (встроенный `app.html`, локальный сервер `127.0.0.1:47821`, трей, фиксированный порт для сохранности localStorage), `build_web_exe.ps1`, сборка через `csc.exe` без MinGW | `launcher_web.cs`, `build_web_exe.ps1`, `README.md`, `HANDOFF.md` | Выполнено (проверено: HTTP 200, рендер без ошибок консоли, сохранение данных между перезапусками) |

| M-12 | P1 | **Десктопное приложение на WebView2**: `launcher_desktop.cs` (своё окно, встроенный `app.html` через виртуальный адрес `https://ot-baza.local/`, нативный мост C# для `data/`, `backups/`, `documents/`, портативные `.runtime`/`.webview2`, загрузка SDK из байтов), `build_desktop_exe.ps1`, UI-тексты для десктопа | `launcher_desktop.cs`, `build_desktop_exe.ps1`, `src/services/workspaceFolderService.ts`, `src/components/WorkspaceFolderModal.tsx`, `src/components/TitleBar.tsx`, `README.md`, `HANDOFF.md` | Выполнено (проверено: окно без браузера, HTTP не используется, `data/ot_database.json` рядом с EXE, резервная копия при перезаписи, сохранение между запусками) |

---

## Продуктовые улучшения и B2B-безопасность (2026-11-26) — выполнено

| ID | Приоритет | Задача | Файлы | Статус |
|---|---|---|---|---|
| P-01 | P1 | **Обезличивание ПДн для LLM (152-ФЗ)**: обратимая локальная подстановка обезличенных токенов (`[ФИО_1]`, `[СНИЛС_1]`, `[ИНН_1]`) и ре-гидратация ответа в браузере без утечки ПДн в облачные API | `src/services/ollamaService.ts`, `src/components/LLMStudioModal.tsx` | Выполнено + тесты |
| P-02 | P1 | **Справочник `Должность → Факторы 29н → СИЗ 766н`**: пресеты отраслевых должностей, автоподстановка в «Штатное расписание» и пересчёт обязательств в карточке сотрудника | `src/data/occupationNorms.ts`, `src/services/obligationService.ts`, `src/components/EmployeeCardModal.tsx` | Выполнено + тесты |
| P-03 | P1 | **Пакетный ZIP-экспорт и групповые документы**: выгрузка пакетов в единый `.zip`, встроенные групповые шаблоны (протокол проверки знаний, лист ознакомления с ЛНА/ИОТ) с рендером `[ТАБЛИЦА]...[/ТАБЛИЦА]` в DOCX и PDF | `src/services/zipExportService.ts`, `src/services/documentGenerator.ts`, `src/data/builtInTemplates.ts`, `src/components/GeneratedDocsModal.tsx`, `src/components/TemplatesModal.tsx` | Выполнено + тесты |
| P-04 | P1 | **Пресет импорта из 1С:ЗУП**: распознавание колонок кадровых выгрузок 1С и автоматическое создание отсутствующих должностей в штатном расписании | `src/services/excelService.ts`, `src/components/ExcelImportModal.tsx` | Выполнено + тесты |
| P-05 | P1 | **Оценка готовности к проверке ГИТ и календарь РФ 2026–2027**: индекс по 9 направлениям с приоритетными пробелами и экспортом DOCX/PDF/XLSX на Главной + кнопки предзагрузки праздников РФ 2026/2027 в «Контроле сроков» | `src/services/gitReadinessService.ts`, `src/components/DashboardView.tsx`, `src/services/deadlineService.ts`, `src/components/DeadlineControlView.tsx`, `src/services/__tests__/gitReadinessService.test.ts` | Выполнено + тесты |
| P-06 | P0/P1 | **B2B/ИБ-усиление**: замена `xlsx@0.18.5` на `ooxmlWorkbookService.ts` (`fflate`), защита JSON от prototype pollution, шифрованные бэкапы (`PBKDF2-SHA256` + `AES-256-GCM`), поуровневый журнал аудита (`AuditLogModal`) и документация подписи кода Windows (`signtool.exe`) | `src/services/ooxmlWorkbookService.ts`, `src/services/storageService.ts`, `src/components/BackupModal.tsx`, `src/components/AuditLogModal.tsx`, `src/components/MenuBar.tsx`, `src/components/WindowsPortableModal.tsx`, `src/components/HelpModal.tsx`, `src/App.tsx`, `package.json` | Выполнено + тесты + 0 CVE |

| R-01 | P0 | **Воспроизводимость сборки**: один lock-файл (pnpm), удалён `package-lock.json`, `pnpm-workspace.yaml` для install-скриптов, форматированный `package.json`, `check` без npm, версия 1.4.0 | `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `HANDOFF.md`, `PROJECT_CONTEXT.md`, `DECISIONS.md` | Выполнено (`pnpm install --frozen-lockfile` — 0, 191 тест, сборка) |

| S-01 | P1 | **Дисклеймеры и границы**: пометка «самопроверка» и дисклеймер ГИТ в виджете/модалке/DOCX/PDF/XLSX (лист «Методика»), предупреждение о справочном характере норм 29н/766н, текст ограничений обезличивания ПДн, очистка журнала аудита с подтверждением, безопасный dev-конфиг | `src/services/gitReadinessService.ts`, `src/data/occupationNorms.ts`, `src/components/DashboardView.tsx`, `EmployeeCardModal.tsx`, `LLMStudioModal.tsx`, `AuditLogModal.tsx`, `src/App.tsx`, `vite.config.ts`, `README.md` | Выполнено (196 тестов, `tsc` 0, сборка; проверено в приложении) |

| N-01 | P1 | **Нативный клиент WinForms**: окно без WebView2 и localhost, общий `data/ot_database.json`, каталог модулей `modules.json`, клонирование вкладок, обязательства по событиям, контроль сроков, CSV, бэкапы, `--selftest` (19 проверок) | `native/*`, `build_native_app.ps1`, `README.md`, `HANDOFF.md` | Выполнено (сборка 185 КБ, selftest 19/19, окно и таблицы проверены) |
| N-02 | P2 | **Дизайн нативного клиента**: Liquid Glass + Bento без web-движка — `Glass.cs` (canvas, стекло, карточки, пилюли), bento-сетка «Главной», стеклянные таблицы и панель сроков, тёмный активный этап | `native/Glass.cs`, `native/MainForm.cs`, `native/Views.cs` | Выполнено (скриншоты дашборда и таблицы; selftest 19/19) |
| N-03 | P2 | **Стеклянные модалки, превью вкладок и облегчённый режим**: `GlassForm` (без рамки, перетаскивание, пилюли), `TabPreviewForm` (280 мс, реальные данные), `Ui.Reduced` с сохранением в `settings.visualEffects`, переключатель в сайдбаре | `native/Glass.cs`, `native/Dialogs.cs`, `native/MainForm.cs` | Выполнено (скриншоты модалки, превью и reduced-режима; сборка 200 КБ) |
| N-04 | P1 | **Карточка работника и документы**: `EmployeeCardForm` (чек-лист, «Выполнено», события), `DocxService` (OOXML без библиотек, теги, таблицы, `documents/<Категория>/`, реестр `generatedDocs`), резолвер полей по id/названию колонки, 7 шаблонов в каталоге | `native/Card.cs`, `native/DocxService.cs`, `native/Employees.cs`, `native/modules.json`, `native/Views.cs` | Выполнено (selftest 26/26, DOCX проверен `python-docx`) |
| N-05 | P1 | **Импорт Excel и просмотр DOCX без офисных приложений**: `XlsxReader` (sharedStrings, стили дат, сопоставление колонок), «Импорт Excel» в таблицах, `DocxPreviewForm` (текст из document.xml), проверка `--import-test` | `native/XlsxReader.cs`, `native/Preview.cs`, `native/Views.cs`, `native/Card.cs`, `README.md`, `DECISIONS.md` | Выполнено (xlsx с датами и кириллицей прочитан, DOCX просмотрен, selftest 26/26) |

---

## Повторный аудит и гигиена (2026-11-27)

| ID | Приоритет | Задача | Файлы | Статус |
|---|---|---|---|---|
| A-01 | P2 | **CSV-инъекция в нативном экспорте**: значения вида `=...`, `+...`, `@...` попадали в `.csv` как формулы (Excel их выполняет). Экранирование вынесено в `CsvExport.Escape` с нейтрализацией формул, числовые значения не портятся, добавлено экранирование `\r` | `native/CsvExport.cs`, `native/Views.cs`, `native/Program.cs` | Выполнено (selftest 31/31, сборка 236 КБ) |
| A-02 | P2 | **Синхронизация документации**: 191 тест/20 файлов → 196/21, «7 обязательств при приёме» → 8 требований + приказ (9 обязательств) | `README.md`, `HANDOFF.md`, `PROJECT_CONTEXT.md`, `ROADMAP.md`, `AGENT_HANDOFF_PROMPT.md`, `ИТОГОВЫЙ_ОТЧЁТ.md` | Выполнено |
| A-03 | P3 | **Гигиена репозитория**: удалён незакоммиченный `factory-gate-report.json`, шаблон добавлен в `.gitignore` | `.gitignore` | Выполнено |
| A-04 | P2 | **Рекомендации без правки**: минимальный пароль бэкапа 4 символа, нет блокировки при параллельных окнах браузера, нет CI, dev-цепочка `glob`/`minimatch` (2 moderate, только dev) | `storageService.ts`, `BackupModal.tsx` | **Частично закрыто 2026-11-30**: для веб-бэкапов пароль ≥ 6 симв. (совместимость чтения старых сохранена) и добавлена межвкладочная детекция конфликтов `web-preview` (см. `S2-*`); CI и dev-зависимости workbox без изменений |

### Портативность и офлайн-ядро (2026-11-27)

| ID | Приоритет | Задача | Файлы | Статус |
|---|---|---|---|---|
| A-05 | P0 | **Портативный корень данных**: проверка записи рядом с EXE настоящей пробой, резервная папка `%LOCALAPPDATA%\\OT-Baza`, предупреждение при старте, путь к базе в статусной строке | `native/PortablePaths.cs`, `native/Store.cs`, `native/MainForm.cs`, `native/Program.cs` | Выполнено (проверено `--portable-check`, запуском GUI, переносом папки) |
| A-06 | P0 | **Один экземпляр на папку**: именованный `Mutex` с хешем пути, второе окно закрывается сообщением | `native/PortablePaths.cs`, `native/Program.cs` | Выполнено (второй процесс показывает сообщение, второго окна нет) |
| A-07 | P0 | **Экспорт Excel (.xlsx)** своим OOXML-писателем + кнопка «Экспорт Excel»; даты — датами, числа — числами, «007» и «42,5» — текстом | `native/XlsxWriter.cs`, `native/Views.cs` | Выполнено (проверено `openpyxl` и собственным `XlsxReader`) |
| A-08 | P0 | **Даты из Excel → ISO при импорте** (`27.11.2026` → `2026-11-27`), иначе сроки по импортированным строкам не считаются | `native/DateText.cs`, `native/Views.cs` | Выполнено (проверки в selftest + round-trip) |
| A-09 | P1 | **Надёжная запись базы и дневные бэкапы**: `File.Replace` с повтором и копированием (FAT/exFAT, антивирус), `ot_database_YYYY-MM-DD.json` с ротацией 30 файлов | `native/Store.cs` | Выполнено (selftest: дневная копия создаётся) |
| A-10 | P1 | **Сборка `/platform:anycpu`** (32- и 64-битная Windows) и восстановление BOM в `build_native_app.ps1` | `build_native_app.ps1` | Выполнено (сборка 258 КБ, `--portable-check` exit 0) |
| A-11 | P1 | **Документация портативного сценария**: README «Портативная версия», состав папки, требования, `--portable-check`, что работает без ИИ | `README.md`, `HANDOFF.md` (§4.6), `DECISIONS.md` (§16–18), `AGENT_HANDOFF_PROMPT.md` | Выполнено |

### Рабочее место специалиста в портативном клиенте (2026-11-27)

| ID | Приоритет | Задача | Файлы | Статус |
|---|---|---|---|---|
| A-12 | P0 | **Организации**: несколько юрлиц, переключение активной, карточка 13 реквизитов, достройка вкладок включённых модулей | `native/OrganizationForm.cs`, `native/Store.cs` | Выполнено (selftest: создание/переключение/изоляция данных) |
| A-13 | P0 | **Шаблоны документов**: список встроенных и своих, редактор с тегами, «Сохранить как свой», удаление, формирование DOCX по выбранному работнику | `native/TemplatesForm.cs`, `native/DocxService.cs` | Выполнено (selftest: генерация по своему шаблону) |
| A-14 | P0 | **Нормативная база**: экран 18 требований с событием, модулем, сроком и основанием, поиск | `native/NormsView.cs` | Выполнено (selftest: 18 требований, у всех есть основание) |
| A-15 | P1 | **Синонимы тегов веб-шаблонов** в нативном DOCX (`{Организация_полное}`, `{Генеральный_директор}`, `{ФИО_работника}` и др.) | `native/DocxService.cs` | Выполнено (selftest: подстановка) |
| A-16 | P1 | **Раскладка под масштаб Windows**: окна ограничены рабочим столом, закреплённая нижняя панель, `AutoScaleMode.None`, склонения, демо-режимы `--demo norms/templates/orgs` | `native/MainForm.cs`, `native/Glass.cs`, `native/NormsView.cs`, `native/TemplatesForm.cs` | Выполнено (скриншоты всех экранов) |

| A-17 | P0 | **Импорт готовых .docx-шаблонов**: загрузка бланка Word, подстановка тегов в XML абзаца (в т.ч. разорванных на прогоны), хранение в `templates/`, удаление вместе с шаблоном | `native/DocxTemplateService.cs`, `native/TemplatesForm.cs`, `native/DocxService.cs`, `native/Store.cs` | Выполнено (selftest 61/61, документ проверен разбором XML) |

| A-18 | P0 | **PDF с кириллицей**: свой генератор (A4, переносы, таблицы, страницы), встраивание DejaVuSans из `src/data/cyrillicFont.ts` при сборке, кнопка «Сохранить PDF» в просмотре документа | `native/PdfFont.cs`, `native/PdfWriter.cs`, `native/Preview.cs`, `build_native_app.ps1` | Выполнено (selftest 68/68, PDF открыт в просмотрщике) |

| A-19 | P0 | **Готовность к проверке ГИТ**: 9 направлений/100 баллов по данным базы, экран с подсказками, экспорт PDF и CSV, дисклеймер | `native/GitReadiness.cs`, `native/ReadinessView.cs`, `native/MainForm.cs` | Выполнено (selftest 77/77, экран проверен скриншотом) |

### Единое окно и два стартовых экрана (2026-11-27, UI/UX)

| ID | Приоритет | Задача | Файлы | Статус |
|---|---|---|---|---|
| A-20 | P0 | **Одно окно**: модальные формы (организации, шаблоны, разделы, редактор строки, карточка, просмотр DOCX, подтверждения, справка) открываются листами внутри главного окна; SheetHost, Embedded, тосты, ConfirmForm | 
ative/Widgets.cs, 
ative/Glass.cs, 
ative/MainForm.cs | Выполнено (OPEN_FORMS=1, скриншоты) |
| A-21 | P0 | **Два стартовых экрана**: дашборд юрлица (KPI, сроки, готовность, разделы, организация) и витрина «Все организации» с плитками юрлиц; старт с последнего активного юрлица; переключение и создание юрлица | 
ative/MainForm.cs, 
ative/Store.cs (без изменений схемы) | Выполнено (скриншоты home-*, portfolio-*) |
| A-22 | P0 | **Без горизонтальной прокрутки оболочки**: адаптивная BentoGrid (4→2→1), перенос тулбаров таблиц, удаление ленты вкладок, вертикальная прокрутка вместо горизонтальной | 
ative/Widgets.cs, 
ative/MainForm.cs, 
ative/Views.cs | Выполнено (--layout-check: 0 нарушений на 5 размерах) |
| A-23 | P1 | **Плавность**: кроссфейд экранов, hover-анимации кнопок/карточек, анимация тостов и листов; облегчённый режим отключает анимации | 
ative/Widgets.cs, 
ative/Glass.cs | Выполнено (код + кадры/скриншоты) |
| A-24 | P0 | **Инструкции и понятность**: подсказки на дашбордах, инструкция импорта Excel с ожидаемыми колонками, пустые состояния, подпись поиска, справка F1 (10 разделов), инлайн-валидация редактора строки | 
ative/Views.cs, 
ative/Dialogs.cs, 
ative/MainForm.cs | Выполнено (скриншоты 	able-employees, help, sections) |
| A-25 | P0 | **Добавление раздела**: кнопка «＋ Новый раздел» на виду; экран «Разделы и этапы» с пояснениями, количеством записей, созданием своего раздела и открытием его после создания | 
ative/Dialogs.cs, 
ative/MainForm.cs | Выполнено (скриншот sections) |
| A-26 | P1 | **QA-инструмент --layout-check**: одноразовый запуск, отчёт layout-check.log (SIZE/OPEN_FORMS/HSCROLL_OK/VIOLATIONS), коды 0/1/3 | 
ative/LayoutCheck.cs, 
ative/Program.cs | Выполнено (матрица размеров, позитивный/негативный контроль) |
| A-27 | P2 | **Рекомендация (не сделано)**: перенести пользовательские разделы из data/native_modules.json в ot_database.json (customModules), чтобы они попадали в бэкапы базы; DPI-awareness и тёмная тема — отдельные задачи | 
ative/Store.cs | Ожидает решения владельца |

### Доведение UI после независимого QA (2026-11-27, итерация 2)

| ID | Приоритет | Задача | Файлы | Статус |
|---|---|---|---|---|
| A-28 | P2 | **Единый вид полей ввода**: новый InputField (светлая рамка, голубая при фокусе) в «Организациях», редакторе строки и «Шаблонах» — вместо системных «чёрных» рамок (D4) | 
ative/Widgets.cs, 
ative/OrganizationForm.cs, 
ative/Dialogs.cs, 
ative/TemplatesForm.cs | Выполнено (скриншоты 2-row, 2-orgs-1000) |
| A-29 | P2/P3 | **Подсказки и легенды**: полное значение усечённых ячеек по наведению в 4 таблицах (D8); легенда статусов «Просрочено/Скоро/Выполнено» в «Контроле сроков» (D11) | 
ative/Views.cs, 
ative/NormsView.cs, 
ative/ReadinessView.cs | Выполнено (скриншот 2-deadlines) |
| A-30 | P1 | **Проверка FR-3 перезапуском**: демо-режимы 	wo/	woactive/nim; сценарий «активировали второе юрлицо → перезапуск» — приложение открывается на последнем юрлице, данные второго сохранены | 
ative/MainForm.cs | Выполнено (две перезапускаемые сессии: 2 юрлица, 35 записей, 9 работников; старт на «Второй площадке») |

### Прокрутка модалок и обрезаемые подписи (2026-11-29, задача фабрики `20261129-ot-modal-scroll`)

| ID | Приоритет | Задача | Файлы | Статус |
|---|---|---|---|---|
| U-01 | P1 | **Прокрутка тела модалок**: «Рабочая папка на диске» — единственная модалка без прокрутки (на 740×360 контент выше диалога на 144 px, кнопка «Закрыть» вне вьюпорта и не проходит hit-test), «Связанные данные» — `overflow-y-auto` без ограничения высоты, диалог «Удаление таблицы» — 149 px обрезки и 3 кнопки футера вне экрана. Все три переведены на `bodyScroll`/`bodyClassName` (отступы на слоте, ровно один скролл), подзаголовок и заголовок `AppModal` при усечении получили `title` | `src/components/ui/AppModal.tsx`, `src/components/WorkspaceFolderModal.tsx`, `src/components/MasterJumpDialog.tsx`, `src/App.tsx`, `src/components/__tests__/AppModalScrollContract.test.ts` | Выполнено (независимый Visual QA PASS, 0 дефектов; 262 теста, гейт PASS) |
| U-02 | P2 | **Усиленное предупреждение в «Связанные данные» не показывалось**: `attemptCount` сбрасывался в 1 при каждом открытии, ветка `attemptCount >= 2` была недостижима. Счётчик переведён на составной ключ «юрлицо + столбец» (эфемерный, в БД не пишется), сброс при подтверждённом переходе в мастер | `src/App.tsx` (`handleAttemptEditRelation`), `src/utils/masterJumpAttempts.ts`, `src/utils/__tests__/masterJumpAttempts.test.ts` | Выполнено (`ef38254`; 14 тестов, ревью подтвердило отсутствие утечки между юрлицами) |
| U-03 | P2 | **`TemplatesModal` на 360×400**: заголовок шапки схлопывался до нуля, `h-[90vh]` оставлял подложку снизу, два вложенных скролла; панели (форма/каталог/.DOCX) после открытия были за пределами вьюпорта; редактор стартовал «грязным». Тело на едином скролле, панель прокручивается к себе и получает фокус, `dirty-guard` исправлен, контрасты тёмной темы подняты | `src/components/TemplatesModal.tsx`, `src/components/__tests__/TemplatesModal{Layout,Reveal}Contract.test.ts` | Выполнено (`d60350a`, `a6e777c`; Visual QA D1–D6 закрыты) |
| U-04 | P3 | **Типографика вне шкалы** в 22 файлах (`9/9.5/10/10.5/11.5/12.5/13.5 px`) — приведена к шкале 11/12/13 (103 замены), плотность `DataGrid` перебалансирована под NFR-4 | `src/**` (22 файла), `DESIGN_SYSTEM.md` §3.1 | Выполнено (`4834adc`, `a6e777c`; запрещённых размеров 0, см. §3.1) |
| U-05 | P3 | **`KPI Big Figure`**: спека обещала 28 px, в коде 30 px (`text-3xl`) и 36 px (`text-4xl`, hero `DashboardView`); `text-sm` = 14 px ратифицирован как `legacy-bounded` (49 площадок, новые запрещены) | `DESIGN_SYSTEM.md` §3.1, `factory/runs/20261129-ot-mobile/SPEC.md` (NFR-3) | **Решено 2026-11-29:** оставить 30/36, спеку поправить (амендмент в NFR-3). Правка кода не делалась — 28 px визуально неотличим, а изменение hero потянуло бы ре-ревью Dashboard |

### Комплексные улучшения веб-клиента P0–P3 (2026-11-29)

| ID | Приоритет | Задача | Файлы | Статус |
|---|---|---|---|---|
| R2-P0 | P0 | **Аудит и базовая стабилизация P0**: проверка целостности сохранения, связей, конверсий и сборочного конвейера (`lint`, `test`, `build`) | `src/services/*`, `src/components/*`, `src/App.tsx` | Выполнено |
| R2-P1 | P1 | **Единое дисковое хранение, эргономика таблиц и модалки**: `documentStorageService` поверх `workspaceFolderService` + `localApiClient`; `sticky left` первого столбца, быстрые фильтры сроков/битых связей, `Tab`/`Shift+Tab` и видимые действия в `DataGrid`; единый `bodyScroll` в модалках; синхронизация `Sidebar`/`DashboardView`/`App` | `src/services/documentStorageService.ts`, `src/services/workspaceFolderService.ts`, `src/components/DataGrid.tsx`, `src/components/TemplatesModal.tsx`, `src/components/GeneratedDocsModal.tsx`, `src/components/Sidebar.tsx`, `src/components/DashboardView.tsx`, `src/App.tsx`, тесты `documentStorageService`/`workspaceFolderService`/`NavigationSync`/`AppModalScrollContract` | Выполнено + тесты |
| R2-P2 | P2 | **Визуальная согласованность, `RelationCombobox`, производительность и дубли ключей**: `.lg-bar-blur` (уважение `reduced`/`prefers-reduced-transparency` на барах), замена pill-бейджей на `rounded-md`; портальный поисковый `RelationCombobox`; мемоизация ячеек сроков, индикатор `дубль` мастер-ключей, `isCellLikelyTruncated`; удаление дублей base64 и `min-h-0` в `NormativeDocsModal` | `src/index.css`, `src/components/RelationCombobox.tsx`, `src/components/DataGrid.tsx`, `src/components/TitleBar.tsx`, `src/components/StatusBar.tsx`, `src/components/TabBar.tsx`, `src/components/Sidebar.tsx`, `src/components/MasterDependenciesModal.tsx`, `src/components/DashboardView.tsx`, `src/components/NormativeDocsModal.tsx`, `src/components/__tests__/DataGrid.test.ts` | Выполнено + тесты |
| R2-P3 | P3 | **Очистка `snoozedNotificationKeys` и актуализация справки**: удаление устаревших ключей уведомлений при удалении строк, вкладок и юрлиц (`pruneSnoozedNotificationKeys`, `applyPruneSnoozedNotificationsInSettings`); обновление `HelpModal` и проектной документации | `src/services/deadlineService.ts`, `src/App.tsx`, `src/components/HelpModal.tsx`, `src/services/__tests__/deadlineService.test.ts`, `*.md` | Выполнено (334 теста / 34 файла, `tsc` 0, `vite build` OK) |

### Архитектурная декомпозиция и защита `web-preview` (2026-11-30)

| ID | Приоритет | Задача | Файлы | Статус |
|---|---|---|---|---|
| S2-01 | P0 | **Межвкладочная защита `web-preview` и политика паролей бэкапа**: обнаружение параллельной записи `localStorage` (`WEB_REVISION_KEY`, `BroadcastChannel` + `storage` + `WEB_TAB_CONFLICT` с восстановлением без потери данных), выравнивание `MIN_BACKUP_PASSPHRASE_LENGTH = 6` с обратной совместимостью расшифровки старых архивов | `src/services/storageService.ts`, `src/components/BackupModal.tsx`, `src/services/__tests__/storageService.test.ts` | Выполнено + тесты (`24/24`) |
| S2-02 | P1 | **Декомпозиция `deadlineService.ts` (2736 → 5 строк)**: разбиение на `types.ts`, `calendar.ts`, `cellEvaluation.ts`, `columnConversion.ts`, `notifications.ts` с сохранением фасада реэкспортов | `src/services/deadlineService.ts`, `src/services/deadline/*` | Выполнено (`32/32` в `deadlineService.test.ts`) |
| S2-03 | P1 | **Декомпозиция `DataGrid.tsx` (3600 → 2929 строк)**: вынесены `dataGridCellUtils.ts`, `DataGridToolbar.tsx`, `DataGridPagination.tsx`, `DataGridDialogs.tsx` с сохранением публичных экспортов и контрактов | `src/components/DataGrid.tsx`, `src/components/datagrid/*` | Выполнено (`21/21` в табличных тестах) |
| S2-04 | P1 | **Декомпозиция `App.tsx` (3951 → 2540 строк) и новые UI-тесты**: выделены хуки `usePersistenceEngine`, `useGeneratedDocsActions`, `useObligationActions`, компоненты `RecoveryBanner`, `AppConfirmDialogs` + 5 SSR-тестов | `src/App.tsx`, `src/hooks/*`, `src/components/app/*`, `src/components/__tests__/RecoveryBanner.test.ts` | Выполнено + тесты (`5/5`) |
| S2-05 | P1 | **Пересборка офлайн/PWA-артефактов и синхронизация документации**: `build_native_windows.py --skip-native` (`dist/`, `dist-offline/`, `public/app.html`) и обновление `DECISIONS`/`TASKS`/`ROADMAP`/`PROJECT_CONTEXT`/`HANDOFF`/`README`/`AGENT_HANDOFF_PROMPT` | `public/app.html`, `dist/`, `dist-offline/`, `*.md` | Выполнено (**341 тест / 35 файлов**, `tsc` 0, `vite build` OK) |

### Нативная Rust-версия (2026-12-24, релиз v2.0.0)

| ID | Приоритет | Задача | Файлы | Статус |
|---|---|---|---|---|
| RUST-01 | P0 | Каркас Rust-проекта (eframe/egui, зависимости, `modules.json`/`initial_db.json` встроены) | `rust/Cargo.toml`, `rust/Cargo.lock`, `rust/assets/*`, `rust/src/catalog.rs` | Выполнено |
| RUST-02 | P0 | Модель данных и Store: совместимый JSON, атомарная запись `.tmp`→rename, бэкапы: до 30 копий, portable/`%LOCALAPPDATA%` путь | `rust/src/model.rs`, `rust/src/store.rs` | Выполнено |
| RUST-03 | P1 | Бизнес-логика: даты, расчёт сроков (дни/месяцы/годы), готовность к проверке | `rust/src/dates.rs`, `rust/src/obligations.rs`, `rust/src/readiness.rs` | Выполнено + 3 теста |
| RUST-04 | P1 | Документы и таблицы: DOCX (простой), PDF (Helvetica/транслит), XLSX импорт/экспорт, CSV экспорт | `rust/src/documents.rs`, `rust/src/pdf_gen.rs`, `rust/src/xlsx_io.rs`, `rust/src/csv_export.rs` | Выполнено (ограничения зафиксированы) |
| RUST-05 | P1 | GUI: Дашборд, Сроки, Готовность, Организации, таблицы модулей (CRUD/поиск), Шаблоны/документы, Профиль; диалоги редактирования/подтверждения | `rust/src/app.rs` | Выполнено |
| RUST-06 | P1 | Сборка и проверки: `cargo test` 3 passed, `cargo check`, `cargo build --release`; `.gitignore` для `rust/target/`, `rust/build.log`, `rust/release-dist/` | `rust/Cargo.toml`, `.gitignore` | Выполнено |
| RUST-07 | P1 | Сохранение предыдущей версии (тег `v1.4.0`, ветка `backup/pre-rust`) и публикация релиза `v2.0.0` с `ot-baza-windows-x64.zip` | git, GitHub Releases | Выполнено |
| RUST-08 | P2 | Двуязычная документация RU+EN (README, CHANGELOG, release notes, rust/README) и обновление проектных доков | `README.md`, `CHANGELOG.md`, `docs/RELEASES/*`, `rust/README.md`, проектные `*.md` | Выполнено |
| RUST-09 | P2 | Следующий этап: теги в `.docx`-шаблонах, кириллический шрифт PDF, редактор шаблонов, реестр нормативов, аудит, ИИ-студия, импорт CSV | `rust/src/*` | Запланировано (вне v2.0.0) |

### Паритет функциональности Rust-версии (v2.1.0, 2026-12-24)

| ID | Приоритет | Задача | Файлы | Статус |
|---|---|---|---|---|
| RUST-10 | P0 | Теги и контекст (нормализация, синонимы, системные/пользовательские теги) | `rust/src/tags.rs` | Выполнено + 4 теста |
| RUST-11 | P0 | DOCX: импорт `.docx`-бланков, подстановка тегов в XML с разорванными прогонами, текстовые шаблоны, имена файлов, реестр `generatedDocs` | `rust/src/docx.rs`, `rust/src/documents.rs` | Выполнено + 4 теста |
| RUST-12 | P0 | Кириллический PDF со встроенным DejaVu Sans | `rust/src/pdf_gen.rs`, `rust/assets/DejaVuSans.ttf` | Выполнено + тест |
| RUST-13 | P0 | Импорт CSV (UTF-8/Windows-1251, разделители, кавычки, заголовки/позиции) + кнопка в модулях | `rust/src/csv_import.rs`, `rust/src/app.rs` | Выполнено + 4 теста |
| RUST-14 | P0 | Движок обязательств (события, правила, СОУТ-класс, периодичность, идемпотентность, закрытие/переоткрытие/пропуск) и экран | `rust/src/obligations_engine.rs`, `rust/src/ui_obligations.rs` | Выполнено + 5 тестов |
| RUST-15 | P1 | Журнал аудита (изменения было→стало, лимит 1000, фильтры, очистка) и интеграция во все мутации | `rust/src/audit.rs`, `rust/src/ui_audit.rs`, `rust/src/app.rs` | Выполнено + 2 теста |
| RUST-16 | P1 | Редактор шаблонов и тегов, генерация по записи, реестр документов | `rust/src/ui_templates.rs` | Выполнено |
| RUST-17 | P1 | Нормативная база: требования (правила) и документы (встроенные + вложения) | `rust/src/ui_normatives.rs`, `rust/assets/normative_docs.json` | Выполнено + тест |
| RUST-18 | P1 | LLM-студия: 11 провайдеров, проверка соединения, генерация, маскирование ПДн, история, DOCX | `rust/src/llm.rs`, `rust/src/ui_llm.rs` | Выполнено + 4 теста (mock HTTP) |
| RUST-19 | P1 | Интеграция GUI (новые экраны, дашборд-счётчики, фоновые операции) и headless UI-smoke | `rust/src/app.rs`, `rust/src/main.rs` | Выполнено + 1 smoke-тест |
| RUST-20 | P1 | Двуязычные документы v2.1.0, релизный zip, GitHub Release `v2.1.0` | `rust/README.md`, `CHANGELOG.md`, `docs/RELEASES/v2.1.0.md`, проектные `*.md` | Выполнено |

### Автоматизация СИЗ, МО/ПСО, СОУТ, шаблонов и нормокомплекта (v2.2.0, 2026-12-26)

| ID | Приоритет | Задача | Файлы | Статус |
|---|---|---|---|---|
| RUST-21 | P0 | Импорт `Exel.xlsm` (СПИСОК + ДАННЫЕ) с обновлением/заменой без изменения источника | `rust/src/excel_import.rs` | Выполнено |
| RUST-22 | P0 | Встроенные обезличенные DOCX-бланки (8), полный контекст тегов, пакетная генерация 1:1 с макросом | `rust/assets/templates/`, `builtin_templates.rs`, `tags.rs`, `docgen.rs` | Выполнено |
| RUST-23 | P0 | Движок и экран СИЗ: приход/выдача/возврат/списание, остатки, сроки | `rust/src/ppe.rs`, `ui_ppe.rs` | Выполнено |
| RUST-24 | P0 | Контроль МО/ПСО и СОУТ, направления и отметки осмотров, журнал | `rust/src/medical.rs`, `sout.rs`, `ui_health.rs` | Выполнено |
| RUST-25 | P1 | Напоминания о сроках (раздел + окно при запуске) | `rust/src/reminders.rs`, `ui_health.rs` | Выполнено |
| RUST-26 | P1 | Многолистовой Excel-экспорт всех таблиц и реестров | `rust/src/xlsx_io.rs` | Выполнено |
| RUST-27 | P1 | LLM «Нормокомплект» (33 вида, очередь, прогресс/стоп, маскирование, журнал) | `rust/src/normative_kit.rs`, `ui_norm_kit.rs` | Выполнено |
| RUST-28 | P2 | CLI, тесты (50 passed), release EXE/ZIP, документация RU+EN, GitHub Release v2.2.0 | `rust/src/cli.rs`, `README`, `CHANGELOG`, `docs/RELEASES/v2.2.0.md` | Выполнено |
