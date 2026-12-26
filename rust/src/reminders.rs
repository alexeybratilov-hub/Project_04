use crate::catalog::Catalog;
use crate::dates;
use crate::medical;
use crate::model::{self, Obj};
use crate::obligations;
use crate::obligations_engine;
use crate::ppe;
use crate::sout;
use chrono::NaiveDate;

#[derive(Debug, Clone)]
pub struct Reminder {
    pub id: String,
    pub kind: String, // ppe | mo | pso | sout | obligation | deadline
    pub title: String,
    pub detail: String,
    pub due: Option<NaiveDate>,
    pub days_left: Option<i64>,
    pub status: String, // overdue | soon | attention
    pub employee_id: String,
    pub row_id: String,
}

fn status_for(days: i64) -> &'static str { if days < 0 { "overdue" } else { "soon" } }

/// Все актуальные напоминания: СИЗ, МО/ПСО, СОУТ, обязательства и сроки из таблиц.
pub fn collect_reminders(ent: &Obj, catalog: &Catalog, today: NaiveDate) -> Vec<Reminder> {
    let mut out: Vec<Reminder> = Vec::new();

    // СИЗ: плановая следующая выдача по выданному и невозвращённому.
    for r in ppe::outstanding_rows(ent) {
        if r.outstanding <= 0 { continue; }
        if let Some(due) = r.next_due {
            let days = (due - today).num_days();
            if days <= 30 {
                out.push(Reminder {
                    id: format!("ppe:{}:{}:{}", r.employee_id, r.item_id, dates::iso_date(due)),
                    kind: "ppe".into(),
                    title: format!("СИЗ: плановая выдача — {}", r.item_name),
                    detail: format!("{}: на руках {} {}; последняя выдача {}; следующая выдача {}", r.employee_name, r.outstanding, r.unit, r.last_issue.map(dates::fmt_date).unwrap_or_default(), dates::fmt_date(due)),
                    due: Some(due), days_left: Some(days), status: status_for(days).into(),
                    employee_id: r.employee_id, row_id: r.item_id,
                });
            }
        }
    }

    // Медосмотры и ПСО.
    for m in medical::med_rows(ent, today) {
        for (kind, st, period) in [("mo", &m.mo_status, m.mo_period_months), ("pso", &m.pso_status, 60)] {
            let label = if kind == "mo" { "Медосмотр" } else { "Психиатрическое освидетельствование" };
            match st.code.as_str() {
                "overdue" | "soon" | "referral_overdue" | "referral" => {
                    if let Some(due) = st.due {
                        let days = (due - today).num_days();
                        if days <= 30 {
                            let title = if st.code == "referral" || st.code == "referral_overdue" { format!("{}: направление не закрыто — {}", label, m.fio) } else { format!("{}: срок — {}", label, m.fio) };
                            out.push(Reminder {
                                id: format!("{}:{}:{}", kind, m.employee_id, dates::iso_date(due)), kind: kind.into(),
                                title, detail: format!("{}; должность: {}; периодичность: {}", st.label, m.position, if period > 0 { format!("{} мес.", period) } else { "—".into() }),
                                due: Some(due), days_left: Some(days), status: status_for(days).into(), employee_id: m.employee_id.clone(), row_id: m.employee_id.clone(),
                            });
                        }
                    } else {
                        out.push(Reminder {
                            id: format!("{}:{}:attention", kind, m.employee_id), kind: kind.into(), title: format!("{}: {} — {}", label, st.label, m.fio),
                            detail: format!("Требуется оформить направление; должность: {}", m.position),
                            due: None, days_left: None, status: "attention".into(), employee_id: m.employee_id.clone(), row_id: m.employee_id.clone(),
                        });
                    }
                }
                "required" => {
                    out.push(Reminder {
                        id: format!("{}:{}:required", kind, m.employee_id), kind: kind.into(), title: format!("{}: требуется направление — {}", label, m.fio),
                        detail: format!("{}; должность: {}; периодичность: {}", st.label, m.position, if period > 0 { format!("{} мес.", period) } else { "—".into() }),
                        due: None, days_left: None, status: "attention".into(), employee_id: m.employee_id.clone(), row_id: m.employee_id.clone(),
                    });
                }
                _ => {}
            }
        }
    }

    // СОУТ.
    for s in sout::sout_rows(ent, today) {
        match s.status.code.as_str() {
            "overdue" | "soon" => {
                if let Some(due) = s.status.due {
                    let days = (due - today).num_days();
                    if days <= 30 {
                        out.push(Reminder {
                            id: format!("sout:{}:{}", s.employee_id, dates::iso_date(due)), kind: "sout".into(),
                            title: format!("СОУТ: срок очередной оценки — {}", s.position),
                            detail: format!("{}; класс условий труда: {}; карта СОУТ: {}; следующая оценка {}", s.fio, if s.work_class.is_empty() { "—" } else { &s.work_class }, if s.sout_card.is_empty() { "—" } else { &s.sout_card }, dates::fmt_date(due)),
                            due: Some(due), days_left: Some(days), status: status_for(days).into(), employee_id: s.employee_id.clone(), row_id: s.employee_id,
                        });
                    }
                }
            }
            "no_date" => out.push(Reminder {
                id: format!("sout:{}:nodate", s.employee_id), kind: "sout".into(), title: format!("СОУТ: не указана дата оценки — {}", s.position),
                detail: format!("{}; класс: {}; карта СОУТ: {}. Заполните дату оценки/следующей СОУТ в штатном расписании.", s.fio, if s.work_class.is_empty() { "—" } else { &s.work_class }, if s.sout_card.is_empty() { "—" } else { &s.sout_card }),
                due: None, days_left: None, status: "attention".into(), employee_id: s.employee_id.clone(), row_id: s.employee_id,
            }),
            _ => {}
        }
    }

    // Обязательства по событиям работников.
    for ov in model::arr(ent.get("employeeObligations")) {
        let o = model::obj(Some(&ov));
        if model::s(o.get("status")) != "pending" { continue; }
        let days = obligations_engine::days_left(&o, today);
        if days <= 30 {
            let due = dates::parse_date(&model::s(o.get("dueDate")));
            let title = model::s(o.get("title"));
            let emp = obligations_engine::employee_name(ent, &model::s(o.get("employeeId")));
            out.push(Reminder {
                id: format!("obl:{}", model::s(o.get("id"))), kind: "obligation".into(),
                title: format!("Обязательство: {}", title),
                detail: format!("{}; срок {}", if emp.is_empty() { "—".to_string() } else { emp }, dates::fmt_date(due.unwrap_or(today))),
                due, days_left: Some(days), status: status_for(days).into(), employee_id: model::s(o.get("employeeId")), row_id: model::s(o.get("id")),
            });
        }
    }

    // Сроки из таблиц (колонки-даты «Следующий/Срок/…» и контролируемые сроки).
    // Колонки, уже обработанные специализированными движками выше, пропускаем, чтобы не дублировать напоминания.
    let handled = ["emp_mo_next_date", "emp_pso_next_date", "pos_sout_next_date", "med_next_date", "ppe_next_date", "fac_next_date"];
    for d in obligations::collect_deadlines(ent, catalog) {
        if handled.contains(&d.column_id.as_str()) { continue; }
        if d.status != "overdue" && d.status != "soon" { continue; }
        if let Some(next) = d.next_date {
            out.push(Reminder {
                id: format!("dl:{}:{}:{}", d.tab_id, d.row_id, d.column_id), kind: "deadline".into(),
                title: format!("Срок: {} — {}", d.module_title, d.column_name),
                detail: format!("{}; следующий срок {}", d.row_name, dates::fmt_date(next)),
                due: Some(next), days_left: d.days_left, status: d.status.clone(), employee_id: String::new(), row_id: d.row_id,
            });
        }
    }

    out.sort_by(|a, b| {
        fn rank(s: &str) -> i32 { match s { "overdue" => 0, "soon" => 1, _ => 2 } }
        rank(&a.status).cmp(&rank(&b.status)).then(a.days_left.unwrap_or(9999).cmp(&b.days_left.unwrap_or(9999))).then(a.title.cmp(&b.title))
    });
    out
}

pub fn counts(reminders: &[Reminder]) -> (usize, usize, usize) {
    let overdue = reminders.iter().filter(|r| r.status == "overdue").count();
    let soon = reminders.iter().filter(|r| r.status == "soon").count();
    let attention = reminders.iter().filter(|r| r.status == "attention").count();
    (overdue, soon, attention)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::catalog::Catalog;
    use crate::store::{self, Store};
    use serde_json::json;

    #[test]
    fn reminds_about_ppe_medical_and_sout() {
        let today = dates::today();
        let dir = std::env::temp_dir().join(format!("ot_baza_rem_{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut store = Store::open_at(Catalog::load_embedded(), dir).unwrap();
        let input_date = dates::add_days(dates::add_months(today, -12), 5);
        let prev_med = dates::add_days(dates::add_months(today, -24), 5);
        let sout_date = dates::add_days(dates::add_months(today, -60), 5);
        store.update_active_entity(|ent| {
            let pid = { let t = store::find_tab_by_module(ent, "staffing").unwrap(); model::s(t.get("id")) };
            store::find_tab_mut(ent, &pid).unwrap().insert("rows".into(), json!([
                {"id":"p1","pos_title":"Техник","pos_category":"Рабочий","pos_factors":"9","pos_mo_period":"1 раз в 2 года","pos_psych":"11","pos_sout_class":"3.1","pos_sout_card":"152026","pos_sout_date":dates::iso_date(sout_date)}
            ]));
            let eid = { let t = store::find_tab_by_module(ent, "employees").unwrap(); model::s(t.get("id")) };
            store::find_tab_mut(ent, &eid).unwrap().insert("rows".into(), json!([
                {"id":"e1","emp_fio":"Иванов Иван Иванович","emp_position":"Техник","emp_hire_date":dates::iso_date(dates::add_months(today, -40)),"emp_mo_type":"нет","emp_pso":"","emp_status":"Работает"}
            ]));
            let item = json!({"name":"Каска","category":"Средства защиты головы","unit":"шт","periodMonths":12,"normQty":"1"});
            let iid = ppe::save_item(ent, item.as_object().unwrap().clone()).unwrap();
            ppe::add_movement(ent, "receipt", &dates::iso_date(input_date), &iid, 2, "", "", "").unwrap();
            ppe::add_movement(ent, "issue", &dates::iso_date(input_date), &iid, 1, "e1", "", "").unwrap();
            // осмотр был 23 месяца назад при периодичности 24 → срок через 1 месяц (soon)
            let pso_sout = store::find_tab_by_module(ent, "staffing").unwrap();
            let _ = pso_sout;
            medical::mark_exam(ent, "e1", "mo", prev_med, "годен", None).unwrap();
        }).unwrap();
        let ent = store.active_entity().unwrap();
        let catalog = Catalog::load_embedded();
        let rem = collect_reminders(&ent, &catalog, today);
        assert!(rem.iter().any(|r| r.kind == "ppe" && r.status == "soon"), "{:?}", rem.iter().map(|r| (&r.kind, &r.status, &r.title)).collect::<Vec<_>>());
        assert!(rem.iter().any(|r| r.kind == "mo" && r.status == "soon"), "{:?}", rem.iter().map(|r| (&r.kind, &r.status, &r.title)).collect::<Vec<_>>());
        assert!(rem.iter().any(|r| r.kind == "pso" && r.status == "attention"));
        assert!(rem.iter().any(|r| r.kind == "sout" && r.status == "soon"));
    }
}