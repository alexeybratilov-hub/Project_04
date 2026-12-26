use crate::dates;
use crate::model::{self, Obj};
use chrono::{Local, NaiveDate};
use serde_json::Value;
use std::collections::BTreeMap;

/// Нормализация имени тега: снимает фигурные скобки, обрезает пробелы,
/// приводит к нижнему регистру, ё→е, пробелы→подчёркивание.
pub fn normalize_key(raw: &str) -> String {
    let mut s = raw.trim();
    while s.starts_with('{') { s = &s[1..]; }
    while s.ends_with('}') { s = &s[..s.len() - 1]; }
    s.trim().to_lowercase().replace('ё', "е").split_whitespace().collect::<Vec<_>>().join("_")
}

#[derive(Debug, Clone, Default)]
pub struct TagContext {
    values: BTreeMap<String, String>,
}

impl TagContext {
    pub fn insert(&mut self, key: &str, value: impl Into<String>) {
        let val = value.into();
        self.values.insert(normalize_key(key), val.clone());
        // дополнительно кладём исходный ключ (для обратной совместимости)
        let orig = key.trim().trim_start_matches('{').trim_end_matches('}').trim().to_string();
        if !orig.is_empty() { self.values.entry(orig).or_insert(val); }
    }

    pub fn resolve(&self, raw_name: &str) -> Option<String> {
        let k = normalize_key(raw_name);
        self.values.get(&k).cloned()
    }

    pub fn get(&self, key: &str) -> Option<&String> { self.values.get(&normalize_key(key)) }

    /// Строит полный контекст: профиль организации, системные теги, колонки строки,
    /// алиасы сотрудника, вычисляемые поля по листу ДАННЫЕ (штатное расписание)
    /// и пользовательские теги из entity.tags.
    pub fn build(ent: &Obj, tab: Option<&Obj>, row: &Obj, event_date: Option<NaiveDate>) -> Self {
        Self::build_on(ent, tab, row, event_date, dates::today())
    }

    /// То же, но с явной датой «сегодня» (для пакетной генерации и детерминированных тестов).
    pub fn build_on(ent: &Obj, tab: Option<&Obj>, row: &Obj, event_date: Option<NaiveDate>, today: NaiveDate) -> Self {
        let mut ctx = TagContext::default();
        let profile = model::obj(ent.get("profile"));
        let event = event_date.unwrap_or(today);

        let org_full = model::s(profile.get("fullName"));
        let org_short = model::s(profile.get("shortName"));
        let pairs: &[(&str, &str)] = &[
            ("Организация", "fullName"), ("Организация_полное", "fullName"), ("Полное_наименование", "fullName"),
            ("Краткое", "shortName"), ("Краткое_наименование", "shortName"),
            ("ИНН", "inn"), ("КПП", "kpp"), ("ОГРН", "ogrn"), ("ОКПО", "okpo"), ("ОКВЭД", "okved"),
            ("Адрес", "legalAddress"), ("Юридический_адрес", "legalAddress"),
            ("Директор", "directorFio"), ("Генеральный_директор", "directorFio"), ("Руководитель", "directorFio"),
            ("Телефон", "phone"), ("Телефон_организации", "phone"),
            ("Email", "email"), ("Email_организации", "email"),
            ("Банк", "bankDetails"), ("Банк_в", "bankIn"),
        ];
        for (tag, field) in pairs { ctx.insert(tag, model::s(profile.get(*field))); }
        for (k, v) in &profile { ctx.insert(k, model::s(Some(v))); }
        ctx.insert("Организация", if org_full.trim().is_empty() { org_short.clone() } else { org_full.clone() });

        // Дополнительные реквизиты шаблонов (обезличенные формы содержат теги вместо названий конкретной организации).
        ctx.insert("Город", model::s(profile.get("city")));
        ctx.insert("Должность_руководителя", nonempty_or(model::s(profile.get("directorPosition")), "Исполнительный директор"));
        let director_fio = model::s(profile.get("directorFio"));
        let director_short = nonempty_or(model::s(profile.get("directorShortFio")), short_fio(&director_fio));
        ctx.insert("ФИО_руководителя_кратко", &director_short);
        ctx.insert("Руководитель_кратко", &director_short);
        ctx.insert("Директор_кратко", &director_short);
        ctx.insert("Должность_специалиста_ОТ", nonempty_or(model::s(profile.get("otSpecialistPosition")), "Специалист по охране труда"));
        let ot_fio = model::s(profile.get("otSpecialistFio"));
        let ot_short = nonempty_or(model::s(profile.get("otSpecialistShortFio")), short_fio(&ot_fio));
        ctx.insert("ФИО_специалиста_ОТ", &ot_fio);
        ctx.insert("ФИО_специалиста_ОТ_кратко", &ot_short);
        ctx.insert("Специалист_ОТ", &ot_fio);
        ctx.insert("Медорганизация", model::s(profile.get("medicalOrg")));
        ctx.insert("Адрес_медорганизации", model::s(profile.get("medicalOrgAddress")));
        ctx.insert("Условия_оплаты_медосмотра", model::s(profile.get("medicalPaymentTerms")));

        // Системные даты и номер.
        ctx.insert("Сегодня", dates::fmt_date(today));
        ctx.insert("Дата", dates::fmt_date(today));
        ctx.insert("Год", today.format("%Y").to_string());
        ctx.insert("Дата_события", dates::fmt_date(event));
        ctx.insert("Дата_проведения", dates::fmt_date(event));
        let number = Local::now().format("%d%m%y-%H%M").to_string();
        ctx.insert("Номер", number.clone());
        ctx.insert("Номер_записи", number);

        // Колонки строки.
        let cols = tab.map(model::columns).unwrap_or_default();
        for c in &cols {
            let id = model::s(c.get("id"));
            let name = model::s(c.get("name"));
            let raw = model::s(row.get(&id));
            let val = if model::s(c.get("type")) == "date" && !raw.trim().is_empty() {
                dates::parse_date(&raw).map(dates::fmt_date).unwrap_or(raw.clone())
            } else { raw.clone() };
            if !name.is_empty() { ctx.insert(&name, val.clone()); }
            if !id.is_empty() { ctx.insert(&id, val.clone()); }
            match id.as_str() {
                "emp_fio" => { ctx.insert("ФИО", &val); ctx.insert("ФИО_работника", &val); ctx.insert("Работник", &val); ctx.insert("ФИО_сотрудника", &val); }
                "emp_position" => { ctx.insert("Должность", &val); ctx.insert("Профессия", &val); }
                "emp_dept" => { ctx.insert("Подразделение", &val); }
                "emp_tab_num" => { ctx.insert("Табельный", &val); ctx.insert("Табельный_номер", &val); }
                "emp_snils" => { ctx.insert("СНИЛС", &val); }
                "emp_hire_date" => { ctx.insert("Дата_приёма", &val); ctx.insert("Дата_приема", &val); }
                "bri_date" | "med_date" | "ppe_issue_date" => { ctx.insert("Дата_события", &val); }
                _ => {}
            }
        }

        // Алиасы карточки сотрудника (лист СПИСОК книги Exel.xlsm и расширенные поля).
        let fio = row_str(row, "emp_fio");
        let dept = row_str(row, "emp_dept");
        let post = nonempty_or(row_str(row, "emp_position"), row_str(row, "pos_title"));
        let birth_raw = row_str(row, "emp_birth_date");
        let birth_fmt = dates::parse_date(&birth_raw).map(dates::fmt_date).unwrap_or_else(|| clean_cell(&birth_raw));
        let hire_raw = row_str(row, "emp_hire_date");
        let hire_fmt = dates::parse_date(&hire_raw).map(dates::fmt_date).unwrap_or_else(|| clean_cell(&hire_raw));
        let hire_date = dates::parse_date(&hire_raw).or(event_date);
        ctx.insert("ФИО", &fio);
        ctx.insert("ФИО_работника", &fio);
        ctx.insert("Подразделение", &dept);
        ctx.insert("Должность", &post);
        ctx.insert("Профессия", &post);
        ctx.insert("ДР", &birth_fmt);
        ctx.insert("Дата_рождения", &birth_fmt);
        ctx.insert("прием", &hire_fmt);
        ctx.insert("Дата_приема", &hire_fmt);
        ctx.insert("Дата_приёма", &hire_fmt);
        ctx.insert("руководитель", clean_cell(&row_str(row, "emp_manager")));
        ctx.insert("проверка_знаний", clean_cell(&row_str(row, "emp_knowledge_check")));
        ctx.insert("СНИЛС", clean_cell(&row_str(row, "emp_snils")));
        ctx.insert("ТЕЛ", clean_cell(&row_str(row, "emp_phone")));
        ctx.insert("Телефон", clean_cell(&row_str(row, "emp_phone")));
        // Вид МО для направления: если в источнике «нет»/пусто, но МО требуется по вредности,
        // выводим осмысленный вид вместо «на нет медицинский осмотр»: предварительный для нового
        // сотрудника (приём ≤ 30 дней назад) либо периодический.
        let mo_raw = clean_cell(&row_str(row, "emp_mo_type"));
        let vid_mo = if mo_raw.is_empty() || mo_raw.eq_ignore_ascii_case("нет") {
            match hire_date {
                Some(hd) if (today - hd).num_days() <= 30 => "предварительный".to_string(),
                _ => "периодический".to_string(),
            }
        } else { mo_raw };
        ctx.insert("ВИДМО", vid_mo);
        ctx.insert("ПСО", clean_cell(&row_str(row, "emp_pso")));
        ctx.insert("ПОЛ", clean_cell(&row_str(row, "emp_gender")));
        ctx.insert("Пол", clean_cell(&row_str(row, "emp_gender")));
        ctx.insert("Группа_ЭБ", clean_cell(&row_str(row, "emp_elec_group")));
        ctx.insert("Дата_инструктажа", fmt_any_date(&row_str(row, "emp_instruction_date")));
        ctx.insert("Дата_выдачи_направления_на_МО", fmt_any_date(&row_str(row, "emp_mo_referral_date")));
        ctx.insert("Дата_проведения_МО", fmt_any_date(&row_str(row, "emp_mo_date")));
        ctx.insert("Следующий_медосмотр", fmt_any_date(&row_str(row, "emp_mo_next_date")));
        ctx.insert("Следующее_ПСО", fmt_any_date(&row_str(row, "emp_pso_next_date")));
        ctx.insert("Дата_ПСО", fmt_any_date(&row_str(row, "emp_pso_date")));
        ctx.insert("Дата_увольнения", fmt_any_date(&row_str(row, "emp_dismissal_date")));

        // № по списку: из emp_seq, иначе табельный, иначе порядковый номер строки в таблице.
        let mut seq_raw = nonempty_or(row_str(row, "emp_seq"), row_str(row, "emp_tab_num"));
        if seq_raw.trim().is_empty() {
            if let Some(t) = tab {
                let rid = model::s(row.get("id"));
                if let Some(pos) = model::arr(t.get("rows")).iter().position(|r| model::s(r.get("id")) == rid) { seq_raw = (pos + 1).to_string(); }
            }
        }
        let seq_fmt = format_sequence_number(&seq_raw);
        ctx.insert("№", &seq_fmt);
        ctx.insert("Номер_по_порядку", &seq_fmt);
        ctx.insert("Seq", &seq_fmt);

        // Дата приёма, стаж и дата стажировки (следующий рабочий день пн–пт).
        if let Some(hd) = hire_date {
            ctx.insert("прием", dates::fmt_date(hd));
            ctx.insert("Дата_приема", dates::fmt_date(hd));
            ctx.insert("Дата_приёма", dates::fmt_date(hd));
            ctx.insert("дата_стажировки", dates::fmt_date(next_working_day(hd)));
            ctx.insert("СТАЖ", full_years(hd, today).to_string());
        } else {
            if ctx.resolve("прием").map(|v| v.is_empty()).unwrap_or(true) {
                ctx.insert("прием", "");
                ctx.insert("Дата_приема", "");
            }
            ctx.insert("дата_стажировки", "");
            let stazh = row_str(row, "emp_stazh");
            ctx.insert("СТАЖ", clean_cell(&stazh));
        }

        // Справочник должностей (лист ДАННЫЕ): факторы, программы, карты СОУТ/рисков и психиатрия.
        if !post.trim().is_empty() {
            if let Some(st) = find_staffing_tab(ent) {
                let want = normalize_position(&post);
                for rv in model::arr(st.get("rows")) {
                    let r = match rv.as_object() { Some(x) => x, None => continue };
                    let title = row_str(r, "pos_title");
                    if normalize_position(&title) != want { continue; }
                    ctx.insert("ФАКТОРЫ", program_value(&row_str(r, "pos_factors")));
                    ctx.insert("Вредность", clean_cell(&row_str(r, "pos_factors")));
                    ctx.insert("программа_инструктажа", program_value(&row_str(r, "pos_induction_program")));
                    ctx.insert("программа_стажировки", program_value(&row_str(r, "pos_internship_program")));
                    ctx.insert("СОУТ", clean_cell(&row_str(r, "pos_sout_card")));
                    ctx.insert("РИСК", clean_cell(&row_str(r, "pos_risk_card")));
                    ctx.insert("Психиатрия", clean_cell(&row_str(r, "pos_psych")));
                    ctx.insert("Периодичность_МО", clean_cell(&row_str(r, "pos_mo_period")));
                    ctx.insert("Класс_условий_труда", clean_cell(&row_str(r, "pos_sout_class")));
                    ctx.insert("Статус_должности", clean_cell(&row_str(r, "pos_category")));
                    ctx.insert("Группа_ЭБ_по_должности", clean_cell(&row_str(r, "pos_elec_group")));
                    ctx.insert("Гарантии_и_компенсации", clean_cell(&row_str(r, "pos_guarantees")));
                    break;
                }
            }
        }

        // Все известные теги шаблонов присутствуют всегда: отсутствие данных => пустое значение,
        // а не оставшийся {тег} в готовом документе.
        for key in ["ФАКТОРЫ","программа_инструктажа","программа_стажировки","СОУТ","РИСК","Психиатрия","Периодичность_МО","Класс_условий_труда","Гарантии_и_компенсации","ВИДМО","СТАЖ","дата_стажировки","ТЕЛ","ПОЛ","проверка_знаний"] {
            if ctx.resolve(key).is_none() { ctx.insert(key, ""); }
        }

        // Если нет колонки даты приёма, но событие задано — подставим дату события как дату приёма.
        if ctx.resolve("Дата_приёма").map(|x| x.is_empty()).unwrap_or(true) && event_date.is_some() {
            ctx.insert("Дата_приёма", dates::fmt_date(event));
        }

        // Пользовательские теги (entity.tags).
        let tab_id = tab.map(|t| model::s(t.get("id"))).unwrap_or_default();
        for tv in model::arr(ent.get("tags")) {
            let tag = model::obj(Some(&tv));
            let name = model::s(tag.get("name"));
            let tag_tab = model::s(tag.get("tabId"));
            let column_id = model::s(tag.get("columnId"));
            if name.trim().is_empty() { continue; }
            if !tag_tab.is_empty() && !tab_id.is_empty() && tag_tab != tab_id { continue; }
            let mut val = if !column_id.is_empty() { model::s(row.get(&column_id)) } else { String::new() };
            if val.is_empty() && !column_id.is_empty() {
                for c in &cols {
                    if model::s(c.get("name")).eq_ignore_ascii_case(&column_id) || model::s(c.get("id")) == column_id {
                        val = model::s(row.get(&model::s(c.get("id"))));
                    }
                }
            }
            if val.is_empty() { if let Some(v) = ctx.resolve(&name) { val = v; } }
            ctx.insert(&name, val);
        }
        ctx
    }
}

fn row_str(row: &Obj, id: &str) -> String { model::s(row.get(id)) }

fn nonempty_or(value: String, fallback: impl Into<String>) -> String {
    if value.trim().is_empty() { fallback.into() } else { value }
}

fn clean_cell(raw: &str) -> String {
    raw.replace(['\u{00a0}', '\n', '\r', '\t'], " ").split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Значение «нет»/пусто/прочерк трактуется как отсутствие программы/фактора (логика макроса Excel).
pub fn has_program_value(raw: &str) -> bool {
    let s = clean_cell(raw).to_lowercase();
    !(s.is_empty() || s == "нет" || s == "-" || s == "—")
}

fn program_value(raw: &str) -> String {
    if has_program_value(raw) { clean_cell(raw) } else { String::new() }
}

fn fmt_any_date(raw: &str) -> String {
    let t = clean_cell(raw);
    if t.is_empty() { return String::new(); }
    dates::parse_date(&t).map(dates::fmt_date).unwrap_or(t)
}

/// ФИО кратко: «Кириллов Пётр Михайлович» → «Кириллов П.М.».
pub fn short_fio(full: &str) -> String {
    let parts: Vec<&str> = full.split_whitespace().collect();
    if parts.is_empty() { return String::new(); }
    if parts.len() == 1 { return parts[0].to_string(); }
    let initials: String = parts.iter().skip(1).take(2).filter_map(|p| p.chars().next())
        .map(|ch| format!("{}.", ch.to_uppercase().next().unwrap_or(ch))).collect();
    if initials.is_empty() { parts[0].to_string() } else { format!("{} {}", parts[0], initials) }
}

/// Формат номера как в макросе: числовые значения дополняются нулём слева до 2 знаков.
pub fn format_sequence_number(raw: &str) -> String {
    let s = clean_cell(raw);
    if s.is_empty() { return "00".into(); }
    if s.chars().all(|c| c.is_ascii_digit()) {
        if s.len() > 1 && s.starts_with('0') { return s; }
        if let Ok(n) = s.parse::<i64>() { return format!("{:02}", n); }
    }
    s
}

/// Следующий рабочий день после даты: только пн–пт, без учёта производственного календаря.
pub fn next_working_day(d: NaiveDate) -> NaiveDate {
    use chrono::Datelike;
    let mut cur = d + chrono::Duration::days(1);
    loop {
        let wd = cur.weekday().number_from_monday();
        if wd <= 5 { return cur; }
        cur += chrono::Duration::days(1);
    }
}

/// Полных лет между датами (аналог DATEDIF(...,"Y")).
pub fn full_years(from: NaiveDate, to: NaiveDate) -> i64 {
    use chrono::Datelike;
    let mut y = to.year() - from.year();
    if (to.month(), to.day()) < (from.month(), from.day()) { y -= 1; }
    y.max(0) as i64
}

fn normalize_position(s: &str) -> String {
    clean_cell(s).to_lowercase().replace('ё', "е")
}

fn find_staffing_tab(ent: &Obj) -> Option<Obj> {
    for tv in model::arr(ent.get("tabs")) {
        let t = tv.as_object()?;
        if model::s(t.get("moduleId")) == "staffing" || model::s(t.get("id")) == "tab_positions" { return Some(t.clone()); }
    }
    None
}

/// Подстановка тегов вида {Имя} и {{Имя}} в текст. Неизвестные теги остаются как есть.
pub fn apply_text_tags(template: &str, ctx: &TagContext) -> String {
    let chars: Vec<char> = template.chars().collect();
    let mut out = String::with_capacity(template.len());
    let mut i = 0usize;
    while i < chars.len() {
        if chars[i] == '{' {
            // допускаем двойные скобки {{...}}
            let start = if i + 1 < chars.len() && chars[i + 1] == '{' { i + 2 } else { i + 1 };
            let mut j = start;
            let mut found = None;
            while j < chars.len() && j - start <= 64 {
                if chars[j] == '}' { found = Some(j); break; }
                if chars[j] == '{' || chars[j] == '\n' || chars[j] == '\r' { break; }
                j += 1;
            }
            if let Some(end) = found {
                let raw: String = chars[start..end].iter().collect();
                let after = if end + 1 < chars.len() && chars[end + 1] == '}' && start == i + 2 { Some(end + 2) } else { Some(end + 1) };
                if let Some(a) = after {
                    if let Some(val) = ctx.resolve(&raw) {
                        out.push_str(&val);
                        i = a;
                        continue;
                    }
                }
            }
        }
        out.push(chars[i]);
        i += 1;
    }
    out
}

/// Имена тегов, встреченных в тексте (без скобок), уникальные в порядке появления.
pub fn list_tags(text: &str) -> Vec<String> {
    let chars: Vec<char> = text.chars().collect();
    let mut out: Vec<String> = Vec::new();
    let mut i = 0usize;
    while i < chars.len() {
        if chars[i] == '{' {
            let start = if i + 1 < chars.len() && chars[i + 1] == '{' { i + 2 } else { i + 1 };
            let mut j = start;
            while j < chars.len() && j - start <= 64 && chars[j] != '}' && chars[j] != '{' && chars[j] != '\n' && chars[j] != '\r' { j += 1; }
            if j < chars.len() && chars[j] == '}' {
                let raw: String = chars[start..j].iter().collect();
                let name = raw.trim().to_string();
                if !name.is_empty() && !out.iter().any(|x| x.to_lowercase() == name.to_lowercase()) { out.push(name); }
                i = j + 1;
                if i < chars.len() && chars[i] == '}' && start == i - 1 { i += 1; }
                continue;
            }
        }
        i += 1;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn normalizes_keys() {
        assert_eq!(normalize_key("{{ФИО работника}}"), "фио_работника");
        assert_eq!(normalize_key("  Дата_приёма "), "дата_приема");
    }

    #[test]
    fn replaces_known_and_keeps_unknown() {
        let mut ctx = TagContext::default();
        ctx.insert("ФИО", "Иванов Иван Иванович");
        ctx.insert("Дата_события", "01.02.2026");
        let src = "Работник: {ФИО}, {{фио}}, дата {дата события}, неизвестно {Неизвестный_тег}";
        let out = apply_text_tags(src, &ctx);
        assert!(out.contains("Работник: Иванов Иван Иванович, Иванов Иван Иванович, дата 01.02.2026"));
        assert!(out.contains("{Неизвестный_тег}"));
    }

    #[test]
    fn context_builds_profile_and_employee_aliases() {
        let ent = json!({
            "profile": {"fullName": "ООО Ромашка", "shortName": "Ромашка", "inn": "7700000000"},
            "tags": [{"id":"t1","name":"{Номер_приказа}","tabId":"tab_employees","columnId":"emp_tab_num"}]
        });
        let tab = json!({"id":"tab_employees","columns":[{"id":"emp_fio","name":"ФИО","type":"text"},{"id":"emp_tab_num","name":"Табельный №","type":"text"},{"id":"emp_hire_date","name":"Дата приёма","type":"date"}]});
        let row = json!({"id":"r1","emp_fio":"Петров Пётр","emp_tab_num":"42","emp_hire_date":"2026-01-15"});
        let ctx = TagContext::build(ent.as_object().unwrap(), tab.as_object(), row.as_object().unwrap(), dates::parse_date("2026-02-01"));
        assert_eq!(ctx.resolve("ФИО_работника").as_deref(), Some("Петров Пётр"));
        assert_eq!(ctx.resolve("Организация").as_deref(), Some("ООО Ромашка"));
        assert_eq!(ctx.resolve("Дата_приёма").as_deref(), Some("15.01.2026"));
        assert_eq!(ctx.resolve("Дата_события").as_deref(), Some("01.02.2026"));
        assert_eq!(ctx.resolve("Номер_приказа").as_deref(), Some("42"));
        assert_eq!(ctx.resolve("Табельный").as_deref(), Some("42"));
    }

    #[test]
    fn lists_unique_tags() {
        let tags = list_tags("A {ФИО} B {ФИО} C {Должность} {{Дата_события}}");
        assert_eq!(tags, vec!["ФИО".to_string(), "Должность".to_string(), "Дата_события".to_string()]);
    }
}
