use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

pub type Obj = Map<String, Value>;
pub type Arr = Vec<Value>;

pub fn s(v: Option<&Value>) -> String {
    match v {
        None | Some(Value::Null) => String::new(),
        Some(Value::String(x)) => x.clone(),
        Some(Value::Number(n)) => n.to_string(),
        Some(Value::Bool(b)) => if *b { "true".into() } else { "false".into() },
        Some(other) => other.to_string(),
    }
}

pub fn i(v: Option<&Value>, fallback: i64) -> i64 {
    match v {
        Some(Value::Number(n)) => n.as_i64().unwrap_or(fallback),
        Some(Value::String(x)) => x.trim().parse().unwrap_or(fallback),
        Some(Value::Bool(b)) => if *b { 1 } else { 0 },
        _ => fallback,
    }
}

pub fn b(v: Option<&Value>) -> bool {
    match v {
        Some(Value::Bool(x)) => *x,
        Some(Value::String(x)) => matches!(x.as_str(), "true" | "1" | "yes" | "да"),
        Some(Value::Number(n)) => n.as_i64().unwrap_or(0) != 0,
        _ => false,
    }
}

pub fn obj(v: Option<&Value>) -> Obj {
    v.and_then(|x| x.as_object()).cloned().unwrap_or_default()
}

pub fn arr(v: Option<&Value>) -> Arr {
    v.and_then(|x| x.as_array()).cloned().unwrap_or_default()
}

pub fn geto<'a>(o: &'a Obj, key: &str) -> Option<&'a Value> { o.get(key) }
pub fn set(o: &mut Obj, key: &str, val: Value) { o.insert(key.to_string(), val); }
pub fn set_s(o: &mut Obj, key: &str, val: impl Into<String>) { o.insert(key.to_string(), Value::String(val.into())); }

pub fn new_id(prefix: &str) -> String {
    format!("{}_{}", prefix, uuid::Uuid::new_v4().simple())
}

pub fn now_iso() -> String {
    chrono::Local::now().to_rfc3339()
}

pub fn ensure_array_field(o: &mut Obj, key: &str) {
    if !o.get(key).map(|v| v.is_array()).unwrap_or(false) {
        o.insert(key.to_string(), Value::Array(vec![]));
    }
}

pub fn ensure_obj_field(o: &mut Obj, key: &str) {
    if !o.get(key).map(|v| v.is_object()).unwrap_or(false) {
        o.insert(key.to_string(), Value::Object(Map::new()));
    }
}

pub fn rows(tab: &Obj) -> Arr { arr(tab.get("rows")) }
pub fn columns(tab: &Obj) -> Arr { arr(tab.get("columns")) }

pub fn row_get(row: &Obj, col_id: &str) -> String {
    s(row.get(col_id))
}

pub fn row_set(row: &mut Obj, col_id: &str, val: String) {
    row.insert(col_id.to_string(), Value::String(val));
}

pub fn display_name(row: &Obj, cols: &[Value]) -> String {
    for c in cols {
        let co = obj(Some(c));
        let id = s(co.get("id"));
        let name = s(co.get("name"));
        let nlower = name.to_lowercase();
        if nlower.contains("фио") || nlower.contains("название") || nlower.contains("должность") || nlower.contains("наименование") {
            let v = s(row.get(&id));
            if !v.trim().is_empty() { return v; }
        }
    }
    for c in cols {
        let co = obj(Some(c));
        let id = s(co.get("id"));
        let v = s(row.get(&id));
        if !v.trim().is_empty() { return v; }
    }
    s(row.get("id"))
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct DeadlineColumnConfig {
    #[serde(rename = "periodicityValue", default)]
    pub periodicity_value: i64,
    #[serde(rename = "periodicityUnit", default = "default_unit")]
    pub periodicity_unit: String,
    #[serde(rename = "warningValue", default)]
    pub warning_value: i64,
    #[serde(rename = "warningDayType", default = "default_day_type")]
    pub warning_day_type: String,
}
fn default_unit() -> String { "months".into() }
fn default_day_type() -> String { "calendar".into() }
