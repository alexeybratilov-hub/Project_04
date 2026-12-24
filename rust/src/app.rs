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
enum Screen {
    Dashboard,
    Deadlines,
    Readiness,
    Organizations,
    Module(String), // module id
    Templates,
    GeneratedDocs,
    Settings,
}

pub struct OtApp {
    store: Store,
    screen: Screen,
    status: String,
    search: String,
    selected_row: Option<usize>,
    edit_row: Option<Obj>,
    edit_row_is_new: bool,
    edit_tab_id: String,
    show_org_form: bool,
    org_form: OrgForm,
    confirm_delete: Option<(String, String)>, // (tab_id, row_id)
    import_status: String,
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
    pub fn new(_cc: &eframe::CreationContext<'_>) -> Self {
        let catalog = Catalog::load_embedded();
        let store = match Store::open(catalog.clone()) {
            Ok(s) => s,
            Err(e) => {
                // fallback: try current dir
                let fallback = Store::open_at(catalog.clone(), std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")));
                match fallback {
                    Ok(s) => s,
                    Err(_) => {
                        // last resort: in-memory-ish by using temp dir
                        let tmp = std::env::temp_dir().join("ot-baza");
                        Store::open_at(catalog, tmp).expect("store")
                    }
                }
            }
        };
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
        }
    }

    fn active_entity(&self) -> Option<Obj> { self.store.active_entity() }

    fn active_profile(&self) -> Obj {
        self.active_entity().and_then(|e| e.get("profile").cloned()).and_then(|v| v.as_object().cloned()).unwrap_or_default()
    }

    fn org_name(&self) -> String {
        let p = self.active_profile();
        let s = model::s(p.get("shortName"));
        if !s.trim().is_empty() { return s; }
        let f = model::s(p.get("fullName"));
        if !f.trim().is_empty() { return f; }
        "Организация не выбрана".into()
    }

    fn set_status(&mut self, msg: impl Into<String>) { self.status = msg.into(); }

    fn save(&mut self) {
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

    fn module_title(&self, module_id: &str) -> String {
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

    fn open_edit_row(&mut self, row: Obj) {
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
            let tabs = ent.get_mut("tabs").and_then(|v| v.as_array_mut());
            let tabs = match tabs { Some(t) => t, None => return };
            for t in tabs.iter_mut() {
                let to = match t.as_object_mut() { Some(x) => x, None => continue };
                if model::s(to.get("id")) != tab_id { continue; }
                let rows = to.entry("rows".to_string()).or_insert_with(|| Value::Array(vec![])).as_array_mut().unwrap();
                if is_new {
                    rows.push(Value::Object(row.clone()));
                } else {
                    let rid = model::s(row.get("id"));
                    if let Some(pos) = rows.iter().position(|r| model::s(r.get("id")) == rid) {
                        rows[pos] = Value::Object(row.clone());
                    }
                }
                break;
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
            let tabs = ent.get_mut("tabs").and_then(|v| v.as_array_mut());
            let tabs = match tabs { Some(t) => t, None => return };
            for t in tabs.iter_mut() {
                let to = match t.as_object_mut() { Some(x) => x, None => continue };
                if model::s(to.get("id")) != tid { continue; }
                let rows = to.entry("rows".to_string()).or_insert_with(|| Value::Array(vec![])).as_array_mut().unwrap();
                rows.retain(|r| model::s(r.get("id")) != rid);
                break;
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
                    let tabs = ent.get_mut("tabs").and_then(|v| v.as_array_mut());
                    let tabs = match tabs { Some(t) => t, None => return };
                    for t in tabs.iter_mut() {
                        let to = match t.as_object_mut() { Some(x) => x, None => continue };
                        if model::s(to.get("id")) != tab_id { continue; }
                        let rows = to.entry("rows".to_string()).or_insert_with(|| Value::Array(vec![])).as_array_mut().unwrap();
                        for r in &new_rows { rows.push(r.clone()); }
                        break;
                    }
                });
                match res { Ok(_) => self.set_status(format!("Импортировано строк: {}", n)), Err(e) => self.set_status(format!("Ошибка: {}", e)) }
            }
            Err(e) => self.set_status(format!("Ошибка импорта: {}", e)),
        }
    }
}

impl eframe::App for OtApp {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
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
            if ui.selectable_label(self.screen == Screen::Deadlines, "⏱ Сроки и обязательства").clicked() { self.screen = Screen::Deadlines; }
            if ui.selectable_label(self.screen == Screen::Readiness, "✅ Готовность к проверке").clicked() { self.screen = Screen::Readiness; }
            if ui.selectable_label(self.screen == Screen::Organizations, "🏢 Организации").clicked() { self.screen = Screen::Organizations; }
            if ui.selectable_label(self.screen == Screen::Templates, "📄 Шаблоны").clicked() { self.screen = Screen::Templates; }
            if ui.selectable_label(self.screen == Screen::GeneratedDocs, "📁 Документы").clicked() { self.screen = Screen::GeneratedDocs; }
            if ui.selectable_label(self.screen == Screen::Settings, "⚙ Профиль / настройки").clicked() { self.screen = Screen::Settings; }
            ui.separator();
            ui.label("Модули");
            egui::ScrollArea::vertical().show(ui, |ui| {
                let modules = self.store.catalog.modules.clone();
                for m in &modules {
                    let selected = matches!(&self.screen, Screen::Module(id) if id == &m.id);
                    let label = if m.base { format!("• {}", m.title) } else { m.title.clone() };
                    if ui.selectable_label(selected, label).clicked() {
                        self.screen = Screen::Module(m.id.clone());
                        self.selected_row = None;
                        self.search.clear();
                    }
                }
            });
        });

        egui::CentralPanel::default().show(ctx, |ui| {
            match self.screen.clone() {
                Screen::Dashboard => self.ui_dashboard(ui),
                Screen::Deadlines => self.ui_deadlines(ui),
                Screen::Readiness => self.ui_readiness(ui),
                Screen::Organizations => self.ui_organizations(ui),
                Screen::Module(module_id) => self.ui_module(ui, &module_id),
                Screen::Templates => self.ui_templates(ui),
                Screen::GeneratedDocs => self.ui_generated_docs(ui),
                Screen::Settings => self.ui_settings(ui),
            }
        });

        self.ui_edit_row_window(ctx);
        self.ui_confirm_delete(ctx);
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
            let deadlines = obligations::collect_deadlines(&ent, &self.store.catalog);
            let overdue = deadlines.iter().filter(|d| d.status == "overdue").count();
            let soon = deadlines.iter().filter(|d| d.status == "soon").count();
            ui.group(|ui| { ui.vertical(|ui| { ui.label("Просрочено"); ui.colored_label(egui::Color32::RED, format!("{}", overdue)); }); });
            ui.group(|ui| { ui.vertical(|ui| { ui.label("Скоро срок"); ui.colored_label(egui::Color32::from_rgb(200,120,0), format!("{}", soon)); }); });
        });

        ui.add_space(10.0);
        ui.label("Быстрый переход:");
        ui.horizontal_wrapped(|ui| {
            let mods = self.store.catalog.modules.clone();
            for m in mods.iter().take(10) {
                if ui.button(&m.title).clicked() { self.screen = Screen::Module(m.id.clone()); }
            }
        });

        ui.add_space(10.0);
        ui.separator();
        ui.label("Ближайшие сроки:");
        let ent2 = self.active_entity().unwrap_or_default();
        let deadlines = obligations::collect_deadlines(&ent2, &self.store.catalog);
        egui::ScrollArea::vertical().max_height(260.0).show(ui, |ui| {
            for d in deadlines.iter().take(12) {
                let color = match d.status.as_str() { "overdue" => egui::Color32::RED, "soon" => egui::Color32::from_rgb(200,120,0), _ => egui::Color32::DARK_GREEN };
                ui.horizontal(|ui| {
                    ui.colored_label(color, match d.status.as_str() { "overdue" => "ПРОСРОЧЕНО", "soon" => "СКОРО", "ok" => "ОК", _ => "—" });
                    ui.label(&d.module_title);
                    ui.label("—");
                    ui.label(&d.row_name);
                    ui.label(format!("({})", d.column_name));
                    if let Some(nd) = d.next_date { ui.label(format!("до {}", dates::fmt_date(nd))); }
                });
            }
            if deadlines.is_empty() { ui.label("Нет данных по срокам. Заполните даты в модулях."); }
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
        egui::Grid::new("profile_grid").num_columns(2).show(ui, |ui| {
            changed |= edit_profile_field(ui, "Краткое название", &mut profile, "shortName");
            changed |= edit_profile_field(ui, "Полное название", &mut profile, "fullName");
            changed |= edit_profile_field(ui, "ИНН", &mut profile, "inn");
            changed |= edit_profile_field(ui, "КПП", &mut profile, "kpp");
            changed |= edit_profile_field(ui, "ОГРН", &mut profile, "ogrn");
            changed |= edit_profile_field(ui, "ОКПО", &mut profile, "okpo");
            changed |= edit_profile_field(ui, "ОКВЭД", &mut profile, "okved");
            changed |= edit_profile_field(ui, "Адрес", &mut profile, "legalAddress");
            changed |= edit_profile_field(ui, "Email", &mut profile, "email");
            changed |= edit_profile_field(ui, "Телефон", &mut profile, "phone");
            changed |= edit_profile_field(ui, "Руководитель", &mut profile, "directorFio");
            changed |= edit_profile_field(ui, "Банк", &mut profile, "bankDetails");
        });
        if changed { let p = profile.clone(); let _ = self.store.update_active_entity(|ent| { ent.insert("profile".into(), Value::Object(p)); }); }
        ui.separator();
        ui.label("ОТ-База (Rust/egui) — автономная база по охране труда.");
        ui.label(format!("Файл базы: {}", self.store.db_path.display()));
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