use crate::builtin_templates;
use crate::catalog::Catalog;
use crate::dates;
use crate::docx;
use crate::model::{self, Obj};
use crate::tags::{self, TagContext};
use anyhow::{Context, Result};
use chrono::NaiveDate;
use serde_json::{Map, Value};
use std::path::{Path, PathBuf};

pub fn safe_file_name(value: &str) -> String {
    let mut name = if value.trim().is_empty() { "Документ".to_string() } else { value.trim().to_string() };
    for ch in ['<', '>', ':', '"', '/', '\\', '|', '?', '*'] { name = name.replace(ch, " "); }
    name = name.chars().map(|c| if (c as u32) < 32 { ' ' } else { c }).collect();
    let mut name = name.trim().trim_end_matches('.').to_string();
    if name.is_empty() { name = "Документ".into(); }
    let mut name: String = name.chars().take(150).collect();
    // зарезервированные имена устройств Windows (CON, PRN, AUX, NUL, COM1…9, LPT1…9):
    // подчёркивание добавляем к основе ДО расширения (nul.txt -> nul_.txt), иначе имя всё ещё указывает на устройство
    let stem = name.split('.').next().unwrap_or("").trim().to_uppercase();
    let reserved = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || ((stem.starts_with("COM") || stem.starts_with("LPT")) && stem.len() == 4 && stem.as_bytes()[3].is_ascii_digit() && stem.as_bytes()[3] != b'0');
    if reserved {
        if let Some(dot) = name.find('.') { name.insert(dot, '_'); } else { name.push('_'); }
    }
    name
}

pub fn format_size(bytes: usize) -> String {
    if bytes < 1024 { format!("{} Б", bytes) }
    else if bytes < 1024 * 1024 { format!("{:.1} КБ", bytes as f64 / 1024.0) }
    else { format!("{:.2} МБ", bytes as f64 / (1024.0 * 1024.0)) }
}

pub fn generate_simple_docx(title: &str, lines: &[String], out_path: &Path) -> Result<()> {
    let bytes = docx::build_simple_docx(title, lines)?;
    if let Some(parent) = out_path.parent() { std::fs::create_dir_all(parent)?; }
    std::fs::write(out_path, bytes)?;
    Ok(())
}

/// Каноническое представление шаблона (единое для встроенных и пользовательских).
/// Поля: id, name, category, tabId, contentTemplate, templateType ("text"|"docx"),
/// storageFileName, namingPattern, isBuiltIn, fileName.
pub fn list_templates(ent: &Obj, catalog: &Catalog) -> Vec<Obj> {
    let mut out: Vec<Obj> = Vec::new();
    let user_templates = model::arr(ent.get("templates"));
    for t in &user_templates {
        let o = model::obj(Some(t));
        if model::s(o.get("isArchived")) == "true" { continue; }
        out.push(canonical_user_template(&o));
    }
    for ct in &catalog.templates {
        // если встроенный шаблон уже переопределён пользовательской копией — не дублируем
        let shadowed = out.iter().any(|u| model::s(u.get("id")) == ct.id || model::s(u.get("builtInId")) == ct.id);
        if shadowed { continue; }
        let mut m = Map::new();
        m.insert("id".into(), Value::String(ct.id.clone()));
        m.insert("name".into(), Value::String(ct.name.clone()));
        m.insert("category".into(), Value::String(ct.category.clone()));
        m.insert("tabId".into(), Value::String(String::new()));
        m.insert("contentTemplate".into(), Value::String(ct.content.clone()));
        m.insert("templateType".into(), Value::String(if ct.is_docx() { "docx".into() } else { "text".into() }));
        m.insert("storageFileName".into(), Value::String(ct.file.clone()));
        m.insert("fileName".into(), Value::String(ct.file.clone()));
        m.insert("namingPattern".into(), Value::String(String::new()));
        m.insert("isBuiltIn".into(), Value::Bool(true));
        out.push(m);
    }
    // Встроенные обезличенные DOCX-формы (Вводный, СЛ, листы ознакомления, МО, ПСО, карточка СИЗ).
    for b in builtin_templates::all() {
        let shadowed = out.iter().any(|u| model::s(u.get("id")) == b.id || model::s(u.get("builtInId")) == b.id);
        if shadowed { continue; }
        let mut m = Map::new();
        m.insert("id".into(), Value::String(b.id.into()));
        m.insert("name".into(), Value::String(b.name.into()));
        m.insert("category".into(), Value::String(b.category.into()));
        m.insert("tabId".into(), Value::String(b.tab_id.into()));
        m.insert("contentTemplate".into(), Value::String(b.description.into()));
        m.insert("templateType".into(), Value::String("docx".into()));
        m.insert("storageFileName".into(), Value::String(String::new()));
        m.insert("fileName".into(), Value::String(format!("{}.docx", b.key)));
        m.insert("namingPattern".into(), Value::String(b.naming_pattern.into()));
        m.insert("isBuiltIn".into(), Value::Bool(true));
        m.insert("builtinDocx".into(), Value::Bool(true));
        m.insert("builtinKey".into(), Value::String(b.key.into()));
        out.push(m);
    }
    out
}

fn canonical_user_template(o: &Obj) -> Obj {
    let mut m = Map::new();
    for k in ["id","name","category","tabId","namingPattern","contentTemplate","templateType","kind","storageFileName","templateFile","fileName","sourceFileName","detectedTags","isBuiltIn","builtInId","uploadedAt","fileSizeFormatted","isArchived","archivedAt"] {
        if let Some(v) = o.get(k) { m.insert(k.to_string(), v.clone()); }
    }
    if !m.contains_key("contentTemplate") {
        if let Some(c) = o.get("content") { m.insert("contentTemplate".into(), c.clone()); }
    }
    if !m.contains_key("templateType") {
        let kind = model::s(o.get("kind"));
        let ty = if kind.eq_ignore_ascii_case("docx") || model::s(o.get("storageFileName")).to_lowercase().ends_with(".docx") { "docx" } else { "text" };
        m.insert("templateType".into(), Value::String(ty.into()));
    }
    if !m.contains_key("storageFileName") {
        let f = if !model::s(o.get("templateFile")).is_empty() { model::s(o.get("templateFile")) } else { model::s(o.get("file")) };
        m.insert("storageFileName".into(), Value::String(f));
    }
    m
}

pub fn find_template(ent: &Obj, catalog: &Catalog, template_id: &str) -> Option<Obj> {
    list_templates(ent, catalog).into_iter().find(|t| model::s(t.get("id")) == template_id || model::s(t.get("builtInId")) == template_id)
}

pub fn is_docx_template(template: &Obj) -> bool {
    let ty = model::s(template.get("templateType")).to_lowercase();
    ty == "docx" || ty == "word" || model::s(template.get("storageFileName")).to_lowercase().ends_with(".docx")
}

pub fn resolve_template_path(data_root: &Path, storage_file: &str) -> PathBuf {
    let p = PathBuf::from(storage_file);
    if p.is_absolute() { p } else { data_root.join(storage_file.replace('/', &std::path::MAIN_SEPARATOR.to_string())) }
}

#[derive(Debug, Clone)]
pub struct GeneratedDocInfo {
    pub id: String,
    pub title: String,
    pub file_name: String,
    pub relative_path: String,
    pub full_path: PathBuf,
    pub size: usize,
    pub category: String,
}

pub(crate) fn register_generated_doc(ent: &mut Obj, title: &str, category: &str, file_name: &str, relative_path: &str, size: usize, source_tab: Option<&Obj>, row_identifier: &str) -> String {
    let id = format!("gdoc_{}", uuid::Uuid::new_v4().simple());
    let now = chrono::Local::now();
    let mut m = Map::new();
    m.insert("id".into(), Value::String(id.clone()));
    m.insert("title".into(), Value::String(title.to_string()));
    m.insert("fileName".into(), Value::String(file_name.to_string()));
    m.insert("category".into(), Value::String(category.to_string()));
    m.insert("format".into(), Value::String("docx".into()));
    m.insert("createdAt".into(), Value::String(now.to_rfc3339()));
    m.insert("dateFormatted".into(), Value::String(now.format("%d.%m.%Y").to_string()));
    m.insert("relativePath".into(), Value::String(relative_path.to_string()));
    m.insert("isArchived".into(), Value::Bool(false));
    if let Some(tab) = source_tab {
        m.insert("sourceTabName".into(), Value::String(model::s(tab.get("name"))));
        m.insert("sourceTabId".into(), Value::String(model::s(tab.get("id"))));
    }
    m.insert("rowIdentifier".into(), Value::String(row_identifier.to_string()));
    m.insert("sizeFormatted".into(), Value::String(format_size(size)));
    if !ent.get("generatedDocs").map(|v| v.is_array()).unwrap_or(false) {
        ent.insert("generatedDocs".into(), Value::Array(vec![]));
    }
    ent.get_mut("generatedDocs").unwrap().as_array_mut().unwrap().push(Value::Object(m));
    id
}

fn unique_target_path(dir: &Path, base_name: &str, ext: &str) -> (String, PathBuf) {
    std::fs::create_dir_all(dir).ok();
    let mut idx = 1usize;
    loop {
        let name = if idx == 1 { format!("{}.{}", base_name, ext) } else { format!("{} ({}).{}", base_name, idx, ext) };
        let path = dir.join(&name);
        if !path.exists() { return (name, path); }
        idx += 1;
    }
}

/// Генерация DOCX по шаблону (текстовому или готовому .docx) для строки таблицы.
pub fn generate_from_template(
    ent: &mut Obj,
    catalog: &Catalog,
    data_root: &Path,
    template_id: &str,
    tab: Option<&Obj>,
    row: &Obj,
    event_date: Option<NaiveDate>,
) -> Result<GeneratedDocInfo, String> {
    let template = find_template(ent, catalog, template_id).ok_or_else(|| format!("Шаблон не найден: {}", template_id))?;
    let ctx = TagContext::build(ent, tab, row, event_date);
    let name = model::s(template.get("name"));
    let category_raw = model::s(template.get("category"));
    let category = if category_raw.trim().is_empty() { "Документы".to_string() } else { category_raw };
    let title = if name.trim().is_empty() { "Документ".to_string() } else { name };

    let bytes: Vec<u8> = if is_docx_template(&template) {
        let builtin_id = model::s(template.get("builtInId"));
        let template_id = model::s(template.get("id"));
        let builtin = builtin_templates::find_by_id(&template_id).or_else(|| builtin_templates::find_by_id(&builtin_id));
        if let Some(b) = builtin {
            docx::render_docx_bytes_from_bytes(b.bytes, &ctx).map_err(|e| format!("Ошибка рендера встроенного .docx-шаблона: {}", e))?
        } else {
            let storage = model::s(template.get("storageFileName"));
            let path = resolve_template_path(data_root, &storage);
            if !path.exists() { return Err(format!("Файл шаблона не найден: {}", path.display())); }
            docx::render_docx_bytes(&path, &ctx).map_err(|e| format!("Ошибка рендера .docx-шаблона: {}", e))?
        }
    } else {
        let content = model::s(template.get("contentTemplate"));
        let rendered = tags::apply_text_tags(&content, &ctx);
        let lines: Vec<String> = rendered.lines().map(|l| l.to_string()).collect();
        docx::build_simple_docx(&title, &lines).map_err(|e| format!("Ошибка сборки DOCX: {}", e))?
    };

    let row_name = {
        let cols = tab.map(model::columns).unwrap_or_default();
        let n = model::display_name(row, &cols);
        if n.is_empty() || n == model::s(row.get("id")) { model::s(row.get("emp_fio")) } else { n }
    };
    let pattern = model::s(template.get("namingPattern"));
    let raw_base = if !pattern.trim().is_empty() {
        let filled = tags::apply_text_tags(&pattern, &ctx);
        filled.trim_end_matches(".docx").trim_end_matches(".DOCX").to_string()
    } else if !row_name.trim().is_empty() && row_name != model::s(row.get("id")) {
        format!("{} - {}", title, row_name)
    } else { title.clone() };
    let base = safe_file_name(&raw_base);
    let rel_dir = format!("documents/{}", safe_file_name(&category));
    let dir = data_root.join("documents").join(safe_file_name(&category));
    let (file_name, full_path) = unique_target_path(&dir, &base, "docx");
    std::fs::write(&full_path, &bytes).map_err(|e| format!("Не удалось записать {}: {}", full_path.display(), e))?;
    let relative_path = format!("{}/{}", rel_dir.replace('\\', "/"), file_name);
    let size = bytes.len();
    let id = register_generated_doc(ent, &title, &category, &file_name, &relative_path, size, tab, &row_name);
    Ok(GeneratedDocInfo { id, title, file_name, relative_path, full_path, size, category })
}

/// Сохранение готового текста (например, ответа LLM) в новый DOCX с регистрацией в реестре.
pub fn save_text_document(
    ent: &mut Obj, data_root: &Path, title: &str, category: &str, file_stem: &str, text: &str, source_tab: Option<&Obj>, row_identifier: &str,
) -> Result<GeneratedDocInfo, String> {
    let category = if category.trim().is_empty() { "Документы" } else { category };
    let lines: Vec<String> = text.lines().map(|l| l.to_string()).collect();
    let bytes = docx::build_simple_docx(title, &lines).map_err(|e| format!("Ошибка сборки DOCX: {}", e))?;
    let dir = data_root.join("documents").join(safe_file_name(category));
    let (file_name, full_path) = unique_target_path(&dir, &safe_file_name(file_stem), "docx");
    std::fs::write(&full_path, &bytes).map_err(|e| format!("Не удалось записать {}: {}", full_path.display(), e))?;
    let relative_path = format!("documents/{}/{}", safe_file_name(category), file_name);
    let size = bytes.len();
    let id = register_generated_doc(ent, title, category, &file_name, &relative_path, size, source_tab, row_identifier);
    Ok(GeneratedDocInfo { id, title: title.to_string(), file_name, relative_path, full_path, size, category: category.to_string() })
}

pub fn find_generated_doc_path(data_root: &Path, doc: &Obj) -> PathBuf {
    let rel = model::s(doc.get("relativePath"));
    if !rel.is_empty() { data_root.join(rel.replace('/', &std::path::MAIN_SEPARATOR.to_string())) }
    else {
        let cat = model::s(doc.get("category"));
        let file = model::s(doc.get("fileName"));
        data_root.join("documents").join(if cat.is_empty() { "Документы".into() } else { cat }).join(file)
    }
}

/// Периодическая сводка по организации (используется на экране «Шаблоны»).
pub fn organization_summary_lines(ent: &Obj) -> Vec<String> {
    let profile = model::obj(ent.get("profile"));
    let mut lines: Vec<String> = Vec::new();
    lines.push(format!("Организация: {}", model::s(profile.get("shortName"))));
    lines.push(format!("Полное наименование: {}", model::s(profile.get("fullName"))));
    lines.push(format!("ИНН: {}  КПП: {}  ОГРН: {}", model::s(profile.get("inn")), model::s(profile.get("kpp")), model::s(profile.get("ogrn"))));
    lines.push(format!("Руководитель: {}", model::s(profile.get("directorFio"))));
    lines.push(format!("Адрес: {}", model::s(profile.get("legalAddress"))));
    lines.push(String::new());
    lines.push("Сводка по разделам:".into());
    for tv in model::arr(ent.get("tabs")) {
        let tab = match tv.as_object() { Some(t) => t, None => continue };
        lines.push(format!("- {}: {} записей", model::s(tab.get("name")), model::arr(tab.get("rows")).len()));
    }
    lines
}

pub fn ensure_data_dirs(data_root: &Path) -> Result<()> {
    for d in ["data", "documents", "templates", "normatives"] {
        std::fs::create_dir_all(data_root.join(d)).context("создание папки данных")?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::io::Read;

    fn tmp_root(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("ot_baza_docs_{}_{}", name, uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn entity() -> Obj {
        json!({
            "id": "entity_test",
            "profile": {"fullName":"ООО Ромашка","shortName":"Ромашка","inn":"7700000000","directorFio":"Петров П.П."},
            "tabs": [{"id":"tab_employees","name":"Список работников","moduleId":"employees","columns":[
                {"id":"emp_fio","name":"ФИО","type":"text"},{"id":"emp_tab_num","name":"Табельный №","type":"text"}],
                "rows":[{"id":"e1","emp_fio":"Иванов Иван","emp_tab_num":"42"}],"attachedDocs":[]}],
            "templates": [
                {"id":"tpl_text","name":"Приказ о приёме","category":"Приказы","tabId":"tab_employees","namingPattern":"Приказ_{ФИО}_приём","contentTemplate":"Организация: {Организация}\nРаботник: {ФИО}, табельный {Табельный_номер}.\nНеизвестно: {Нет_тега}","templateType":"text","isBuiltIn":false},
                {"id":"tpl_docx","name":"Бланк приказа","category":"Приказы","tabId":"tab_employees","namingPattern":"","contentTemplate":"","templateType":"docx","storageFileName":"templates/blank.docx","isBuiltIn":false},
                {"id":"tpl_docx_naming","name":"Бланк с шаблоном имени","category":"Прочее","tabId":"tab_employees","namingPattern":"Бланк_{ФИО}","contentTemplate":"","templateType":"docx","storageFileName":"templates/blank.docx","isBuiltIn":false}
            ],
            "generatedDocs": [], "auditLog": [], "tags": [{"id":"tag1","name":"{Номер_приказа}","tabId":"tab_employees","columnId":"emp_tab_num"}]
        }).as_object().unwrap().clone()
    }

    fn read_docx_document(path: &Path) -> String {
        let f = std::fs::File::open(path).unwrap();
        let mut z = zip::ZipArchive::new(f).unwrap();
        let mut s = String::new();
        z.by_name("word/document.xml").unwrap().read_to_string(&mut s).unwrap();
        s
    }

    #[test]
    fn generates_text_template_registers_and_dedupes() {
        let cat = Catalog::load_embedded();
        let root = tmp_root("text");
        let mut ent = entity();
        let tab = model::arr(ent.get("tabs")).first().unwrap().as_object().unwrap().clone();
        let row = tab.get("rows").unwrap().as_array().unwrap()[0].as_object().unwrap().clone();
        let info = generate_from_template(&mut ent, &cat, &root, "tpl_text", Some(&tab), &row, None).unwrap();
        assert!(info.full_path.exists());
        assert_eq!(info.category, "Приказы");
        assert!(info.file_name.starts_with("Приказ_Иванов Иван_приём"), "file: {}", info.file_name);
        let xml = read_docx_document(&info.full_path);
        assert!(xml.contains("Организация: ООО Ромашка"));
        assert!(xml.contains("Работник: Иванов Иван, табельный 42"), "xml: {}", xml);
        assert!(xml.contains("{Нет_тега}"), "unknown tags must be kept");
        let docs = model::arr(ent.get("generatedDocs"));
        assert_eq!(docs.len(), 1);
        assert_eq!(model::s(model::obj(Some(&docs[0])).get("fileName")), info.file_name);
        let info2 = generate_from_template(&mut ent, &cat, &root, "tpl_text", Some(&tab), &row, None).unwrap();
        assert_ne!(info2.file_name, info.file_name);
        assert!(info2.file_name.contains("(2)"), "file: {}", info2.file_name);
        assert_eq!(model::arr(ent.get("generatedDocs")).len(), 2);
        // built-in template from catalog is available through find_template
        assert!(find_template(&ent, &cat, "tpl_hire_order").is_some());
    }

    #[test]
    fn renders_docx_template_and_custom_tag() {
        use std::io::Write;
        let cat = Catalog::load_embedded();
        let root = tmp_root("docx");
        std::fs::create_dir_all(root.join("templates")).unwrap();
        let seed = docx::build_simple_docx("Шаблон", &["Работник {ФИО} ({Должность}), номер {Номер_приказа}".to_string()]).unwrap();
        let mut zin = zip::ZipArchive::new(std::io::Cursor::new(seed)).unwrap();
        let mut doc = String::new();
        zin.by_name("word/document.xml").unwrap().read_to_string(&mut doc).unwrap();
        drop(zin);
        // Word часто разрывает тег на несколько прогонов — имитируем это
        let xml = doc.replace("{ФИО}", "{ФИ</w:t></w:r><w:r><w:t>О}").replace("{Должность}", "{Долж</w:t></w:r><w:r><w:t>ность}");
        let mut out = Vec::new();
        {
            let mut zw = zip::write::ZipWriter::new(std::io::Cursor::new(&mut out));
            let opts = zip::write::SimpleFileOptions::default();
            zw.start_file("word/document.xml", opts).unwrap();
            zw.write_all(xml.as_bytes()).unwrap();
            zw.finish().unwrap();
        }
        std::fs::write(root.join("templates/blank.docx"), out).unwrap();

        let mut ent = entity();
        let tab_v = ent.get_mut("tabs").unwrap().as_array_mut().unwrap();
        let tab = tab_v[0].as_object_mut().unwrap();
        tab.get_mut("columns").unwrap().as_array_mut().unwrap().push(json!({"id":"emp_position","name":"Должность","type":"text"}));
        tab.get_mut("rows").unwrap().as_array_mut().unwrap()[0].as_object_mut().unwrap().insert("emp_position".into(), Value::String("Инженер".into()));
        let row = tab.get("rows").unwrap().as_array().unwrap()[0].as_object().unwrap().clone();
        let tab_o = tab.clone();
        let info = generate_from_template(&mut ent, &cat, &root, "tpl_docx", Some(&tab_o), &row, None).unwrap();
        let xml = read_docx_document(&info.full_path);
        assert!(xml.contains("Работник ") && xml.contains("Иванов Иван") && xml.contains("Инженер") && xml.contains("42"), "xml: {}", xml);
        assert!(!xml.contains("{ФИ") && !xml.contains("{Долж"), "tags must be replaced");
        let info2 = generate_from_template(&mut ent, &cat, &root, "tpl_docx_naming", Some(&tab_o), &row, None).unwrap();
        assert_eq!(info2.file_name, "Бланк_Иванов Иван.docx");
    }

    #[test]
    fn saves_llm_text_document_to_category_folder() {
        let root = tmp_root("llm");
        let mut ent = entity();
        let info = save_text_document(&mut ent, &root, "Инструкция ИОТ", "Инструкции", "Инструкция_тест", "Раздел 1\nТекст инструкции", None, "Иванов Иван").unwrap();
        assert!(info.relative_path.starts_with("documents/Инструкции/"));
        assert!(info.full_path.exists());
        let xml = read_docx_document(&info.full_path);
        assert!(xml.contains("Раздел 1") && xml.contains("Текст инструкции"));
        assert_eq!(model::arr(ent.get("generatedDocs")).len(), 1);
    }
    #[test]
    fn safe_file_name_rejects_windows_reserved_names() {
        assert!(safe_file_name("CON").starts_with("CON_"));
        assert!(safe_file_name("nul.txt").starts_with("nul_"));
        assert!(safe_file_name("COM1").starts_with("COM1_"));
        assert!(!safe_file_name("console").contains('_') || safe_file_name("console") == "console");
        assert_eq!(safe_file_name("  "), "Документ");
        assert!(!safe_file_name("a/b:c?d*e").contains('/') && !safe_file_name("a/b:c?d*e").contains(':'));
    }

}
