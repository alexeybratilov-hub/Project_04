# История изменений / Changelog

Формат основан на [Keep a Changelog](https://keepachangelog.com/), версии — [SemVer](https://semver.org/).
Bilingual: русский раздел, затем English.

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
