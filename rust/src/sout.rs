use crate::dates;
use crate::medical::{deadline_status, MedStatus};
use crate::model::{self, Obj};
use crate::obligations_engine::find_tab_by_module;
use chrono::NaiveDate;

#[derive(Debug, Clone, Default)]
pub struct SoutRow {
    pub employee_id: String,
    pub fio: String,
    pub position: String,
    pub position_id: String,
    pub dept: String,
    pub category: String,
    pub work_class: String,
    pub factors: String,
    pub sout_card: String,
    pub risk_card: String,
    pub sout_date: Option<NaiveDate>,
    pub sout_next: Option<NaiveDate>,
    pub guarantees: String,
    pub status: MedStatus,
}

fn clean(s: &str) -> String { s.replace(['\u{00a0}', '\n', '\r', '\t'], " ").split_whitespace().collect::<Vec<_>>().join(" ") }
fn norm(s: &str) -> String { clean(s).to_lowercase().replace('ё', "е") }

fn auto_guarantees(work_class: &str) -> String {
    let c = norm(work_class);
    if c.starts_with("3.") {
        return "Гарантии при вредных условиях труда: сокращённая продолжительность рабочего времени (ст. 92 ТК РФ), ежегодный дополнительный оплачиваемый отпуск (ст. 117 ТК РФ), повышенная оплата труда (ст. 147 ТК РФ), молоко или лечебно-профилактическое питание (приказ Минтруда № 29н)".into();
    }
    if c.starts_with('4') {
        return "Опасные условия труда: гарантии по ст. 92, 117, 147 ТК РФ; работа в опасных условиях допускается только при наличии СИЗ и заключения врача".into();
    }
    String::new()
}

/// Сводка СОУТ/гарантий по сотрудникам на основе штатного расписания (лист ДАННЫЕ).
pub fn sout_rows(ent: &Obj, today: NaiveDate) -> Vec<SoutRow> {
    let staff = match find_tab_by_module(ent, "staffing") { Some(t) => t, None => return vec![] };
    let positions = model::arr(staff.get("rows"));
    let find_pos = |post: &str| -> Option<Obj> {
        let want = norm(post);
        positions.iter().filter_map(|v| v.as_object()).find(|r| norm(&model::s(r.get("pos_title"))) == want).cloned()
    };
    let emp_tab = match find_tab_by_module(ent, "employees") { Some(t) => t, None => return vec![] };
    let mut out = Vec::new();
    for rv in model::arr(emp_tab.get("rows")) {
        let r = match rv.as_object() { Some(x) => x, None => continue };
        let fio = model::s(r.get("emp_fio"));
        if clean(&fio).is_empty() { continue; }
        let post = model::s(r.get("emp_position"));
        let rule = find_pos(&post).unwrap_or_default();
        let work_class = clean(&model::s(rule.get("pos_sout_class")));
        let factors = clean(&model::s(rule.get("pos_factors")));
        let sout_card = clean(&model::s(rule.get("pos_sout_card")));
        let risk_card = clean(&model::s(rule.get("pos_risk_card")));
        let sout_date = dates::parse_date(&model::s(rule.get("pos_sout_date")));
        let stored_next = dates::parse_date(&model::s(rule.get("pos_sout_next_date")));
        let sout_next = stored_next.or_else(|| sout_date.map(|d| dates::add_months(d, 60)));
        let has_sout = !work_class.is_empty() || crate::tags::has_program_value(&factors) || !sout_card.is_empty() || sout_date.is_some() || stored_next.is_some();
        let status = if !has_sout { MedStatus { code: "not_required".into(), label: "СОУТ не требуется / нет данных".into(), ..Default::default() } }
            else if let Some(due) = sout_next { deadline_status(due, today) }
            else { MedStatus { code: "no_date".into(), label: "Нет даты оценки СОУТ".into(), ..Default::default() } };
        let mut guarantees = clean(&model::s(rule.get("pos_guarantees")));
        if guarantees.is_empty() { guarantees = auto_guarantees(&work_class); }
        out.push(SoutRow {
            employee_id: model::s(r.get("id")), fio, position: post, position_id: model::s(rule.get("id")),
            dept: model::s(r.get("emp_dept")), category: clean(&model::s(rule.get("pos_category"))),
            work_class, factors, sout_card, risk_card, sout_date, sout_next, guarantees, status,
        });
    }
    out.sort_by(|a, b| a.fio.cmp(&b.fio));
    out
}

/// Строки листа «СОУТ и вредные факторы» (произвольные записи о факторах/рабочих местах).
pub fn factor_records(ent: &Obj) -> Vec<Obj> {
    find_tab_by_module(ent, "sout").map(|t| model::arr(t.get("rows")).iter().filter_map(|v| v.as_object().cloned()).collect()).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::catalog::Catalog;
    use crate::store::{self, Store};
    use serde_json::json;

    #[test]
    fn derives_sout_status_and_guarantees() {
        let dir = std::env::temp_dir().join(format!("ot_baza_sout_{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut store = Store::open_at(Catalog::load_embedded(), dir).unwrap();
        store.update_active_entity(|ent| {
            let ptab = store::find_tab_by_module(ent, "staffing").unwrap(); let pid = model::s(ptab.get("id"));
            store::find_tab_mut(ent, &pid).unwrap().insert("rows".into(), json!([
                {"id":"pos1","pos_title":"Техник","pos_category":"Рабочий","pos_factors":"9","pos_sout_class":"3.1","pos_sout_card":"152026","pos_risk_card":"15-R","pos_sout_date":"2026-01-15","pos_sout_next_date":"2031-01-15"}
            ]));
            let etab = store::find_tab_by_module(ent, "employees").unwrap(); let eid = model::s(etab.get("id"));
            store::find_tab_mut(ent, &eid).unwrap().insert("rows".into(), json!([
                {"id":"e1","emp_fio":"Иванов Иван Иванович","emp_position":"Техник","emp_dept":"Цех"},
                {"id":"e2","emp_fio":"Петров Пётр Петрович","emp_position":"Неизвестная","emp_dept":"Офис"}
            ]));
        }).unwrap();
        let ent = store.active_entity().unwrap();
        let rows = sout_rows(&ent, dates::parse_date("2026-11-10").unwrap());
        let r = rows.iter().find(|r| r.employee_id == "e1").unwrap();
        assert_eq!(r.work_class, "3.1"); assert_eq!(r.sout_card, "152026"); assert_eq!(r.risk_card, "15-R");
        assert_eq!(r.status.code, "ok");
        assert!(r.guarantees.contains("ст. 117"));
        let n = rows.iter().find(|r| r.employee_id == "e2").unwrap();
        assert_eq!(n.status.code, "not_required");
    }
}