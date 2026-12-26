use crate::catalog::Catalog;
use crate::dates;
use crate::model::{self, Obj};
use chrono::NaiveDate;
use serde_json::{Map, Value};

pub fn normalize_event_type(t: &str) -> String {
    match t { "accident" => "incident".into(), other => other.to_string() }
}

pub fn find_tab_by_module<'a>(ent: &'a Obj, module_id: &str) -> Option<&'a Obj> {
    ent.get("tabs")?.as_array()?.iter().find_map(|t| {
        let o = t.as_object()?;
        if model::s(o.get("moduleId")) == module_id { Some(o) } else { None }
    })
}

pub fn find_tab_by_module_mut<'a>(ent: &'a mut Obj, module_id: &str) -> Option<&'a mut Obj> {
    ent.get_mut("tabs")?.as_array_mut()?.iter_mut().find_map(|t| {
        let o = t.as_object_mut()?;
        if model::s(o.get("moduleId")) == module_id { Some(o) } else { None }
    })
}

pub fn resolve_sout_class(ent: &Obj, position: &str) -> String {
    let pos = position.trim().to_lowercase();
    if pos.is_empty() { return String::new(); }
    let staffing = match find_tab_by_module(ent, "staffing") { Some(t) => t, None => return String::new() };
    for row_v in model::arr(staffing.get("rows")) {
        let row = match row_v.as_object() { Some(r) => r, None => continue };
        if model::s(row.get("pos_title")).trim().to_lowercase() == pos {
            return model::s(row.get("pos_sout_class")).trim().to_string();
        }
    }
    String::new()
}

/// Возвращает строку-работника по id из вкладки сотрудников.
pub fn find_employee<'a>(ent: &'a Obj, row_id: &str) -> Option<&'a Obj> {
    let tab = find_tab_by_module(ent, "employees")?;
    tab.get("rows")?.as_array()?.iter().find_map(|r| {
        let o = r.as_object()?;
        if model::s(o.get("id")) == row_id { Some(o) } else { None }
    })
}

pub fn employee_name(ent: &Obj, row_id: &str) -> String {
    let tab = match find_tab_by_module(ent, "employees") { Some(t) => t, None => return row_id.to_string() };
    let cols = model::columns(tab);
    for r in model::arr(tab.get("rows")) {
        let o = match r.as_object() { Some(x) => x, None => continue };
        if model::s(o.get("id")) == row_id {
            let n = model::display_name(o, &cols);
            let fio = model::s(o.get("emp_fio"));
            return if !fio.trim().is_empty() { fio } else { n };
        }
    }
    row_id.to_string()
}

pub fn employee_position(ent: &Obj, row_id: &str) -> String {
    if let Some(e) = find_employee(ent, row_id) {
        for k in ["emp_position", "emp_pos"] {
            let v = model::s(e.get(k));
            if !v.trim().is_empty() { return v; }
        }
    }
    String::new()
}

fn ensure_array<'a>(ent: &'a mut Obj, key: &str) -> &'a mut Vec<Value> {
    if !ent.get(key).map(|v| v.is_array()).unwrap_or(false) {
        ent.insert(key.to_string(), Value::Array(vec![]));
    }
    ent.get_mut(key).unwrap().as_array_mut().unwrap()
}

fn new_event_id(row_id: &str, event_type: &str) -> String {
    format!("evt_{}_{}_{}", row_id, event_type, uuid::Uuid::new_v4().simple())
}

/// Регистрирует событие работника и порождает обязательства по правилам каталога.
/// Возвращает список созданных (или уже существовавших) id обязательств.
pub fn register_event(ent: &mut Obj, catalog: &Catalog, employee_row_id: &str, event_type: &str, event_date: NaiveDate) -> Result<Vec<String>, String> {
    if employee_row_id.trim().is_empty() { return Err("Не выбран работник".into()); }
    if find_employee(ent, employee_row_id).is_none() { return Err(format!("Работник {} не найден", employee_row_id)); }
    let ev_type = normalize_event_type(event_type);
    let date_iso = dates::iso_date(event_date);
    // Идемпотентность: то же событие (работник + тип + дата) переиспользует существующий eventId,
    // поэтому повторная регистрация не создаёт дублей событий и обязательств.
    let existing_event_id = ensure_array(ent, "employeeEvents").iter().find_map(|e| {
        let o = e.as_object()?;
        if model::s(o.get("employeeRowId")) == employee_row_id
            && normalize_event_type(&model::s(o.get("type"))) == ev_type
            && model::s(o.get("date")) == date_iso { Some(model::s(o.get("id"))) } else { None }
    });
    let event_id = match existing_event_id {
        Some(id) => id,
        None => {
            let id = new_event_id(employee_row_id, &ev_type);
            let events = ensure_array(ent, "employeeEvents");
            let mut ev = Map::new();
            ev.insert("id".into(), Value::String(id.clone()));
            ev.insert("employeeRowId".into(), Value::String(employee_row_id.into()));
            ev.insert("type".into(), Value::String(ev_type.clone()));
            ev.insert("date".into(), Value::String(date_iso));
            ev.insert("createdAt".into(), Value::String(model::now_iso()));
            events.push(Value::Object(ev));
            id
        }
    };
    let position = employee_position(ent, employee_row_id);
    let sout_class = resolve_sout_class(ent, &position);

    let mut created = Vec::new();
    for rule in catalog.rules.iter().filter(|r| normalize_event_type(&r.event) == ev_type) {
        if !rule.position_matches.is_empty() {
            let lower = position.to_lowercase();
            if !rule.position_matches.iter().any(|p| lower.contains(&p.to_lowercase())) { continue; }
        }
        let mut periodicity = rule.periodicity_months;
        if !sout_class.is_empty() {
            if let Some(v) = rule.periodicity_by_sout_class.get(&sout_class) { periodicity = Some(*v); }
        }
        let due = dates::add_days(event_date, rule.offset_days);
        let id = format!("obl_{}_{}_{}", employee_row_id, rule.id, event_id);
        if !ensure_array(ent, "employeeObligations").iter().any(|o| model::s(o.get("id")) == id) {
            let mut ob = Map::new();
            ob.insert("id".into(), Value::String(id.clone()));
            ob.insert("employeeRowId".into(), Value::String(employee_row_id.into()));
            ob.insert("eventId".into(), Value::String(event_id.clone()));
            ob.insert("eventType".into(), Value::String(ev_type.clone()));
            ob.insert("moduleId".into(), Value::String(rule.module_id.clone()));
            ob.insert("requirementId".into(), Value::String(rule.id.clone()));
            ob.insert("title".into(), Value::String(rule.title.clone()));
            ob.insert("kind".into(), Value::String(rule.kind.clone()));
            ob.insert("dueDate".into(), Value::String(dates::iso_date(due)));
            ob.insert("status".into(), Value::String("pending".into()));
            ob.insert("legalBasis".into(), Value::String(rule.legal_basis.clone()));
            ob.insert("createdAt".into(), Value::String(model::now_iso()));
            if !rule.template_id.is_empty() { ob.insert("templateId".into(), Value::String(rule.template_id.clone())); }
            if let Some(p) = periodicity { if p > 0 { ob.insert("periodicityMonths".into(), Value::Number(p.into())); } }
            ensure_array(ent, "employeeObligations").push(Value::Object(ob));
        }
        created.push(id);
    }
    Ok(created)
}

/// Закрывает обязательство; для периодического создаёт следующую задачу.
pub fn complete_obligation(ent: &mut Obj, obligation_id: &str, today: NaiveDate) -> Option<Vec<String>> {
    let found = ensure_array(ent, "employeeObligations").iter_mut().find(|o| model::s(o.get("id")) == obligation_id)?;
    let ob = found.as_object_mut()?;
    ob.insert("status".into(), Value::String("done".into()));
    ob.insert("completedAt".into(), Value::String(dates::iso_date(today)));
    let periodicity = model::i(ob.get("periodicityMonths"), 0);
    let mut created = Vec::new();
    if periodicity > 0 {
        let due = model::s(ob.get("dueDate"));
        let due_date = dates::parse_date(&due).unwrap_or(today);
        // если дата в прошлом — следующая всё равно от плановой даты (как в C#)
        let next_due = dates::add_months(due_date, periodicity as i32);
        let base_id = model::s(ob.get("id"));
        let next_id = format!("{}_next_{}", base_id, dates::iso_date(next_due));
        let mut next = ob.clone();
        next.insert("id".into(), Value::String(next_id.clone()));
        next.insert("dueDate".into(), Value::String(dates::iso_date(next_due)));
        next.insert("status".into(), Value::String("pending".into()));
        next.remove("completedAt");
        next.insert("createdAt".into(), Value::String(model::now_iso()));
        let arr = ensure_array(ent, "employeeObligations");
        if !arr.iter().any(|o| model::s(o.get("id")) == next_id) {
            arr.push(Value::Object(next));
            created.push(next_id);
        }
    }
    Some(created)
}

pub fn reopen_obligation(ent: &mut Obj, obligation_id: &str) -> bool {
    if let Some(found) = ensure_array(ent, "employeeObligations").iter_mut().find(|o| model::s(o.get("id")) == obligation_id) {
        if let Some(ob) = found.as_object_mut() {
            ob.insert("status".into(), Value::String("pending".into()));
            ob.remove("completedAt");
            return true;
        }
    }
    false
}

pub fn skip_obligation(ent: &mut Obj, obligation_id: &str, reason: &str) -> bool {
    if let Some(found) = ensure_array(ent, "employeeObligations").iter_mut().find(|o| model::s(o.get("id")) == obligation_id) {
        if let Some(ob) = found.as_object_mut() {
            ob.insert("status".into(), Value::String("skipped".into()));
            ob.insert("note".into(), Value::String(reason.into()));
            return true;
        }
    }
    false
}

pub fn due_label(due: &str) -> String {
    dates::parse_date(due).map(dates::fmt_date).unwrap_or_else(|| if due.trim().is_empty() { "—".into() } else { due.to_string() })
}

pub fn days_left(ob: &Obj, today: NaiveDate) -> i64 {
    let due = model::s(ob.get("dueDate"));
    match dates::parse_date(&due) { Some(d) => (d - today).num_days(), None => i64::MAX }
}

pub fn status_label(ob: &Obj, today: NaiveDate) -> String {
    match model::s(ob.get("status")).as_str() {
        "done" => "Выполнено".into(),
        "skipped" => "Пропущено".into(),
        _ => {
            let days = days_left(ob, today);
            if days == i64::MAX { "—".into() }
            else if days < 0 { format!("Просрочено на {} дн.", -days) }
            else if days == 0 { "Сегодня".into() }
            else if days <= 7 { format!("Через {} дн.", days) }
            else { "В работе".into() }
        }
    }
}

pub fn event_label(event_type: &str) -> &'static str {
    match normalize_event_type(event_type).as_str() {
        "hire" => "Приём",
        "transfer" => "Перевод",
        "dismissal" => "Увольнение",
        "incident" => "Несчастный случай",
        _ => "Событие",
    }
}

pub fn term_label(rule: &crate::catalog::ObligationRule) -> String {
    let mut parts = Vec::new();
    if rule.offset_days != 0 {
        parts.push(if rule.offset_days > 0 { format!("через {} дн.", rule.offset_days) } else { format!("за {} дн.", -rule.offset_days) });
    } else {
        parts.push("в день события".into());
    }
    if let Some(p) = rule.periodicity_months { if p > 0 { parts.push(format!("повтор каждые {} мес.", p)); } }
    if !rule.periodicity_by_sout_class.is_empty() {
        let mut v: Vec<_> = rule.periodicity_by_sout_class.iter().collect();
        v.sort_by_key(|(k, _)| k.clone());
        let s = v.iter().map(|(k, m)| format!("{} → {} мес.", k, m)).collect::<Vec<_>>().join(", ");
        parts.push(format!("по классу СОУТ: {}", s));
    }
    parts.join("; ")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn test_entity() -> Obj {
        let ent = json!({
            "profile": {"fullName":"ООО Тест", "shortName":"Тест"},
            "tabs": [
                {"id":"tab_employees","name":"Список работников","moduleId":"employees","columns":[
                    {"id":"emp_fio","name":"ФИО","type":"text"},{"id":"emp_position","name":"Должность","type":"text"}],
                 "rows":[{"id":"e1","emp_fio":"Иванов Иван","emp_position":"Инженер"},{"id":"e2","emp_fio":"Петров Пётр","emp_position":"Начальник цеха"}]},
                {"id":"tab_positions","name":"Штатное расписание","moduleId":"staffing","columns":[
                    {"id":"pos_title","name":"Должность (профессия)","type":"text"},{"id":"pos_sout_class","name":"Класс условий труда","type":"text"}],
                 "rows":[{"id":"p1","pos_title":"Инженер","pos_sout_class":"2.0"},{"id":"p2","pos_title":"Начальник цеха","pos_sout_class":"3.1"}]},
                {"id":"tab_instructions","name":"Инструктажи","moduleId":"briefings","columns":[],"rows":[]},
                {"id":"tab_med","name":"Медосмотры","moduleId":"medical","columns":[],"rows":[]},
                {"id":"tab_siz","name":"СИЗ","moduleId":"ppe","columns":[],"rows":[]},
                {"id":"tab_incidents","name":"Несчастные случаи","moduleId":"incidents","columns":[],"rows":[]}
            ],
            "employeeEvents": [], "employeeObligations": []
        });
        ent.as_object().unwrap().clone()
    }

    #[test]
    fn hire_creates_rules_with_offsets_and_class_override() {
        let cat = Catalog::load_embedded();
        let mut ent = test_entity();
        let created = register_event(&mut ent, &cat, "e1", "hire", dates::parse_date("2026-01-10").unwrap()).unwrap();
        let obligations = model::arr(ent.get("employeeObligations"));
        // инженер: 8 правил hire кроме manager_training
        assert_eq!(created.len(), 8);
        assert_eq!(obligations.len(), 8);
        let by_req = |id: &str| obligations.iter().map(|o| o.as_object().unwrap().clone()).find(|o| model::s(o.get("requirementId")) == id).unwrap();
        let initial = by_req("briefing_initial");
        assert_eq!(model::s(initial.get("dueDate")), "2026-02-09");
        let med = by_req("med_referral");
        assert_eq!(model::s(med.get("dueDate")), "2026-01-10");
        assert_eq!(model::i(med.get("periodicityMonths"), 0), 24, "class 2.0 override => 24 months");
        let periodic = by_req("periodic_briefing");
        assert_eq!(model::s(periodic.get("dueDate")), "2026-07-09");
        assert_eq!(model::i(periodic.get("periodicityMonths"), 0), 6);
        assert!(!obligations.iter().any(|o| model::s(o.get("requirementId")) == "manager_training"));
        assert_eq!(model::arr(ent.get("employeeEvents")).len(), 1);
    }

    #[test]
    fn manager_position_gets_additional_rule() {
        let cat = Catalog::load_embedded();
        let mut ent = test_entity();
        register_event(&mut ent, &cat, "e2", "hire", dates::parse_date("2026-01-10").unwrap()).unwrap();
        let obs = model::arr(ent.get("employeeObligations"));
        assert_eq!(obs.len(), 9);
        let m = obs.iter().map(|o| o.as_object().unwrap().clone()).find(|o| model::s(o.get("requirementId")) == "manager_training").unwrap();
        assert_eq!(model::s(m.get("dueDate")), "2026-03-11");
    }

    #[test]
    fn incident_creates_three_obligations() {
        let cat = Catalog::load_embedded();
        let mut ent = test_entity();
        register_event(&mut ent, &cat, "e1", "incident", dates::parse_date("2026-03-01").unwrap()).unwrap();
        let obs = model::arr(ent.get("employeeObligations"));
        assert_eq!(obs.len(), 3);
        let act = obs.iter().map(|o| o.as_object().unwrap().clone()).find(|o| model::s(o.get("requirementId")) == "incident_act").unwrap();
        assert_eq!(model::s(act.get("dueDate")), "2026-03-02");
    }

    #[test]
    fn complete_creates_periodic_next_and_is_idempotent() {
        let cat = Catalog::load_embedded();
        let mut ent = test_entity();
        register_event(&mut ent, &cat, "e1", "hire", dates::parse_date("2026-01-10").unwrap()).unwrap();
        let obs = model::arr(ent.get("employeeObligations"));
        let kt = obs.iter().map(|o| o.as_object().unwrap().clone()).find(|o| model::s(o.get("requirementId")) == "knowledge_test").unwrap();
        let kt_id = model::s(kt.get("id"));
        let created = complete_obligation(&mut ent, &kt_id, dates::parse_date("2025-12-24").unwrap()).unwrap();
        assert_eq!(created.len(), 1);
        let all = model::arr(ent.get("employeeObligations"));
        let done = all.iter().map(|o| o.as_object().unwrap().clone()).find(|o| model::s(o.get("id")) == kt_id).unwrap();
        assert_eq!(model::s(done.get("status")), "done");
        let next = all.iter().map(|o| o.as_object().unwrap().clone()).find(|o| model::s(o.get("id")) == created[0]).unwrap();
        assert_eq!(model::s(next.get("status")), "pending");
        assert_eq!(model::s(next.get("dueDate")), "2027-02-09");
        // повторное закрытие не создаёт дубль
        complete_obligation(&mut ent, &kt_id, dates::parse_date("2025-12-24").unwrap()).unwrap();
        assert_eq!(model::arr(ent.get("employeeObligations")).len(), 9);
    }

    #[test]
    fn status_labels_and_labels() {
        let today = dates::parse_date("2026-02-20").unwrap();
        let ob = json!({"status":"pending","dueDate":"2026-02-18"}).as_object().unwrap().clone();
        assert_eq!(status_label(&ob, today), "Просрочено на 2 дн.");
        let ob2 = json!({"status":"pending","dueDate":"2026-02-23"}).as_object().unwrap().clone();
        assert_eq!(status_label(&ob2, today), "Через 3 дн.");
        assert_eq!(due_label("2026-02-23"), "23.02.2026");
        assert_eq!(event_label("accident"), "Несчастный случай");
    }
    #[test]
    fn repeated_event_is_idempotent() {
        let cat = Catalog::load_embedded();
        let mut ent = test_entity();
        let d = dates::parse_date("2026-01-10").unwrap();
        let first = register_event(&mut ent, &cat, "e1", "hire", d).unwrap();
        let n1 = model::arr(ent.get("employeeObligations")).len();
        let second = register_event(&mut ent, &cat, "e1", "hire", d).unwrap();
        assert_eq!(first, second, "same employee/type/date must reuse duties ids");
        assert_eq!(model::arr(ent.get("employeeObligations")).len(), n1, "no duplicate obligations");
        assert_eq!(model::arr(ent.get("employeeEvents")).len(), 1, "no duplicate event");
        // другой тип события создаёт новый eventId и свои обязательства
        let other = register_event(&mut ent, &cat, "e1", "dismissal", d).unwrap();
        assert_ne!(first, other);
        assert_eq!(model::arr(ent.get("employeeEvents")).len(), 2);
        let ids: Vec<String> = model::arr(ent.get("employeeObligations")).iter().map(|o| model::s(o.get("id"))).collect();
        let uniq: std::collections::BTreeSet<&String> = ids.iter().collect();
        assert_eq!(ids.len(), uniq.len());
    }

}
