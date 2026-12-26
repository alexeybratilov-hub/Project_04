use crate::app::OtApp;
use crate::dates;
use crate::documents;
use crate::model::{self, Obj};
use chrono::NaiveDate;
use eframe::egui;
use serde_json::{Map, Value};

#[derive(Default, Clone)]
pub struct TemplateForm {
    pub id: String,
    pub is_new: bool,
    pub name: String,
    pub category: String,
    pub tab_id: String,
    pub naming_pattern: String,
    pub content: String,
    pub template_type: String,
    pub storage_file: String,
    pub detected_tags: Vec<String>,
    pub preview: String,
    pub built_in_id: String,
}

#[derive(Default, Clone)]
pub struct TagForm {
    pub id: String,
    pub name: String,
    pub tab_id: String,
    pub column_id: String,
    pub description: String,
}

pub struct TemplatesUi {
    pub sub: String, // "templates" | "tags" | "docs"
    pub search: String,
    pub form: TemplateForm,
    pub form_visible: bool,
    pub tag_form: TagForm,
    pub tag_visible: bool,
    pub docs_search: String,
    pub gen_tab: String,
    pub gen_row: String,
}

impl Default for TemplatesUi {
    fn default() -> Self {
        Self { sub: "templates".into(), search: String::new(), form: TemplateForm::default(), form_visible: false, tag_form: TagForm::default(), tag_visible: false, docs_search: String::new(), gen_tab: String::new(), gen_row: String::new() }
    }
}

fn template_from_canonical(t: &Obj) -> TemplateForm {
    let id = model::s(t.get("id"));
    TemplateForm {
        id: id.clone(),
        is_new: false,
        name: model::s(t.get("name")),
        category: model::s(t.get("category")),
        tab_id: model::s(t.get("tabId")),
        naming_pattern: model::s(t.get("namingPattern")),
        content: model::s(t.get("contentTemplate")),
        template_type: { let ty = model::s(t.get("templateType")); if ty.is_empty() { "text".into() } else { ty } },
        storage_file: model::s(t.get("storageFileName")),
        detected_tags: model::arr(t.get("detectedTags")).iter().map(|v| model::s(Some(v))).filter(|s| !s.is_empty()).collect(),
        preview: String::new(),
        built_in_id: if model::s(t.get("isBuiltIn")) == "true" { id } else { String::new() },
    }
}

impl OtApp {
    /// Генерация DOCX по строке (row_id) из любого шаблона (текстового или .docx).
    pub(crate) fn generate_document_from_row(&mut self, template_id: &str, row_id: &str, event_date: Option<NaiveDate>) -> Option<documents::GeneratedDocInfo> {
        if template_id.trim().is_empty() { self.set_status("Не выбран шаблон для генерации"); return None; }
        if row_id.trim().is_empty() { self.set_status("Не выбрана запись для генерации"); return None; }
        let catalog = self.store.catalog.clone();
        let root = self.store.data_root.clone();
        let mut info: Option<documents::GeneratedDocInfo> = None;
        let mut err: Option<String> = None;
        let tid = template_id.to_string();
        let rid = row_id.to_string();
        let res = self.store.update_active_entity(|ent| {
            let tabs = model::arr(ent.get("tabs"));
            let mut found_tab: Option<Obj> = None;
            let mut found_row: Option<Obj> = None;
            for tv in &tabs {
                let tab = match tv.as_object() { Some(t) => t, None => continue };
                let cols = model::columns(tab);
                for rv in model::arr(tab.get("rows")) {
                    let row = match rv.as_object() { Some(r) => r, None => continue };
                    if model::s(row.get("id")) == rid {
                        found_tab = Some(tab.clone());
                        found_row = Some(row.clone());
                        let _ = &cols;
                        break;
                    }
                }
                if found_row.is_some() { break; }
            }
            match (found_tab.as_ref(), found_row.as_ref()) {
                (Some(tab), Some(row)) => {
                    match documents::generate_from_template(ent, &catalog, &root, &tid, Some(tab), row, event_date) {
                        Ok(i) => {
                            // audit summary with row name
                            let cols = model::columns(tab);
                            let row_name = model::display_name(row, &cols);
                            crate::audit::append_audit(ent, "generate", &model::s(tab.get("id")), &model::s(tab.get("name")), &rid, &row_name, &format!("Сформирован документ: {}", i.file_name), vec![
                                crate::audit::AuditChange::new("Документ", "", i.file_name.clone()),
                                crate::audit::AuditChange::new("Путь", "", i.relative_path.clone()),
                            ]);
                            info = Some(i);
                        }
                        Err(e) => err = Some(e),
                    }
                }
                _ => err = Some(format!("Строка {} не найдена ни в одной таблице", rid)),
            }
        });
        if let Some(i) = info {
            self.set_status(format!("Документ сформирован: {}", i.relative_path));
            return Some(i);
        }
        match (res, err) {
            (Ok(_), Some(e)) => self.set_status(format!("Ошибка генерации: {}", e)),
            (Err(e), _) => self.set_status(format!("Ошибка сохранения: {}", e)),
            _ => {}
        }
        None
    }

    fn start_new_text_template(&mut self) {
        self.tpl_ui.form = TemplateForm { is_new: true, template_type: "text".into(), category: "Документы".into(), ..Default::default() };
        self.tpl_ui.form_visible = true;
    }

    fn edit_template(&mut self, id: &str) {
        let catalog = self.store.catalog.clone();
        if let Some(ent) = self.active_entity() {
            if let Some(t) = documents::find_template(&ent, &catalog, id) {
                self.tpl_ui.form = template_from_canonical(&t);
                self.tpl_ui.form_visible = true;
                if self.tpl_ui.form.tab_id.is_empty() { self.tpl_ui.gen_tab.clear(); }
                return;
            }
        }
        self.set_status("Шаблон не найден");
    }

    fn save_template_form(&mut self) {
        let f = self.tpl_ui.form.clone();
        if f.built_in_id.starts_with("builtin_") && f.template_type == "docx" && f.storage_file.is_empty() {
            self.set_status("Встроенный DOCX-бланк защищён от изменения. Для собственного бланка используйте «Импорт .docx-шаблона…».");
            return;
        }
        if f.name.trim().is_empty() { self.set_status("Укажите название шаблона"); return; }
        let target_id = if f.is_new || f.id.is_empty() { format!("tpl_{}", uuid::Uuid::new_v4().simple()) } else { f.id.clone() };
        let res = self.store.update_active_entity(|ent| {
            if !ent.get("templates").map(|v| v.is_array()).unwrap_or(false) { ent.insert("templates".into(), Value::Array(vec![])); }
            let arr = ent.get_mut("templates").unwrap().as_array_mut().unwrap();
            let id = target_id.clone();
            let existing_pos = arr.iter().position(|t| model::s(t.get("id")) == id);
            let is_builtin_source = !f.built_in_id.is_empty() || f.id.starts_with("tpl_") && existing_pos.is_none() && !f.is_new && false;
            let mut m = Map::new();
            m.insert("id".into(), Value::String(id.clone()));
            m.insert("name".into(), Value::String(f.name.clone()));
            m.insert("tabId".into(), Value::String(f.tab_id.clone()));
            m.insert("category".into(), Value::String(f.category.clone()));
            m.insert("namingPattern".into(), Value::String(f.naming_pattern.clone()));
            m.insert("contentTemplate".into(), Value::String(f.content.clone()));
            m.insert("templateType".into(), Value::String(f.template_type.clone()));
            m.insert("isBuiltIn".into(), Value::Bool(false));
            m.insert("isArchived".into(), Value::Bool(false));
            let storage = if f.template_type == "docx" { f.storage_file.clone() } else { String::new() };
            m.insert("fileName".into(), Value::String(if storage.is_empty() { format!("{}.docx", documents::safe_file_name(&f.name)) } else { storage }));
            if !f.storage_file.is_empty() { m.insert("storageFileName".into(), Value::String(f.storage_file.clone())); }
            if !f.built_in_id.is_empty() { m.insert("builtInId".into(), Value::String(f.built_in_id.clone())); }
            if !f.detected_tags.is_empty() {
                m.insert("detectedTags".into(), Value::Array(f.detected_tags.iter().map(|t| Value::String(format!("{{{}}}", t))).collect()));
            }
            if let Some(pos) = existing_pos {
                let old_name = model::s(arr[pos].get("name"));
                arr[pos] = Value::Object(m);
                let _ = is_builtin_source;
                crate::audit::append_audit(ent, "structure", "", "", &id, &f.name, &format!("Изменён шаблон: {}", f.name), vec![crate::audit::AuditChange::new("Название", old_name, f.name.clone())]);
            } else {
                arr.push(Value::Object(m));
                crate::audit::append_audit(ent, "structure", "", "", &id, &f.name, &format!("Создан шаблон: {}", f.name), vec![]);
            }
        });
        match res {
            Ok(_) => {
                self.set_status("Шаблон сохранён");
                self.tpl_ui.form.is_new = false;
                self.edit_template(&target_id);
            }
            Err(e) => self.set_status(format!("Ошибка сохранения шаблона: {}", e)),
        }
    }

    fn delete_user_template(&mut self, id: &str) {
        let _ = self.store.update_active_entity(|ent| {
            if let Some(arr) = ent.get_mut("templates").and_then(|v| v.as_array_mut()) {
                if let Some(pos) = arr.iter().position(|t| model::s(t.get("id")) == id) {
                    let name = model::s(arr[pos].get("name"));
                    arr.remove(pos);
                    crate::audit::append_audit(ent, "structure", "", "", &id, &name, &format!("Удалён шаблон: {}", name), vec![]);
                }
            }
        });
        self.tpl_ui.form_visible = false;
        self.set_status("Шаблон удалён");
    }

    fn import_docx_template(&mut self) {
        let dialog = rfd::FileDialog::new().add_filter("Word DOCX", &["docx"]);
        let path = match dialog.pick_file() { Some(p) => p, None => return };
        let bytes = match std::fs::read(&path) { Ok(b) => b, Err(e) => { self.set_status(format!("Ошибка чтения файла: {}", e)); return; } };
        let (tags, preview) = match crate::docx::inspect_docx(&path) { Ok(v) => v, Err(e) => (vec![], format!("Не удалось разобрать шаблон: {}", e)) };
        let source_name = path.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "template.docx".into());
        let stem = std::path::Path::new(&source_name).file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "template".into());
        let safe = documents::safe_file_name(&stem);
        let storage_name = format!("{}_{}.docx", safe, &uuid::Uuid::new_v4().simple().to_string()[..8]);
        let root = self.store.data_root.clone();
        let dir = root.join("templates");
        if let Err(e) = std::fs::create_dir_all(&dir) { self.set_status(format!("Не удалось создать папку шаблонов: {}", e)); return; }
        let storage_path = dir.join(&storage_name);
        if let Err(e) = std::fs::write(&storage_path, &bytes) { self.set_status(format!("Не удалось сохранить шаблон: {}", e)); return; }
        let storage_rel = format!("templates/{}", storage_name);
        let now = chrono::Local::now().format("%Y-%m-%d").to_string();
        let new_id = format!("tpl_{}", uuid::Uuid::new_v4().simple());
        let name_clone = stem.clone();
        let preview_clone = preview.clone();
        let size_fmt = documents::format_size(bytes.len());
        let tags_fmt: Vec<String> = tags.iter().map(|t| format!("{{{}}}", t)).collect();
        let res = self.store.update_active_entity(|ent| {
            if !ent.get("templates").map(|v| v.is_array()).unwrap_or(false) { ent.insert("templates".into(), Value::Array(vec![])); }
            let mut m = Map::new();
            m.insert("id".into(), Value::String(new_id.clone()));
            m.insert("name".into(), Value::String(stem.clone()));
            m.insert("category".into(), Value::String("Документы".into()));
            m.insert("tabId".into(), Value::String(String::new()));
            m.insert("fileName".into(), Value::String(source_name.clone()));
            m.insert("namingPattern".into(), Value::String(String::new()));
            m.insert("contentTemplate".into(), Value::String(preview_clone.clone()));
            m.insert("templateType".into(), Value::String("docx".into()));
            m.insert("sourceFileName".into(), Value::String(source_name.clone()));
            m.insert("storageFileName".into(), Value::String(storage_rel.clone()));
            m.insert("uploadedAt".into(), Value::String(now.clone()));
            m.insert("fileSizeFormatted".into(), Value::String(size_fmt.clone()));
            m.insert("detectedTags".into(), Value::Array(tags_fmt.iter().map(|t| Value::String(t.clone())).collect()));
            m.insert("isBuiltIn".into(), Value::Bool(false));
            m.insert("isArchived".into(), Value::Bool(false));
            ent.get_mut("templates").unwrap().as_array_mut().unwrap().push(Value::Object(m));
            crate::audit::append_audit(ent, "structure", "", "", &new_id, &name_clone, &format!("Импортирован .docx-шаблон: {} (тегов: {})", source_name, tags.len()), vec![]);
        });
        match res {
            Ok(_) => {
                self.tpl_ui.form = TemplateForm {
                    id: new_id.clone(), is_new: false, name: stem, category: "Документы".into(), tab_id: String::new(),
                    naming_pattern: String::new(), content: preview, template_type: "docx".into(), storage_file: storage_rel,
                    detected_tags: tags, preview: String::new(), built_in_id: String::new(),
                };
                self.tpl_ui.form_visible = true;
                self.tpl_ui.sub = "templates".into();
                self.set_status(format!("Шаблон .docx импортирован: {}", source_name));
            }
            Err(e) => self.set_status(format!("Ошибка сохранения шаблона: {}", e)),
        }
    }

    fn save_tag_form(&mut self) {
        let f = self.tpl_ui.tag_form.clone();
        let mut name = f.name.trim().to_string();
        if name.is_empty() { self.set_status("Укажите имя тега"); return; }
        if !name.starts_with('{') { name = format!("{{{}}}", name); }
        let name_clone = name.clone();
        let res = self.store.update_active_entity(|ent| {
            if !ent.get("tags").map(|v| v.is_array()).unwrap_or(false) { ent.insert("tags".into(), Value::Array(vec![])); }
            let arr = ent.get_mut("tags").unwrap().as_array_mut().unwrap();
            let id = if f.id.is_empty() { format!("tag_{}", uuid::Uuid::new_v4().simple()) } else { f.id.clone() };
            let mut m = Map::new();
            m.insert("id".into(), Value::String(id.clone()));
            m.insert("name".into(), Value::String(name_clone.clone()));
            m.insert("tabId".into(), Value::String(f.tab_id.clone()));
            m.insert("columnId".into(), Value::String(f.column_id.clone()));
            m.insert("description".into(), Value::String(f.description.clone()));
            if let Some(pos) = arr.iter().position(|t| model::s(t.get("id")) == id) { arr[pos] = Value::Object(m); }
            else { arr.push(Value::Object(m)); }
            crate::audit::append_audit(ent, "structure", "", "", &id, &name_clone, &format!("Сохранён тег {}", name_clone), vec![]);
        });
        match res { Ok(_) => { self.tpl_ui.tag_form = TagForm::default(); self.tpl_ui.tag_visible = false; self.set_status("Тег сохранён"); } Err(e) => self.set_status(format!("Ошибка: {}", e)) }
    }

    fn delete_tag(&mut self, id: &str) {
        let _ = self.store.update_active_entity(|ent| {
            if let Some(arr) = ent.get_mut("tags").and_then(|v| v.as_array_mut()) {
                if let Some(pos) = arr.iter().position(|t| model::s(t.get("id")) == id) {
                    let name = model::s(arr[pos].get("name"));
                    arr.remove(pos);
                    crate::audit::append_audit(ent, "structure", "", "", id, &name, &format!("Удалён тег {}", name), vec![]);
                }
            }
        });
        self.set_status("Тег удалён");
    }

    fn tab_columns(&self, tab_id: &str) -> Vec<(String, String)> {
        let mut out = Vec::new();
        if let Some(ent) = self.active_entity() {
            for t in model::arr(ent.get("tabs")) {
                let tab = model::obj(Some(&t));
                if model::s(tab.get("id")) == tab_id || model::s(tab.get("moduleId")) == tab_id {
                    for c in model::columns(&tab) {
                        out.push((model::s(c.get("id")), model::s(c.get("name"))));
                    }
                }
            }
        }
        out
    }

    pub(crate) fn ui_templates_full(&mut self, ui: &mut egui::Ui) {
        ui.heading("Шаблоны и документы");
        ui.label("Текстовые шаблоны и готовые .docx-бланки с тегами {…}; генерация документов в папку documents/.");
        ui.separator();
        let subs = [("templates", "Шаблоны"), ("tags", "Теги"), ("docs", "Сформированные документы")];
        ui.horizontal(|ui| {
            for (k, label) in subs {
                if ui.selectable_label(self.tpl_ui.sub == k, label).clicked() { self.tpl_ui.sub = k.to_string(); }
            }
        });
        ui.separator();
        match self.tpl_ui.sub.as_str() {
            "tags" => self.render_tags_sub(ui),
            "docs" => self.render_docs_sub(ui, false),
            _ => self.render_templates_sub(ui),
        }
    }

    pub(crate) fn ui_generated_docs_full(&mut self, ui: &mut egui::Ui) {
        self.render_docs_sub(ui, true);
    }

    fn render_templates_sub(&mut self, ui: &mut egui::Ui) {
        let ent = match self.active_entity() { Some(e) => e, None => { ui.label("Нет активной организации."); return; } };
        let templates = documents::list_templates(&ent, &self.store.catalog);
        ui.horizontal(|ui| {
            if ui.button("＋ Новый текстовый шаблон").clicked() { self.start_new_text_template(); }
            if ui.button("📥 Импорт .docx-шаблона…").clicked() { self.import_docx_template(); }
            ui.separator();
            ui.label("Поиск:"); ui.add(egui::TextEdit::singleline(&mut self.tpl_ui.search).desired_width(200.0));
        });
        let q = self.tpl_ui.search.trim().to_lowercase();
        ui.separator();
        let mut select_id: Option<String> = None;
        let mut delete_id: Option<String> = None;
        egui::ScrollArea::vertical().max_height(260.0).show(ui, |ui| {
            egui::Grid::new("templates_list_grid").striped(true).min_col_width(100.0).show(ui, |ui| {
                ui.strong("Шаблон"); ui.strong("Категория"); ui.strong("Тип"); ui.strong("Модуль"); ui.strong("Действия"); ui.end_row();
                for t in &templates {
                    let id = model::s(t.get("id"));
                    let name = model::s(t.get("name"));
                    let cat = model::s(t.get("category"));
                    let builtin = model::s(t.get("isBuiltIn")) == "true";
                    if !q.is_empty() && !format!("{} {}", name, cat).to_lowercase().contains(&q) { continue; }
                    let ty = if documents::is_docx_template(t) { "DOCX-бланк" } else { "Текст" };
                    ui.label(&name);
                    ui.label(&cat);
                    ui.label(ty);
                    ui.label(model::s(t.get("tabId")));
                    ui.horizontal(|ui| {
                        if ui.small_button("Открыть").clicked() { select_id = Some(id.clone()); }
                        if !builtin && ui.small_button("Удалить").clicked() { delete_id = Some(id.clone()); }
                        if builtin && model::s(t.get("builtinDocx")) == "true" { ui.label("встроенный обезличенный бланк"); }
                        else if builtin { ui.label("встроенный"); }
                    });
                    ui.end_row();
                }
            });
        });
        if let Some(id) = select_id { self.edit_template(&id); }
        if let Some(id) = delete_id { self.delete_user_template(&id); }
        ui.separator();

        if !self.tpl_ui.form_visible {
            ui.label("Выберите шаблон в списке или создайте новый / импортируйте .docx-бланк.");
            return;
        }
        // --- Editor ---
        let tabs = model::arr(ent.get("tabs"));
        let f_is_new = self.tpl_ui.form.is_new;
        let f_is_docx = self.tpl_ui.form.template_type == "docx";
        ui.strong(if f_is_new { "Новый шаблон" } else if f_is_docx { "Редактирование .docx-шаблона" } else { "Редактирование шаблона" });
        egui::Grid::new("tpl_form_grid").num_columns(2).spacing([8.0, 4.0]).show(ui, |ui| {
            ui.label("Название"); ui.add(egui::TextEdit::singleline(&mut self.tpl_ui.form.name).desired_width(520.0)); ui.end_row();
            ui.label("Категория"); ui.add(egui::TextEdit::singleline(&mut self.tpl_ui.form.category).desired_width(300.0)); ui.end_row();
            ui.label("Модуль (вкладка)");
            let cur_tab = { let id = self.tpl_ui.form.tab_id.clone(); tabs.iter().map(|t| model::obj(Some(t))).find(|t| model::s(t.get("id")) == id).map(|t| model::s(t.get("name"))).unwrap_or_else(|| "— любая —".into()) };
            egui::ComboBox::from_id_salt("tpl_form_tab").selected_text(cur_tab).show_ui(ui, |ui| {
                if ui.selectable_label(self.tpl_ui.form.tab_id.is_empty(), "— любая —").clicked() { self.tpl_ui.form.tab_id.clear(); }
                for tv in &tabs {
                    let tab = model::obj(Some(tv));
                    let id = model::s(tab.get("id"));
                    if ui.selectable_label(self.tpl_ui.form.tab_id == id, model::s(tab.get("name"))).clicked() { self.tpl_ui.form.tab_id = id; }
                }
            });
            ui.end_row();
            ui.label("Шаблон имени файла"); ui.add(egui::TextEdit::singleline(&mut self.tpl_ui.form.naming_pattern).desired_width(520.0).hint_text("например: Приказ_{ФИО}_ОТ.docx; пусто — название + ФИО")); ui.end_row();
        });
        if f_is_docx {
            ui.separator();
            if self.tpl_ui.form.built_in_id.starts_with("builtin_") && self.tpl_ui.form.storage_file.is_empty() {
                ui.colored_label(egui::Color32::from_rgb(160, 90, 0), "Встроенный обезличенный DOCX-бланк: можно выбрать запись и сформировать документ; текст бланка не изменяется. Для своего бланка импортируйте .docx.");
            } else { ui.label(format!("Файл: {}", self.tpl_ui.form.storage_file)); }
            ui.label(format!("Обнаруженные теги ({}): {}", self.tpl_ui.form.detected_tags.len(), if self.tpl_ui.form.detected_tags.is_empty() { "—".into() } else { self.tpl_ui.form.detected_tags.iter().map(|t| format!("{{{}}}", t)).collect::<Vec<_>>().join(", ") }));
            if !self.tpl_ui.form.content.is_empty() {
                ui.label("Предпросмотр текста шаблона:");
                egui::ScrollArea::vertical().max_height(120.0).id_salt("docx_preview").show(ui, |ui| {
                    ui.label(&self.tpl_ui.form.content);
                });
            }
            ui.label("Текст документа подставляется в XML Word; неизвестные теги остаются без изменений.");
        } else {
            ui.separator();
            ui.label("Текст шаблона (теги {…} подставляются данными записи и профиля организации):");
            let mut tags_clicked: Vec<String> = Vec::new();
            ui.horizontal_wrapped(|ui| {
                ui.label("Теги:");
                let system = ["Организация", "Организация_полное", "Краткое", "ИНН", "КПП", "ОГРН", "Адрес", "Юридический_адрес", "Директор", "Генеральный_директор", "Телефон", "Email", "ФИО", "ФИО_работника", "Должность", "Подразделение", "Табельный", "Табельный_номер", "СНИЛС", "Дата_приёма", "Дата_события", "Сегодня", "Номер"];
                for t in system {
                    if ui.small_button(format!("{{{}}}", t)).clicked() { tags_clicked.push(t.to_string()); }
                }
                for (_, cname) in self.tab_columns(&self.tpl_ui.form.tab_id.clone()) {
                    if !cname.is_empty() && ui.small_button(format!("{{{}}}", cname)).clicked() { tags_clicked.push(cname); }
                }
            });
            egui::ScrollArea::vertical().max_height(300.0).id_salt("tpl_content_scroll").show(ui, |ui| {
                ui.add(egui::TextEdit::multiline(&mut self.tpl_ui.form.content).desired_rows(14).desired_width(f32::INFINITY));
            });
            for t in tags_clicked { self.tpl_ui.form.content.push_str(&format!(" {{{}}}", t)); }
            if let Some(ent_now) = self.active_entity() {
                let found = crate::tags::list_tags(&self.tpl_ui.form.content);
                let unknown: Vec<String> = found.iter().filter(|t| {
                    let probe = crate::tags::TagContext::build(&ent_now, None, &Map::new(), None);
                    probe.resolve(t).is_none()
                }).cloned().collect();
                if !found.is_empty() {
                    ui.label(format!("Теги в шаблоне: {}", found.iter().map(|t| format!("{{{}}}", t)).collect::<Vec<_>>().join(", ")));
                }
                if !unknown.is_empty() { ui.colored_label(egui::Color32::from_rgb(190, 120, 0), format!("Не распознаны без выбранной записи (проверьте при генерации): {}", unknown.join(", "))); }
            }
        }
        ui.separator();
        let mut do_save = false;
        let mut do_delete: Option<String> = None;
        ui.horizontal(|ui| {
            if ui.button("💾 Сохранить шаблон").clicked() { do_save = true; }
            if !f_is_new && !self.tpl_ui.form.id.is_empty() && !self.tpl_ui.form.built_in_id.is_empty() {
                ui.label("Копия встроенного шаблона сохраняется как пользовательский.");
            }
            if !f_is_new && !self.tpl_ui.form.id.is_empty() {
                let id = self.tpl_ui.form.id.clone();
                if ui.button("Удалить шаблон").clicked() { do_delete = Some(id); }
            }
        });
        if do_save { self.save_template_form(); }
        if let Some(id) = do_delete { self.delete_user_template(&id); }
        ui.separator();
        // --- Generation panel ---
        ui.strong("Сформировать документ по шаблону");
        if f_is_new { ui.label("Сначала сохраните шаблон."); return; }
        if self.tpl_ui.gen_tab.is_empty() { if !self.tpl_ui.form.tab_id.is_empty() { self.tpl_ui.gen_tab = self.tpl_ui.form.tab_id.clone(); } else if let Some(t) = tabs.first() { self.tpl_ui.gen_tab = model::s(model::obj(Some(t)).get("id")); } }
        let rows_for_tab: Vec<(String, String)> = {
            let mut v = Vec::new();
            for tv in &tabs {
                let tab = model::obj(Some(tv));
                if model::s(tab.get("id")) == self.tpl_ui.gen_tab {
                    let cols = model::columns(&tab);
                    for r in model::arr(tab.get("rows")) {
                        let o = model::obj(Some(&r));
                        let id = model::s(o.get("id"));
                        let name = model::display_name(&o, &cols);
                        let is_id = name == id;
                        v.push((id.clone(), if is_id { format!("{} [{}]", name, id) } else { name }));
                    }
                    break;
                }
            }
            v
        };
        ui.horizontal_wrapped(|ui| {
            ui.label("Таблица:");
            let cur_tab_name = tabs.iter().map(|t| model::obj(Some(t))).find(|t| model::s(t.get("id")) == self.tpl_ui.gen_tab).map(|t| model::s(t.get("name"))).unwrap_or_else(|| "— выберите —".into());
            egui::ComboBox::from_id_salt("gen_tab_combo").selected_text(cur_tab_name).show_ui(ui, |ui| {
                for tv in &tabs {
                    let tab = model::obj(Some(tv));
                    let id = model::s(tab.get("id"));
                    if ui.selectable_label(self.tpl_ui.gen_tab == id, model::s(tab.get("name"))).clicked() { self.tpl_ui.gen_tab = id; self.tpl_ui.gen_row.clear(); }
                }
            });
            ui.label("Запись:");
            let cur_row_label = rows_for_tab.iter().find(|(id, _)| *id == self.tpl_ui.gen_row).map(|(_, n)| n.clone()).unwrap_or_else(|| "— выберите —".into());
            egui::ComboBox::from_id_salt("gen_row_combo").width(280.0).selected_text(cur_row_label).show_ui(ui, |ui| {
                for (id, name) in &rows_for_tab {
                    if ui.selectable_label(self.tpl_ui.gen_row == *id, name).clicked() { self.tpl_ui.gen_row = id.clone(); }
                }
            });
            if ui.button("📄 Сформировать DOCX").clicked() {
                let tid = self.tpl_ui.form.id.clone();
                if tid.is_empty() { self.set_status("Сначала сохраните шаблон"); }
                else { self.generate_document_from_row(&tid, &self.tpl_ui.gen_row.clone(), None); }
            }
        });
        if rows_for_tab.is_empty() { ui.label("В выбранной таблице нет записей — добавьте запись или выберите другую таблицу."); }
    }

    fn render_tags_sub(&mut self, ui: &mut egui::Ui) {
        let ent = match self.active_entity() { Some(e) => e, None => { ui.label("Нет активной организации."); return; } };
        ui.label("Пользовательские теги: связывают имя тега в шаблоне с колонкой выбранной таблицы (переопределяют системные).");
        ui.horizontal(|ui| {
            if ui.button("＋ Новый тег").clicked() { self.tpl_ui.tag_form = TagForm::default(); self.tpl_ui.tag_visible = true; }
        });
        ui.separator();
        let tags = model::arr(ent.get("tags"));
        let mut edit_id: Option<String> = None;
        let mut del_id: Option<String> = None;
        let tabs = model::arr(ent.get("tabs"));
        egui::ScrollArea::vertical().max_height(260.0).id_salt("tags_list").show(ui, |ui| {
            egui::Grid::new("tags_grid").striped(true).show(ui, |ui| {
                ui.strong("Тег"); ui.strong("Таблица"); ui.strong("Колонка"); ui.strong("Описание"); ui.strong("Действия"); ui.end_row();
                for tv in &tags {
                    let t = model::obj(Some(tv));
                    let id = model::s(t.get("id"));
                    ui.label(model::s(t.get("name")));
                    let tab_name = tabs.iter().map(|x| model::obj(Some(x))).find(|x| model::s(x.get("id")) == model::s(t.get("tabId"))).map(|x| model::s(x.get("name"))).unwrap_or_else(|| model::s(t.get("tabId")));
                    ui.label(tab_name);
                    ui.label(model::s(t.get("columnId")));
                    ui.label(model::s(t.get("description")));
                    ui.horizontal(|ui| {
                        if ui.small_button("Изменить").clicked() { edit_id = Some(id.clone()); }
                        if ui.small_button("Удалить").clicked() { del_id = Some(id.clone()); }
                    });
                    ui.end_row();
                }
            });
            if tags.is_empty() { ui.label("Пользовательских тегов пока нет."); }
        });
        if let Some(id) = edit_id {
            if let Some(t) = tags.iter().map(|v| model::obj(Some(v))).find(|t| model::s(t.get("id")) == id) {
                self.tpl_ui.tag_form = TagForm { id, name: model::s(t.get("name")), tab_id: model::s(t.get("tabId")), column_id: model::s(t.get("columnId")), description: model::s(t.get("description")) };
                self.tpl_ui.tag_visible = true;
            }
        }
        if let Some(id) = del_id { self.delete_tag(&id); }
        if self.tpl_ui.tag_visible {
            ui.separator();
            ui.strong(if self.tpl_ui.tag_form.id.is_empty() { "Новый тег" } else { "Изменение тега" });
            egui::Grid::new("tag_form_grid").num_columns(2).show(ui, |ui| {
                ui.label("Имя тега"); ui.add(egui::TextEdit::singleline(&mut self.tpl_ui.tag_form.name).hint_text("например: {Номер_приказа}")); ui.end_row();
                ui.label("Таблица");
                let cur = tabs.iter().map(|x| model::obj(Some(x))).find(|x| model::s(x.get("id")) == self.tpl_ui.tag_form.tab_id).map(|x| model::s(x.get("name"))).unwrap_or_else(|| "— выберите —".into());
                egui::ComboBox::from_id_salt("tag_tab_combo").selected_text(cur).show_ui(ui, |ui| {
                    for tv in &tabs {
                        let tab = model::obj(Some(tv));
                        let id = model::s(tab.get("id"));
                        if ui.selectable_label(self.tpl_ui.tag_form.tab_id == id, model::s(tab.get("name"))).clicked() { self.tpl_ui.tag_form.tab_id = id; self.tpl_ui.tag_form.column_id.clear(); }
                    }
                });
                ui.end_row();
                ui.label("Колонка");
                let cols = self.tab_columns(&self.tpl_ui.tag_form.tab_id.clone());
                let cur_col = cols.iter().find(|(id, _)| *id == self.tpl_ui.tag_form.column_id).map(|(_, n)| n.clone()).unwrap_or_else(|| "— выберите —".into());
                egui::ComboBox::from_id_salt("tag_col_combo").selected_text(cur_col).show_ui(ui, |ui| {
                    for (id, name) in &cols { if ui.selectable_label(self.tpl_ui.tag_form.column_id == *id, name).clicked() { self.tpl_ui.tag_form.column_id = id.clone(); } }
                });
                ui.end_row();
                ui.label("Описание"); ui.add(egui::TextEdit::singleline(&mut self.tpl_ui.tag_form.description).desired_width(420.0)); ui.end_row();
            });
            let mut save = false; let mut cancel = false;
            ui.horizontal(|ui| {
                if ui.button("Сохранить тег").clicked() { save = true; }
                if ui.button("Отмена").clicked() { cancel = true; }
            });
            if save { self.save_tag_form(); }
            if cancel { self.tpl_ui.tag_visible = false; }
        }
    }

    fn render_docs_sub(&mut self, ui: &mut egui::Ui, standalone: bool) {
        if standalone {
            ui.heading("Сформированные документы");
            ui.label("Реестр сформированных DOCX-документов активной организации. Файлы лежат в папке documents/.");
        }
        ui.horizontal(|ui| {
            ui.label("Поиск:"); ui.add(egui::TextEdit::singleline(&mut self.tpl_ui.docs_search).desired_width(260.0));
            if ui.button("Открыть папку документов").clicked() {
                let root = self.store.data_root.join("documents");
                std::fs::create_dir_all(&root).ok();
                let _ = open::that(&root);
            }
        });
        ui.separator();
        let ent = match self.active_entity() { Some(e) => e, None => { ui.label("Нет активной организации."); return; } };
        let docs = model::arr(ent.get("generatedDocs"));
        let q = self.tpl_ui.docs_search.trim().to_lowercase();
        let root = self.store.data_root.clone();
        let mut to_remove: Option<String> = None;
        let mut open_path: Option<std::path::PathBuf> = None;
        egui::ScrollArea::both().auto_shrink([false, false]).show(ui, |ui| {
            egui::Grid::new("generated_docs_grid").striped(true).min_col_width(80.0).show(ui, |ui| {
                ui.strong("Дата"); ui.strong("Категория"); ui.strong("Название"); ui.strong("Файл"); ui.strong("Раздел / запись"); ui.strong("Размер"); ui.strong("Действия"); ui.end_row();
                for dv in docs.iter().rev() {
                    let d = model::obj(Some(dv));
                    let hay = format!("{} {} {} {}", model::s(d.get("title")), model::s(d.get("fileName")), model::s(d.get("category")), model::s(d.get("rowIdentifier"))).to_lowercase();
                    if !q.is_empty() && !hay.contains(&q) { continue; }
                    ui.label(model::s(d.get("dateFormatted")));
                    ui.label(model::s(d.get("category")));
                    ui.label(model::s(d.get("title")));
                    ui.label(model::s(d.get("fileName")));
                    ui.label(format!("{} / {}", model::s(d.get("sourceTabName")), model::s(d.get("rowIdentifier"))));
                    ui.label(model::s(d.get("sizeFormatted")));
                    ui.horizontal(|ui| {
                        if ui.small_button("Открыть").clicked() { open_path = Some(documents::find_generated_doc_path(&root, &d)); }
                        if ui.small_button("Убрать из реестра").clicked() { to_remove = Some(model::s(d.get("id"))); }
                    });
                    ui.end_row();
                }
            });
            if docs.is_empty() { ui.label("Документов ещё нет. Сформируйте документ на экране «Шаблоны»."); }
        });
        if let Some(path) = open_path {
            if path.exists() { let _ = open::that(&path); }
            else { self.set_status(format!("Файл не найден: {}", path.display())); }
        }
        if let Some(id) = to_remove {
            let _ = self.store.update_active_entity(|ent| {
                if let Some(arr) = ent.get_mut("generatedDocs").and_then(|v| v.as_array_mut()) {
                    if let Some(pos) = arr.iter().position(|d| model::s(d.get("id")) == id) {
                        let name = model::s(arr[pos].get("title"));
                        arr.remove(pos);
                        crate::audit::append_audit(ent, "structure", "", "", &id, &name, &format!("Документ убран из реестра: {}", name), vec![]);
                    }
                }
            });
            self.set_status("Запись реестра удалена (файл на диске сохранён)");
        }
    }
}
