use crate::model::{self, Obj};
use anyhow::{Context, Result};
use calamine::{Reader, Xlsx, open_workbook, Data};
use rust_xlsxwriter::Workbook;
use serde_json::{Map, Value};
use std::path::Path;

pub fn export_tab_xlsx(tab: &Obj, path: &Path) -> Result<()> {
    let cols = model::columns(tab);
    let rows = model::rows(tab);
    let mut workbook = Workbook::new();
    let sheet = workbook.add_worksheet();
    let name = model::s(tab.get("name"));
    let _ = sheet.set_name(if name.is_empty() { "Лист1".into() } else { name.chars().take(31).collect::<String>() });

    for (c, col) in cols.iter().enumerate() {
        let header = model::s(col.get("name"));
        sheet.write_string(0, c as u16, &header)?;
    }
    for (r_idx, row_v) in rows.iter().enumerate() {
        let row = match row_v.as_object() { Some(x) => x, None => continue };
        for (c, col) in cols.iter().enumerate() {
            let id = model::s(col.get("id"));
            let val = model::s(row.get(&id));
            sheet.write_string((r_idx + 1) as u32, c as u16, &val)?;
        }
    }
    workbook.save(path).context("save xlsx")?;
    Ok(())
}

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
            // if headers look empty, treat as data
            if headers.iter().all(|h| h.trim().is_empty()) { headers.clear(); }
            if !headers.is_empty() { continue; }
        }
        if cells.iter().all(|c| c.trim().is_empty()) { continue; }
        let mut obj = Map::new();
        obj.insert("id".into(), Value::String(model::new_id("row")));
        if headers.is_empty() {
            // map by position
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
            // fallback: if nothing matched by name, map by position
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
