use crate::builtin_templates::{self, BuiltinDocx};
use crate::dates;
use crate::docx;
use crate::documents;
use crate::model::{self, Obj};
use crate::store;
use crate::tags::{self, TagContext};
use chrono::NaiveDate;
use serde_json::Value;
use std::path::Path;

#[derive(Debug, Clone, Default)]
pub struct PackageReport {
    pub processed_rows: usize,
    pub generated_files: usize,
    pub warnings: Vec<String>,
    pub files: Vec<String>,
}

#[derive(Debug, Clone)]
struct GeneratedFile {
    row_id: String,
    title: String,
    category: String,
    file_name: String,
    relative_path: String,
    size: usize,
    row_identifier: String,
}

fn clean(s: &str) -> String {
    s.replace(['\u{00a0}', '\n', '\r', '\t'], " ").split_whitespace().collect::<Vec<_>>().join(" ")
}

fn norm(s: &str) -> String { clean(s).to_lowercase().replace('ё', "е") }

/// Санитизация части имени файла как в макросе GenerateInstructionDocs:
/// запрещённые символы и пробелы → «_», повторные «_» сжимаются, края обрезаются.
pub fn macro_sanitize_part(s: &str) -> String {
    let mut out = String::new();
    for ch in s.trim().chars() {
        let bad = matches!(ch, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|' | '\r' | '\n' | '\t') || ch == ' ';
        out.push(if bad { '_' } else { ch });
    }
    let mut collapsed = String::new();
    let mut prev_us = false;
    for ch in out.chars() {
        if ch == '_' {
            if prev_us { continue; }
            prev_us = true;
        } else { prev_us = false; }
        collapsed.push(ch);
    }
    collapsed.trim_matches('_').to_string()
}

fn find_position_rule(ent: &Obj, post: &str) -> Option<Obj> {
    let st = store::find_tab_by_module(ent, "staffing")?;
    let want = norm(post);
    for rv in model::arr(st.get("rows")) {
        let r = rv.as_object()?;
        if norm(&model::s(r.get("pos_title"))) == want { return Some(r.clone()); }
    }
    None
}

/// Набор шаблонов и папка результата по логике макроса GenerateInstructionDocs.
pub fn select_templates(ent: &Obj, row: &Obj) -> (Vec<&'static BuiltinDocx>, String, Vec<String>) {
    let mut keys: Vec<String> = Vec::new();
    let mut warnings = Vec::new();
    let vid_mo = norm(&model::s(row.get("emp_mo_type")));
    if vid_mo.contains("периодич") {
        return (vec![builtin_templates::find_by_key("МО").unwrap()], "периодический МО".into(), warnings);
    }
    if vid_mo.contains("внеочеред") {
        return (vec![builtin_templates::find_by_key("МО").unwrap()], "внеочередной МО".into(), warnings);
    }
    keys.push("Вводный".into());
    let post = clean(&model::s(row.get("emp_position")));
    if let Some(rule) = find_position_rule(ent, &post) {
        if tags::has_program_value(&model::s(rule.get("pos_internship_program"))) { keys.push("СЛ".into()); }
        let status = norm(&model::s(rule.get("pos_category")));
        match status.as_str() {
            "итр" => keys.push("Лист_ИТР".into()),
            "рабочий" | "рабочие" => keys.push("Лист_Рабочие".into()),
            "офис" => keys.push("Лист_Офис".into()),
            _ => {}
        }
        if tags::has_program_value(&model::s(rule.get("pos_factors"))) { keys.push("МО".into()); }
        let pso_value = clean(&model::s(row.get("emp_pso")));
        let allow_pso = if !pso_value.is_empty() { tags::has_program_value(&pso_value) } else { tags::has_program_value(&model::s(rule.get("pos_psych"))) };
        if allow_pso { keys.push("ПСО".into()); }
    } else {
        warnings.push(format!("Должность «{}» не найдена на листе ДАННЫЕ (штатное расписание): сформирован только Вводный инструктаж.", post));
    }
    let mut templates: Vec<&'static BuiltinDocx> = Vec::new();
    for k in keys {
        if let Some(t) = builtin_templates::find_by_key(&k) {
            if !templates.iter().any(|x| x.key == t.key) { templates.push(t); }
        }
    }
    (templates, "инструктажи".into(), warnings)
}

/// Пакетная генерация: строки с флагом ГЕНЕРАЦИЯ = «да» (или одна указанная строка).
/// Файлы пишутся в data_root/documents/<инструктажи|периодический МО|внеочередной МО>/.
pub fn generate_for_marked(ent: &mut Obj, data_root: &Path, today: NaiveDate, only_row_id: Option<&str>) -> PackageReport {
    let mut report = PackageReport::default();
    let emp_tab_id = match store::find_tab_by_module(ent, "employees") {
        Some(t) => model::s(t.get("id")),
        None => { report.warnings.push("Не найдена вкладка «Сотрудники».".into()); return report; }
    };
    let snapshot = ent.clone();
    let emp_tab = match store::find_tab(&snapshot, &emp_tab_id) { Some(t) => t.clone(), None => { report.warnings.push("Вкладка сотрудников не найдена.".into()); return report; } };
    let employee_rows = model::arr(emp_tab.get("rows"));
    let mut generated: Vec<GeneratedFile> = Vec::new();
    let mut row_updates: Vec<String> = Vec::new();
    let year = today.format("%Y").to_string();
    let today_iso = dates::iso_date(today);
    let today_fmt = dates::fmt_date(today);

    for rv in &employee_rows {
        let row = match rv.as_object() { Some(r) => r, None => continue };
        let row_id = model::s(row.get("id"));
        let force = only_row_id.map(|id| id == row_id).unwrap_or(false);
        if !force {
            if only_row_id.is_some() { continue; }
            if !clean(&model::s(row.get("emp_generate_flag"))).to_lowercase().eq("да") { continue; }
        }
        let fio = clean(&model::s(row.get("emp_fio")));
        let post = clean(&model::s(row.get("emp_position")));
        if fio.is_empty() || post.is_empty() {
            report.warnings.push(format!("Строка {}: не заполнены обязательные поля ФИО/должность — строка пропущена.", row_id));
            continue;
        }
        let (templates, folder, warnings) = select_templates(&snapshot, row);
        for w in warnings { report.warnings.push(format!("{}: {}", fio, w)); }
        if templates.is_empty() {
            report.warnings.push(format!("{}: список шаблонов пуст — файлы не сформированы.", fio));
            continue;
        }
        let ctx = TagContext::build_on(&snapshot, Some(&emp_tab), row, Some(today), today);
        let num = tags::format_sequence_number(&model::s(row.get("emp_seq")));
        let fio_part = { let v = macro_sanitize_part(&fio); if v.is_empty() { "Сотрудник".into() } else { v } };
        let post_part = { let v = macro_sanitize_part(&post); if v.is_empty() { "Должность".into() } else { v } };
        let dir = data_root.join("documents").join(&folder);
        let mut generated_in_row = 0usize;
        for tpl in templates {
            let bytes = match docx::render_docx_bytes_from_bytes(tpl.bytes, &ctx) {
                Ok(b) => b,
                Err(e) => { report.warnings.push(format!("{} / {}: ошибка рендера DOCX: {}", fio, tpl.key, e)); continue; }
            };
            if let Err(e) = std::fs::create_dir_all(&dir) {
                report.warnings.push(format!("{} / {}: не удалось создать папку {}: {}", fio, tpl.key, dir.display(), e));
                continue;
            }
            let tpl_part = macro_sanitize_part(tpl.key);
            let file_name = format!("{}_{}_{}_{}_{}.docx", num, tpl_part, fio_part, post_part, year);
            let full_path = dir.join(&file_name);
            if let Err(e) = std::fs::write(&full_path, &bytes) {
                report.warnings.push(format!("{} / {}: не удалось записать {}: {}", fio, tpl.key, full_path.display(), e));
                continue;
            }
            let relative_path = format!("documents/{}/{}", folder, file_name);
            generated.push(GeneratedFile {
                row_id: row_id.clone(), title: tpl.name.to_string(), category: folder.clone(),
                file_name, relative_path: relative_path.clone(), size: bytes.len(), row_identifier: fio.clone(),
            });
            generated_in_row += 1;
            report.generated_files += 1;
            report.files.push(relative_path);
        }
        if generated_in_row > 0 {
            report.processed_rows += 1;
            row_updates.push(row_id);
        } else {
            report.warnings.push(format!("{}: не создано ни одного файла — флаг ГЕНЕРАЦИЯ не очищен.", fio));
        }
    }

    // Регистрируем сформированные документы (перезапись того же файла не плодит записи реестра).
    for g in &generated {
        if let Some(docs) = ent.get_mut("generatedDocs").and_then(|v| v.as_array_mut()) {
            docs.retain(|d| model::s(d.get("relativePath")) != g.relative_path);
        }
        documents::register_generated_doc(ent, &g.title, &g.category, &g.file_name, &g.relative_path, g.size, Some(&emp_tab), &g.row_identifier);
    }
    // Дата инструктажа = дата генерации; флаг ГЕНЕРАЦИЯ очищается (как в макросе).
    if let Some(tab) = store::find_tab_mut(ent, &emp_tab_id) {
        if let Some(rows) = tab.get_mut("rows").and_then(|v| v.as_array_mut()) {
            for rv in rows.iter_mut() {
                let r = match rv.as_object_mut() { Some(x) => x, None => continue };
                let id = model::s(r.get("id"));
                if row_updates.iter().any(|x| *x == id) {
                    r.insert("emp_generate_flag".into(), Value::String(String::new()));
                    r.insert("emp_instruction_date".into(), Value::String(today_iso.clone()));
                }
            }
        }
    }
    if report.generated_files > 0 {
        let summary = format!("Пакетная генерация документов ({}): обработано строк — {}, сформировано файлов — {} (дата инструктажа {})", folder_summary(&generated), report.processed_rows, report.generated_files, today_fmt);
        crate::audit::append_audit(ent, "generate", &emp_tab_id, "Сотрудники", "", "", &summary, vec![]);
    }
    report
}

fn folder_summary(files: &[GeneratedFile]) -> String {
    let mut names: Vec<String> = Vec::new();
    for f in files { if !names.contains(&f.category) { names.push(f.category.clone()); } }
    names.join(", ")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::catalog::Catalog;
    use crate::model::Obj;
    use crate::store::Store;
    use serde_json::{json, Map, Value};
    use std::io::Read;

    fn extract_docx_text(path: &Path) -> String {
        let file = std::fs::File::open(path).unwrap();
        let mut zip = zip::ZipArchive::new(file).unwrap();
        let mut out = String::new();
        for i in 0..zip.len() {
            let mut e = zip.by_index(i).unwrap();
            let name = e.name().to_string();
            if name == "word/document.xml" || (name.starts_with("word/header") && name.ends_with(".xml")) {
                let mut s = String::new(); e.read_to_string(&mut s).unwrap();
                let re = regex::Regex::new(r"(?s)<w:t(?:\s[^>]*)?>(.*?)</w:t>").unwrap();
                for c in re.captures_iter(&s) { out.push_str(&docx::decode_xml(&c[1])); out.push('\n'); }
            }
        }
        out
    }

    fn seed_entity(dir: &Path) -> (Store, Obj, NaiveDate) {
        let catalog = Catalog::load_embedded();
        let mut store = Store::open_at(catalog, dir.to_path_buf()).unwrap();
        let today = dates::parse_date("2026-11-10").unwrap();
        store.update_active_entity(|ent| {
            ent.insert("profile".into(), json!({
                "fullName":"Общество с ограниченной ответственностью «Пример»","shortName":"Пример",
                "inn":"2400000000","kpp":"240001001","ogrn":"1242400000000","legalAddress":"г. Тестоград",
                "directorFio":"Директоров Иван Петрович","city":"Тестоград",
                "otSpecialistFio":"Спецова Анна Павловна","medicalOrg":"ООО «Медцентр»",
                "medicalOrgAddress":"г. Тестоград, ул. Медицинская, 1","medicalPaymentTerms":"Оплата по договору № 1"
            }));
            let emp_tab = store::find_tab_by_module(ent, "staffing").map(|t| model::s(t.get("id"))).unwrap();
            if let Some(t) = store::find_tab_mut(ent, &emp_tab) { t.insert("rows".into(), json!([
                {"id":"pos1","pos_title":"Техник по эксплуатации и ремонту оборудования","pos_category":"Рабочий","pos_induction_program":"Программа инструктажа техников","pos_internship_program":"Программа стажировки техников","pos_factors":"9","pos_psych":"11","pos_sout_card":"152026","pos_risk_card":"15-R","pos_elec_group":"3"}
            ])); }
            let emp_tab = store::find_tab_by_module(ent, "employees").map(|t| model::s(t.get("id"))).unwrap();
            if let Some(t) = store::find_tab_mut(ent, &emp_tab) { t.insert("rows".into(), json!([
                {"id":"emp1","emp_seq":"59","emp_fio":"Зубарев Владимир Юрьевич","emp_dept":"Производственный отдел","emp_position":"Техник по эксплуатации и ремонту оборудования","emp_hire_date":"2026-04-14","emp_birth_date":"2004-04-24","emp_manager":"Руководитель производственного отдела Шмаль А.А.","emp_generate_flag":"да","emp_knowledge_check":"да","emp_snils":"000-000-000 00","emp_phone":"+7 000 000-00-00","emp_mo_type":"нет","emp_pso":"да","emp_gender":"муж","emp_status":"Работает"}
            ])); }
        }).unwrap();
        let ent = store.active_entity().unwrap();
        (store, ent, today)
    }

    #[test]
    fn generates_vvodny_package_and_fills_tags() {
        let dir = std::env::temp_dir().join(format!("ot_baza_docgen_{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let (mut store, _, today) = seed_entity(&dir);
        let mut rep = PackageReport::default();
        store.update_active_entity(|ent| { rep = generate_for_marked(ent, &dir, today, None); }).unwrap();
        assert_eq!(rep.processed_rows, 1);
        // Вводный + СЛ + Лист_Рабочие + МО + ПСО = 5 (Вид МО = нет)
        assert_eq!(rep.generated_files, 5, "{:?}", rep.warnings);
        let expected = "59_Вводный_Зубарев_Владимир_Юрьевич_Техник_по_эксплуатации_и_ремонту_оборудования_2026.docx";
        let p = dir.join("documents").join("инструктажи").join(expected);
        assert!(p.exists(), "нет {}", p.display());
        let text = extract_docx_text(&p);
        assert!(text.contains("Зубарев Владимир Юрьевич"));
        assert!(text.contains("14.04.2026"));
        assert!(text.contains("24.04.2004"));
        assert!(text.contains("Программа инструктажа техников"));
        assert!(text.contains("Спецова Анна Павловна"));
        assert!(text.contains("Пример"), "шаблон должен подставлять краткое наименование: {}", text.chars().take(500).collect::<String>());
        assert!(!text.contains("{{"), "остались незаполненные теги: {}", text);
        assert!(!text.contains("«Пример»") || !text.contains("ООО «Пример»"), "наименование не должно дублироваться");
        let sl = extract_docx_text(&dir.join("documents").join("инструктажи").join("59_СЛ_Зубарев_Владимир_Юрьевич_Техник_по_эксплуатации_и_ремонту_оборудования_2026.docx"));
        assert!(sl.contains("15.04.2026"), "дата стажировки = следующий рабочий день после 14.04.2026 (вт → ср 15.04): {}", sl.chars().take(300).collect::<String>());
        let mo = extract_docx_text(&dir.join("documents").join("инструктажи").join("59_МО_Зубарев_Владимир_Юрьевич_Техник_по_эксплуатации_и_ремонту_оборудования_2026.docx"));
        assert!(mo.contains("ООО «Медцентр»"));
        assert!(mo.contains("Директоров") == false);
        assert!(mo.contains("Спецова А.П."));
        assert!(mo.contains("периодический"), "ВИДМО должен быть подставлен осмысленно: {}", mo.chars().take(200).collect::<String>());
        assert!(!mo.contains("на нет медицинский"));
        let ent = store.active_entity().unwrap();
        let emp_tab = store::find_tab_by_module(&ent, "employees").unwrap();
        let r = model::obj(model::arr(emp_tab.get("rows")).first());
        assert_eq!(model::s(r.get("emp_generate_flag")), "");
        assert_eq!(model::s(r.get("emp_instruction_date")), "2026-11-10");
        assert_eq!(model::arr(ent.get("generatedDocs")).len(), 5);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn periodic_mo_only_goes_to_its_folder() {
        let dir = std::env::temp_dir().join(format!("ot_baza_docgen_mo_{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let (mut store, _, today) = seed_entity(&dir);
        store.update_active_entity(|ent| {
            let tab = store::find_tab_by_module(ent, "employees").unwrap();
            let tid = model::s(tab.get("id"));
            let tab = store::find_tab_mut(ent, &tid).unwrap();
            let mut r = model::arr(tab.get("rows")).first().and_then(|v| v.as_object()).cloned().unwrap();
            r.insert("emp_mo_type".into(), Value::String("периодический".into()));
            tab.insert("rows".into(), Value::Array(vec![Value::Object(r)]));
        }).unwrap();
        let mut rep = PackageReport::default();
        store.update_active_entity(|ent| { rep = generate_for_marked(ent, &dir, today, None); }).unwrap();
        assert_eq!(rep.generated_files, 1, "{:?}", rep.warnings);
        assert!(dir.join("documents/периодический МО/59_МО_Зубарев_Владимир_Юрьевич_Техник_по_эксплуатации_и_ремонту_оборудования_2026.docx").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn next_working_day_skips_weekend_and_sanitizer_matches_macro() {
        let fri = dates::parse_date("2026-11-13").unwrap();
        assert_eq!(dates::iso_date(tags::next_working_day(fri)), "2026-11-16");
        assert_eq!(macro_sanitize_part("Техник  по экспл/рем: оборудования"), "Техник_по_экспл_рем_оборудования");
    }
}