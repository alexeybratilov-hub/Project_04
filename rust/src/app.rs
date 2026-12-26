use crate::catalog::Catalog;
use crate::dates;
use crate::model::{self, Obj};
use crate::obligations;
use crate::readiness;
use crate::store::Store;
use crate::{csv_export, documents, pdf_gen, xlsx_io};
use eframe::egui;
use serde_json::{Map, Value};
use std::path::PathBuf;

#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Screen {
    Dashboard,
    Reminders,
    Deadlines,
    Obligations,
    Readiness,
    Organizations,
    Ppe,
    Med,
    Sout,
    DocGen,
    Module(String), // module id
    Templates,
    GeneratedDocs,
    Normatives,
    AuditLog,
    LlmStudio,
    Settings,
}

pub struct OtApp {
    pub(crate) store: Store,
    pub(crate) screen: Screen,
    pub(crate) status: String,
    pub(crate) search: String,
    pub(crate) selected_row: Option<usize>,
    pub(crate) edit_row: Option<Obj>,
    pub(crate) edit_row_is_new: bool,
    pub(crate) edit_tab_id: String,
    pub(crate) show_org_form: bool,
    pub(crate) org_form: OrgForm,
    pub(crate) confirm_delete: Option<(String, String)>, // (tab_id, row_id)
    pub(crate) import_status: String,
    pub(crate) obl_ui: crate::ui_obligations::ObligationsUi,
    pub(crate) tpl_ui: crate::ui_templates::TemplatesUi,
    pub(crate) norm_ui: crate::ui_normatives::NormativesUi,
    pub(crate) audit_ui: crate::ui_audit::AuditUi,
    pub(crate) llm_ui: crate::ui_llm::LlmUi,
    pub(crate) ppe_ui: crate::ui_ppe::PpeUi,
    pub(crate) health_ui: crate::ui_health::HealthUi,
    pub(crate) docgen_ui: crate::ui_docgen::DocgenUi,
    pub(crate) reminders_popup_checked: bool,
    pub(crate) reminders_popup_open: bool,
}

#[derive(Default, Clone)]
struct OrgForm {
    edit_id: Option<String>,
    short_name: String,
    full_name: String,
    inn: String,
    ogrn: String,
    director: String,
    address: String,
}

impl OtApp {
    pub fn new(cc: &eframe::CreationContext<'_>) -> Self {
        let catalog = Catalog::load_embedded();
        let store = match Store::open(catalog.clone()) {
            Ok(s) => s,
            Err(_e) => {
                let fallback = Store::open_at(catalog.clone(), std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")));
                match fallback {
                    Ok(s) => s,
                    Err(_) => {
                        let tmp = std::env::temp_dir().join("ot-baza");
                        Store::open_at(catalog, tmp).expect("store")
                    }
                }
            }
        };
        // Подгоняем окно под доступный монитор (важно при масштабе 150–200 %: фиксированные 1400×860
        // оказываются больше рабочего стола и нижние панели/отчёт оказываются за экраном).
        if let Some(mon) = cc.egui_ctx.input(|i| i.viewport().monitor_size) {
            if mon.x > 1.0 && mon.y > 1.0 {
                let w = (mon.x * 0.94).clamp(980.0, 1400.0);
                let h = (mon.y * 0.88).clamp(600.0, 860.0);
                cc.egui_ctx.send_viewport_cmd(egui::ViewportCommand::MinInnerSize(egui::vec2(960.0, 600.0)));
                cc.egui_ctx.send_viewport_cmd(egui::ViewportCommand::InnerSize(egui::vec2(w, h)));
                if let Some(cmd) = egui::ViewportCommand::center_on_screen(&cc.egui_ctx) { cc.egui_ctx.send_viewport_cmd(cmd); }
            }
        }
        Self::from_store(store)
    }

    pub(crate) fn from_store(store: Store) -> Self {
        Self {
            store,
            screen: Screen::Dashboard,
            status: "Готово".into(),
            search: String::new(),
            selected_row: None,
            edit_row: None,
            edit_row_is_new: false,
            edit_tab_id: String::new(),
            show_org_form: false,
            org_form: OrgForm::default(),
            confirm_delete: None,
            import_status: String::new(),
            obl_ui: Default::default(),
            tpl_ui: Default::default(),
            norm_ui: Default::default(),
            audit_ui: Default::default(),
            llm_ui: Default::default(),
            ppe_ui: Default::default(),
            health_ui: Default::default(),
            docgen_ui: Default::default(),
            reminders_popup_checked: false,
            reminders_popup_open: false,
        }
    }

    pub(crate) fn active_entity(&self) -> Option<Obj> { self.store.active_entity() }

    pub(crate) fn active_profile(&self) -> Obj {
        self.active_entity().and_then(|e| e.get("profile").cloned()).and_then(|v| v.as_object().cloned()).unwrap_or_default()
    }

    fn org_name(&self) -> String {
        let n = self.org_short_name();
        if n.trim().is_empty() { "Организация не выбрана".into() } else { n }
    }

    pub(crate) fn org_short_name(&self) -> String {
        let p = self.active_profile();
        let s = model::s(p.get("shortName"));
        if !s.trim().is_empty() { return s; }
        let f = model::s(p.get("fullName"));
        if !f.trim().is_empty() { return f; }
        String::new()
    }

    pub(crate) fn set_status(&mut self, msg: impl Into<String>) { self.status = msg.into(); }

    pub(crate) fn save(&mut self) {
        match self.store.save() {
            Ok(_) => self.set_status("Сохранено"),
            Err(e) => self.set_status(format!("Ошибка сохранения: {}", e)),
        }
    }

    fn current_tab(&self) -> Option<Obj> {
        let module_id = match &self.screen { Screen::Module(id) => id.clone(), _ => return None };
        let ent = self.active_entity()?;
        // find by moduleId
        let tabs = model::arr(ent.get("tabs"));
        for t in tabs {
            if let Some(to) = t.as_object() {
                if model::s(to.get("moduleId")) == module_id { return Some(to.clone()); }
            }
        }
        None
    }

    fn current_tab_id(&self) -> Option<String> {
        self.current_tab().and_then(|t| t.get("id").and_then(|v| v.as_str().map(|s| s.to_string())))
    }

    pub(crate) fn module_title(&self, module_id: &str) -> String {
        self.store.catalog.module(module_id).map(|m| m.title.clone()).unwrap_or_else(|| module_id.to_string())
    }

    fn open_add_row(&mut self) {
        if let Some(tab) = self.current_tab() {
            let tab_id = model::s(tab.get("id"));
            let cols = model::columns(&tab);
            let mut row = Map::new();
            row.insert("id".into(), Value::String(model::new_id("row")));
            for c in &cols {
                let id = model::s(c.get("id"));
                if !id.is_empty() { row.insert(id, Value::String(String::new())); }
            }
            self.edit_row = Some(row);
            self.edit_row_is_new = true;
            self.edit_tab_id = tab_id;
        }
    }

    pub(crate) fn open_edit_row(&mut self, row: Obj) {
        if let Some(tab) = self.current_tab() {
            self.edit_tab_id = model::s(tab.get("id"));
            self.edit_row = Some(row);
            self.edit_row_is_new = false;
        }
    }

    fn commit_edit_row(&mut self) {
        let (row, is_new, tab_id) = match (self.edit_row.clone(), self.edit_row_is_new, self.edit_tab_id.clone()) {
            (Some(r), n, t) if !t.is_empty() => (r, n, t),
            _ => return,
        };
        let res = self.store.update_active_entity(|ent| {
            let mut info: Option<(String, String, String, Vec<crate::audit::AuditChange>)> = None;
            {
                let tabs = ent.get_mut("tabs").and_then(|v| v.as_array_mut());
                if let Some(tabs) = tabs {
                    for t in tabs.iter_mut() {
                        let to = match t.as_object_mut() { Some(x) => x, None => continue };
                        if model::s(to.get("id")) != tab_id { continue; }
                        let tab_name = model::s(to.get("name"));
                        let cols = model::columns(to);
                        let row_name = model::display_name(&row, &cols);
                        let rows = to.entry("rows".to_string()).or_insert_with(|| Value::Array(vec![])).as_array_mut().unwrap();
                        if is_new {
                            rows.push(Value::Object(row.clone()));
                            info = Some((tab_name, row_name, "Добавлена запись".into(), vec![]));
                        } else {
                            let rid = model::s(row.get("id"));
                            if let Some(pos) = rows.iter().position(|r| model::s(r.get("id")) == rid) {
                                let old = rows[pos].as_object().cloned();
                                let changes = crate::audit::diff_row(old.as_ref(), &row, &cols);
                                rows[pos] = Value::Object(row.clone());
                                info = Some((tab_name, row_name, "Изменена запись".into(), changes));
                            }
                        }
                        break;
                    }
                }
            }
            if let Some((tab_name, row_name, summary, changes)) = info {
                crate::audit::append_audit(ent, if is_new { "create" } else { "update" }, &tab_id, &tab_name, &model::s(row.get("id")), &row_name, &summary, changes);
            }
        });
        match res {
            Ok(_) => { self.set_status("Запись сохранена"); self.edit_row = None; }
            Err(e) => self.set_status(format!("Ошибка: {}", e)),
        }
    }

    fn delete_row(&mut self, tab_id: &str, row_id: &str) {
        let tid = tab_id.to_string();
        let rid = row_id.to_string();
        let res = self.store.update_active_entity(|ent| {
            let mut info: Option<(String, String, Option<Obj>, Vec<crate::audit::AuditChange>)> = None;
            {
                let tabs = ent.get_mut("tabs").and_then(|v| v.as_array_mut());
                if let Some(tabs) = tabs {
                    for t in tabs.iter_mut() {
                        let to = match t.as_object_mut() { Some(x) => x, None => continue };
                        if model::s(to.get("id")) != tid { continue; }
                        let tab_name = model::s(to.get("name"));
                        let cols = model::columns(to);
                        let rows = to.entry("rows".to_string()).or_insert_with(|| Value::Array(vec![])).as_array_mut().unwrap();
                        let old = rows.iter().position(|r| model::s(r.get("id")) == rid).and_then(|pos| rows[pos].as_object().cloned());
                        let row_name = old.as_ref().map(|o| model::display_name(o, &cols)).unwrap_or_else(|| rid.clone());
                        let changes: Vec<crate::audit::AuditChange> = old.as_ref().map(|o| cols.iter().filter_map(|c| {
                            let id = model::s(c.get("id"));
                            let val = model::s(o.get(&id));
                            if val.is_empty() { None } else {
                                let field = { let n = model::s(c.get("name")); if n.is_empty() { id.clone() } else { n } };
                                Some(crate::audit::AuditChange::new(field, val, ""))
                            }
                        }).collect()).unwrap_or_default();
                        rows.retain(|r| model::s(r.get("id")) != rid);
                        info = Some((tab_name, row_name, old, changes));
                        break;
                    }
                }
            }
            if let Some((tab_name, row_name, _old, changes)) = info {
                crate::audit::append_audit(ent, "delete", &tid, &tab_name, &rid, &row_name, "Удалена запись", changes);
            }
        });
        match res { Ok(_) => self.set_status("Запись удалена"), Err(e) => self.set_status(format!("Ошибка: {}", e)) }
        self.confirm_delete = None;
        self.selected_row = None;
    }

    fn export_current_csv(&mut self) {
        let tab = match self.current_tab() { Some(t) => t, None => { self.set_status("Нет активной таблицы"); return; } };
        let name = model::s(tab.get("name"));
        let mut dialog = rfd::FileDialog::new().set_file_name(format!("{}.csv", name));
        if let Some(path) = dialog.save_file() {
            match csv_export::export_tab_csv(&tab, &path) {
                Ok(_) => self.set_status(format!("Экспортировано: {}", path.display())),
                Err(e) => self.set_status(format!("Ошибка экспорта: {}", e)),
            }
        }
    }

    fn export_current_xlsx(&mut self) {
        let tab = match self.current_tab() { Some(t) => t, None => { self.set_status("Нет активной таблицы"); return; } };
        let name = model::s(tab.get("name"));
        let dialog = rfd::FileDialog::new().set_file_name(format!("{}.xlsx", name));
        if let Some(path) = dialog.save_file() {
            match xlsx_io::export_tab_xlsx(&tab, &path) {
                Ok(_) => self.set_status(format!("Экспортировано: {}", path.display())),
                Err(e) => self.set_status(format!("Ошибка экспорта: {}", e)),
            }
        }
    }

    fn import_xlsx(&mut self) {
        let tab = match self.current_tab() { Some(t) => t, None => { self.set_status("Нет активной таблицы"); return; } };
        let tab_id = model::s(tab.get("id"));
        let cols = model::columns(&tab);
        let dialog = rfd::FileDialog::new().add_filter("Excel", &["xlsx"]);
        let path = match dialog.pick_file() { Some(p) => p, None => return };
        match xlsx_io::import_xlsx_rows(&path, &cols) {
            Ok(new_rows) => {
                let n = new_rows.len();
                let res = self.store.update_active_entity(|ent| {
                    let mut tab_name = String::new();
                    {
                        let tabs = ent.get_mut("tabs").and_then(|v| v.as_array_mut());
                        if let Some(tabs) = tabs {
                            for t in tabs.iter_mut() {
                                let to = match t.as_object_mut() { Some(x) => x, None => continue };
                                if model::s(to.get("id")) != tab_id { continue; }
                                tab_name = model::s(to.get("name"));
                                let rows = to.entry("rows".to_string()).or_insert_with(|| Value::Array(vec![])).as_array_mut().unwrap();
                                for r in &new_rows { rows.push(r.clone()); }
                                break;
                            }
                        }
                    }
                    crate::audit::append_audit(ent, "import", &tab_id, &tab_name, "", "", &format!("Импорт XLSX: добавлено строк — {}", n), vec![]);
                });
                match res { Ok(_) => self.set_status(format!("Импортировано строк: {}", n)), Err(e) => self.set_status(format!("Ошибка: {}", e)) }
            }
            Err(e) => self.set_status(format!("Ошибка импорта: {}", e)),
        }
    }

    fn import_csv(&mut self) {
        let tab = match self.current_tab() { Some(t) => t, None => { self.set_status("Нет активной таблицы"); return; } };
        let tab_id = model::s(tab.get("id"));
        let cols = model::columns(&tab);
        let dialog = rfd::FileDialog::new().add_filter("CSV / TXT", &["csv", "txt"]);
        let path = match dialog.pick_file() { Some(p) => p, None => return };
        let bytes = match std::fs::read(&path) { Ok(b) => b, Err(e) => { self.set_status(format!("Ошибка чтения CSV: {}", e)); return; } };
        match crate::csv_import::import_rows_from_csv(&bytes, &cols) {
            Ok(rep) => {
                let n = rep.rows.len();
                let rows = rep.rows.clone();
                let summary = format!("Импорт CSV: добавлено строк — {} (разделитель '{}', {})", n, if rep.delimiter == '\t' { "tab".to_string() } else { rep.delimiter.to_string() }, rep.encoding);
                let res = self.store.update_active_entity(|ent| {
                    let mut tab_name = String::new();
                    {
                        let tabs = ent.get_mut("tabs").and_then(|v| v.as_array_mut());
                        if let Some(tabs) = tabs {
                            for t in tabs.iter_mut() {
                                let to = match t.as_object_mut() { Some(x) => x, None => continue };
                                if model::s(to.get("id")) != tab_id { continue; }
                                tab_name = model::s(to.get("name"));
                                crate::csv_import::merge_rows_into_tab(to, &rows);
                                break;
                            }
                        }
                    }
                    crate::audit::append_audit(ent, "import", &tab_id, &tab_name, "", "", &summary, vec![]);
                });
                match res {
                    Ok(_) => self.set_status(format!("{}; сопоставлено колонок: {}", summary, rep.header_matched)),
                    Err(e) => self.set_status(format!("Ошибка сохранения импорта: {}", e)),
                }
            }
            Err(e) => self.set_status(format!("Ошибка импорта CSV: {}", e)),
        }
    }
}
impl OtApp {
    pub(crate) fn ui_root(&mut self, ctx: &egui::Context) {
        let rem_urgent = self.active_entity().map(|e| {
            let r = crate::reminders::collect_reminders(&e, &self.store.catalog, dates::today());
            let (o, s, _) = crate::reminders::counts(&r);
            o + s
        }).unwrap_or(0);
        egui::TopBottomPanel::top("top").show(ctx, |ui| {
            ui.horizontal(|ui| {
                ui.heading("ОТ-База");
                ui.separator();
                ui.label("Организация:");
                let name = self.org_name();
                egui::ComboBox::from_id_salt("org_combo")
                    .selected_text(name)
                    .show_ui(ui, |ui| {
                        let entities = self.store.entities();
                        let active = self.store.active_entity_id();
                        let mut switch_to: Option<String> = None;
                        for e in &entities {
                            let id = model::s(e.get("id"));
                            let p = model::obj(e.get("profile"));
                            let label = {
                                let s = model::s(p.get("shortName"));
                                if s.trim().is_empty() { model::s(p.get("fullName")) } else { s }
                            };
                            if ui.selectable_label(id == active, label).clicked() {
                                switch_to = Some(id);
                            }
                        }
                        if let Some(id) = switch_to {
                            match self.store.switch_entity(&id) { Ok(_) => self.set_status("Организация переключена"), Err(e) => self.set_status(format!("Ошибка: {}", e)) }
                        }
                    });
                if ui.button("Организации…").clicked() { self.screen = Screen::Organizations; }
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if ui.button("Сохранить").clicked() { self.save(); }
                    ui.label(format!("Данные: {}", self.store.db_path.display()));
                });
            });
        });

        egui::TopBottomPanel::bottom("status").show(ctx, |ui| {
            ui.horizontal(|ui| {
                ui.label(&self.status);
            });
        });

        egui::SidePanel::left("nav").resizable(true).default_width(260.0).show(ctx, |ui| {
            ui.heading("Разделы");
            ui.separator();
            if ui.selectable_label(self.screen == Screen::Dashboard, "🏠 Главная").clicked() { self.screen = Screen::Dashboard; }
            if ui.selectable_label(self.screen == Screen::Reminders, format!("🔔 Напоминания ({})", rem_urgent)).clicked() { self.screen = Screen::Reminders; }
            if ui.selectable_label(self.screen == Screen::Deadlines, "⏱ Контроль сроков").clicked() { self.screen = Screen::Deadlines; }
            if ui.selectable_label(self.screen == Screen::Obligations, "📋 Обязательства").clicked() { self.screen = Screen::Obligations; }
            if ui.selectable_label(self.screen == Screen::Readiness, "✅ Готовность к проверке").clicked() { self.screen = Screen::Readiness; }
            ui.separator();
            ui.label("СИЗ, медосмотры, СОУТ");
            if ui.selectable_label(self.screen == Screen::Ppe, "🦺 СИЗ: приём, учёт, выдача").clicked() { self.screen = Screen::Ppe; }
            if ui.selectable_label(self.screen == Screen::Med, "🩺 Медосмотры и МО").clicked() { self.screen = Screen::Med; }
            if ui.selectable_label(self.screen == Screen::Sout, "📊 СОУТ и гарантии").clicked() { self.screen = Screen::Sout; }
            if ui.selectable_label(self.screen == Screen::DocGen, "📦 Пакетная генерация документов").clicked() { self.screen = Screen::DocGen; }
            ui.separator();
            ui.label("Документы и контроль");
            if ui.selectable_label(self.screen == Screen::Templates, "📄 Шаблоны").clicked() { self.screen = Screen::Templates; }
            if ui.selectable_label(self.screen == Screen::GeneratedDocs, "📁 Документы").clicked() { self.screen = Screen::GeneratedDocs; }
            if ui.selectable_label(self.screen == Screen::Normatives, "📚 Нормативная база").clicked() { self.screen = Screen::Normatives; }
            if ui.selectable_label(self.screen == Screen::AuditLog, "🕘 Журнал изменений").clicked() { self.screen = Screen::AuditLog; }
            if ui.selectable_label(self.screen == Screen::LlmStudio, "🤖 LLM-студия").clicked() { self.screen = Screen::LlmStudio; }
            if ui.selectable_label(self.screen == Screen::Organizations, "🏢 Организации").clicked() { self.screen = Screen::Organizations; }
            if ui.selectable_label(self.screen == Screen::Settings, "⚙ Профиль / настройки").clicked() { self.screen = Screen::Settings; }
            ui.separator();
            ui.label("Модули (таблицы)");
            egui::ScrollArea::vertical().max_height(190.0).id_salt("nav_modules_scroll").show(ui, |ui| {
                let modules = self.store.catalog.modules.clone();
                for m in &modules {
                    if matches!(m.id.as_str(), "ppe" | "medical" | "sout") { continue; }
                    let selected = matches!(&self.screen, Screen::Module(id) if id == &m.id);
                    let label = if m.base { format!("• {}", m.title) } else { m.title.clone() };
                    if ui.selectable_label(selected, label).clicked() {
                        self.screen = Screen::Module(m.id.clone());
                        self.selected_row = None;
                        self.search.clear();
                    }
                }
            });
            ui.separator();
            ui.label("Данные и Excel");
            if ui.button("📥 Импорт Exel.xlsm").clicked() { self.import_excel_workbook(); }
            if ui.button("📊 Экспорт всех таблиц в Excel").clicked() { self.export_all_xlsx(); }
            if ui.button("📂 Папка данных").clicked() { let _ = open::that(&self.store.data_root); }
        });

        egui::CentralPanel::default().show(ctx, |ui| {
            match self.screen.clone() {
                Screen::Dashboard => self.ui_dashboard(ui),
                Screen::Reminders => self.ui_reminders(ui),
                Screen::Deadlines => self.ui_deadlines(ui),
                Screen::Obligations => self.ui_obligations(ui),
                Screen::Readiness => self.ui_readiness(ui),
                Screen::Organizations => self.ui_organizations(ui),
                Screen::Ppe => self.ui_ppe(ui),
                Screen::Med => self.ui_med(ui),
                Screen::Sout => self.ui_sout(ui),
                Screen::DocGen => self.ui_docgen(ui),
                Screen::Module(module_id) => self.ui_module(ui, &module_id),
                Screen::Templates => self.ui_templates_full(ui),
                Screen::GeneratedDocs => self.ui_generated_docs_full(ui),
                Screen::Normatives => self.ui_normatives(ui),
                Screen::AuditLog => self.ui_audit(ui),
                Screen::LlmStudio => self.ui_llm_studio(ui),
                Screen::Settings => self.ui_settings(ui),
            }
        });

        self.ui_edit_row_window(ctx);
        self.ui_confirm_delete(ctx);
        self.ui_reminders_popup(ctx);
    }
}

impl eframe::App for OtApp {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        self.poll_normative_batch(ctx);
        self.ui_root(ctx);
    }
}

impl OtApp {
    fn ui_dashboard(&mut self, ui: &mut egui::Ui) {
        ui.heading("Главная");
        ui.label(format!("Организация: {}", self.org_name()));
        ui.separator();
        let ent = match self.active_entity() { Some(e) => e, None => { ui.label("Нет активной организации."); return; } };
        let tabs = model::arr(ent.get("tabs"));
        let total_rows: usize = tabs.iter().map(|t| model::arr(t.get("rows")).len()).sum();
        let modules_count = self.store.catalog.modules.len();

        ui.horizontal(|ui| {
            ui.group(|ui| { ui.vertical(|ui| { ui.label("Модулей"); ui.heading(format!("{}", modules_count)); }); });
            ui.group(|ui| { ui.vertical(|ui| { ui.label("Записей всего"); ui.heading(format!("{}", total_rows)); }); });
            let reminders = crate::reminders::collect_reminders(&ent, &self.store.catalog, dates::today());
            let (overdue, soon, _) = crate::reminders::counts(&reminders);
            ui.group(|ui| { ui.vertical(|ui| { ui.label("Просрочено"); ui.colored_label(egui::Color32::RED, format!("{}", overdue)); }); });
            ui.group(|ui| { ui.vertical(|ui| { ui.label("Скоро срок"); ui.colored_label(egui::Color32::from_rgb(200,120,0), format!("{}", soon)); }); });
            let obs = model::arr(ent.get("employeeObligations"));
            let pending_count = obs.iter().filter(|o| model::s(o.get("status")) == "pending").count();
            let overdue_obs = obs.iter().filter(|o| { let oo = model::obj(Some(o)); model::s(oo.get("status")) == "pending" && crate::obligations_engine::days_left(&oo, dates::today()) < 0 }).count();
            ui.group(|ui| { ui.vertical(|ui| { ui.label("Обязательств в работе"); ui.heading(format!("{}", pending_count)); }); });
            ui.group(|ui| { ui.vertical(|ui| { ui.label("Просрочено обязательств"); if overdue_obs > 0 { ui.colored_label(egui::Color32::RED, format!("{}", overdue_obs)); } else { ui.heading("0"); } }); });
        });

        ui.add_space(10.0);
        ui.label("Быстрый переход:");
        ui.horizontal_wrapped(|ui| {
            for (label, scr) in [("СИЗ: учёт и выдача", Screen::Ppe), ("Медосмотры и МО", Screen::Med), ("СОУТ и гарантии", Screen::Sout), ("Напоминания", Screen::Reminders), ("Пакетная генерация", Screen::DocGen), ("Шаблоны", Screen::Templates), ("Сотрудники (таблица)", Screen::Module("employees".into())), ("Штатное расписание", Screen::Module("staffing".into())), ("LLM-студия", Screen::LlmStudio)] {
                if ui.button(label).clicked() { self.screen = scr; }
            }
        });

        ui.add_space(10.0);
        ui.separator();
        ui.label("Ближайшие сроки и напоминания:");
        let ent2 = self.active_entity().unwrap_or_default();
        let reminders = crate::reminders::collect_reminders(&ent2, &self.store.catalog, dates::today());
        egui::ScrollArea::vertical().max_height(260.0).id_salt("dashboard_reminders").show(ui, |ui| {
            for r in reminders.iter().take(12) {
                let color = match r.status.as_str() { "overdue" => egui::Color32::RED, "soon" => egui::Color32::from_rgb(200,120,0), _ => egui::Color32::from_rgb(160,80,0) };
                let status = match r.status.as_str() { "overdue" => "ПРОСРОЧЕНО", "soon" => "СКОРО", _ => "ВНИМАНИЕ" };
                ui.horizontal_wrapped(|ui| {
                    ui.colored_label(color, status);
                    ui.strong(&r.title);
                    if let Some(due) = r.due { ui.label(format!("до {}", dates::fmt_date(due))); }
                    if let Some(d) = r.days_left { ui.colored_label(color, if d < 0 { format!("(просрочено на {} дн.)", -d) } else { format!("(осталось {} дн.)", d) }); }
                });
            }
            if reminders.is_empty() { ui.label("Нет напоминаний. Заполните сроки в разделах СИЗ, медосмотров, СОУТ или даты в таблицах."); }
        });
    }


}
impl OtApp {
    fn ui_deadlines(&mut self, ui: &mut egui::Ui) {
        ui.heading("Сроки и обязательства");
        ui.label("Контроль сроков по датам из модулей (периодичность берётся из настройки колонки).");
        ui.separator();
        let ent = match self.active_entity() { Some(e) => e, None => { ui.label("Нет активной организации."); return; } };
        let items = obligations::collect_deadlines(&ent, &self.store.catalog);
        let overdue = items.iter().filter(|d| d.status == "overdue").count();
        let soon = items.iter().filter(|d| d.status == "soon").count();
        ui.horizontal(|ui| {
            ui.label(format!("Всего: {}", items.len()));
            ui.colored_label(egui::Color32::RED, format!("Просрочено: {}", overdue));
            ui.colored_label(egui::Color32::from_rgb(200,120,0), format!("Скоро: {}", soon));
        });
        ui.separator();
        egui::ScrollArea::both().auto_shrink([false,false]).show(ui, |ui| {
            egui::Grid::new("deadlines_grid").striped(true).show(ui, |ui| {
                ui.strong("Статус"); ui.strong("Модуль"); ui.strong("Запись"); ui.strong("Поле"); ui.strong("Последняя дата"); ui.strong("Следующий срок"); ui.strong("Осталось"); ui.end_row();
                for d in &items {
                    let color = match d.status.as_str() { "overdue" => egui::Color32::RED, "soon" => egui::Color32::from_rgb(200,120,0), "ok" => egui::Color32::DARK_GREEN, _ => egui::Color32::GRAY };
                    ui.colored_label(color, match d.status.as_str() { "overdue" => "ПРОСРОЧЕНО", "soon" => "СКОРО", "ok" => "ОК", _ => "—" });
                    ui.label(&d.module_title);
                    ui.label(&d.row_name);
                    ui.label(&d.column_name);
                    ui.label(d.last_date.map(dates::fmt_date).unwrap_or_default());
                    ui.label(d.next_date.map(dates::fmt_date).unwrap_or_default());
                    ui.label(d.days_left.map(|x| format!("{} дн.", x)).unwrap_or_default());
                    ui.end_row();
                }
            });
            if items.is_empty() { ui.label("Нет сроков для отображения."); }
        });
    }

    fn ui_readiness(&mut self, ui: &mut egui::Ui) {
        ui.heading("Готовность к проверке");
        ui.label("Быстрая оценка заполненности ключевых разделов.");
        ui.separator();
        let ent = match self.active_entity() { Some(e) => e, None => { ui.label("Нет активной организации."); return; } };
        let items = readiness::build_readiness(&ent, &self.store.catalog);
        let ok = items.iter().filter(|i| i.status == "ok").count();
        let bad = items.iter().filter(|i| i.status == "bad").count();
        ui.horizontal(|ui| {
            ui.label(format!("ОК: {}", ok));
            ui.colored_label(egui::Color32::RED, format!("Проблем: {}", bad));
        });
        ui.separator();
        for item in &items {
            let (color, mark) = match item.status.as_str() { "ok" => (egui::Color32::DARK_GREEN, "✔"), "warn" => (egui::Color32::from_rgb(200,120,0), "⚠"), _ => (egui::Color32::RED, "✖") };
            ui.horizontal(|ui| {
                ui.colored_label(color, mark);
                ui.strong(&item.title);
                ui.label("—");
                ui.label(&item.detail);
            });
        }
    }
}
impl OtApp {
    fn ui_module(&mut self, ui: &mut egui::Ui, module_id: &str) {
        let title = self.module_title(module_id);
        ui.heading(&title);
        let tab = match self.current_tab() { Some(t) => t, None => { ui.label("Вкладка не найдена."); return; } };
        let tab_id = model::s(tab.get("id"));
        let cols = model::columns(&tab);
        let rows_all = model::rows(&tab);
        ui.horizontal(|ui| {
            if ui.button("＋ Добавить").clicked() { self.open_add_row(); }
            if ui.button("Импорт XLSX").clicked() { self.import_xlsx(); }
            if ui.button("Импорт CSV").clicked() { self.import_csv(); }
            if ui.button("Экспорт XLSX").clicked() { self.export_current_xlsx(); }
            if ui.button("Экспорт CSV").clicked() { self.export_current_csv(); }
            ui.separator();
            ui.label("Поиск:");
            ui.text_edit_singleline(&mut self.search);
        });
        ui.separator();
        let q = self.search.trim().to_lowercase();
        let mut filtered: Vec<(usize, Obj)> = Vec::new();
        for (i, r) in rows_all.iter().enumerate() {
            let row = match r.as_object() { Some(x) => x.clone(), None => continue };
            if q.is_empty() { filtered.push((i, row)); continue; }
            let mut hit = false;
            for c in &cols {
                let id = model::s(c.get("id"));
                let val = model::s(row.get(&id)).to_lowercase();
                if val.contains(&q) { hit = true; break; }
            }
            if hit { filtered.push((i, row)); }
        }
        ui.label(format!("Записей: {} (из {})", filtered.len(), rows_all.len()));
        let mut action_edit: Option<Obj> = None;
        let mut action_delete: Option<String> = None;
        egui::ScrollArea::both().auto_shrink([false,false]).show(ui, |ui| {
            egui::Grid::new(format!("grid_{}", module_id)).striped(true).min_col_width(80.0).show(ui, |ui| {
                ui.strong("№");
                for c in &cols { ui.strong(model::s(c.get("name"))); }
                ui.strong("Действия");
                ui.end_row();
                for (rownum, (_idx, row)) in filtered.iter().enumerate() {
                    ui.label(format!("{}", rownum + 1));
                    for c in &cols {
                        let id = model::s(c.get("id"));
                        let mut val = model::s(row.get(&id));
                        if val.chars().count() > 60 { val = format!("{}…", val.chars().take(60).collect::<String>()); }
                        ui.label(val);
                    }
                    ui.horizontal(|ui| {
                        if ui.small_button("✎").on_hover_text("Редактировать").clicked() { action_edit = Some(row.clone()); }
                        if ui.small_button("🗑").on_hover_text("Удалить").clicked() { action_delete = Some(model::s(row.get("id"))); }
                    });
                    ui.end_row();
                }
            });
        });
        if let Some(row) = action_edit { self.open_edit_row(row); }
        if let Some(row_id) = action_delete { self.confirm_delete = Some((tab_id, row_id)); }
    }
}
impl OtApp {
    fn ui_templates(&mut self, ui: &mut egui::Ui) {
        ui.heading("Шаблоны документов");
        ui.label("Шаблоны из каталога. Генерация DOCX/PDF.");
        ui.separator();
        let catalog_templates = self.store.catalog.templates.clone();
        let ent = match self.active_entity() { Some(e) => e, None => { ui.label("Нет активной организации."); return; } };
        let tabs = model::arr(ent.get("tabs"));
        let profile = model::obj(ent.get("profile"));
        ui.label(format!("Шаблонов в каталоге: {}", catalog_templates.len()));
        ui.separator();
        if ui.button("Сформировать сводку по организации (DOCX)").clicked() {
            let mut lines: Vec<String> = Vec::new();
            lines.push(format!("Организация: {}", model::s(profile.get("shortName"))));
            lines.push(format!("Полное наименование: {}", model::s(profile.get("fullName"))));
            lines.push(format!("ИНН: {}  ОГРН: {}", model::s(profile.get("inn")), model::s(profile.get("ogrn"))));
            lines.push(format!("Руководитель: {}", model::s(profile.get("directorFio"))));
            lines.push(String::new());
            lines.push("Сводка по разделам:".into());
            for tab_v in &tabs {
                let tab = match tab_v.as_object() { Some(t) => t, None => continue };
                let name = model::s(tab.get("name"));
                let count = model::arr(tab.get("rows")).len();
                lines.push(format!("- {}: {} записей", name, count));
            }
            let dialog = rfd::FileDialog::new().set_file_name("Сводка_организации.docx");
            if let Some(path) = dialog.save_file() {
                match documents::generate_simple_docx("Сводка по организации", &lines, &path) {
                    Ok(_) => self.set_status(format!("Сводка сохранена: {}", path.display())),
                    Err(e) => self.set_status(format!("Ошибка: {}", e)),
                }
            }
        }
        if ui.button("Сформировать сводку по организации (PDF)").clicked() {
            let mut lines: Vec<String> = Vec::new();
            lines.push(format!("Организация: {}", model::s(profile.get("shortName"))));
            lines.push(format!("Полное наименование: {}", model::s(profile.get("fullName"))));
            lines.push(format!("ИНН: {}  ОГРН: {}", model::s(profile.get("inn")), model::s(profile.get("ogrn"))));
            lines.push(format!("Руководитель: {}", model::s(profile.get("directorFio"))));
            lines.push(String::new());
            for tab_v in &tabs {
                let tab = match tab_v.as_object() { Some(t) => t, None => continue };
                let name = model::s(tab.get("name"));
                let count = model::arr(tab.get("rows")).len();
                lines.push(format!("- {}: {} записей", name, count));
            }
            let dialog = rfd::FileDialog::new().set_file_name("Сводка_организации.pdf");
            if let Some(path) = dialog.save_file() {
                match pdf_gen::generate_simple_pdf("Сводка по организации", &lines, &path) {
                    Ok(_) => self.set_status(format!("PDF сохранён: {}", path.display())),
                    Err(e) => self.set_status(format!("Ошибка: {}", e)),
                }
            }
        }
        ui.separator();
        egui::ScrollArea::vertical().show(ui, |ui| {
            for t in &catalog_templates {
                ui.group(|ui| {
                    ui.horizontal(|ui| { ui.strong(&t.name); ui.label(format!("[{}]", t.category)); });
                    let preview: String = t.content.chars().take(120).collect();
                    if !preview.is_empty() { ui.label(format!("{}…", preview)); }
                    if ui.button("Сформировать DOCX").clicked() {
                        let name = if t.name.is_empty() { "document".into() } else { t.name.clone() };
                        let dialog = rfd::FileDialog::new().set_file_name(format!("{}.docx", name));
                        if let Some(path) = dialog.save_file() {
                            let lines: Vec<String> = t.content.lines().map(|s| s.to_string()).collect();
                            match documents::generate_simple_docx(&name, &lines, &path) {
                                Ok(_) => self.set_status(format!("Документ сохранён: {}", path.display())),
                                Err(e) => self.set_status(format!("Ошибка: {}", e)),
                            }
                        }
                    }
                });
            }
        });
    }

    fn ui_generated_docs(&mut self, ui: &mut egui::Ui) {
        ui.heading("Документы");
        ui.label("Папка данных приложения.");
        ui.label(format!("{}", self.store.data_root.display()));
        if ui.button("Открыть папку данных").clicked() { let _ = open::that(&self.store.data_root); }
    }

    fn ui_settings(&mut self, ui: &mut egui::Ui) {
        ui.heading("Профиль организации");
        let ent = match self.active_entity() { Some(e) => e, None => { ui.label("Нет активной организации."); return; } };
        let mut profile = model::obj(ent.get("profile"));
        let mut changed = false;
        egui::ScrollArea::vertical().id_salt("profile_scroll").show(ui, |ui| {
            ui.strong("Реквизиты и подписанты");
            egui::Grid::new("profile_grid").num_columns(2).striped(true).show(ui, |ui| {
                changed |= edit_profile_field(ui, "Краткое название", &mut profile, "shortName");
                changed |= edit_profile_field(ui, "Полное название", &mut profile, "fullName");
                changed |= edit_profile_field(ui, "ИНН", &mut profile, "inn");
                changed |= edit_profile_field(ui, "КПП", &mut profile, "kpp");
                changed |= edit_profile_field(ui, "ОГРН", &mut profile, "ogrn");
                changed |= edit_profile_field(ui, "ОКПО", &mut profile, "okpo");
                changed |= edit_profile_field(ui, "ОКВЭД", &mut profile, "okved");
                changed |= edit_profile_field(ui, "Юридический адрес", &mut profile, "legalAddress");
                changed |= edit_profile_field(ui, "Город (для шаблонов)", &mut profile, "city");
                changed |= edit_profile_field(ui, "Email", &mut profile, "email");
                changed |= edit_profile_field(ui, "Телефон", &mut profile, "phone");
                changed |= edit_profile_field(ui, "Руководитель (ФИО полностью)", &mut profile, "directorFio");
                changed |= edit_profile_field(ui, "Должность руководителя", &mut profile, "directorPosition");
                changed |= edit_profile_field(ui, "Руководитель кратко (необяз.)", &mut profile, "directorShortFio");
                changed |= edit_profile_field(ui, "Специалист по ОТ (ФИО полностью)", &mut profile, "otSpecialistFio");
                changed |= edit_profile_field(ui, "Должность специалиста по ОТ", &mut profile, "otSpecialistPosition");
                changed |= edit_profile_field(ui, "Специалист по ОТ кратко (необяз.)", &mut profile, "otSpecialistShortFio");
                changed |= edit_profile_field(ui, "Медицинская организация (для направлений)", &mut profile, "medicalOrg");
                changed |= edit_profile_field(ui, "Адрес медорганизации", &mut profile, "medicalOrgAddress");
                changed |= edit_profile_field(ui, "Условия оплаты медосмотра", &mut profile, "medicalPaymentTerms");
                changed |= edit_profile_field(ui, "Банковские реквизиты", &mut profile, "bankDetails");
            });
            ui.add_space(4.0);
            ui.label("Поля «Город», «Должность руководителя», ФИО и должность специалиста по ОТ, медорганизация и условия оплаты подставляются во встроенные шаблоны (Вводный, СЛ, МО, ПСО). Краткие ФИО можно не заполнять — они выводятся из полных (например, «Иванов И.И.»). Встроенные шаблоны обезличены: персональные данные в них заменены тегами.");
        });
        if changed {
            let p = profile.clone();
            let _ = self.store.update_active_entity(|ent| {
                ent.insert("profile".into(), Value::Object(p));
                crate::audit::append_audit(ent, "update", "", "", "", "", "Изменён профиль организации", vec![]);
            });
        }
        ui.separator();
        ui.label("ОТ-База (Rust/egui) — автономная база по охране труда. Без LLM приложение работает офлайн: учёт, напоминания, шаблоны DOCX, Excel.");
        ui.label(format!("Файл базы: {}", self.store.db_path.display()));
        ui.label(format!("Папка данных: {}", self.store.data_root.display()));
    }

    fn ui_edit_row_window(&mut self, ctx: &egui::Context) {
        let mut open = self.edit_row.is_some();
        if !open { return; }
        let title = if self.edit_row_is_new { "Новая запись" } else { "Редактирование записи" };
        let mut do_save = false;
        let mut do_cancel = false;
        egui::Window::new(title).open(&mut open).collapsible(false).resizable(true).default_width(650.0).show(ctx, |ui| {
            let tab = self.current_tab();
            let cols = tab.as_ref().map(|t| model::columns(t)).unwrap_or_default();
            if let Some(row) = self.edit_row.as_mut() {
                egui::ScrollArea::vertical().max_height(420.0).show(ui, |ui| {
                    egui::Grid::new("edit_row_grid").num_columns(2).striped(true).show(ui, |ui| {
                        for c in &cols {
                            let id = model::s(c.get("id"));
                            let name = model::s(c.get("name"));
                            let kind = model::s(c.get("type"));
                            ui.label(&name);
                            let mut val = model::s(row.get(&id));
                            if kind == "select" {
                                let options = model::arr(c.get("options"));
                                egui::ComboBox::from_id_salt(format!("sel_{}", id)).selected_text(if val.is_empty() { "—".to_string() } else { val.clone() }).show_ui(ui, |ui| {
                                    if ui.selectable_label(val.is_empty(), "—").clicked() { val.clear(); }
                                    for opt in options {
                                        let opt_s = match opt { Value::String(s) => s.clone(), other => other.to_string() };
                                        if ui.selectable_label(val == opt_s, &opt_s).clicked() { val = opt_s.clone(); }
                                    }
                                });
                                row.insert(id.clone(), Value::String(val));
                            } else {
                                let resp = ui.text_edit_singleline(&mut val);
                                if resp.changed() || resp.lost_focus() { row.insert(id.clone(), Value::String(val)); }
                                else { row.insert(id.clone(), Value::String(val)); }
                            }
                            ui.end_row();
                        }
                    });
                });
            }
            ui.horizontal(|ui| {
                if ui.button("Сохранить").clicked() { do_save = true; }
                if ui.button("Отмена").clicked() { do_cancel = true; }
            });
        });
        if do_save { self.commit_edit_row(); }
        if do_cancel || !open { self.edit_row = None; }
    }

    fn ui_confirm_delete(&mut self, ctx: &egui::Context) {
        let mut open = self.confirm_delete.is_some();
        if !open { return; }
        let mut do_delete = false;
        let mut do_cancel = false;
        egui::Window::new("Удаление записи").open(&mut open).collapsible(false).show(ctx, |ui| {
            ui.label("Удалить выбранную запись? Это действие нельзя отменить.");
            ui.horizontal(|ui| {
                if ui.button("Удалить").clicked() { do_delete = true; }
                if ui.button("Отмена").clicked() { do_cancel = true; }
            });
        });
        if do_delete { if let Some((tab_id, row_id)) = self.confirm_delete.clone() { self.delete_row(&tab_id, &row_id); } }
        if do_cancel || !open { self.confirm_delete = None; }
    }
}

fn edit_profile_field(ui: &mut egui::Ui, label: &str, profile: &mut Obj, key: &str) -> bool {
    ui.label(label);
    let mut val = model::s(profile.get(key));
    let changed = ui.text_edit_singleline(&mut val).changed();
    if changed { profile.insert(key.to_string(), Value::String(val)); }
    ui.end_row();
    changed
}


impl OtApp {
    fn ui_organizations(&mut self, ui: &mut egui::Ui) {
        ui.heading("Организации");
        ui.label("Каждая организация ведётся раздельно: свои вкладки, записи и документы.");
        ui.separator();
        if ui.button("Добавить организацию").clicked() {
            match self.store.create_organization("Новая организация", "") {
                Ok(id) => { let _ = self.store.switch_entity(&id); self.set_status("Организация создана"); }
                Err(e) => self.set_status(format!("Ошибка: {}", e)),
            }
        }
        ui.separator();
        let entities = self.store.entities();
        let active = self.store.active_entity_id();
        let mut switch_to: Option<String> = None;
        let mut delete_id: Option<String> = None;
        for e in &entities {
            let id = model::s(e.get("id"));
            let p = model::obj(e.get("profile"));
            let short = model::s(p.get("shortName"));
            let full = model::s(p.get("fullName"));
            ui.group(|ui| {
                ui.horizontal(|ui| {
                    ui.strong(if short.is_empty() { "(без названия)" } else { &short });
                    if id == active { ui.colored_label(egui::Color32::DARK_GREEN, "(активная)"); }
                });
                if !full.is_empty() { ui.label(&full); }
                ui.horizontal(|ui| {
                    if id != active && ui.button("Сделать активной").clicked() { switch_to = Some(id.clone()); }
                    if id != active && ui.button("Удалить").clicked() { delete_id = Some(id.clone()); }
                });
            });
        }
        if let Some(id) = switch_to {
            match self.store.switch_entity(&id) { Ok(_) => self.set_status("Организация переключена"), Err(e) => self.set_status(format!("Ошибка: {}", e)) }
        }
        if let Some(id) = delete_id {
            match self.store.delete_entity(&id) { Ok(_) => self.set_status("Организация удалена"), Err(e) => self.set_status(format!("Ошибка: {}", e)) }
        }
    }
}

#[cfg(test)]
mod ui_smoke_tests {
    use super::*;

    #[test]
    fn renders_all_screens_without_panic() {
        let dir = std::env::temp_dir().join(format!("ot_baza_ui_smoke_{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let catalog = Catalog::load_embedded();
        let store = Store::open_at(catalog, dir.clone()).unwrap();
        let mut app = OtApp::from_store(store);
        // seed obligations to exercise the obligations screen data paths
        {
            let cat = app.store.catalog.clone();
            let _ = app.store.update_active_entity(|ent| {
                if let Some(tab) = crate::obligations_engine::find_tab_by_module(ent, "employees") {
                    let id = model::arr(tab.get("rows")).first().and_then(|r| r.get("id")).and_then(|v| v.as_str()).unwrap_or("").to_string();
                    if !id.is_empty() { let _ = crate::obligations_engine::register_event(ent, &cat, &id, "hire", dates::today()); }
                }
            });
            app.tpl_ui.form = crate::ui_templates::TemplateForm {
                id: "tpl_hire_order".into(), is_new: false, name: "Приказ о приёме на работу".into(), category: "Приказы".into(),
                tab_id: "tab_employees".into(), naming_pattern: String::new(), content: "Организация: {Организация}\n{ФИО}".into(),
                template_type: "text".into(), storage_file: String::new(), detected_tags: vec![], preview: String::new(), built_in_id: "tpl_hire_order".into(),
            };
            app.tpl_ui.form_visible = true;
            app.llm_ui.last_output = "Готовый текст документа".into();
            app.llm_ui.last_model = "Тест: модель".into();
            app.llm_ui.last_doc_type = "Инструкция".into();
        }
        let screens = [
            Screen::Dashboard, Screen::Reminders, Screen::Deadlines, Screen::Obligations, Screen::Readiness, Screen::Organizations,
            Screen::Ppe, Screen::Med, Screen::Sout, Screen::DocGen,
            Screen::Module("staffing".into()), Screen::Module("employees".into()), Screen::Templates, Screen::GeneratedDocs, Screen::Normatives,
            Screen::AuditLog, Screen::LlmStudio, Screen::Settings,
        ];
        let ctx = egui::Context::default();
        for scr in screens {
            app.screen = scr.clone();
            let _ = ctx.run(egui::RawInput::default(), |ctx| { app.ui_root(ctx); });
        }
        // sub-tabs of templates and llm
        app.screen = Screen::Templates;
        for sub in ["tags", "docs", "templates"] {
            app.tpl_ui.sub = sub.into();
            let _ = ctx.run(egui::RawInput::default(), |ctx| { app.ui_root(ctx); });
        }
        app.screen = Screen::LlmStudio;
        for sub in ["settings", "history", "generate", "normative"] {
            app.llm_ui.sub = sub.into();
            let _ = ctx.run(egui::RawInput::default(), |ctx| { app.ui_root(ctx); });
        }
        app.screen = Screen::Normatives;
        for sub in ["docs", "rules"] {
            app.norm_ui.sub = sub.into();
            let _ = ctx.run(egui::RawInput::default(), |ctx| { app.ui_root(ctx); });
        }
        let _ = std::fs::remove_dir_all(&dir);
    }
}
