use crate::model::{self, Obj};
use anyhow::Result;
use std::path::Path;

pub fn export_tab_csv(tab: &Obj, path: &Path) -> Result<()> {
    let cols = model::columns(tab);
    let rows = model::rows(tab);
    let mut out = String::from("\u{FEFF}");
    let mut header: Vec<String> = cols.iter().map(|c| esc(&model::s(c.get("name")))).collect();
    if header.is_empty() { header.push("Значение".into()); }
    out.push_str(&header.join(";"));
    out.push('\n');
    for r in &rows {
        let row = match r.as_object() { Some(x) => x, None => continue };
        let mut line: Vec<String> = Vec::new();
        if cols.is_empty() {
            line.push(esc(&model::s(row.get("name"))));
        } else {
            for c in &cols {
                let id = model::s(c.get("id"));
                line.push(esc(&model::s(row.get(&id))));
            }
        }
        out.push_str(&line.join(";"));
        out.push('\n');
    }
    std::fs::write(path, out)?;
    Ok(())
}

fn esc(v: &str) -> String {
    let needs = v.contains(';') || v.contains('"') || v.contains('\n') || v.contains('\r');
    if !needs { return v.to_string(); }
    format!("\"{}\"", v.replace('"', "\"\""))
}
