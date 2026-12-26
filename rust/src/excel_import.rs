use crate::dates;
use crate::model::{self, Obj};
use crate::store;
use anyhow::{anyhow, Result};
use calamine::{open_workbook_auto, Data, Reader};
use chrono::NaiveDate;
use serde_json::{Map, Value};
use std::collections::HashMap;
use std::path::Path;

#[derive(Debug, Clone, Default)]
pub struct ImportReport {
    pub employees_added: usize,
    pub employees_updated: usize,
    pub employees_removed: usize,
    pub positions_added: usize,
    pub positions_updated: usize,
    pub positions_removed: usize,
    pub pending_generation: usize,
    pub warnings: Vec<String>,
}

impl ImportReport {
    pub fn summary(&self) -> String {
        format!(
            "Сотрудники: добавлено {}, обновлено {}, удалено {}; должности: добавлено {}, обновлено {}, удалено {}; отмечено к генерации: {}",
            self.employees_added, self.employees_updated, self.employees_removed,
            self.positions_added, self.positions_updated, self.positions_removed, self.pending_generation
        )
    }
}

fn clean(s: &str) -> String {
    s.replace(['\u{00a0}', '\n', '\r', '\t'], " ").split_whitespace().collect::<Vec<_>>().join(" ")
}

fn norm_header(s: &str) -> String {
    clean(s).to_lowercase().replace('ё', "е")
}

fn norm_key(s: &str) -> String { norm_header(s) }

fn cell_text(d: &Data) -> String {
    match d {
        Data::Empty => String::new(),
        Data::String(s) => clean(s),
        Data::Float(f) => {
            if (*f - f.round()).abs() < 1e-9 { format!("{}", *f as i64) } else {
                let t = format!("{:.6}", f);
                t.trim_end_matches('0').trim_end_matches('.').to_string()
            }
        }
        Data::Int(i) => i.to_string(),
        Data::Bool(b) => if *b { "да".into() } else { "нет".into() },
        Data::DateTime(dt) => match dt.as_datetime() {
            Some(ndt) => {
                if ndt.time() == chrono::NaiveTime::from_hms_opt(0, 0, 0).unwrap() { dates::iso_date(ndt.date()) }
                else { ndt.format("%Y-%m-%d %H:%M").to_string() }
            }
            None => String::new(),
        },
        Data::DateTimeIso(s) => s.trim().to_string(),
        Data::DurationIso(s) => s.trim().to_string(),
        Data::Error(_) => String::new(),
    }
}

fn read_sheet(path: &Path, wanted: &[&str]) -> Result<(String, Vec<Vec<String>>), String> {
    let mut workbook = open_workbook_auto(path).map_err(|e| format!("Не удалось открыть книгу Excel: {}", e))?;
    let names = workbook.sheet_names();
    let sheet_name = wanted.iter().find_map(|want| {
        names.iter().find(|n| norm_header(n) == norm_header(want)).cloned()
    }).ok_or_else(|| format!("В книге нет листа «{}» (найдены: {})", wanted.join("» / «"), names.join(", ")))?;
    let range = workbook.worksheet_range(&sheet_name).map_err(|e| format!("Не удалось прочитать лист «{}»: {}", sheet_name, e))?;
    let rows = range.rows().map(|r| r.iter().map(cell_text).collect::<Vec<String>>()).collect::<Vec<_>>();
    Ok((sheet_name, rows))
}

fn find_col(headers: &[String], aliases: &[&str]) -> Option<usize> {
    for a in aliases {
        let want = norm_header(a);
        if let Some(i) = headers.iter().position(|h| norm_header(h) == want) { return Some(i); }
    }
    // мягкое совпадение: заголовок начинается с алиаса или содержит его (для «электробезопасность, группа» и т.п.)
    for a in aliases {
        let want = norm_header(a);
        if want.len() < 4 { continue; }
        if let Some(i) = headers.iter().position(|h| norm_header(h).contains(&want)) { return Some(i); }
    }
    None
}

fn get(cells: &[String], idx: Option<usize>) -> String {
    idx.and_then(|i| cells.get(i)).map(|s| clean(s)).unwrap_or_default()
}

fn norm_date_or_raw(raw: &str) -> String {
    let t = clean(raw);
    if t.is_empty() { return String::new(); }
    dates::parse_date(&t).map(dates::iso_date).unwrap_or(t)
}

fn norm_pso(raw: &str) -> String {
    // ПСО может быть «нет», «да» или датой освидетельствования.
    let t = clean(raw);
    if t.is_empty() { return String::new(); }
    if let Some(d) = dates::parse_date(&t) { return dates::iso_date(d); }
    t
}

fn read_employees_sheet(path: &Path, today: NaiveDate, warnings: &mut Vec<String>) -> Result<Vec<Obj>, String> {
    let (_, rows) = read_sheet(path, &["СПИСОК", "Список"])?;
    if rows.is_empty() { return Ok(vec![]); }
    let headers: Vec<String> = rows[0].clone();
    let c_seq = find_col(&headers, &["№", "n", "номер по порядку"]);
    let c_fio = find_col(&headers, &["сотрудник", "фио", "ф.и.о."]);
    let c_dept = find_col(&headers, &["подразделение", "структурное подразделение"]);
    let c_post = find_col(&headers, &["должность", "должность (профессия)"]);
    let c_hire = find_col(&headers, &["дата приема", "дата приёма"]);
    let c_birth = find_col(&headers, &["дата рождения", "др"]);
    let c_manager = find_col(&headers, &["руководитель"]);
    let c_gen = find_col(&headers, &["генерация"]);
    let c_instr = find_col(&headers, &["дата инструктажа"]);
    let c_check = find_col(&headers, &["проверка знаний"]);
    let c_snils = find_col(&headers, &["снилс"]);
    let c_phone = find_col(&headers, &["телефон", "тел"]);
    let c_motype = find_col(&headers, &["вид мо"]);
    let c_pso = find_col(&headers, &["псо"]);
    let c_gender = find_col(&headers, &["пол"]);
    let c_moref = find_col(&headers, &["дата выдачи направления на мо"]);
    let c_modate = find_col(&headers, &["дата проведения мо"]);
    let c_stazh = find_col(&headers, &["стаж работы", "стаж"]);
    let c_elec = find_col(&headers, &["группа по эб", "группа по электробезопасности"]);
    // fallback: позиции как в книге Exel.xlsm (0..18)
    let pos = |opt: Option<usize>, fallback: usize| Some(opt.unwrap_or(fallback));
    let c_seq = pos(c_seq, 0); let c_fio = pos(c_fio, 1); let c_dept = pos(c_dept, 2); let c_post = pos(c_post, 3);
    let c_hire = pos(c_hire, 4); let c_birth = pos(c_birth, 5); let c_manager = pos(c_manager, 6); let c_gen = pos(c_gen, 7);
    let c_instr = pos(c_instr, 8); let c_check = pos(c_check, 9); let c_snils = pos(c_snils, 10); let c_phone = pos(c_phone, 11);
    let c_motype = pos(c_motype, 12); let c_pso = pos(c_pso, 13); let c_gender = pos(c_gender, 14); let c_moref = pos(c_moref, 15);
    let c_modate = pos(c_modate, 16); let c_stazh = pos(c_stazh, 17); let c_elec = pos(c_elec, 18);

    let has_any_header = find_col(&headers, &["сотрудник", "фио"]).is_some() || find_col(&headers, &["должность"]).is_some();
    let mut out = Vec::new();
    for (ri, cells) in rows.iter().enumerate().skip(1) {
        if cells.iter().all(|c| c.trim().is_empty()) { continue; }
        let fio = get(cells, c_fio);
        let post = get(cells, c_post);
        if fio.trim().is_empty() { continue; }
        if fio.to_lowercase().starts_with("итого") { continue; }
        if post.trim().is_empty() {
            warnings.push(format!("Строка {}: пропущена — не заполнена должность ({}).", ri + 1, fio));
            continue;
        }
        let mut m = Map::new();
        m.insert("id".into(), Value::String(model::new_id("row")));
        let seq = get(cells, c_seq);
        let hire_raw = get(cells, c_hire);
        let birth_raw = get(cells, c_birth);
        let hire_iso = norm_date_or_raw(&hire_raw);
        let birth_iso = norm_date_or_raw(&birth_raw);
        let stazh = dates::parse_date(&hire_iso).map(|d| crate::tags::full_years(d, today).to_string()).unwrap_or_else(|| get(cells, c_stazh));
        let mo_type = get(cells, c_motype);
        let mut pso = norm_pso(&get(cells, c_pso));
        if pso.is_empty() {
            // если в СПИСОК ПСО пусто — ориентируемся на признак психиатрии из ДАННЫЕ (заполнит вызывающая сторона при необходимости)
        }
        let pairs: [(&str, String); 19] = [
            ("emp_seq", seq),
            ("emp_fio", fio.clone()),
            ("emp_dept", get(cells, c_dept)),
            ("emp_position", post.clone()),
            ("emp_hire_date", hire_iso),
            ("emp_birth_date", birth_iso),
            ("emp_manager", get(cells, c_manager)),
            ("emp_generate_flag", get(cells, c_gen)),
            ("emp_instruction_date", norm_date_or_raw(&get(cells, c_instr))),
            ("emp_knowledge_check", get(cells, c_check)),
            ("emp_snils", get(cells, c_snils)),
            ("emp_phone", get(cells, c_phone)),
            ("emp_mo_type", mo_type),
            ("emp_pso", { pso = clean(&pso); pso }),
            ("emp_gender", get(cells, c_gender)),
            ("emp_mo_referral_date", norm_date_or_raw(&get(cells, c_moref))),
            ("emp_mo_date", norm_date_or_raw(&get(cells, c_modate))),
            ("emp_stazh", stazh),
            ("emp_elec_group", get(cells, c_elec)),
        ];
        for (k, v) in pairs { m.insert(k.into(), Value::String(v)); }
        m.insert("emp_status".into(), Value::String("Работает".into()));
        if !has_any_header { warnings.push("Заголовки листа СПИСОК не распознаны — использованы позиции колонок книги Exel.xlsm.".into()); }
        out.push(m);
    }
    Ok(out)
}

fn read_positions_sheet(path: &Path, warnings: &mut Vec<String>) -> Result<Vec<Obj>, String> {
    let (_, rows) = read_sheet(path, &["ДАННЫЕ", "Данные"])?;
    if rows.is_empty() { return Ok(vec![]); }
    let headers = rows[0].clone();
    let c_status = find_col(&headers, &["статус"]);
    let c_post = find_col(&headers, &["должность"]);
    let c_elec = find_col(&headers, &["электробезопасность"]);
    let c_instr = find_col(&headers, &["инструктаж на рабочем месте"]);
    let c_stag = find_col(&headers, &["стажировка"]);
    let c_harm = find_col(&headers, &["вредность"]);
    let c_period = find_col(&headers, &["периодичность мо"]);
    let c_psych = find_col(&headers, &["психиатрия"]);
    let c_sout = find_col(&headers, &["карта соут"]);
    let c_risk = find_col(&headers, &["карта рисков"]);
    let pos = |opt: Option<usize>, fallback: usize| Some(opt.unwrap_or(fallback));
    let c_status = pos(c_status, 0); let c_post = pos(c_post, 1); let c_elec = pos(c_elec, 2);
    let c_instr = pos(c_instr, 3); let c_stag = pos(c_stag, 4); let c_harm = pos(c_harm, 5);
    let c_period = pos(c_period, 6); let c_psych = pos(c_psych, 7); let c_sout = pos(c_sout, 8); let c_risk = pos(c_risk, 9);
    let mut out = Vec::new();
    for (ri, cells) in rows.iter().enumerate().skip(1) {
        if cells.iter().all(|c| c.trim().is_empty()) { continue; }
        let title = get(cells, c_post);
        if title.trim().is_empty() { continue; }
        let mut m = Map::new();
        m.insert("id".into(), Value::String(model::new_id("row")));
        let pairs: [(&str, String); 9] = [
            ("pos_title", title),
            ("pos_category", get(cells, c_status)),
            ("pos_elec_group", get(cells, c_elec)),
            ("pos_induction_program", get(cells, c_instr)),
            ("pos_internship_program", get(cells, c_stag)),
            ("pos_factors", get(cells, c_harm)),
            ("pos_mo_period", get(cells, c_period)),
            ("pos_psych", get(cells, c_psych)),
            ("pos_sout_card", get(cells, c_sout)),
        ];
        for (k, v) in pairs { m.insert(k.into(), Value::String(v)); }
        m.insert("pos_risk_card".into(), Value::String(get(cells, c_risk)));
        out.push(m);
        let _ = ri;
    }
    if out.is_empty() { warnings.push("Лист ДАННЫЕ не содержит строк с заполненной должностью.".into()); }
    Ok(out)
}

/// Только читает книгу Excel (исходный .xlsm не изменяется).
pub fn read_workbook(path: &Path, today: NaiveDate) -> Result<(Vec<Obj>, Vec<Obj>), String> {
    let mut warnings = Vec::new();
    let employees = read_employees_sheet(path, today, &mut warnings)?;
    let positions = read_positions_sheet(path, &mut warnings)?;
    Ok((employees, positions))
}

fn employee_key(row: &Obj) -> String {
    format!("{}|{}|{}|{}",
        norm_key(&model::s(row.get("emp_fio"))),
        model::s(row.get("emp_birth_date")),
        model::s(row.get("emp_hire_date")),
        norm_key(&model::s(row.get("emp_position"))),
    )
}

fn merge_rows(existing: &mut Vec<Value>, imported: Vec<Obj>, key_fn: impl Fn(&Obj) -> String, replace: bool) -> (usize, usize, usize) {
    let mut removed = 0usize;
    if replace {
        removed = existing.len();
        existing.clear();
    }
    let mut index: HashMap<String, usize> = HashMap::new();
    for (i, r) in existing.iter().enumerate() {
        if let Some(o) = r.as_object() { index.insert(key_fn(o), i); }
    }
    let mut added = 0usize;
    let mut updated = 0usize;
    for row in imported {
        let key = key_fn(&row);
        if let Some(&pos) = index.get(&key) {
            let old = existing[pos].as_object().cloned().unwrap_or_default();
            let id = model::s(old.get("id"));
            let mut merged = old;
            for (k, v) in &row {
                if k == "id" { continue; }
                // пустые значения из книги не затирают уже заполненные вручную поля
                if model::s(Some(v)).trim().is_empty() { continue; }
                merged.insert(k.clone(), v.clone());
            }
            if !id.is_empty() { merged.insert("id".into(), Value::String(id)); }
            existing[pos] = Value::Object(merged);
            updated += 1;
        } else {
            index.insert(key, existing.len());
            existing.push(Value::Object(row));
            added += 1;
        }
    }
    (added, updated, removed)
}

/// Импорт книги Exel.xlsm: лист СПИСОК → вкладка «Сотрудники», лист ДАННЫЕ → «Штатное расписание».
/// При replace=true списки сотрудников и должностей заменяются; иначе обновляются по ключу.
pub fn import_workbook(ent: &mut Obj, path: &Path, today: NaiveDate, replace: bool) -> Result<ImportReport> {
    let mut warnings = Vec::new();
    let employees = read_employees_sheet(path, today, &mut warnings).map_err(|e| anyhow!(e))?;
    let positions = read_positions_sheet(path, &mut warnings).map_err(|e| anyhow!(e))?;
    if employees.is_empty() { return Err(anyhow!("Лист СПИСОК не содержит сотрудников с заполненными ФИО и должностью")); }

    let emp_tab_id = { let t = store::find_tab_by_module(ent, "employees").ok_or_else(|| anyhow!("Не найдена вкладка «Сотрудники»"))?; model::s(t.get("id")) };
    let pos_tab_id = { let t = store::find_tab_by_module(ent, "staffing").ok_or_else(|| anyhow!("Не найдена вкладка «Штатное расписание»"))?; model::s(t.get("id")) };

    // Проставляем ПСО по справочнику должностей, если в СПИСОК колонка ПСО пуста:
    // «Психиатрия» из ДАННЫЕ не «нет» → ПСО требуется («да» условно).
    let mut employees = employees;
    let mut psych_by_pos: HashMap<String, String> = HashMap::new();
    for p in &positions { psych_by_pos.insert(norm_key(&model::s(p.get("pos_title"))), model::s(p.get("pos_psych"))); }
    for e in employees.iter_mut() {
        if model::s(e.get("emp_pso")).trim().is_empty() {
            if let Some(psych) = psych_by_pos.get(&norm_key(&model::s(e.get("emp_position")))) {
                if crate::tags::has_program_value(psych) { e.insert("emp_pso".into(), Value::String("да".into())); }
            }
        }
    }
    let pending_generation = employees.iter().filter(|e| model::s(e.get("emp_generate_flag")).trim().eq_ignore_ascii_case("да")).count();

    let emp_key = |r: &Obj| employee_key(r);
    let pos_key = |r: &Obj| norm_key(&model::s(r.get("pos_title")));
    let (emp_added, emp_updated, emp_removed) = {
        let tab = store::find_tab_mut(ent, &emp_tab_id).ok_or_else(|| anyhow!("Вкладка сотрудников не найдена"))?;
        if !tab.get("rows").map(|v| v.is_array()).unwrap_or(false) { tab.insert("rows".into(), Value::Array(vec![])); }
        let rows = tab.get_mut("rows").unwrap().as_array_mut().unwrap();
        merge_rows(rows, employees, emp_key, replace)
    };
    let (pos_added, pos_updated, pos_removed) = {
        let tab = store::find_tab_mut(ent, &pos_tab_id).ok_or_else(|| anyhow!("Вкладка штатного расписания не найдена"))?;
        if !tab.get("rows").map(|v| v.is_array()).unwrap_or(false) { tab.insert("rows".into(), Value::Array(vec![])); }
        let rows = tab.get_mut("rows").unwrap().as_array_mut().unwrap();
        merge_rows(rows, positions, pos_key, replace)
    };
    if pending_generation > 0 {
        warnings.push(format!("В колонке ГЕНЕРАЦИЯ отмечено «да»: {} строк(и) готовы к пакетной генерации документов.", pending_generation));
    }
    let report = ImportReport {
        employees_added: emp_added, employees_updated: emp_updated, employees_removed: emp_removed,
        positions_added: pos_added, positions_updated: pos_updated, positions_removed: pos_removed,
        pending_generation, warnings: warnings.clone(),
    };
    crate::audit::append_audit(ent, "import", &emp_tab_id, "Сотрудники", "", "", &format!("Импорт книги Excel «{}»: {}", path.file_name().and_then(|s| s.to_str()).unwrap_or("Exel.xlsm"), report.summary()), vec![]);
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::catalog::Catalog;
    use crate::store::Store;
    use rust_xlsxwriter::Workbook;

    fn make_workbook(path: &Path) {
        let mut wb = Workbook::new();
        let ws = wb.add_worksheet();
        ws.set_name("СПИСОК").unwrap();
        let headers = ["№","сотрудник","подразделение","должность","дата приема","дата рождения","руководитель","ГЕНЕРАЦИЯ","дата инструктажа","Проверка знаний","СНИЛС","Телефон","Вид МО","ПСО","Пол","Дата выдачи направления на МО","Дата проведения МО","Стаж работы","Группа по ЭБ"];
        for (i,h) in headers.iter().enumerate() { ws.write_string(0, i as u16, *h).unwrap(); }
        let vals = ["59","Иванов Иван Иванович","Производственный отдел","Техник по эксплуатации и ремонту оборудования"];
        for (i,v) in vals.iter().enumerate() { ws.write_string(1, i as u16, *v).unwrap(); }
        ws.write_string(1, 6, "Руководитель отдела Петров П.П.").unwrap();
        ws.write_string(1, 7, "да").unwrap();
        ws.write_string(1, 9, "да").unwrap();
        ws.write_string(1, 10, "123-456-789 00").unwrap();
        ws.write_string(1, 11, "+7 900 000-00-00").unwrap();
        ws.write_string(1, 12, "периодический").unwrap();
        ws.write_string(1, 13, "нет").unwrap();
        ws.write_string(1, 14, "муж").unwrap();
        ws.write_string(1, 15, "01.03.2026").unwrap();
        ws.write_string(1, 16, "10.03.2026").unwrap();
        ws.write_string(1, 18, "2").unwrap();
        // строка без должности должна быть пропущена
        ws.write_string(2, 1, "Без должности").unwrap();

        let ws2 = wb.add_worksheet();
        ws2.set_name("ДАННЫЕ").unwrap();
        let dh = ["статус","должность","электробезопасность, группа","инструктаж на рабочем месте","стажировка","Вредность","Периодичность МО","Психиатрия","Карта соут","Карта рисков"];
        for (i,h) in dh.iter().enumerate() { ws2.write_string(0, i as u16, *h).unwrap(); }
        let row = ["Рабочий","Техник по эксплуатации и ремонту оборудования","3","Программа инструктажа техников","Программа стажировки техников","9","1 раз в 2 года","11","152026 ","15-R"];
        for (i,v) in row.iter().enumerate() { ws2.write_string(1, i as u16, *v).unwrap(); }
        wb.save(path).unwrap();
    }

    #[test]
    fn imports_workbook_merges_and_writes_audit() {
        let dir = std::env::temp_dir().join(format!("ot_baza_import_{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let xlsx = dir.join("Exel_test.xlsx");
        make_workbook(&xlsx);
        let catalog = Catalog::load_embedded();
        let mut store = Store::open_at(catalog, dir.join("data")).unwrap();
        let today = dates::parse_date("2026-11-10").unwrap();
        let mut report = ImportReport::default();
        store.update_active_entity(|ent| {
            let r = import_workbook(ent, &xlsx, today, true).unwrap();
            report = r;
            let tab = crate::obligations_engine::find_tab_by_module(ent, "employees").unwrap();
            let rows = model::arr(tab.get("rows"));
            assert!(rows.iter().any(|r| model::s(r.get("emp_fio")) == "Иванов Иван Иванович"));
            assert!(!rows.iter().any(|r| model::s(r.get("emp_fio")) == "Без должности"));
            let emp = rows.iter().map(|r| model::obj(Some(r))).find(|r| model::s(r.get("emp_seq")) == "59").unwrap();
            assert_eq!(model::s(emp.get("emp_pso")), "нет");
            assert_eq!(model::s(emp.get("emp_hire_date")), "");
            assert_eq!(model::s(emp.get("emp_mo_date")), "2026-03-10");
            let staff = crate::obligations_engine::find_tab_by_module(ent, "staffing").unwrap();
            let pos = model::arr(staff.get("rows")).iter().map(|r| model::obj(Some(r))).find(|r| model::s(r.get("pos_title")).contains("Техник")).unwrap();
            assert_eq!(model::s(pos.get("pos_factors")), "9");
            assert_eq!(model::s(pos.get("pos_category")), "Рабочий");
            assert_eq!(model::s(pos.get("pos_sout_card")), "152026");
            assert_eq!(model::s(pos.get("pos_risk_card")), "15-R");
        }).unwrap();
        assert_eq!(report.employees_added, 1);
        assert_eq!(report.positions_added, 1);
        assert_eq!(report.pending_generation, 1);
        // повторный импорт без замены обновляет, а не дублирует
        let mut report2 = ImportReport::default();
        store.update_active_entity(|ent| { report2 = import_workbook(ent, &xlsx, today, false).unwrap(); }).unwrap();
        assert_eq!(report2.employees_added, 0);
        assert_eq!(report2.employees_updated, 1);
        assert_eq!(report2.positions_added, 0);
        assert_eq!(report2.positions_updated, 1);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn missing_sheet_gives_clear_error() {
        let dir = std::env::temp_dir().join(format!("ot_baza_import_err_{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let xlsx = dir.join("empty.xlsx");
        let mut wb = Workbook::new(); let ws = wb.add_worksheet(); ws.set_name("Лист1").unwrap(); ws.write_string(0,0,"x").unwrap(); wb.save(&xlsx).unwrap();
        let err = read_workbook(&xlsx, dates::today()).unwrap_err();
        assert!(err.contains("СПИСОК"), "{}", err);
        let _ = std::fs::remove_dir_all(&dir);
    }
}