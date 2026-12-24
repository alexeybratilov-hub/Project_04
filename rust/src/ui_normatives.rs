use crate::app::OtApp;
use crate::model::{self, Obj};
use crate::obligations_engine as oe;
use crate::documents;
use eframe::egui;
use serde_json::{Map, Value};

#[derive(Default)]
pub struct NormativesUi {
    pub sub: String,
    pub search: String,
    pub attach_tab: String,
    pub view_title: Option<String>,
    pub view_text: String,
}

const BUILTIN_NORMATIVE_JSON: &str = include_str!("../assets/normative_docs.json");

fn builtin_docs() -> Value {
    serde_json::from_str(BUILTIN_NORMATIVE_JSON).unwrap_or(Value::Null)
}

fn builtin_tab_id_for(module_id: &str) -> &'static str {
    match module_id { "staffing" => "tab_positions", "employees" => "tab_employees", "sout" => "tab_factors", "medical" => "tab_med", "ppe" => "tab_siz", _ => "" }
}

impl OtApp {
    pub(crate) fn ui_normatives(&mut self, ui: &mut egui::Ui) {
        ui.heading("Нормативная база");
        ui.label("Требования по событиям (правила, сроки, нормативные основания) и документы: встроенные и прикреплённые к таблицам.");
        ui.separator();
        let ent = match self.active_entity() { Some(e) => e, None => { ui.label("Нет активной организации."); return; } };
        if self.norm_ui.sub.is_empty() { self.norm_ui.sub = "rules".into(); }
        ui.horizontal(|ui| {
            if ui.selectable_label(self.norm_ui.sub == "rules", "Требования и основания").clicked() { self.norm_ui.sub = "rules".into(); }
            let docs_count: usize = model::arr(ent.get("tabs")).iter().map(|t| model::arr(model::obj(Some(t)).get("attachedDocs")).len()).sum();
            let builtin_count = builtin_docs().as_object().map(|o| o.values().map(|v| v.as_array().map(|a| a.len()).unwrap_or(0)).sum::<usize>()).unwrap_or(0);
            if ui.selectable_label(self.norm_ui.sub == "docs", format!("Документы ({})", docs_count + builtin_count)).clicked() { self.norm_ui.sub = "docs".into(); }
            ui.separator();
            ui.label("Поиск:"); ui.add(egui::TextEdit::singleline(&mut self.norm_ui.search).desired_width(320.0));
        });
        ui.separator();
        if self.norm_ui.sub == "docs" { self.render_norm_docs(ui, &ent); } else { self.render_norm_rules(ui, &ent); }
        // view snippet window
        if let Some(title) = self.norm_ui.view_title.clone() {
            let mut open = true;
            egui::Window::new(format!("Документ: {}", title)).open(&mut open).default_width(680.0).resizable(true).show(ui.ctx(), |ui| {
                egui::ScrollArea::vertical().max_height(520.0).show(ui, |ui| { ui.label(&self.norm_ui.view_text); });
            });
            if !open { self.norm_ui.view_title = None; }
        }
    }

    fn render_norm_rules(&mut self, ui: &mut egui::Ui, ent: &Obj) {
        let q = self.norm_ui.search.trim().to_lowercase();
        let rules: Vec<_> = self.store.catalog.rules.iter().filter(|r| {
            if q.is_empty() { return true; }
            let module = self.store.catalog.module(&r.module_id).map(|m| m.title.clone()).unwrap_or_else(|| r.module_id.clone());
            format!("{} {} {} {} {}", r.title, oe::event_label(&r.event), module, oe::term_label(r), r.legal_basis).to_lowercase().contains(&q)
        }).collect();
        let total = self.store.catalog.rules.len();
        ui.label(format!("Показано {} из {} требований. Для событий работника см. раздел «Обязательства».", rules.len(), total));
        let mut add_event_rule: Option<String> = None;
        egui::ScrollArea::both().auto_shrink([false, false]).show(ui, |ui| {
            egui::Grid::new("norm_rules_grid").striped(true).min_col_width(100.0).show(ui, |ui| {
                ui.strong("Требование"); ui.strong("Событие"); ui.strong("Модуль"); ui.strong("Срок / периодичность"); ui.strong("Нормативное основание"); ui.strong("Шаблон"); ui.end_row();
                for r in &rules {
                    ui.label(&r.title);
                    ui.label(oe::event_label(&r.event));
                    ui.label(self.store.catalog.module(&r.module_id).map(|m| m.title.clone()).unwrap_or_else(|| r.module_id.clone()));
                    ui.label(oe::term_label(r));
                    ui.label(&r.legal_basis);
                    ui.label(if r.template_id.is_empty() { "—".to_string() } else { r.template_id.clone() });
                    ui.end_row();
                }
            });
            if rules.is_empty() { ui.label("Ничего не найдено."); }
        });
        ui.separator();
        // attached documents quick summary for active entity
        ui.strong("Документы, прикреплённые к таблицам");
        let mut shown = 0usize;
        for tv in model::arr(ent.get("tabs")) {
            let tab = model::obj(Some(&tv));
            let docs = model::arr(tab.get("attachedDocs"));
            if docs.is_empty() { continue; }
            ui.label(format!("{}:", model::s(tab.get("name"))));
            for dv in &docs {
                let d = model::obj(Some(dv));
                shown += 1;
                ui.label(format!("  • {} ({})", model::s(d.get("fileName")), model::s(d.get("fileType"))));
            }
        }
        if shown == 0 { ui.label("Пока нет прикреплённых документов. Добавьте их на вкладке «Документы»."); }
        let _ = add_event_rule;
    }

    fn render_norm_docs(&mut self, ui: &mut egui::Ui, ent: &Obj) {
        let tabs = model::arr(ent.get("tabs"));
        // Tab selector for attachments
        if self.norm_ui.attach_tab.is_empty() {
            if let Some(t) = tabs.first() { self.norm_ui.attach_tab = model::s(model::obj(Some(t)).get("id")); }
        }
        ui.horizontal_wrapped(|ui| {
            ui.label("Таблица:");
            let cur = tabs.iter().map(|t| model::obj(Some(t))).find(|t| model::s(t.get("id")) == self.norm_ui.attach_tab).map(|t| model::s(t.get("name"))).unwrap_or_else(|| "— выберите —".into());
            egui::ComboBox::from_id_salt("norm_attach_tab").selected_text(cur).show_ui(ui, |ui| {
                for tv in &tabs {
                    let tab = model::obj(Some(tv));
                    let id = model::s(tab.get("id"));
                    if ui.selectable_label(self.norm_ui.attach_tab == id, model::s(tab.get("name"))).clicked() { self.norm_ui.attach_tab = id; }
                }
            });
            if ui.button("＋ Прикрепить документ…").clicked() { self.attach_document(); }
            ui.label("Файлы копируются в data/normatives/; встроенные документы остаются неизменными.");
        });
        ui.separator();
        let q = self.norm_ui.search.trim().to_lowercase();
        let builtin = builtin_docs();
        let mut view: Option<(String, String)> = None;
        let mut open_path: Option<std::path::PathBuf> = None;
        let mut delete_att: Option<(String, String)> = None; // (tab_id, doc_id)
        let root = self.store.data_root.clone();

        egui::ScrollArea::vertical().show(ui, |ui| {
            let mut total = 0usize;
            for tv in &tabs {
                let tab = model::obj(Some(tv));
                let tab_id = model::s(tab.get("id"));
                let module_id = model::s(tab.get("moduleId"));
                let tab_name = model::s(tab.get("name"));
                let mut entries: Vec<(Obj, bool)> = Vec::new(); // (doc, is_builtin)
                let builtin_key = { let b = builtin_tab_id_for(&module_id); if b.is_empty() { tab_id.clone() } else { b.to_string() } };
                if let Some(arr) = builtin.get(&builtin_key).and_then(|v| v.as_array()) {
                    for d in arr { entries.push((model::obj(Some(d)), true)); }
                }
                for dv in model::arr(tab.get("attachedDocs")) { entries.push((model::obj(Some(&dv)), false)); }
                let visible: Vec<_> = entries.into_iter().filter(|(d, _)| {
                    if q.is_empty() { return true; }
                    format!("{} {} {}", model::s(d.get("fileName")), model::s(d.get("contentSnippet")), tab_name).to_lowercase().contains(&q)
                }).collect();
                if visible.is_empty() { continue; }
                ui.strong(format!("{} — {}", tab_name, visible.len()));
                egui::Grid::new(format!("norm_docs_{}", tab_id)).striped(true).min_col_width(100.0).show(ui, |ui| {
                    ui.strong("Документ"); ui.strong("Тип"); ui.strong("Дата"); ui.strong("Размер"); ui.strong("Источник"); ui.strong("Действия"); ui.end_row();
                    for (d, is_builtin) in &visible {
                        total += 1;
                        let fname = model::s(d.get("fileName"));
                        ui.label(&fname).on_hover_text(model::s(d.get("contentSnippet")));
                        ui.label(model::s(d.get("fileType")));
                        ui.label(model::s(d.get("uploadDate")));
                        ui.label(model::s(d.get("sizeFormatted")));
                        ui.label(if *is_builtin { "встроенный" } else { "прикреплённый" });
                        ui.horizontal(|ui| {
                            if ui.small_button("Просмотр").clicked() { view = Some((fname.clone(), model::s(d.get("contentSnippet")))); }
                            let storage = model::s(d.get("storageFileName"));
                            if !storage.is_empty() && ui.small_button("Открыть файл").clicked() {
                                let p = if std::path::Path::new(&storage).is_absolute() { std::path::PathBuf::from(&storage) } else { root.join("normatives").join(&storage) };
                                open_path = Some(p);
                            }
                            if !*is_builtin && ui.small_button("Удалить").clicked() { delete_att = Some((tab_id.clone(), model::s(d.get("id")))); }
                        });
                        ui.end_row();
                    }
                });
                ui.add_space(6.0);
            }
            if total == 0 { ui.label("Документов по фильтру нет."); }
        });

        if let Some((title, text)) = view {
            self.norm_ui.view_title = Some(title);
            self.norm_ui.view_text = if text.trim().is_empty() { "Текст документа не загружен (для вложенных файлов откройте файл).".into() } else { text };
        }
        if let Some(p) = open_path {
            if p.exists() { let _ = open::that(&p); }
            else { self.set_status(format!("Файл не найден: {}", p.display())); }
        }
        if let Some((tab_id, doc_id)) = delete_att { self.delete_attachment(&tab_id, &doc_id); }
    }

    fn attach_document(&mut self) {
        let tab = match self.norm_ui.attach_tab.clone() { t if !t.is_empty() => t, _ => { self.set_status("Выберите таблицу"); return; } };
        let dialog = rfd::FileDialog::new().add_filter("Документы", &["docx", "doc", "pdf", "txt", "md", "rtf", "odt"]);
        let path = match dialog.pick_file() { Some(p) => p, None => return };
        let bytes = match std::fs::read(&path) { Ok(b) => b, Err(e) => { self.set_status(format!("Ошибка чтения файла: {}", e)); return; } };
        let file_name = path.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "document".into());
        let ext = path.extension().map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_else(|| "file".into());
        let root = self.store.data_root.clone();
        let dir = root.join("normatives");
        if let Err(e) = std::fs::create_dir_all(&dir) { self.set_status(format!("Не удалось создать папку normatives: {}", e)); return; }
        let storage = format!("{}_{}", &uuid::Uuid::new_v4().simple().to_string()[..8], documents::safe_file_name(&file_name));
        if let Err(e) = std::fs::write(dir.join(&storage), &bytes) { self.set_status(format!("Не удалось сохранить документ: {}", e)); return; }
        let snippet = if matches!(ext.as_str(), "txt" | "md" | "rtf") {
            String::from_utf8_lossy(&bytes).chars().take(600).collect::<String>()
        } else { String::new() };
        let now = chrono::Local::now().format("%Y-%m-%d").to_string();
        let size_fmt = documents::format_size(bytes.len());
        let id = format!("norm_att_{}", uuid::Uuid::new_v4().simple());
        let fid = id.clone(); let fname = file_name.clone(); let storage2 = storage.clone(); let ext2 = ext.clone(); let size2 = size_fmt.clone(); let now2 = now.clone(); let snip2 = snippet.clone(); let tab_id2 = tab.clone();
        let res = self.store.update_active_entity(|ent| {
            let mut tab_name = String::new();
            {
                let tabs = ent.get_mut("tabs").and_then(|v| v.as_array_mut());
                if let Some(tabs) = tabs {
                    for tv in tabs.iter_mut() {
                        let to = match tv.as_object_mut() { Some(o) => o, None => continue };
                        if model::s(to.get("id")) != tab_id2 { continue; }
                        tab_name = model::s(to.get("name"));
                        if !to.get("attachedDocs").map(|v| v.is_array()).unwrap_or(false) { to.insert("attachedDocs".into(), Value::Array(vec![])); }
                        let mut m = Map::new();
                        m.insert("id".into(), Value::String(fid.clone()));
                        m.insert("fileName".into(), Value::String(fname.clone()));
                        m.insert("fileType".into(), Value::String(ext2.clone()));
                        m.insert("uploadDate".into(), Value::String(now2.clone()));
                        m.insert("sizeFormatted".into(), Value::String(size2.clone()));
                        m.insert("contentSnippet".into(), Value::String(snip2.clone()));
                        m.insert("storageFileName".into(), Value::String(storage2.clone()));
                        m.insert("relatedTabName".into(), Value::String(tab_name.clone()));
                        to.get_mut("attachedDocs").unwrap().as_array_mut().unwrap().push(Value::Object(m));
                        break;
                    }
                }
            }
            crate::audit::append_audit(ent, "structure", &tab_id2, &tab_name, &fid, &fname, &format!("Прикреплён нормативный документ: {}", fname), vec![]);
        });
        match res { Ok(_) => self.set_status(format!("Документ прикреплён: {}", file_name)), Err(e) => self.set_status(format!("Ошибка: {}", e)) }
    }

    fn delete_attachment(&mut self, tab_id: &str, doc_id: &str) {
        let mut storage_to_remove: Option<String> = None;
        let _ = self.store.update_active_entity(|ent| {
            if let Some(tabs) = ent.get_mut("tabs").and_then(|v| v.as_array_mut()) {
                for tv in tabs.iter_mut() {
                    let to = match tv.as_object_mut() { Some(o) => o, None => continue };
                    if model::s(to.get("id")) != tab_id { continue; }
                    let tab_name = model::s(to.get("name"));
                    if let Some(arr) = to.get_mut("attachedDocs").and_then(|v| v.as_array_mut()) {
                        if let Some(pos) = arr.iter().position(|d| model::s(d.get("id")) == doc_id) {
                            let d = model::obj(Some(&arr[pos]));
                            storage_to_remove = Some(model::s(d.get("storageFileName")));
                            let fname = model::s(d.get("fileName"));
                            arr.remove(pos);
                            crate::audit::append_audit(ent, "structure", tab_id, &tab_name, doc_id, &fname, &format!("Удалён нормативный документ: {}", fname), vec![]);
                        }
                    }
                    break;
                }
            }
        });
        if let Some(s) = storage_to_remove {
            if !s.is_empty() {
                let p = self.store.data_root.join("normatives").join(&s);
                let _ = std::fs::remove_file(&p);
            }
        }
        self.set_status("Документ удалён");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn builtin_asset_has_five_docs() {
        let v = builtin_docs();
        let total: usize = v.as_object().unwrap().values().map(|x| x.as_array().unwrap().len()).sum();
        assert_eq!(total, 5);
        assert!(!v["tab_positions"][0]["contentSnippet"].as_str().unwrap().is_empty());
        assert_eq!(builtin_tab_id_for("medical"), "tab_med");
    }
}
