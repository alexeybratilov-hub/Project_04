use crate::audit::{append_audit, AuditChange};
use crate::dates;
use crate::model::{self, Obj};
use crate::obligations_engine::find_tab_by_module;
use chrono::NaiveDate;
use serde_json::{Map, Value};

#[derive(Debug, Clone, Default)]
pub struct StockRow {
    pub item_id: String,
    pub name: String,
    pub category: String,
    pub model: String,
    pub unit: String,
    pub norm_qty: String,
    pub period_months: i64,
    pub norm_basis: String,
    pub min_stock: i64,
    pub received: i64,
    pub issued: i64,
    pub returned: i64,
    pub written_off: i64,
    pub stock: i64,
}

#[derive(Debug, Clone, Default)]
pub struct OutstandingRow {
    pub employee_id: String,
    pub employee_name: String,
    pub item_id: String,
    pub item_name: String,
    pub unit: String,
    pub issued: i64,
    pub returned: i64,
    pub written_off: i64,
    pub outstanding: i64,
    pub last_issue: Option<NaiveDate>,
    pub next_due: Option<NaiveDate>,
}

pub fn kind_label(kind: &str) -> &'static str {
    match kind { "receipt" => "Приход", "issue" => "Выдача", "return" => "Возврат", "writeoff" => "Списание", _ => "Операция" }
}

fn items_arr<'a>(ent: &'a mut Obj) -> &'a mut Vec<Value> {
    model::ensure_array_field(ent, "ppeItems");
    ent.get_mut("ppeItems").unwrap().as_array_mut().unwrap()
}
fn movements_arr<'a>(ent: &'a mut Obj) -> &'a mut Vec<Value> {
    model::ensure_array_field(ent, "ppeMovements");
    ent.get_mut("ppeMovements").unwrap().as_array_mut().unwrap()
}

pub fn items(ent: &Obj) -> Vec<Obj> { model::arr(ent.get("ppeItems")).iter().filter_map(|v| v.as_object().cloned()).collect() }
pub fn movements(ent: &Obj) -> Vec<Obj> { model::arr(ent.get("ppeMovements")).iter().filter_map(|v| v.as_object().cloned()).collect() }

pub fn find_item(ent: &Obj, id: &str) -> Option<Obj> { items(ent).into_iter().find(|i| model::s(i.get("id")) == id) }

fn parse_item_id(row: &Obj) -> String { model::s(row.get("itemId")) }
fn parse_kind(row: &Obj) -> String { model::s(row.get("kind")) }
fn parse_qty(row: &Obj) -> i64 { model::i(row.get("qty"), 0) }

fn sum_movements(ent: &Obj, item_id: &str, kind: &str, employee_id: Option<&str>) -> i64 {
    movements(ent).iter().filter(|m| {
        parse_item_id(m) == item_id && parse_kind(m) == kind
            && employee_id.map(|e| model::s(m.get("employeeId")) == e).unwrap_or(true)
    }).map(parse_qty).sum()
}

/// Остаток на складе: приход + возврат − выдача. Списание относится к выданным сотруднику СИЗ
/// (уменьшает его задолженность), склад уже уменьшен при выдаче, поэтому остаток не меняет.
pub fn stock_by_item(ent: &Obj, item_id: &str) -> i64 {
    sum_movements(ent, item_id, "receipt", None) + sum_movements(ent, item_id, "return", None)
        - sum_movements(ent, item_id, "issue", None)
}

pub fn outstanding_by(ent: &Obj, employee_id: &str, item_id: &str) -> i64 {
    sum_movements(ent, item_id, "issue", Some(employee_id)) - sum_movements(ent, item_id, "return", Some(employee_id))
        - sum_movements(ent, item_id, "writeoff", Some(employee_id))
}

/// Реестр остатков: приход + возврат − выдача по каждой номенклатуре (списание — из выданного).
pub fn stock_rows(ent: &Obj) -> Vec<StockRow> {
    let mut out = Vec::new();
    for it in items(ent) {
        let id = model::s(it.get("id"));
        let received = sum_movements(ent, &id, "receipt", None);
        let issued = sum_movements(ent, &id, "issue", None);
        let returned = sum_movements(ent, &id, "return", None);
        let written_off = sum_movements(ent, &id, "writeoff", None);
        out.push(StockRow {
            item_id: id,
            name: model::s(it.get("name")),
            category: model::s(it.get("category")),
            model: model::s(it.get("model")),
            unit: model::s(it.get("unit")),
            norm_qty: model::s(it.get("normQty")),
            period_months: model::i(it.get("periodMonths"), 0),
            norm_basis: model::s(it.get("normBasis")),
            min_stock: model::i(it.get("minStock"), 0),
            received, issued, returned, written_off,
            stock: received + returned - issued,
        });
    }
    out
}

/// Выданное сотрудникам (невозвращённое) с датой последней выдачи и следующим сроком.
pub fn outstanding_rows(ent: &Obj) -> Vec<OutstandingRow> {
    let item_list = items(ent);
    let movs = movements(ent);
    let mut acc: Vec<OutstandingRow> = Vec::new();
    for m in &movs {
        let kind = parse_kind(m);
        if !matches!(kind.as_str(), "issue" | "return" | "writeoff") { continue; }
        let emp_id = model::s(m.get("employeeId"));
        let item_id = parse_item_id(m);
        if emp_id.is_empty() || item_id.is_empty() { continue; }
        let idx = match acc.iter().position(|r| r.employee_id == emp_id && r.item_id == item_id) {
            Some(i) => i,
            None => {
                let it = item_list.iter().find(|i| model::s(i.get("id")) == item_id).cloned().unwrap_or_default();
                acc.push(OutstandingRow {
                    employee_id: emp_id.clone(), employee_name: model::s(m.get("employeeName")),
                    item_id: item_id.clone(), item_name: if model::s(m.get("itemName")).is_empty() { model::s(it.get("name")) } else { model::s(m.get("itemName")) },
                    unit: model::s(it.get("unit")), ..Default::default()
                });
                acc.len() - 1
            }
        };
        let row = &mut acc[idx];
        if row.employee_name.is_empty() { row.employee_name = model::s(m.get("employeeName")); }
        let qty = parse_qty(m);
        match kind.as_str() { "issue" => row.issued += qty, "return" => row.returned += qty, "writeoff" => row.written_off += qty, _ => {} }
        if kind == "issue" {
            if let Some(d) = dates::parse_date(&model::s(m.get("date"))) {
                if row.last_issue.map(|x| d > x).unwrap_or(true) { row.last_issue = Some(d); }
            }
        }
    }
    for row in acc.iter_mut() {
        row.outstanding = row.issued - row.returned - row.written_off;
        if let Some(last) = row.last_issue {
            if let Some(it) = item_list.iter().find(|i| model::s(i.get("id")) == row.item_id) {
                let p = model::i(it.get("periodMonths"), 0);
                if p > 0 { row.next_due = Some(dates::add_months(last, p as i32)); }
            }
        }
    }
    acc.retain(|r| r.issued > 0);
    acc.sort_by(|a, b| a.employee_name.cmp(&b.employee_name).then(a.item_name.cmp(&b.item_name)));
    acc
}

pub fn employee_name(ent: &Obj, employee_id: &str) -> Option<String> {
    let tab = find_tab_by_module(ent, "employees")?;
    for rv in model::arr(tab.get("rows")) {
        let r = rv.as_object()?;
        if model::s(r.get("id")) == employee_id {
            let fio = model::s(r.get("emp_fio"));
            return Some(if fio.trim().is_empty() { model::s(r.get("id")) } else { fio });
        }
    }
    None
}

/// Добавить или обновить номенклатуру. item: id (пусто для новой), name, category, unit, normQty, periodMonths, minStock, model, normBasis, notes.
pub fn save_item(ent: &mut Obj, mut item: Obj) -> Result<String, String> {
    let name = model::s(item.get("name")).trim().to_string();
    if name.is_empty() { return Err("Укажите наименование СИЗ".into()); }
    let period = model::i(item.get("periodMonths"), 0);
    if period < 0 { return Err("Срок носки не может быть отрицательным".into()); }
    if model::i(item.get("minStock"), 0) < 0 { return Err("Минимальный остаток не может быть отрицательным".into()); }
    let mut id = model::s(item.get("id"));
    if id.trim().is_empty() { id = model::new_id("ppeitem"); }
    item.insert("id".into(), Value::String(id.clone()));
    item.insert("name".into(), Value::String(name.clone()));
    if model::s(item.get("unit")).trim().is_empty() { item.insert("unit".into(), Value::String("шт".into())); }
    if model::s(item.get("normQty")).trim().is_empty() { item.insert("normQty".into(), Value::String("1".into())); }
    item.insert("periodMonths".into(), Value::Number(period.into()));
    item.insert("minStock".into(), Value::Number(model::i(item.get("minStock"), 0).into()));
    let existed = items(ent).iter().any(|i| model::s(i.get("id")) == id);
    let arr = items_arr(ent);
    if let Some(pos) = arr.iter().position(|v| model::s(v.get("id")) == id) { arr[pos] = Value::Object(item.clone()); } else { arr.push(Value::Object(item.clone())); }
    append_audit(ent, if existed { "update" } else { "create" }, "ppe", "СИЗ: номенклатура", &id, &name, if existed { "Изменена номенклатура СИЗ" } else { "Добавлена номенклатура СИЗ" }, vec![AuditChange::new("Наименование", "", name.clone())]);
    Ok(id)
}

pub fn delete_item(ent: &mut Obj, id: &str) -> Result<(), String> {
    if movements(ent).iter().any(|m| parse_item_id(m) == id) { return Err("Нельзя удалить номенклатуру, по которой есть движения. Сначала списанию/возврату подлежит вся история.".into()); }
    let before = items(ent).len();
    let name = find_item(ent, id).map(|i| model::s(i.get("name"))).unwrap_or_default();
    items_arr(ent).retain(|v| model::s(v.get("id")) != id);
    if items(ent).len() == before { return Err("Номенклатура не найдена".into()); }
    append_audit(ent, "delete", "ppe", "СИЗ: номенклатура", id, &name, "Удалена номенклатура СИЗ", vec![]);
    Ok(())
}

/// Провести движение СИЗ с контролем отрицательных остатков.
/// kind: receipt | issue | return | writeoff; date в формате ГГГГ-ММ-ДД или ДД.ММ.ГГГГ.
pub fn add_movement(ent: &mut Obj, kind: &str, date: &str, item_id: &str, qty: i64, employee_id: &str, document_no: &str, comment: &str) -> Result<String, String> {
    if !matches!(kind, "receipt" | "issue" | "return" | "writeoff") { return Err("Неизвестный вид операции".into()); }
    if qty <= 0 { return Err("Количество должно быть больше нуля".into()); }
    let d = dates::parse_date(date).ok_or_else(|| "Некорректная дата операции (нужно ДД.ММ.ГГГГ)".to_string())?;
    let item = find_item(ent, item_id).ok_or_else(|| "Не выбрано СИЗ из номенклатуры".to_string())?;
    let item_name = model::s(item.get("name"));
    let unit = model::s(item.get("unit"));
    let period = model::i(item.get("periodMonths"), 0);
    let (emp_id, emp_name) = if kind == "receipt" {
        (String::new(), String::new())
    } else {
        if employee_id.trim().is_empty() { return Err("Для этой операции выберите сотрудника".into()); }
        let name = employee_name(ent, employee_id).ok_or_else(|| "Сотрудник не найден".to_string())?;
        (employee_id.to_string(), name)
    };
    let mut due_date = String::new();
    match kind {
        "issue" => {
            let stock = stock_by_item(ent, item_id);
            if stock < qty { return Err(format!("Недостаточно СИЗ на складе: «{}» доступно {} {}, запрошено {}. Оформите приход.", item_name, stock, unit, qty)); }
            if period > 0 { due_date = dates::iso_date(dates::add_months(d, period as i32)); }
        }
        "return" | "writeoff" => {
            let out = outstanding_by(ent, employee_id, item_id);
            if out < qty { return Err(format!("У сотрудника {} числится только {} {} «{}», нельзя оформить {} {}.", emp_name, out, unit, item_name, kind_label(kind).to_lowercase(), qty)); }
        }
        _ => {}
    }
    let id = model::new_id("ppemov");
    let mut m = Map::new();
    m.insert("id".into(), Value::String(id.clone()));
    m.insert("date".into(), Value::String(dates::iso_date(d)));
    m.insert("kind".into(), Value::String(kind.into()));
    m.insert("itemId".into(), Value::String(item_id.into()));
    m.insert("itemName".into(), Value::String(item_name.clone()));
    m.insert("qty".into(), Value::Number(qty.into()));
    m.insert("unit".into(), Value::String(unit.clone()));
    m.insert("employeeId".into(), Value::String(emp_id.clone()));
    m.insert("employeeName".into(), Value::String(emp_name.clone()));
    if !due_date.is_empty() { m.insert("dueDate".into(), Value::String(due_date)); }
    m.insert("documentNo".into(), Value::String(document_no.trim().to_string()));
    m.insert("comment".into(), Value::String(comment.trim().to_string()));
    m.insert("createdAt".into(), Value::String(model::now_iso()));
    movements_arr(ent).push(Value::Object(m));
    let subject = if emp_name.is_empty() { format!("{}: {} {} «{}»", kind_label(kind), qty, unit, item_name) } else { format!("{}: {} {} «{}» — {}", kind_label(kind), qty, unit, item_name, emp_name) };
    append_audit(ent, "create", "ppe", "СИЗ: движения", &id, &subject, &subject, vec![AuditChange::new("Операция", "", format!("{} {} {}", kind_label(kind), qty, unit))]);
    Ok(id)
}

pub fn movement_by_id(ent: &Obj, id: &str) -> Option<Obj> { movements(ent).into_iter().find(|m| model::s(m.get("id")) == id) }

pub fn typical_items() -> Vec<Obj> {
    let basis = "Приказ Минтруда РФ от 29.10.2021 № 766н; № 767н (ЕТН), прил. № 2";
    let rows: [(&str, &str, &str, i64, i64); 11] = [
        ("Одежда специальная защитная", "Костюм для защиты от общих производственных загрязнений (куртка/брюки, 1 класс)", "шт", 1, 12),
        ("Одежда специальная защитная", "Костюм для защиты от пониженных температур (III климатический пояс, 2 класс)", "шт", 1, 24),
        ("Средства защиты ног", "Ботинки или сапоги для защиты от пониженных температур (III климатический пояс, 2 класс)", "пара", 1, 18),
        ("Средства защиты ног", "Полуботинки или ботинки для защиты от общих производственных загрязнений (1 класс)", "пара", 1, 12),
        ("Средства защиты рук", "Перчатки для защиты от механических воздействий (истирание, 1 класс)", "пара", 12, 12),
        ("Средства защиты рук", "Перчатки для защиты от пониженных температур (III климатический пояс, 2 класс)", "пара", 4, 12),
        ("Средства защиты головы", "Головной убор для защиты от пониженных температур: шапка", "шт", 1, 36),
        ("Средства защиты дерматологические", "Спрей-дезодорант защитного типа от биологических факторов (100 мл)", "фл.", 1, 1),
        ("Средства защиты дерматологические", "Крем защитного типа комбинированного действия (100 мл)", "фл.", 1, 1),
        ("Средства защиты дерматологические", "Мыло жидкое очищающего типа / смывающее средство (250 мл)", "фл.", 1, 1),
        ("Средства защиты дерматологические", "Крем регенерирующего (восстанавливающего) типа (100 мл)", "фл.", 1, 1),
    ];
    rows.iter().map(|(cat, name, unit, qty, months)| {
        let mut m = Map::new();
        m.insert("id".into(), Value::String(model::new_id("ppeitem")));
        m.insert("category".into(), Value::String((*cat).into()));
        m.insert("name".into(), Value::String((*name).into()));
        m.insert("unit".into(), Value::String((*unit).into()));
        m.insert("normQty".into(), Value::String(qty.to_string()));
        m.insert("periodMonths".into(), Value::Number((*months).into()));
        m.insert("minStock".into(), Value::Number(0.into()));
        m.insert("normBasis".into(), Value::String(basis.into()));
        m.insert("model".into(), Value::String(String::new()));
        m
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::catalog::Catalog;
    use crate::store::{self, Store};

    fn setup() -> (Store, Obj) {
        let dir = std::env::temp_dir().join(format!("ot_baza_ppe_{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut store = Store::open_at(Catalog::load_embedded(), dir).unwrap();
        store.update_active_entity(|ent| {
            let mut it = Map::new();
            it.insert("name".into(), Value::String("Каска защитная".into()));
            it.insert("unit".into(), Value::String("шт".into()));
            it.insert("periodMonths".into(), Value::Number(24.into()));
            it.insert("normQty".into(), Value::String("1".into()));
            save_item(ent, it).unwrap();
        }).unwrap();
        let ent = store.active_entity().unwrap();
        (store, ent)
    }

    #[test]
    fn receipt_issue_return_writeoff_keeps_nonnegative_stock() {
        let (mut store, _) = setup();
        store.update_active_entity(|ent| {
            let item = items(ent).into_iter().find(|i| model::s(i.get("name")) == "Каска защитная").unwrap();
            let iid = model::s(item.get("id"));
            let emp = { let t = store::find_tab_by_module(ent, "employees").unwrap(); model::arr(t.get("rows")).iter().find(|r| !model::s(r.get("emp_fio")).is_empty()).map(|r| model::s(r.get("id"))).unwrap() };
            assert!(add_movement(ent, "issue", "01.03.2026", &iid, 2, &emp, "1", "").is_err(), "выдача без прихода должна быть запрещена");
            add_movement(ent, "receipt", "2026-03-01", &iid, 10, "", "ПН-1", "Поставка").unwrap();
            assert_eq!(stock_by_item(ent, &iid), 10);
            add_movement(ent, "issue", "05.03.2026", &iid, 4, &emp, "В-1", "").unwrap();
            assert_eq!(stock_by_item(ent, &iid), 6);
            assert_eq!(outstanding_by(ent, &emp, &iid), 4);
            let out = outstanding_rows(ent).into_iter().find(|r| r.employee_id == emp && r.item_id == iid).unwrap();
            assert_eq!(out.outstanding, 4);
            assert_eq!(out.next_due, dates::parse_date("2028-03-05"));
            assert!(add_movement(ent, "return", "06.03.2026", &iid, 5, &emp, "", "").is_err(), "нельзя вернуть больше выданного");
            add_movement(ent, "return", "06.03.2026", &iid, 1, &emp, "В-1", "Возврат").unwrap();
            assert_eq!(stock_by_item(ent, &iid), 7);
            assert_eq!(outstanding_by(ent, &emp, &iid), 3);
            add_movement(ent, "writeoff", "07.03.2026", &iid, 2, &emp, "А-1", "Повреждена").unwrap();
            assert_eq!(stock_by_item(ent, &iid), 7);
            assert_eq!(outstanding_by(ent, &emp, &iid), 1);
            assert!(add_movement(ent, "writeoff", "07.03.2026", &iid, 2, &emp, "", "").is_err());
            assert!(add_movement(ent, "receipt", "bad-date", &iid, 1, "", "", "").is_err());
            assert!(add_movement(ent, "receipt", "2026-03-01", &iid, 0, "", "", "").is_err());
            // нельзя удалить номенклатуру с историей
            assert!(delete_item(ent, &iid).is_err());
            let rows = stock_rows(ent);
            let r = rows.iter().find(|r| r.item_id == iid).unwrap();
            assert_eq!((r.received, r.issued, r.returned, r.written_off, r.stock), (10, 4, 1, 2, 7));
        }).unwrap();
    }
}