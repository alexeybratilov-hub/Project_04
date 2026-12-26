use crate::catalog::Catalog;
use crate::dates;
use crate::medical;
use crate::model::{self, Obj};
use crate::ppe;
use crate::reminders;
use crate::sout;
use anyhow::{Context, Result};
use calamine::{Reader, Xlsx, open_workbook, Data};
use chrono::NaiveDate;
use rust_xlsxwriter::{Color, Format, FormatAlign, Workbook};
use serde_json::{Map, Value};
use std::path::Path;

#[derive(Debug, Clone, Default)]
pub struct SheetTable {
    pub name: String,
    pub headers: Vec<String>,
    pub rows: Vec<Vec<String>>,
}

#[derive(Debug, Clone, Default)]
pub struct ExportSummary {
    pub sheets: usize,
    pub rows: usize,
    pub sheet_names: Vec<String>,
}

fn cell_to_string(d: &Data) -> String {
    match d {
        Data::Empty => String::new(),
        Data::String(s) => s.trim().to_string(),
        Data::Float(f) => {
            if (*f - f.round()).abs() < 1e-9 { format!("{}", *f as i64) } else { f.to_string() }
        }
        Data::Int(i) => i.to_string(),
        Data::Bool(b) => if *b { "Да".into() } else { "Нет".into() },
        Data::DateTime(dt) => dt.to_string(),
        Data::DateTimeIso(s) => s.clone(),
        Data::DurationIso(s) => s.clone(),
        Data::Error(e) => format!("{:?}", e),
    }
}

pub fn export_tab_xlsx(tab: &Obj, path: &Path) -> Result<()> {
    let table = tab_to_table(tab);
    export_tables_xlsx(&[table], path).map(|_| ())
}

pub fn tab_to_table(tab: &Obj) -> SheetTable {
    let cols = model::columns(tab);
    let headers: Vec<String> = cols.iter().map(|c| model::s(c.get("name"))).collect();
    let mut rows = Vec::new();
    for rv in model::rows(tab) {
        let r = match rv.as_object() { Some(x) => x, None => continue };
        let mut row = Vec::with_capacity(cols.len());
        for c in &cols {
            let id = model::s(c.get("id"));
            row.push(model::s(r.get(&id)));
        }
        rows.push(row);
    }
    SheetTable { name: model::s(tab.get("name")), headers, rows }
}

fn sanitize_sheet_name(raw: &str, used: &[String]) -> String {
    let mut base: String = raw.chars().map(|c| if matches!(c, '[' | ']' | ':' | '*' | '?' | '/' | '\\') { ' ' } else { c }).collect();
    base = base.split_whitespace().collect::<Vec<_>>().join(" ");
    base = base.trim().trim_matches('\'').to_string();
    if base.is_empty() { base = "Лист".into(); }
    base = base.chars().take(31).collect::<String>().trim().to_string();
    if base.is_empty() { base = "Лист".into(); }
    if !used.iter().any(|u| u.eq_ignore_ascii_case(&base)) { return base; }
    for i in 2..1000 {
        let suffix = format!(" ({})", i);
        let mut cand: String = base.chars().take(31usize.saturating_sub(suffix.len())).collect();
        cand.push_str(&suffix);
        if !used.iter().any(|u| u.eq_ignore_ascii_case(&cand)) { return cand; }
    }
    base
}

fn looks_number(s: &str) -> Option<f64> {
    let t = s.trim();
    if t.is_empty() || t.len() > 24 { return None; }
    if t.starts_with('+') && t.len() > 1 { return None; }
    if t.starts_with('0') && t.len() > 1 && !t.starts_with("0.") && !t.starts_with("0,") { return None; }
    if t.chars().any(|c| !c.is_ascii_digit() && !matches!(c, '-' | '.' | ',')) { return None; }
    let normalized = t.replace(',', ".");
    let v: f64 = normalized.parse().ok()?;
    if v.is_finite() { Some(v) } else { None }
}

pub fn export_tables_xlsx(tables: &[SheetTable], path: &Path) -> Result<ExportSummary> {
    let mut workbook = Workbook::new();
    let header_fmt = Format::new().set_bold().set_background_color(Color::RGB(0x1F4E78)).set_font_color(Color::White).set_align(FormatAlign::Center).set_text_wrap();
    let mut used: Vec<String> = Vec::new();
    let mut summary = ExportSummary::default();
    for table in tables {
        let name = sanitize_sheet_name(&table.name, &used);
        used.push(name.clone());
        let sheet = workbook.add_worksheet();
        sheet.set_name(&name)?;
        for (c, h) in table.headers.iter().enumerate() {
            sheet.write_string_with_format(0, c as u16, h, &header_fmt)?;
        }
        for (r, row) in table.rows.iter().enumerate() {
            for (c, val) in row.iter().enumerate() {
                if val.is_empty() { continue; }
                if let Some(n) = looks_number(val) {
                    sheet.write_number((r + 1) as u32, c as u16, n)?;
                } else {
                    sheet.write_string((r + 1) as u32, c as u16, val)?;
                }
            }
        }
        for (c, h) in table.headers.iter().enumerate() {
            let mut width = h.chars().count().max(8);
            for row in table.rows.iter().take(200) {
                if let Some(v) = row.get(c) { width = width.max(v.chars().count()); }
            }
            sheet.set_column_width(c as u16, (width.min(55) as f64 + 2.0))?;
        }
        if !table.rows.is_empty() && !table.headers.is_empty() {
            sheet.autofilter(0, 0, table.rows.len() as u32, (table.headers.len() - 1) as u16)?;
        }
        sheet.set_freeze_panes(1, 0)?;
        summary.sheets += 1;
        summary.rows += table.rows.len();
        summary.sheet_names.push(name);
    }
    if tables.is_empty() {
        let sheet = workbook.add_worksheet();
        sheet.set_name("Лист")?;
        summary.sheets = 1;
        summary.sheet_names.push("Лист".into());
    }
    workbook.save(path).context("save xlsx")?;
    Ok(summary)
}

/// Все таблицы и реестры организации одним многолистовым XLSX.
pub fn build_all_tables(ent: &Obj, catalog: &Catalog, today: NaiveDate) -> Vec<SheetTable> {
    let mut tables: Vec<SheetTable> = Vec::new();
    // 1. Все вкладки модулей «как есть» (включая расширенные колонки сотрудников и должностей).
    for tv in model::arr(ent.get("tabs")) {
        let tab = match tv.as_object() { Some(t) => t, None => continue };
        tables.push(tab_to_table(tab));
    }
    // 2. СИЗ: остатки.
    let stock_rows = ppe::stock_rows(ent);
    tables.push(SheetTable {
        name: "СИЗ остатки".into(),
        headers: ["Наименование", "Категория", "Модель", "Ед.", "Норма", "Срок носки, мес.", "Основание", "Мин. остаток", "Приход", "Выдано", "Возвращено", "Списано", "Остаток"].iter().map(|s| s.to_string()).collect(),
        rows: stock_rows.iter().map(|r| vec![r.name.clone(), r.category.clone(), r.model.clone(), r.unit.clone(), r.norm_qty.clone(), r.period_months.to_string(), r.norm_basis.clone(), r.min_stock.to_string(), r.received.to_string(), r.issued.to_string(), r.returned.to_string(), r.written_off.to_string(), r.stock.to_string()]).collect(),
    });
    // 3. СИЗ: движения (новые сверху).
    let mut movs = ppe::movements(ent);
    movs.sort_by(|a, b| model::s(b.get("date")).cmp(&model::s(a.get("date"))));
    tables.push(SheetTable {
        name: "СИЗ движения".into(),
        headers: ["Дата", "Операция", "Наименование СИЗ", "Кол-во", "Ед.", "Сотрудник", "Следующая выдача", "Документ", "Комментарий", "Создано"].iter().map(|s| s.to_string()).collect(),
        rows: movs.iter().map(|m| {
            let d = dates::parse_date(&model::s(m.get("date"))).map(dates::fmt_date).unwrap_or_else(|| model::s(m.get("date")));
            let due = dates::parse_date(&model::s(m.get("dueDate"))).map(dates::fmt_date).unwrap_or_default();
            vec![d, ppe::kind_label(&model::s(m.get("kind"))).into(), model::s(m.get("itemName")), model::s(m.get("qty")), model::s(m.get("unit")), model::s(m.get("employeeName")), due, model::s(m.get("documentNo")), model::s(m.get("comment")), model::s(m.get("createdAt"))]
        }).collect(),
    });
    // 4. СИЗ у сотрудников (выданное к возврату/списанию и сроки).
    let out_rows = ppe::outstanding_rows(ent);
    tables.push(SheetTable {
        name: "СИЗ у сотрудников".into(),
        headers: ["Сотрудник", "СИЗ", "Ед.", "Выдано", "Возвращено", "Списано", "На руках", "Последняя выдача", "Следующая выдача", "Статус"].iter().map(|s| s.to_string()).collect(),
        rows: out_rows.iter().map(|r| {
            let (status, _) = match r.next_due {
                Some(d) => { let days = (d - today).num_days(); if days < 0 { ("Просрочено", days) } else if days <= 30 { ("Скоро", days) } else { ("В норме", days) } }
                None => ("Срок не задан", 0),
            };
            vec![r.employee_name.clone(), r.item_name.clone(), r.unit.clone(), r.issued.to_string(), r.returned.to_string(), r.written_off.to_string(), r.outstanding.to_string(), r.last_issue.map(dates::fmt_date).unwrap_or_default(), r.next_due.map(dates::fmt_date).unwrap_or_default(), status.into()]
        }).collect(),
    });
    // 5. Медосмотры и ПСО.
    let med = medical::med_rows(ent, today);
    tables.push(SheetTable {
        name: "Медосмотры — контроль".into(),
        headers: ["ФИО", "Должность", "Подразделение", "Дата приёма", "Факторы (вредность)", "МО требуется", "Периодичность МО, мес.", "Вид МО", "Направление на МО", "Дата проведения МО", "Следующий медосмотр", "Статус МО", "ПСО требуется", "Направление на ПСО", "Дата ПСО", "Следующее ПСО", "Статус ПСО"].iter().map(|s| s.to_string()).collect(),
        rows: med.iter().map(|r| vec![
            r.fio.clone(), r.position.clone(), r.dept.clone(), r.hire_date.map(dates::fmt_date).unwrap_or_default(), r.factors.clone(),
            if r.mo_required { "да".into() } else { "нет".into() }, r.mo_period_months.to_string(), r.mo_type_raw.clone(), r.mo_referral.map(dates::fmt_date).unwrap_or_default(), r.mo_date.map(dates::fmt_date).unwrap_or_default(), r.mo_next.map(dates::fmt_date).unwrap_or_default(), r.mo_status.label.clone(),
            if r.pso_required { "да".into() } else { "нет".into() }, r.pso_referral.map(dates::fmt_date).unwrap_or_default(), r.pso_date.map(dates::fmt_date).unwrap_or_default(), r.pso_next.map(dates::fmt_date).unwrap_or_default(), r.pso_status.label.clone(),
        ]).collect(),
    });
    // 6. СОУТ и гарантии.
    let sout_rows = sout::sout_rows(ent, today);
    tables.push(SheetTable {
        name: "СОУТ и гарантии".into(),
        headers: ["ФИО", "Должность", "Подразделение", "Категория", "Класс условий труда", "Вредные факторы (вредность)", "Карта СОУТ", "Карта рисков", "Дата оценки СОУТ", "Следующая СОУТ", "Статус", "Гарантии и компенсации"].iter().map(|s| s.to_string()).collect(),
        rows: sout_rows.iter().map(|r| vec![r.fio.clone(), r.position.clone(), r.dept.clone(), r.category.clone(), r.work_class.clone(), r.factors.clone(), r.sout_card.clone(), r.risk_card.clone(), r.sout_date.map(dates::fmt_date).unwrap_or_default(), r.sout_next.map(dates::fmt_date).unwrap_or_default(), r.status.label.clone(), r.guarantees.clone()]).collect(),
    });
    // 7. Напоминания.
    let rem = reminders::collect_reminders(ent, catalog, today);
    tables.push(SheetTable {
        name: "Напоминания".into(),
        headers: ["Статус", "Вид", "Срок", "Осталось дней", "Заголовок", "Подробности"].iter().map(|s| s.to_string()).collect(),
        rows: rem.iter().map(|r| vec![
            match r.status.as_str() { "overdue" => "ПРОСРОЧЕНО", "soon" => "СКОРО", _ => "ВНИМАНИЕ" }.into(),
            r.kind.clone(), r.due.map(dates::fmt_date).unwrap_or_default(), r.days_left.map(|d| d.to_string()).unwrap_or_default(), r.title.clone(), r.detail.clone(),
        ]).collect(),
    });
    // 8. Обязательства по событиям.
    let mut obl_rows = Vec::new();
    for ov in model::arr(ent.get("employeeObligations")) {
        let o = model::obj(Some(&ov));
        obl_rows.push(vec![
            model::s(o.get("title")), model::s(o.get("employeeName")), model::s(o.get("eventType")), model::s(o.get("dueDate")), model::s(o.get("status")), model::s(o.get("legalBasis")), model::s(o.get("templateId")),
        ]);
    }
    tables.push(SheetTable {
        name: "Обязательства".into(),
        headers: ["Требование", "Сотрудник", "Событие", "Срок", "Статус", "Основание", "Шаблон"].iter().map(|s| s.to_string()).collect(),
        rows: obl_rows,
    });
    // 9. Реестр сформированных документов.
    tables.push(SheetTable {
        name: "Документы".into(),
        headers: ["Дата", "Название", "Категория", "Файл", "Путь", "Строка"].iter().map(|s| s.to_string()).collect(),
        rows: model::arr(ent.get("generatedDocs")).iter().filter_map(|d| d.as_object()).map(|d| vec![model::s(d.get("dateFormatted")), model::s(d.get("title")), model::s(d.get("category")), model::s(d.get("fileName")), model::s(d.get("relativePath")), model::s(d.get("rowIdentifier"))]).collect(),
    });
    tables
}

/// Экспорт всей базы организации в один XLSX.
pub fn export_all_xlsx(ent: &Obj, catalog: &Catalog, path: &Path, today: NaiveDate) -> Result<ExportSummary> {
    let tables = build_all_tables(ent, catalog, today);
    export_tables_xlsx(&tables, path)
}

/// Импорт XLSX по заголовкам (первый лист).
pub fn import_xlsx_rows(path: &Path, columns: &[Value]) -> Result<Vec<Value>> {
    let mut workbook: Xlsx<_> = open_workbook(path).context("open xlsx")?;
    let sheet_name = workbook.sheet_names().first().cloned().unwrap_or_default();
    if sheet_name.is_empty() { anyhow::bail!("В XLSX нет листов"); }
    let range = workbook.worksheet_range(&sheet_name).context("read sheet")?;
    let mut rows_out: Vec<Value> = Vec::new();
    let mut headers: Vec<String> = Vec::new();
    for (i, row) in range.rows().enumerate() {
        let cells: Vec<String> = row.iter().map(cell_to_string).collect();
        if i == 0 {
            headers = cells.clone();
            if headers.iter().all(|h| h.trim().is_empty()) { headers.clear(); }
            if !headers.is_empty() { continue; }
        }
        if cells.iter().all(|c| c.trim().is_empty()) { continue; }
        let mut obj = Map::new();
        obj.insert("id".into(), Value::String(model::new_id("row")));
        if headers.is_empty() {
            for (idx, col) in columns.iter().enumerate() {
                let col_id = model::s(col.get("id"));
                let val = cells.get(idx).cloned().unwrap_or_default();
                if !col_id.is_empty() { obj.insert(col_id, Value::String(val)); }
            }
        } else {
            for (idx, h) in headers.iter().enumerate() {
                let hnorm = h.trim().to_lowercase();
                let col = columns.iter().find(|c| model::s(c.get("name")).trim().to_lowercase() == hnorm);
                if let Some(col) = col {
                    let col_id = model::s(col.get("id"));
                    let val = cells.get(idx).cloned().unwrap_or_default();
                    if !col_id.is_empty() { obj.insert(col_id, Value::String(val)); }
                }
            }
            let matched = obj.len() > 1;
            if !matched {
                for (idx, col) in columns.iter().enumerate() {
                    let col_id = model::s(col.get("id"));
                    let val = cells.get(idx).cloned().unwrap_or_default();
                    if !col_id.is_empty() { obj.insert(col_id, Value::String(val)); }
                }
            }
        }
        rows_out.push(Value::Object(obj));
    }
    Ok(rows_out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::catalog::Catalog;
    use crate::store::{self, Store};
    use serde_json::json;

    #[test]
    fn exports_all_sheets_with_ppe_med_sout_reminders() {
        let dir = std::env::temp_dir().join(format!("ot_baza_xlsx_{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut store = Store::open_at(Catalog::load_embedded(), dir.clone()).unwrap();
        let today = dates::today();
        store.update_active_entity(|ent| {
            let pid = { let t = store::find_tab_by_module(ent, "staffing").unwrap(); model::s(t.get("id")) };
            store::find_tab_mut(ent, &pid).unwrap().insert("rows".into(), json!([
                {"id":"p1","pos_title":"Техник","pos_category":"Рабочий","pos_factors":"9","pos_mo_period":"1 раз в 2 года","pos_psych":"11","pos_sout_class":"3.1","pos_sout_card":"152026","pos_sout_date":dates::iso_date(dates::add_months(today,-12))}
            ]));
            let eid = { let t = store::find_tab_by_module(ent, "employees").unwrap(); model::s(t.get("id")) };
            store::find_tab_mut(ent, &eid).unwrap().insert("rows".into(), json!([
                {"id":"e1","emp_seq":"59","emp_fio":"Иванов Иван Иванович","emp_position":"Техник","emp_hire_date":"2025-01-10","emp_mo_type":"нет","emp_pso":"","emp_status":"Работает"}
            ]));
            let item = json!({"name":"Каска","category":"Средства защиты головы","unit":"шт","periodMonths":12,"normQty":"1"});
            let iid = ppe::save_item(ent, item.as_object().unwrap().clone()).unwrap();
            ppe::add_movement(ent, "receipt", &dates::iso_date(dates::add_months(today, -2)), &iid, 5, "", "ПН-1", "").unwrap();
            ppe::add_movement(ent, "issue", &dates::iso_date(dates::add_months(today, -2)), &iid, 2, "e1", "В-1", "").unwrap();
        }).unwrap();
        let ent = store.active_entity().unwrap();
        let out = dir.join("all.xlsx");
        let summary = export_all_xlsx(&ent, &store.catalog, &out, today).unwrap();
        assert!(summary.sheets >= 13, "{}", summary.sheets);
        for name in ["Список работников", "СИЗ остатки", "СИЗ движения", "СИЗ у сотрудников", "Медосмотры — контроль", "СОУТ и гарантии", "Напоминания", "Обязательства", "Документы"] {
            assert!(summary.sheet_names.iter().any(|s| s == name), "нет листа {}: {:?}", name, summary.sheet_names);
        }
        let mut wb: Xlsx<_> = open_workbook(&out).unwrap();
        let stock = wb.worksheet_range("СИЗ остатки").unwrap();
        let flat: Vec<String> = stock.rows().flatten().map(cell_to_string).collect();
        assert!(flat.iter().any(|s| s == "Каска"));
        let data = stock.rows().collect::<Vec<_>>();
        assert_eq!(data.len(), 2);
        assert_eq!(cell_to_string(&data[1][12]), "3", "остаток 5-2=3");
        let med = wb.worksheet_range("Медосмотры — контроль").unwrap();
        let hdr: Vec<String> = med.rows().next().unwrap().iter().map(cell_to_string).collect();
        assert!(hdr.contains(&"Статус МО".to_string()));
        assert_eq!(med.rows().count(), 2);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn sheet_names_are_sanitized_and_unique() {
        let used = vec!["Очень длинное название листа 1234567890".to_string()];
        let n = sanitize_sheet_name("Очень длинное название листа 1234567890", &used);
        assert!(n.chars().count() <= 31);
        assert_ne!(n, used[0]);
        assert_eq!(sanitize_sheet_name("A/B:C*?[x]", &[]), "A B C x");
    }
}