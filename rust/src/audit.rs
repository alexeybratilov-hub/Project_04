use crate::model::{self, Obj};
use serde_json::{Map, Value};

pub const MAX_AUDIT_LOG: usize = 1000;

#[derive(Debug, Clone)]
pub struct AuditChange {
    pub field: String,
    pub old_value: String,
    pub new_value: String,
}

impl AuditChange {
    pub fn new(field: impl Into<String>, old_value: impl Into<String>, new_value: impl Into<String>) -> Self {
        Self { field: field.into(), old_value: old_value.into(), new_value: new_value.into() }
    }
}

/// Сравнение строки до/после по человекочитаемым именам колонок.
pub fn diff_row(old: Option<&Obj>, new: &Obj, cols: &[Value]) -> Vec<AuditChange> {
    let mut out = Vec::new();
    for c in cols {
        let id = model::s(c.get("id"));
        let name = model::s(c.get("name"));
        let field = if name.is_empty() { id.clone() } else { name };
        let old_val = old.map(|o| model::s(o.get(&id))).unwrap_or_default();
        let new_val = model::s(new.get(&id));
        if old_val != new_val {
            out.push(AuditChange { field, old_value: old_val, new_value: new_val });
        }
    }
    out
}

pub fn append_audit(ent: &mut Obj, action: &str, tab_id: &str, tab_name: &str, row_id: &str, row_identifier: &str, summary: &str, changes: Vec<AuditChange>) {
    let mut e = Map::new();
    e.insert("id".into(), Value::String(format!("audit_{}", uuid::Uuid::new_v4().simple())));
    e.insert("timestamp".into(), Value::String(model::now_iso()));
    e.insert("action".into(), Value::String(action.into()));
    if !tab_id.is_empty() { e.insert("tabId".into(), Value::String(tab_id.into())); }
    if !tab_name.is_empty() { e.insert("tabName".into(), Value::String(tab_name.into())); }
    if !row_id.is_empty() { e.insert("rowId".into(), Value::String(row_id.into())); }
    if !row_identifier.is_empty() { e.insert("rowIdentifier".into(), Value::String(row_identifier.into())); }
    e.insert("summary".into(), Value::String(summary.into()));
    if !changes.is_empty() {
        let arr: Vec<Value> = changes.into_iter().map(|c| {
            let mut m = Map::new();
            m.insert("field".into(), Value::String(c.field));
            m.insert("oldValue".into(), Value::String(c.old_value));
            m.insert("newValue".into(), Value::String(c.new_value));
            Value::Object(m)
        }).collect();
        e.insert("changes".into(), Value::Array(arr));
    }
    if !ent.get("auditLog").map(|v| v.is_array()).unwrap_or(false) {
        ent.insert("auditLog".into(), Value::Array(vec![]));
    }
    let arr = ent.get_mut("auditLog").unwrap().as_array_mut().unwrap();
    arr.push(Value::Object(e));
    if arr.len() > MAX_AUDIT_LOG {
        let excess = arr.len() - MAX_AUDIT_LOG;
        arr.drain(0..excess);
    }
}

pub fn clear_audit(ent: &mut Obj) {
    ent.insert("auditLog".into(), Value::Array(vec![]));
}

pub fn action_label(action: &str) -> &'static str {
    match action {
        "create" => "Создание", "update" => "Изменение", "delete" => "Удаление",
        "import" => "Импорт", "obligation" => "Обязательство", "structure" => "Структура",
        "restore" => "Восстановление", "generate" => "Документ", _ => "Действие",
    }
}

/// Фильтр записей журнала по строке поиска и action ("all" — все).
pub fn filter_audit(ent: &Obj, query: &str, action: &str) -> Vec<Value> {
    let q = query.trim().to_lowercase();
    model::arr(ent.get("auditLog")).into_iter().filter(|e| {
        let o = match e.as_object() { Some(x) => x, None => return false };
        if action != "all" && model::s(o.get("action")) != action { return false; }
        if q.is_empty() { return true; }
        let hay = format!("{} {} {} {} {}", model::s(o.get("summary")), model::s(o.get("tabName")), model::s(o.get("rowIdentifier")), model::s(o.get("action")), model::s(o.get("timestamp"))).to_lowercase();
        hay.contains(&q)
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn appends_changes_and_keeps_limit() {
        let mut ent = Obj::new();
        let cols = vec![json!({"id":"emp_fio","name":"ФИО","type":"text"}), json!({"id":"emp_position","name":"Должность","type":"text"})];
        let old = json!({"id":"r1","emp_fio":"Иванов","emp_position":"Инженер"}).as_object().unwrap().clone();
        let mut new = old.clone();
        new.insert("emp_position".into(), Value::String("Ведущий инженер".into()));
        let changes = diff_row(Some(&old), &new, &cols);
        assert_eq!(changes.len(), 1);
        assert_eq!(changes[0].field, "Должность");
        assert_eq!(changes[0].old_value, "Инженер");
        assert_eq!(changes[0].new_value, "Ведущий инженер");
        append_audit(&mut ent, "update", "tab_employees", "Сотрудники", "r1", "Иванов", "Изменена строка", changes);
        let log = model::arr(ent.get("auditLog"));
        assert_eq!(log.len(), 1);
        let e = log[0].as_object().unwrap();
        assert_eq!(model::s(e.get("action")), "update");
        assert_eq!(model::arr(e.get("changes")).len(), 1);
        for i in 0..1005 {
            append_audit(&mut ent, "create", "tab", "Tab", "r", "x", &format!("Запись {}", i), vec![]);
        }
        let log2 = model::arr(ent.get("auditLog"));
        assert_eq!(log2.len(), MAX_AUDIT_LOG);
        assert_eq!(model::s(log2[log2.len()-1].as_object().unwrap().get("summary")), "Запись 1004");
    }

    #[test]
    fn filters_and_clears() {
        let mut ent = Obj::new();
        append_audit(&mut ent, "create", "tab_employees", "Сотрудники", "r1", "Иванов", "Добавлен сотрудник", vec![]);
        append_audit(&mut ent, "delete", "tab_siz", "СИЗ", "r2", "Каска", "Удалена запись", vec![]);
        assert_eq!(filter_audit(&ent, "", "all").len(), 2);
        assert_eq!(filter_audit(&ent, "иванов", "all").len(), 1);
        assert_eq!(filter_audit(&ent, "", "delete").len(), 1);
        clear_audit(&mut ent);
        assert_eq!(filter_audit(&ent, "", "all").len(), 0);
    }
}
