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
    /// алиасы сотрудника и пользовательские теги из entity.tags.
    pub fn build(ent: &Obj, tab: Option<&Obj>, row: &Obj, event_date: Option<NaiveDate>) -> Self {
        let mut ctx = TagContext::default();
        let profile = model::obj(ent.get("profile"));
        let today = dates::today();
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
        // прямые ключи профиля (fullName, shortName, inn…)
        for (k, v) in &profile { ctx.insert(k, model::s(Some(v))); }
        ctx.insert("Организация", if org_full.trim().is_empty() { org_short.clone() } else { org_full.clone() });

        // системные
        ctx.insert("Сегодня", dates::fmt_date(today));
        ctx.insert("Дата_события", dates::fmt_date(event));
        ctx.insert("Дата_проведения", dates::fmt_date(event));
        let number = Local::now().format("%d%m%y-%H%M").to_string();
        ctx.insert("Номер", number.clone());
        ctx.insert("Номер_записи", number);

        // колонки строки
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
            // алиасы по идентификаторам полей сотрудника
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
        // Если нет колонки даты приёма, но событие задано — подставим дату события как дату приёма
        if ctx.resolve("Дата_приёма").map(|x| x.is_empty()).unwrap_or(true) {
            ctx.insert("Дата_приёма", dates::fmt_date(event));
        }

        // пользовательские теги (entity.tags)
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
                // возможно, columnId — это имя колонки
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
