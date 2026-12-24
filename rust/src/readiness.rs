use crate::catalog::Catalog;
use crate::model::{self, Obj};

#[derive(Debug, Clone)]
pub struct ReadinessItem {
    pub title: String,
    pub status: String, // ok / warn / bad
    pub detail: String,
}

pub fn build_readiness(ent: &Obj, catalog: &Catalog) -> Vec<ReadinessItem> {
    let mut items = Vec::new();
    let profile = model::obj(ent.get("profile"));
    let name = model::s(profile.get("shortName"));
    items.push(ReadinessItem {
        title: "Профиль организации".into(),
        status: if name.trim().is_empty() { "bad".into() } else { "ok".into() },
        detail: if name.trim().is_empty() { "Не заполнено краткое наименование".into() } else { format!("Организация: {}", name) },
    });

    let tabs = model::arr(ent.get("tabs"));
    for m in &catalog.modules {
        let tab = tabs.iter().find(|t| model::s(t.get("moduleId")) == m.id).and_then(|v| v.as_object());
        let rows = tab.map(|t| model::arr(t.get("rows")).len()).unwrap_or(0);
        let (status, detail) = if tab.is_none() {
            ("warn".into(), "Вкладка модуля не найдена".into())
        } else if rows == 0 {
            ("warn".into(), "Нет данных".into())
        } else {
            ("ok".into(), format!("Записей: {}", rows))
        };
        items.push(ReadinessItem { title: m.title.clone(), status, detail });
    }

    // basic checks
    let has_employees = tabs.iter().any(|t| model::s(t.get("moduleId")) == "employees" && model::arr(t.get("rows")).len() > 0);
    items.push(ReadinessItem {
        title: "Список работников".into(),
        status: if has_employees { "ok".into() } else { "bad".into() },
        detail: if has_employees { "Заполнен".into() } else { "Нужно внести работников".into() },
    });

    let has_sout = tabs.iter().any(|t| model::s(t.get("moduleId")) == "sout" && model::arr(t.get("rows")).len() > 0);
    items.push(ReadinessItem {
        title: "СОУТ".into(),
        status: if has_sout { "ok".into() } else { "warn".into() },
        detail: if has_sout { "Данные по СОУТ есть".into() } else { "Нет данных по СОУТ".into() },
    });
    items
}
