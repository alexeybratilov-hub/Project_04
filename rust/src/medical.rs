use crate::audit::{append_audit, AuditChange};
use crate::catalog::Catalog;
use crate::dates;
use crate::documents;
use crate::model::{self, Obj};
use crate::obligations_engine::find_tab_by_module;
use crate::store;
use chrono::NaiveDate;
use serde_json::{Map, Value};
use std::path::Path;

#[derive(Debug, Clone, Default)]
pub struct MedStatus {
    pub code: String,
    pub label: String,
    pub due: Option<NaiveDate>,
    pub days_left: Option<i64>,
}

#[derive(Debug, Clone, Default)]
pub struct MedRow {
    pub employee_id: String,
    pub fio: String,
    pub position: String,
    pub dept: String,
    pub hire_date: Option<NaiveDate>,
    pub mo_required: bool,
    pub mo_period_months: i64,
    pub mo_period_label: String,
    pub mo_type_raw: String,
    pub mo_referral: Option<NaiveDate>,
    pub mo_date: Option<NaiveDate>,
    pub mo_next: Option<NaiveDate>,
    pub mo_status: MedStatus,
    pub pso_required: bool,
    pub pso_raw: String,
    pub pso_referral: Option<NaiveDate>,
    pub pso_date: Option<NaiveDate>,
    pub pso_next: Option<NaiveDate>,
    pub pso_status: MedStatus,
    pub factors: String,
    pub psych: String,
}

fn clean(s: &str) -> String { s.replace(['\u{00a0}', '\n', '\r', '\t'], " ").split_whitespace().collect::<Vec<_>>().join(" ") }
fn norm(s: &str) -> String { clean(s).to_lowercase().replace('ё', "е") }
fn has_val(raw: &str) -> bool { crate::tags::has_program_value(raw) }

/// Периодичность МО из текста «1 раз в 2 года», «1 раз в год», «1 раз в 6 месяцев» → месяцы.
pub fn parse_period_months(text: &str) -> i64 {
    let t = norm(text);
    if t.is_empty() || t == "нет" { return 0; }
    let nums: Vec<i64> = regex::Regex::new(r"\d+").unwrap().find_iter(&t).filter_map(|m| m.as_str().parse().ok()).collect();
    if t.contains("раз в год") || t.contains("раза в год") {
        let times = nums.first().copied().unwrap_or(1).max(1);
        return if times > 1 { 12 / times } else { 12 };
    }
    if t.contains("месяц") {
        let n = nums.last().copied().unwrap_or(1).max(1);
        let times = if t.contains("раза") && nums.len() > 1 { nums[0].max(1) } else { 1 };
        return (n / times).max(1);
    }
    if t.contains("год") || t.contains("лет") {
        let n = nums.last().copied().or_else(|| nums.first().copied()).unwrap_or(1).max(1);
        return if nums.len() == 1 && t.contains("раз в") { n * 12 } else { n * 12 };
    }
    if t.chars().all(|c| c.is_ascii_digit()) { if let Ok(n) = t.parse::<i64>() { return n; } }
    0
}

pub fn deadline_status(due: NaiveDate, today: NaiveDate) -> MedStatus {
    let days = (due - today).num_days();
    let (code, label) = if days < 0 { ("overdue", "Просрочено") } else if days <= 30 { ("soon", "Скоро") } else { ("ok", "В норме") };
    MedStatus { code: code.into(), label: label.into(), due: Some(due), days_left: Some(days) }
}

fn find_position_rule<'a>(ent: &'a Obj, post: &str) -> Option<Obj> {
    let st = find_tab_by_module(ent, "staffing")?;
    let want = norm(post);
    model::arr(st.get("rows")).iter().filter_map(|v| v.as_object()).find(|r| norm(&model::s(r.get("pos_title"))) == want).cloned()
}

/// Расчёт состояния медосмотров/ПСО по сотрудникам (без записи в БД).
pub fn med_rows(ent: &Obj, today: NaiveDate) -> Vec<MedRow> {
    let tab = match find_tab_by_module(ent, "employees") { Some(t) => t, None => return vec![] };
    let mut out = Vec::new();
    for rv in model::arr(tab.get("rows")) {
        let r = match rv.as_object() { Some(x) => x, None => continue };
        let fio = model::s(r.get("emp_fio"));
        if clean(&fio).is_empty() { continue; }
        let post = model::s(r.get("emp_position"));
        let rule = find_position_rule(ent, &post).unwrap_or_default();
        let factors = clean(&model::s(rule.get("pos_factors")));
        let psych = clean(&model::s(rule.get("pos_psych")));
        let mo_period_label = clean(&model::s(rule.get("pos_mo_period")));
        let mo_type_raw = clean(&model::s(r.get("emp_mo_type")));
        let pso_raw = clean(&model::s(r.get("emp_pso")));
        let mo_referral = dates::parse_date(&model::s(r.get("emp_mo_referral_date")));
        let mo_date = dates::parse_date(&model::s(r.get("emp_mo_date")));
        let pso_referral = dates::parse_date(&model::s(r.get("emp_pso_referral_date")));
        let pso_date_field = dates::parse_date(&model::s(r.get("emp_pso_date")));
        let pso_raw_date = dates::parse_date(&pso_raw);
        let pso_date = pso_date_field.or(pso_raw_date);
        let mo_type_norm = norm(&mo_type_raw);
        let mo_required = has_val(&factors) || has_val(&mo_period_label)
            || (!mo_type_norm.is_empty() && mo_type_norm != "нет") || mo_date.is_some() || mo_referral.is_some();
        let mut period = parse_period_months(&mo_period_label);
        if mo_required && period <= 0 { period = 12; }
        if !has_val(&mo_period_label) && mo_required && mo_period_label.is_empty() { period = period.max(12); }
        let mo_next = if mo_required {
            if let Some(d) = mo_date {
                dates::parse_date(&model::s(r.get("emp_mo_next_date"))).or_else(|| Some(dates::add_months(d, period as i32)))
            } else { None }
        } else { None };
        let mo_status = if !mo_required { MedStatus { code: "not_required".into(), label: "Не требуется".into(), ..Default::default() } }
            else if let Some(due) = mo_next { deadline_status(due, today) }
            else if let Some(rd) = mo_referral {
                let days = (today - rd).num_days();
                if days > 30 { MedStatus { code: "referral_overdue".into(), label: "Направление не закрыто (>30 дн.)".into(), due: Some(dates::add_days(rd, 30)), days_left: Some(30 - days) } }
                else { MedStatus { code: "referral".into(), label: "Направление выдано".into(), due: Some(dates::add_days(rd, 30)), days_left: Some(30 - days) } }
            } else { MedStatus { code: "required".into(), label: "Требуется направление".into(), ..Default::default() } };
        let pso_required = has_val(&psych) || (!pso_raw.is_empty() && !norm(&pso_raw).eq("нет")) || pso_date.is_some() || pso_referral.is_some();
        let pso_next = if pso_required && pso_date.is_some() {
            dates::parse_date(&model::s(r.get("emp_pso_next_date"))).or_else(|| pso_date.map(|d| dates::add_months(d, 60)))
        } else { None };
        let pso_status = if !pso_required { MedStatus { code: "not_required".into(), label: "Не требуется".into(), ..Default::default() } }
            else if let Some(due) = pso_next { deadline_status(due, today) }
            else if let Some(rd) = pso_referral {
                let days = (today - rd).num_days();
                if days > 30 { MedStatus { code: "referral_overdue".into(), label: "Направление не закрыто (>30 дн.)".into(), due: Some(dates::add_days(rd, 30)), days_left: Some(30 - days) } }
                else { MedStatus { code: "referral".into(), label: "Направление выдано".into(), due: Some(dates::add_days(rd, 30)), days_left: Some(30 - days) } }
            } else { MedStatus { code: "required".into(), label: "Требуется ПСО".into(), ..Default::default() } };
        out.push(MedRow {
            employee_id: model::s(r.get("id")), fio, position: post, dept: model::s(r.get("emp_dept")),
            hire_date: dates::parse_date(&model::s(r.get("emp_hire_date"))),
            mo_required, mo_period_months: period, mo_period_label, mo_type_raw: mo_type_raw.clone(),
            mo_referral, mo_date, mo_next, mo_status,
            pso_required, pso_raw, pso_referral, pso_date, pso_next, pso_status, factors, psych,
        });
    }
    out.sort_by(|a, b| a.fio.cmp(&b.fio));
    out
}

fn find_employee_row(ent: &Obj, employee_id: &str) -> Result<Obj, String> {
    let tab = find_tab_by_module(ent, "employees").ok_or_else(|| "Не найдена вкладка сотрудников".to_string())?;
    model::arr(tab.get("rows")).iter().filter_map(|v| v.as_object()).find(|r| model::s(r.get("id")) == employee_id).cloned()
        .ok_or_else(|| "Сотрудник не найден".to_string())
}

fn update_employee(ent: &mut Obj, employee_id: &str, updates: &[(&str, String)]) -> Result<(), String> {
    let tab_id = find_tab_by_module(ent, "employees").map(|t| model::s(t.get("id"))).ok_or_else(|| "Не найдена вкладка сотрудников".to_string())?;
    let tab = store::find_tab_mut(ent, &tab_id).ok_or_else(|| "Вкладка сотрудников не найдена".to_string())?;
    let rows = tab.get_mut("rows").and_then(|v| v.as_array_mut()).ok_or_else(|| "Нет списка сотрудников".to_string())?;
    let row = rows.iter_mut().filter_map(|v| v.as_object_mut()).find(|r| model::s(r.get("id")) == employee_id).ok_or_else(|| "Сотрудник не найден".to_string())?;
    for (k, v) in updates { row.insert((*k).to_string(), Value::String(v.clone())); }
    Ok(())
}

fn append_med_record(ent: &mut Obj, record: Map<String, Value>) {
    model::ensure_array_field(ent, "medRecords");
    if let Some(arr) = ent.get_mut("medRecords").and_then(|v| v.as_array_mut()) { arr.push(Value::Object(record)); }
}

fn period_for_employee(ent: &Obj, row: &Obj) -> i64 {
    let rule = find_position_rule(ent, &model::s(row.get("emp_position"))).unwrap_or_default();
    let mut p = parse_period_months(&model::s(rule.get("pos_mo_period")));
    if p <= 0 { p = 12; }
    p
}

/// Сформировать направление (МО или ПСО) по сотруднику, отметить дату выдачи и записать в историю.
/// kind: "mo" | "pso".
pub fn issue_referral(ent: &mut Obj, catalog: &Catalog, data_root: &Path, employee_id: &str, kind: &str, date: NaiveDate) -> Result<documents::GeneratedDocInfo, String> {
    let kind = kind.to_lowercase();
    let (template_id, field) = match kind.as_str() { "mo" => ("builtin_mo", "emp_mo_referral_date"), "pso" => ("builtin_pso", "emp_pso_referral_date"), _ => return Err("Неизвестный вид направления".into()) };
    let row = find_employee_row(ent, employee_id)?;
    if clean(&model::s(row.get("emp_position"))).is_empty() { return Err("У сотрудника не заполнена должность".into()); }
    let emp_fio = model::s(row.get("emp_fio"));
    // Направление на ПСО подразумевает, что ПСО требуется (как «да» в колонке ПСО).
    if kind == "pso" {
        let cur = model::s(row.get("emp_pso"));
        if cur.trim().is_empty() || norm(&cur) == "нет" {
            // обновим после генерации вместе с основным полем
        }
    }
    let tab_id = find_tab_by_module(ent, "employees").map(|t| model::s(t.get("id"))).ok_or_else(|| "Не найдена вкладка сотрудников".to_string())?;
    let tab = store::find_tab(ent, &tab_id).ok_or_else(|| "Вкладка сотрудников не найдена".to_string())?.clone();
    let info = documents::generate_from_template(ent, catalog, data_root, template_id, Some(&tab), &row, Some(date))?;
    let mut updates = vec![(field, dates::iso_date(date))];
    if kind == "pso" {
        let cur = model::s(row.get("emp_pso"));
        if cur.trim().is_empty() || norm(&cur) == "нет" { updates.push(("emp_pso", "да".to_string())); }
    }
    update_employee(ent, employee_id, &updates)?;
    let mut rec = Map::new();
    rec.insert("id".into(), Value::String(model::new_id("medrec")));
    rec.insert("employeeId".into(), Value::String(employee_id.into()));
    rec.insert("employeeName".into(), Value::String(emp_fio.clone()));
    rec.insert("kind".into(), Value::String(kind.clone()));
    rec.insert("event".into(), Value::String("referral".into()));
    rec.insert("date".into(), Value::String(dates::iso_date(date)));
    rec.insert("document".into(), Value::String(info.relative_path.clone()));
    rec.insert("createdAt".into(), Value::String(model::now_iso()));
    append_med_record(ent, rec);
    append_audit(ent, "generate", &tab_id, "Сотрудники", employee_id, &emp_fio, &format!("Направление {} по «{}»: {}", if kind == "mo" { "на МО" } else { "на ПСО" }, emp_fio, info.relative_path), vec![AuditChange::new("Документ", "", info.file_name.clone())]);
    Ok(info)
}

/// Отметить прохождение осмотра. next_override — необязательная дата следующего осмотра.
/// kind: "mo" | "pso".
pub fn mark_exam(ent: &mut Obj, employee_id: &str, kind: &str, exam_date: NaiveDate, result: &str, next_override: Option<NaiveDate>) -> Result<String, String> {
    let kind = kind.to_lowercase();
    if exam_date > dates::today() + chrono::Duration::days(1) { return Err("Дата проведения осмотра в будущем — проверьте дату".into()); }
    let row = find_employee_row(ent, employee_id)?;
    let fio = model::s(row.get("emp_fio"));
    let result_clean = clean(result);
    let mut updates: Vec<(String, String)> = Vec::new();
    let next_date: NaiveDate;
    match kind.as_str() {
        "mo" => {
            let period = period_for_employee(ent, &row);
            next_date = next_override.unwrap_or_else(|| dates::add_months(exam_date, period as i32));
            updates.push(("emp_mo_date".into(), dates::iso_date(exam_date)));
            updates.push(("emp_mo_next_date".into(), dates::iso_date(next_date)));
            let raw_type = clean(&model::s(row.get("emp_mo_type")));
            if raw_type.is_empty() || norm(&raw_type) == "нет" { updates.push(("emp_mo_type".into(), "периодический".into())); }
        }
        "pso" => {
            next_date = next_override.unwrap_or_else(|| dates::add_months(exam_date, 60));
            updates.push(("emp_pso_date".into(), dates::iso_date(exam_date)));
            updates.push(("emp_pso".into(), dates::iso_date(exam_date)));
            updates.push(("emp_pso_next_date".into(), dates::iso_date(next_date)));
        }
        _ => return Err("Неизвестный вид осмотра".into()),
    }
    let upd_refs: Vec<(&str, String)> = updates.iter().map(|(k, v)| (k.as_str(), v.clone())).collect();
    update_employee(ent, employee_id, &upd_refs)?;
    let mut rec = Map::new();
    rec.insert("id".into(), Value::String(model::new_id("medrec")));
    rec.insert("employeeId".into(), Value::String(employee_id.into()));
    rec.insert("employeeName".into(), Value::String(fio.clone()));
    rec.insert("kind".into(), Value::String(kind.clone()));
    rec.insert("event".into(), Value::String("exam".into()));
    rec.insert("date".into(), Value::String(dates::iso_date(exam_date)));
    rec.insert("result".into(), Value::String(result_clean.clone()));
    rec.insert("nextDate".into(), Value::String(dates::iso_date(next_date)));
    rec.insert("createdAt".into(), Value::String(model::now_iso()));
    append_med_record(ent, rec);
    let tab_id = find_tab_by_module(ent, "employees").map(|t| model::s(t.get("id"))).unwrap_or_default();
    append_audit(ent, "update", &tab_id, "Сотрудники", employee_id, &fio, &format!("Пройден {} по «{}»: {} (следующий {})", if kind == "mo" { "МО" } else { "ПСО" }, fio, dates::fmt_date(exam_date), dates::fmt_date(next_date)), vec![
        AuditChange::new("Дата осмотра", "", dates::fmt_date(exam_date)), AuditChange::new("Результат", "", result_clean), AuditChange::new("Следующий", "", dates::fmt_date(next_date)),
    ]);
    Ok(dates::iso_date(next_date))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::Store;
    use serde_json::json;

    fn setup() -> (Store, String, NaiveDate) {
        let dir = std::env::temp_dir().join(format!("ot_baza_med_{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut store = Store::open_at(Catalog::load_embedded(), dir.clone()).unwrap();
        let today = dates::parse_date("2026-11-10").unwrap();
        let emp_id = "emp_med_1".to_string();
        store.update_active_entity(|ent| {
            ent.insert("profile".into(), json!({"fullName":"ООО Тест","shortName":"Тест","directorFio":"Директоров Иван Петрович"}));
            let ptab = store::find_tab_by_module(ent, "staffing").unwrap();
            let pid = model::s(ptab.get("id"));
            let mut p = store::find_tab_mut(ent, &pid).unwrap();
            p.insert("rows".into(), json!([{"id":"pos1","pos_title":"Техник по эксплуатации и ремонту оборудования","pos_category":"Рабочий","pos_factors":"9","pos_mo_period":"1 раз в 2 года","pos_psych":"11"}]));
            let etab = store::find_tab_by_module(ent, "employees").unwrap();
            let eid_tab = model::s(etab.get("id"));
            let mut e = store::find_tab_mut(ent, &eid_tab).unwrap();
            e.insert("rows".into(), json!([{"id":"emp_med_1","emp_seq":"59","emp_fio":"Зубарев Владимир Юрьевич","emp_position":"Техник по эксплуатации и ремонту оборудования","emp_dept":"Производственный отдел","emp_hire_date":"2026-11-10","emp_birth_date":"2004-04-24","emp_mo_type":"нет","emp_pso":"","emp_gender":"муж","emp_status":"Работает"}]));
        }).unwrap();
        (store, emp_id, today)
    }

    #[test]
    fn period_parser_handles_typical_phrases() {
        assert_eq!(parse_period_months("1 раз в 2 года"), 24);
        assert_eq!(parse_period_months("1 раз в год"), 12);
        assert_eq!(parse_period_months("1 раз в 6 месяцев"), 6);
        assert_eq!(parse_period_months("2 раза в год"), 6);
        assert_eq!(parse_period_months("нет"), 0);
    }

    #[test]
    fn med_rows_require_mo_and_pso_and_issue_referral_and_mark_exam() {
        let (mut store, emp_id, today) = setup();
        let ent = store.active_entity().unwrap();
        let rows = med_rows(&ent, today);
        assert_eq!(rows.len(), 1);
        let r = &rows[0];
        assert!(r.mo_required); assert_eq!(r.mo_period_months, 24); assert_eq!(r.mo_status.code, "required");
        assert!(r.pso_required); assert_eq!(r.pso_status.code, "required");
        let data_root = store.data_root.clone();
        let catalog = store.catalog.clone();
        let mut info_path = String::new();
        store.update_active_entity(|ent| {
            let info = issue_referral(ent, &catalog, &data_root, &emp_id, "mo", today).unwrap();
            info_path = info.relative_path.clone();
            assert!(info_path.contains("documents/Медосмотры и МО/"));
            let next = mark_exam(ent, &emp_id, "mo", today, "годен", None).unwrap();
            assert_eq!(next, "2028-11-10");
            let pso = issue_referral(ent, &catalog, &data_root, &emp_id, "pso", today).unwrap();
            assert!(pso.relative_path.contains("ПСО"));
            let next_pso = mark_exam(ent, &emp_id, "pso", today, "годен", None).unwrap();
            assert_eq!(next_pso, "2031-11-10");
        }).unwrap();
        assert!(data_root.join(&info_path).exists());
        let ent = store.active_entity().unwrap();
        let rows = med_rows(&ent, today);
        let r = &rows[0];
        assert_eq!(r.mo_status.code, "ok"); assert_eq!(r.mo_next, dates::parse_date("2028-11-10"));
        assert_eq!(r.pso_status.code, "ok"); assert_eq!(r.pso_next, dates::parse_date("2031-11-10"));
        assert_eq!(r.mo_type_raw, "периодический");
        assert!(model::arr(ent.get("medRecords")).iter().any(|m| model::s(m.get("event")) == "exam" && model::s(m.get("kind")) == "pso"));
        // повторное направление ПСО теперь допустимо и после отметки ПСО
        let _ = std::fs::remove_dir_all(&data_root);
    }
}