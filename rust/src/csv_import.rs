use crate::model::{self, Obj};
use anyhow::Result;
use encoding_rs::WINDOWS_1251;
use serde_json::Value;

#[derive(Debug, Clone)]
pub struct CsvImportReport {
    pub rows: Vec<Value>,
    pub delimiter: char,
    pub encoding: &'static str,
    pub header_matched: usize,
    pub skipped: usize,
}

fn decode(bytes: &[u8]) -> (String, &'static str) {
    let (text, enc) = if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        (String::from_utf8_lossy(&bytes[3..]).to_string(), "UTF-8")
    } else {
        match std::str::from_utf8(bytes) {
            Ok(s) => (s.to_string(), "UTF-8"),
            Err(_) => {
                let (cow, _, _) = WINDOWS_1251.decode(bytes);
                (cow.into_owned(), "Windows-1251")
            }
        }
    };
    (text, enc)
}

pub fn detect_delimiter(text: &str) -> char {
    let first_line: String = text.lines().next().unwrap_or("").to_string();
    let mut counts: [(char, usize); 3] = [(';', 0), (',', 0), ('\t', 0)];
    let mut in_quotes = false;
    for ch in first_line.chars() {
        if ch == '"' { in_quotes = !in_quotes; continue; }
        if in_quotes { continue; }
        for c in counts.iter_mut() { if c.0 == ch { c.1 += 1; } }
    }
    counts.iter().max_by_key(|c| c.1).map(|c| c.0).unwrap_or(';')
}

pub fn parse_csv(text: &str, delim: char) -> Vec<Vec<String>> {
    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut row: Vec<String> = Vec::new();
    let mut field = String::new();
    let mut in_quotes = false;
    let mut chars = text.chars().peekable();
    let mut any = false;
    while let Some(ch) = chars.next() {
        any = true;
        if in_quotes {
            if ch == '"' {
                if chars.peek() == Some(&'"') { field.push('"'); chars.next(); } else { in_quotes = false; }
            } else { field.push(ch); }
            continue;
        }
        if ch == '"' && field.is_empty() { in_quotes = true; }
        else if ch == delim { row.push(std::mem::take(&mut field)); }
        else if ch == '\r' { if chars.peek() == Some(&'\n') { chars.next(); } row.push(std::mem::take(&mut field)); rows.push(std::mem::take(&mut row)); }
        else if ch == '\n' { row.push(std::mem::take(&mut field)); rows.push(std::mem::take(&mut row)); }
        else { field.push(ch); }
    }
    if any && (!field.is_empty() || !row.is_empty()) { row.push(field); rows.push(row); }
    rows.into_iter().filter(|r| r.iter().any(|c| !c.trim().is_empty())).collect()
}

/// Импорт CSV в строки таблицы по колонкам модуля.
pub fn import_rows_from_csv(bytes: &[u8], cols: &[Value]) -> Result<CsvImportReport> {
    let (text, encoding) = decode(bytes);
    let delimiter = detect_delimiter(&text);
    let records = parse_csv(&text, delimiter);
    if records.is_empty() {
        return Ok(CsvImportReport { rows: vec![], delimiter, encoding, header_matched: 0, skipped: 0 });
    }
    let norm = |s: &str| s.trim().to_lowercase().replace('ё', "е");
    let headers: Vec<String> = records[0].iter().map(|s| norm(s)).collect();
    let mut matched: Vec<Option<usize>> = Vec::new(); // для каждой колонки — индекс поля CSV
    for c in cols {
        let cname = norm(&model::s(c.get("name")));
        let cid = norm(&model::s(c.get("id")));
        let pos = headers.iter().position(|h| h == &cname || h == &cid || (!cname.is_empty() && h == &cname.replace(' ', "_")));
        matched.push(pos);
    }
    let header_matched = matched.iter().filter(|m| m.is_some()).count();
    let use_header = header_matched > 0;
    let data_start = if use_header { 1 } else { 0 };
    let mut rows: Vec<Value> = Vec::new();
    let mut skipped = 0usize;
    for rec in records.iter().skip(data_start) {
        if rec.iter().all(|c| c.trim().is_empty()) { skipped += 1; continue; }
        let mut obj = serde_json::Map::new();
        obj.insert("id".into(), Value::String(model::new_id("row")));
        for (ci, c) in cols.iter().enumerate() {
            let col_id = model::s(c.get("id"));
            if col_id.is_empty() { continue; }
            let val = if use_header {
                // при наличии заголовков берём только сопоставленную колонку;
                // несопоставленные колонки остаются пустыми (не подставляем чужое поле по позиции)
                matched.get(ci).cloned().flatten().and_then(|idx| rec.get(idx)).map(|s| s.trim().to_string()).unwrap_or_default()
            } else {
                rec.get(ci).map(|s| s.trim().to_string()).unwrap_or_default()
            };
            obj.insert(col_id, Value::String(val));
        }
        rows.push(Value::Object(obj));
    }
    Ok(CsvImportReport { rows, delimiter, encoding, header_matched, skipped })
}

pub fn merge_rows_into_tab(tab: &mut Obj, new_rows: &[Value]) {
    let rows = tab.entry("rows".to_string()).or_insert_with(|| Value::Array(vec![]));
    if let Some(arr) = rows.as_array_mut() {
        for r in new_rows { arr.push(r.clone()); }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_quotes_and_multiline() {
        let rows = parse_csv("a;\"b;1\";c\n\"multi\nline\";x;\"q\"\"q\"\n", ';');
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0], vec!["a", "b;1", "c"]);
        assert_eq!(rows[1][0], "multi\nline");
        assert_eq!(rows[1][2], "q\"q");
    }

    #[test]
    fn detects_delimiter() {
        assert_eq!(detect_delimiter("a;b;c\n1;2;3"), ';');
        assert_eq!(detect_delimiter("a,b,c\n1,2,3"), ',');
        assert_eq!(detect_delimiter("a\tb\n1\t2"), '\t');
    }

    #[test]
    fn imports_cp1251_with_headers() {
        let mut bytes: Vec<u8> = Vec::new();
        let (encoded, _, _) = WINDOWS_1251.encode("ФИО;Должность\r\nИванов И.И.;Инженер\r\n");
        bytes.extend_from_slice(&encoded);
        let cols = vec![json!({"id":"emp_fio","name":"ФИО"}), json!({"id":"emp_position","name":"Должность"})];
        let rep = import_rows_from_csv(&bytes, &cols).unwrap();
        assert_eq!(rep.encoding, "Windows-1251");
        assert_eq!(rep.delimiter, ';');
        assert_eq!(rep.header_matched, 2);
        assert_eq!(rep.rows.len(), 1);
        let o = rep.rows[0].as_object().unwrap();
        assert_eq!(model::s(o.get("emp_fio")), "Иванов И.И.");
        assert_eq!(model::s(o.get("emp_position")), "Инженер");
    }

    #[test]
    fn imports_positional_without_headers() {
        let bytes = b"\xEF\xBB\xBFIvanov,Engineer\nPetrov,Master\n";
        let cols = vec![json!({"id":"emp_fio","name":"ФИО"}), json!({"id":"emp_position","name":"Должность"})];
        let rep = import_rows_from_csv(bytes, &cols).unwrap();
        assert_eq!(rep.delimiter, ',');
        assert_eq!(rep.rows.len(), 2);
        assert_eq!(model::s(rep.rows[1].as_object().unwrap().get("emp_fio")), "Petrov");
    }
    #[test]
    fn reordered_headers_do_not_fill_unmatched_columns() {
        let csv = "Должность;ФИО;Телефон\nИнженер;Иванов И.И.;+79990000000\n";
        let cols = vec![
            json!({"id":"emp_fio","name":"ФИО"}),
            json!({"id":"emp_dept","name":"Подразделение"}),
            json!({"id":"emp_position","name":"Должность"}),
        ];
        let rep = import_rows_from_csv(csv.as_bytes(), &cols).unwrap();
        let o = rep.rows[0].as_object().unwrap();
        assert_eq!(model::s(o.get("emp_fio")), "Иванов И.И.");
        assert_eq!(model::s(o.get("emp_position")), "Инженер");
        assert_eq!(model::s(o.get("emp_dept")), "", "unmatched column must stay empty");
    }

}
