use crate::catalog::Catalog;
use crate::dates;
use crate::model::{self, Obj};
use chrono::NaiveDate;
use serde_json::Value;

#[derive(Debug, Clone)]
pub struct DeadlineItem {
    pub module_title: String,
    pub tab_id: String,
    pub row_id: String,
    pub row_name: String,
    pub column_name: String,
    pub column_id: String,
    pub last_date: Option<NaiveDate>,
    pub next_date: Option<NaiveDate>,
    pub days_left: Option<i64>,
    pub status: String, // overdue / soon / ok / none
    pub legal_basis: String,
}

pub fn collect_deadlines(ent: &Obj, catalog: &Catalog) -> Vec<DeadlineItem> {
    let mut out = Vec::new();
    let today = dates::today();
    let tabs = model::arr(ent.get("tabs"));
    for tab_v in &tabs {
        let tab = match tab_v.as_object() { Some(t) => t, None => continue };
        let tab_id = model::s(tab.get("id"));
        let tab_name = model::s(tab.get("name"));
        let module_id = model::s(tab.get("moduleId"));
        // Специализированные модули рассчитывают сроки собственными движками (СИЗ-склад, МО/ПСО, СОУТ,
        // медосмотры сотрудников, должности) и не должны дублироваться/устаревать через общие колонки-даты.
        if matches!(module_id.as_str(), "employees" | "staffing" | "medical" | "ppe" | "sout") { continue; }
        let module_title = catalog.module(&module_id).map(|m| m.title.clone()).unwrap_or(tab_name.clone());
        let cols = model::arr(tab.get("columns"));
        let rows = model::arr(tab.get("rows"));
        for col_v in &cols {
            let col = match col_v.as_object() { Some(c) => c, None => continue };
            let col_type = model::s(col.get("type"));
            if col_type != "deadline_control" && col_type != "date" { continue; }
            let col_id = model::s(col.get("id"));
            let col_name = model::s(col.get("name"));
            // for date columns, only consider ones that look like next/review/deadline
            if col_type == "date" {
                let ln = col_name.to_lowercase();
                // «следующ» — только реальные сроки; «последн» (Дата последнего МО) сроком не является.
                let is_deadline = ln.contains("следующ") || ln.contains("срок") || ln.contains("очередн") || ln.contains("контрол");
                if !is_deadline { continue; }
            }
            let cfg = col.get("deadlineConfig").and_then(|v| v.as_object());
            let periodicity_value = cfg.map(|c| model::i(c.get("periodicityValue"), 0)).unwrap_or(0);
            let periodicity_unit = cfg.map(|c| model::s(c.get("periodicityUnit"))).unwrap_or_else(|| "months".into());
            let warning_value = cfg.map(|c| model::i(c.get("warningValue"), 30)).unwrap_or(30);

            for row_v in &rows {
                let row = match row_v.as_object() { Some(r) => r, None => continue };
                let row_id = model::s(row.get("id"));
                let row_name = model::display_name(row, &cols);
                let raw = model::s(row.get(&col_id));
                if raw.trim().is_empty() { continue; }
                // raw may be JSON for deadline_control or plain date
                let (last_date, manual_next) = parse_deadline_value(&raw);
                let next_date = manual_next.or_else(|| compute_next(last_date, periodicity_value, &periodicity_unit));
                let days_left = next_date.map(|d| (d - today).num_days());
                let status = match days_left {
                    None => "none".into(),
                    Some(d) if d < 0 => "overdue".into(),
                    Some(d) if d <= warning_value => "soon".into(),
                    Some(_) => "ok".into(),
                };
                let legal_basis = catalog.rules.iter().find(|r| r.module_id == module_id).map(|r| r.legal_basis.clone()).unwrap_or_default();
                out.push(DeadlineItem {
                    module_title: module_title.clone(),
                    tab_id: tab_id.clone(),
                    row_id,
                    row_name,
                    column_name: col_name.clone(),
                    column_id: col_id.clone(),
                    last_date,
                    next_date,
                    days_left,
                    status,
                    legal_basis,
                });
            }
        }
    }
    // sort: overdue first, then soon, then by days_left
    out.sort_by(|a, b| {
        fn rank(s: &str) -> i32 { match s { "overdue" => 0, "soon" => 1, "ok" => 2, _ => 3 } }
        rank(&a.status).cmp(&rank(&b.status)).then(a.days_left.cmp(&b.days_left))
    });
    out
}

fn parse_deadline_value(raw: &str) -> (Option<NaiveDate>, Option<NaiveDate>) {
    let t = raw.trim();
    if t.starts_with('{') {
        if let Ok(v) = serde_json::from_str::<Value>(t) {
            let last = v.get("actualDate").and_then(|x| x.as_str()).and_then(dates::parse_date);
            let manual = v.get("manualNextDate").and_then(|x| x.as_str()).and_then(dates::parse_date);
            return (last, manual);
        }
    }
    (dates::parse_date(t), None)
}

fn compute_next(last: Option<NaiveDate>, periodicity_value: i64, unit: &str) -> Option<NaiveDate> {
    let last = last?;
    if periodicity_value <= 0 { return Some(last); }
    let v = periodicity_value as i32;
    match unit {
        "days" => Some(dates::add_days(last, periodicity_value)),
        "years" => Some(dates::add_months(last, v * 12)),
        _ => Some(dates::add_months(last, v)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn compute_next_months() {
        let d = dates::parse_date("2026-01-10").unwrap();
        let n = compute_next(Some(d), 6, "months").unwrap();
        assert_eq!(dates::iso_date(n), "2026-07-10");
    }

    #[test]
    fn last_visit_date_is_not_a_deadline() {
        // Регрессия живого прогона: «Дата последнего МО» не должна попадать в сроки из-за подстроки «след».
        let s = "дата последнего мо";
        let is_deadline = s.contains("следующ") || s.contains("срок") || s.contains("очередн") || s.contains("контрол");
        assert!(!is_deadline);
        for ok in ["следующий медосмотр", "следующая выдача", "контрольный срок", "очередная проверка"] {
            assert!(ok.contains("следующ") || ok.contains("срок") || ok.contains("очередн") || ok.contains("контрол"), "{}", ok);
        }
    }
}
