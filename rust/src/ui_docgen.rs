use crate::app::{OtApp, Screen};
use crate::dates;
use crate::docgen;
use crate::excel_import;
use crate::model::{self, Obj};
use crate::store;
use crate::tags;
use eframe::egui;
use serde_json::Value;

#[derive(Default)]
pub struct DocgenUi {
    pub search: String,
    pub last_report: String,
    pub last_warnings: Vec<String>,
    pub last_files: Vec<String>,
    pub last_import: String,
}

impl OtApp {
    pub(crate) fn import_excel_workbook(&mut self) {
        let dialog = rfd::FileDialog::new().add_filter("Книга Excel (*.xlsm, *.xlsx, *.xls)", &["xlsm", "xlsx", "xls"]).set_title("Импорт книги учёта (Exel.xlsm: листы СПИСОК и ДАННЫЕ)");
        let path = match dialog.pick_file() { Some(p) => p, None => return };
        let ent = match self.active_entity() { Some(e) => e, None => { self.set_status("Нет активной организации"); return; } };
        // Первый импорт в организацию с демонстрационными строками заменяет списки; повторный — обновляет по ключу.
        let replace = store::find_tab_by_module(&ent, "employees").map(|t| {
            let rows = model::arr(t.get("rows"));
            !rows.is_empty() && !rows.iter().any(|r| !model::s(r.get("emp_seq")).trim().is_empty() || !model::s(r.get("emp_birth_date")).trim().is_empty())
        }).unwrap_or(false);
        let today = dates::today();
        let mut report: Result<excel_import::ImportReport, String> = Err("не выполнялся".into());
        let res = self.store.update_active_entity(|ent| {
            report = excel_import::import_workbook(ent, &path, today, replace).map_err(|e| format!("{}", e));
        });
        if let Err(e) = res { self.set_status(format!("Ошибка сохранения импорта: {}", e)); return; }
        match report {
            Ok(rep) => {
                let mut msg = format!("Импорт книги «{}»: {}{}", path.file_name().and_then(|s| s.to_str()).unwrap_or("Excel"), rep.summary(), if replace { " (режим: замена списков)" } else { " (режим: обновление по ФИО/датам/должности)" });
                self.docgen_ui.last_import = msg.clone();
                self.docgen_ui.last_report = format!("Импорт: обработано сотрудников — {}, должностей — {}; отмечено к генерации — {}", rep.employees_added + rep.employees_updated, rep.positions_added + rep.positions_updated, rep.pending_generation);
                self.docgen_ui.last_warnings = rep.warnings.clone();
                if !rep.warnings.is_empty() { msg.push_str(&format!("; предупреждений: {}", rep.warnings.len())); }
                self.set_status(msg.clone());
                self.screen = Screen::DocGen;
            }
            Err(e) => self.set_status(format!("Ошибка импорта Excel: {}", e)),
        }
    }

    pub(crate) fn export_all_xlsx(&mut self) {
        let ent = match self.active_entity() { Some(e) => e, None => { self.set_status("Нет активной организации"); return; } };
        let name = format!("ОТ-База_{}_все_таблицы_{}.xlsx", documents_stub(&self.org_short_name()), chrono::Local::now().format("%Y%m%d"));
        let dialog = rfd::FileDialog::new().set_file_name(name).add_filter("Excel (*.xlsx)", &["xlsx"]).set_title("Экспорт всех таблиц и реестров в Excel");
        let path = match dialog.save_file() { Some(p) => p, None => return };
        match crate::xlsx_io::export_all_xlsx(&ent, &self.store.catalog, &path, dates::today()) {
            Ok(sum) => {
                self.set_status(format!("Экспортировано в Excel: листов — {}, строк — {} → {}", sum.sheets, sum.rows, path.display()));
                self.docgen_ui.last_report = format!("Экспорт Excel: листов — {}, строк — {}, файл: {}", sum.sheets, sum.rows, path.display());
            }
            Err(e) => self.set_status(format!("Ошибка экспорта Excel: {}", e)),
        }
    }

    pub(crate) fn ui_docgen(&mut self, ui: &mut egui::Ui) {
        let ent = match self.active_entity() { Some(e) => e, None => { ui.label("Нет активной организации."); return; } };
        let root = self.store.data_root.clone();
        ui.heading("Пакетная генерация документов");
        ui.label("Формирование пакета DOCX по данным книги учёта — 1:1 с макросом Exel.xlsm GenerateInstructionDocs. Отметка «ГЕНЕРАЦИЯ» хранится в базе и очищается после успешного формирования; дата инструктажа = дата генерации.");
        ui.label("Состав пакета: Вводный; при заполненной программе стажировки — СЛ; лист ознакомления по статусу должности (ИТР / Рабочие / Офис); при вредности/факторах — МО; при ПСО — ПСО. Если Вид МО = «периодический» или «внеочередной» — только МО в отдельную папку.");
        ui.label("Папки результата: documents/инструктажи, documents/периодический МО, documents/внеочередной МО. Исходная книга Excel не изменяется.");
        ui.separator();
        ui.horizontal_wrapped(|ui| {
            if ui.button("📥 Импорт Exel.xlsm (СПИСОК + ДАННЫЕ)").clicked() { self.import_excel_workbook(); }
            if ui.button("📂 Открыть папку документов").clicked() { let dir = root.join("documents"); let _ = std::fs::create_dir_all(&dir); let _ = open::that(&dir); }
            if ui.button("📊 Экспорт всех таблиц в Excel").clicked() { self.export_all_xlsx(); }
            ui.separator();
            ui.label("Поиск:"); ui.add(egui::TextEdit::singleline(&mut self.docgen_ui.search).desired_width(200.0));
        });
        if !self.docgen_ui.last_import.is_empty() { ui.label(&self.docgen_ui.last_import); }
        ui.separator();

        let emp_tab = match store::find_tab_by_module(&ent, "employees") { Some(t) => t.clone(), None => { ui.label("Вкладка сотрудников не найдена"); return; } };
        let tab_id = model::s(emp_tab.get("id"));
        let cols = model::columns(&emp_tab);
        let all_rows = model::arr(emp_tab.get("rows"));
        let today = dates::today();
        let pending = all_rows.iter().filter(|r| model::s(r.get("emp_generate_flag")).trim().eq_ignore_ascii_case("да")).count();
        let total_emp = all_rows.iter().filter(|r| !model::s(r.get("emp_fio")).trim().is_empty()).count();
        ui.horizontal_wrapped(|ui| {
            ui.label(format!("Сотрудников: {}; отмечено «ГЕНЕРАЦИЯ=да»: {}", total_emp, pending));
            if ui.add_enabled(pending > 0, egui::Button::new(format!("⚙ Сформировать пакет для отмеченных ({})", pending))).clicked() {
                self.run_package_generation(None);
            }
            if ui.button("⚙ Сформировать для всех сотрудников списка").on_hover_text("Игнорирует отметку ГЕНЕРАЦИЯ и формирует пакет для каждой строки с ФИО и должностью").clicked() {
                self.run_package_generation(Some(String::new()));
            }
            if pending > 0 && ui.button("Снять все отметки").clicked() {
                let ids: Vec<String> = all_rows.iter().filter(|r| model::s(r.get("emp_generate_flag")).trim().eq_ignore_ascii_case("да")).map(|r| model::s(r.get("id"))).collect();
                let _ = self.store.update_active_entity(|ent2| {
                    if let Some(t) = store::find_tab_mut(ent2, &tab_id) {
                        if let Some(rows) = t.get_mut("rows").and_then(|v| v.as_array_mut()) {
                            for rv in rows.iter_mut() { let r = model::obj(Some(rv)); if ids.iter().any(|id| *id == model::s(r.get("id"))) { if let Some(o) = rv.as_object_mut() { o.insert("emp_generate_flag".into(), Value::String(String::new())); } } }
                        }
                    }
                });
                self.set_status("Отметки ГЕНЕРАЦИЯ сняты");
            }
        });
        ui.separator();
        let q = self.docgen_ui.search.trim().to_lowercase();
        let mut toggle_flag: Option<(String, bool)> = None;
        let mut only_row: Option<String> = None;
        let filtered: Vec<Obj> = all_rows.iter().filter_map(|v| v.as_object().cloned()).filter(|r| {
            if model::s(r.get("emp_fio")).trim().is_empty() { return false; }
            if q.is_empty() { return true; }
            format!("{} {} {} {} {}", model::s(r.get("emp_fio")), model::s(r.get("emp_position")), model::s(r.get("emp_dept")), model::s(r.get("emp_mo_type")), model::s(r.get("emp_pso"))).to_lowercase().contains(&q)
        }).collect();
        egui::ScrollArea::both().max_height(360.0).auto_shrink([false, false]).id_salt("docgen_scroll").show(ui, |ui| {
            egui::Grid::new("docgen_grid").striped(true).min_col_width(45.0).show(ui, |ui| {
                for h in ["ГЕНЕРАЦИЯ", "№", "ФИО", "Должность", "Подразделение", "Дата приёма", "Стаж", "Вид МО", "ПСО", "Дата инструктажа", "Действие"] { ui.strong(h); }
                ui.end_row();
                for r in &filtered {
                    let id = model::s(r.get("id"));
                    let mut flag = model::s(r.get("emp_generate_flag")).trim().eq_ignore_ascii_case("да");
                    if ui.checkbox(&mut flag, "").changed() { toggle_flag = Some((id.clone(), flag)); }
                    ui.label(model::s(r.get("emp_seq")));
                    ui.label(model::s(r.get("emp_fio")));
                    ui.label(model::s(r.get("emp_position")));
                    ui.label(model::s(r.get("emp_dept")));
                    let hire = dates::parse_date(&model::s(r.get("emp_hire_date")));
                    ui.label(hire.map(dates::fmt_date).unwrap_or_default());
                    let stazh = hire.map(|d| tags::full_years(d, today).to_string()).unwrap_or_else(|| model::s(r.get("emp_stazh")));
                    ui.label(stazh);
                    ui.label(model::s(r.get("emp_mo_type")));
                    ui.label(model::s(r.get("emp_pso")));
                    ui.label(dates::parse_date(&model::s(r.get("emp_instruction_date"))).map(dates::fmt_date).unwrap_or_default());
                    if ui.small_button("Сформировать пакет").clicked() { only_row = Some(id); }
                    ui.end_row();
                }
            });
            if filtered.is_empty() { ui.label("Список сотрудников пуст. Импортируйте Exel.xlsm (лист СПИСОК) или добавьте сотрудников в разделе «Сотрудники»."); }
        });
        if let Some((id, flag)) = toggle_flag {
            let _ = self.store.update_active_entity(|ent2| {
                if let Some(t) = store::find_tab_mut(ent2, &tab_id) {
                    if let Some(rows) = t.get_mut("rows").and_then(|v| v.as_array_mut()) {
                        for rv in rows.iter_mut() {
                            if let Some(o) = rv.as_object_mut() {
                                if model::s(o.get("id")) == id { o.insert("emp_generate_flag".into(), Value::String(if flag { "да".into() } else { String::new() })); }
                            }
                        }
                    }
                }
            });
            self.set_status(if flag { "Сотрудник отмечен для генерации" } else { "Отметка генерации снята" });
        }
        if let Some(id) = only_row { self.run_package_generation(Some(id)); }
        ui.separator();
        if !self.docgen_ui.last_report.is_empty() {
            ui.strong("Результат последнего запуска");
            ui.label(&self.docgen_ui.last_report);
            if !self.docgen_ui.last_files.is_empty() {
                ui.collapsing(format!("Сформированные файлы ({})", self.docgen_ui.last_files.len()), |ui| {
                    egui::ScrollArea::vertical().max_height(180.0).show(ui, |ui| { for f in &self.docgen_ui.last_files { ui.label(f); } });
                });
            }
            if !self.docgen_ui.last_warnings.is_empty() {
                ui.collapsing(format!("Предупреждения ({})", self.docgen_ui.last_warnings.len()), |ui| {
                    for w in &self.docgen_ui.last_warnings { ui.colored_label(egui::Color32::from_rgb(180, 100, 0), w); }
                });
            }
        }
    }

    fn run_package_generation(&mut self, only_row: Option<String>) {
        let root = self.store.data_root.clone();
        let today = dates::today();
        let mut report = docgen::PackageReport::default();
        let only_all = only_row.as_deref() == Some("");
        let only_one = only_row.clone().filter(|s| !s.is_empty());
        let res = self.store.update_active_entity(|ent| {
            if only_all {
                // формируем по всем строкам: временно выставляем флаг «да» каждой строке с ФИО/должностью
                if let Some(tab) = store::find_tab_by_module(ent, "employees") {
                    let tid = model::s(tab.get("id"));
                    if let Some(t) = store::find_tab_mut(ent, &tid) {
                        if let Some(rows) = t.get_mut("rows").and_then(|v| v.as_array_mut()) {
                            for rv in rows.iter_mut() {
                                if let Some(o) = rv.as_object_mut() {
                                    if !model::s(o.get("emp_fio")).trim().is_empty() && !model::s(o.get("emp_position")).trim().is_empty() {
                                        o.insert("emp_generate_flag".into(), Value::String("да".into()));
                                    }
                                }
                            }
                        }
                    }
                }
                report = docgen::generate_for_marked(ent, &root, today, None);
            } else {
                report = docgen::generate_for_marked(ent, &root, today, only_one.as_deref());
            }
        });
        match res {
            Ok(_) => {
                self.docgen_ui.last_report = format!("Обработано строк: {}, сформировано файлов: {}, предупреждений: {}", report.processed_rows, report.generated_files, report.warnings.len());
                self.docgen_ui.last_warnings = report.warnings.clone();
                self.docgen_ui.last_files = report.files.clone();
                self.set_status(if report.generated_files > 0 { format!("Пакетная генерация: обработано строк — {}, сформировано файлов — {}", report.processed_rows, report.generated_files) } else { "Файлы не сформированы — смотрите предупреждения".into() });
            }
            Err(e) => self.set_status(format!("Ошибка пакетной генерации: {}", e)),
        }
    }
}

fn documents_stub(org: &str) -> String {
    let s = documents::safe_file_name(if org.trim().is_empty() { "организация" } else { org });
    s.replace(' ', "_")
}

use crate::documents;
