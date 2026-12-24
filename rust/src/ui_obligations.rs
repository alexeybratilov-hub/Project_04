use crate::app::OtApp;
use crate::dates;
use crate::model::{self, Obj};
use crate::obligations_engine as oe;
use eframe::egui;

pub struct ObligationsUi {
    pub filter: String,
    pub event_employee: String,
    pub event_type: String,
    pub event_date: String,
    pub search: String,
    pub selected_obligation: Option<String>,
}

impl Default for ObligationsUi {
    fn default() -> Self {
        Self { filter: "all".into(), event_employee: String::new(), event_type: "hire".into(), event_date: dates::fmt_date(dates::today()), search: String::new(), selected_obligation: None }
    }
}

impl OtApp {
    pub(crate) fn ui_obligations(&mut self, ui: &mut egui::Ui) {
        ui.heading("Обязательства по работникам");
        ui.label("События (приём, перевод, увольнение, несчастный случай) порождают требования по правилам каталога с учётом должности и класса СОУТ.");
        ui.separator();
        let ent = match self.active_entity() { Some(e) => e, None => { ui.label("Нет активной организации."); return; } };
        let mut employees: Vec<(String, String)> = Vec::new();
        if let Some(tab) = oe::find_tab_by_module(&ent, "employees") {
            for r in model::arr(tab.get("rows")) {
                let o = model::obj(Some(&r));
                let id = model::s(o.get("id"));
                let fio = model::s(o.get("emp_fio"));
                employees.push((id.clone(), if fio.is_empty() { id } else { fio }));
            }
        }
        // ---- Регистрация события ----
        ui.group(|ui| {
            ui.strong("Зарегистрировать событие");
            ui.horizontal_wrapped(|ui| {
                ui.label("Работник:");
                let cur_emp = employees.iter().find(|(id, _)| *id == self.obl_ui.event_employee).map(|(_, f)| f.clone()).unwrap_or_else(|| "— выберите —".into());
                egui::ComboBox::from_id_salt("obl_emp_combo").width(260.0).selected_text(cur_emp).show_ui(ui, |ui| {
                    for (id, fio) in &employees {
                        if ui.selectable_label(self.obl_ui.event_employee == *id, fio).clicked() { self.obl_ui.event_employee = id.clone(); }
                    }
                });
                ui.label("Событие:");
                let events = [("hire", "Приём на работу"), ("transfer", "Перевод"), ("dismissal", "Увольнение"), ("incident", "Несчастный случай")];
                let cur_ev = events.iter().find(|(k, _)| *k == self.obl_ui.event_type).map(|(_, v)| *v).unwrap_or("Приём на работу");
                egui::ComboBox::from_id_salt("obl_event_combo").selected_text(cur_ev).show_ui(ui, |ui| {
                    for (k, label) in events { if ui.selectable_label(self.obl_ui.event_type == k, label).clicked() { self.obl_ui.event_type = k.to_string(); } }
                });
                ui.label("Дата:");
                ui.add(egui::TextEdit::singleline(&mut self.obl_ui.event_date).desired_width(90.0));
                if ui.button("Зарегистрировать").clicked() {
                    if let Some(d) = dates::parse_date(&self.obl_ui.event_date) {
                        if self.obl_ui.event_employee.is_empty() { self.set_status("Выберите работника"); }
                        else {
                            let emp_id = self.obl_ui.event_employee.clone();
                            let ev_type = self.obl_ui.event_type.clone();
                            let cat = self.store.catalog.clone();
                            let mut created: Vec<String> = Vec::new();
                            let mut err: Option<String> = None;
                            let res = self.store.update_active_entity(|ent| {
                                match oe::register_event(ent, &cat, &emp_id, &ev_type, d) {
                                    Ok(ids) => {
                                        let name = oe::employee_name(ent, &emp_id);
                                        crate::audit::append_audit(ent, "obligation", "", "", &emp_id, &name, &format!("Событие «{}»: создано требований — {}", oe::event_label(&ev_type), ids.len()), vec![]);
                                        created = ids;
                                    }
                                    Err(e) => { err = Some(e); }
                                }
                            });
                            match (res, err) {
                                (Ok(_), None) => self.set_status(format!("Событие зарегистрировано, требований: {}", created.len())),
                                (_, Some(e)) => self.set_status(format!("Ошибка: {}", e)),
                                (Err(e), _) => self.set_status(format!("Ошибка: {}", e)),
                            }
                        }
                    } else { self.set_status("Неверная дата. Формат: ДД.ММ.ГГГГ или ГГГГ-ММ-ДД"); }
                }
            });
            if employees.is_empty() { ui.colored_label(egui::Color32::from_rgb(180,120,0), "В модуле «Сотрудники» нет работников — добавьте их в таблице."); }
        });

        // ---- Сводка и фильтры ----
        let today = dates::today();
        let all_obs = model::arr(ent.get("employeeObligations"));
        let total = all_obs.len();
        let done = all_obs.iter().filter(|o| model::s(o.get("status")) == "done").count();
        let skipped = all_obs.iter().filter(|o| model::s(o.get("status")) == "skipped").count();
        let pending: Vec<Obj> = all_obs.iter().filter(|o| model::s(o.get("status")) == "pending").map(|o| model::obj(Some(o))).collect();
        let overdue = pending.iter().filter(|o| oe::days_left(o, today) < 0).count();
        let due_soon = pending.iter().filter(|o| { let d = oe::days_left(o, today); d >= 0 && d <= 7 }).count();
        ui.horizontal_wrapped(|ui| {
            egui::Frame::group(ui.style()).show(ui, |ui| { ui.vertical(|ui| { ui.label("Всего"); ui.heading(format!("{}", total)); }); });
            egui::Frame::group(ui.style()).show(ui, |ui| { ui.vertical(|ui| { ui.label("В работе"); ui.heading(format!("{}", pending.len())); }); });
            egui::Frame::group(ui.style()).show(ui, |ui| { ui.vertical(|ui| { ui.label("Просрочено"); ui.colored_label(egui::Color32::RED, format!("{}", overdue)); }); });
            egui::Frame::group(ui.style()).show(ui, |ui| { ui.vertical(|ui| { ui.label("Срок ≤ 7 дн."); ui.colored_label(egui::Color32::from_rgb(190, 120, 0), format!("{}", due_soon)); }); });
            egui::Frame::group(ui.style()).show(ui, |ui| { ui.vertical(|ui| { ui.label("Выполнено"); ui.colored_label(egui::Color32::DARK_GREEN, format!("{}", done)); }); });
            if skipped > 0 { ui.label(format!("Пропущено: {}", skipped)); }
        });
        ui.horizontal(|ui| {
            for (k, label) in [("all", "Все"), ("pending", "В работе"), ("overdue", "Просроченные"), ("done", "Выполненные"), ("skipped", "Пропущенные")] {
                if ui.selectable_label(self.obl_ui.filter == k, label).clicked() { self.obl_ui.filter = k.to_string(); }
            }
            ui.separator();
            ui.label("Поиск:"); ui.add(egui::TextEdit::singleline(&mut self.obl_ui.search).desired_width(220.0));
        });
        ui.separator();

        let q = self.obl_ui.search.trim().to_lowercase();
        let mut ids: Vec<String> = Vec::new();
        for o in &pending {
            ids.push(model::s(o.get("id")));
        }
        // Соберём строки под фильтр, включая выполненные
        let mut rows_to_show: Vec<(usize, Obj)> = all_obs.iter().enumerate().filter_map(|(i, v)| {
            let o = v.as_object()?.clone();
            let status = model::s(o.get("status"));
            let days = oe::days_left(&o, today);
            let pass_filter = match self.obl_ui.filter.as_str() {
                "pending" => status == "pending",
                "done" => status == "done",
                "skipped" => status == "skipped",
                "overdue" => status == "pending" && days < 0,
                _ => true,
            };
            if !pass_filter { return None; }
            if !q.is_empty() {
                let emp = oe::employee_name(&ent, &model::s(o.get("employeeRowId")));
                let hay = format!("{} {} {} {}", model::s(o.get("title")), emp, model::s(o.get("legalBasis")), model::s(o.get("requirementId"))).to_lowercase();
                if !hay.contains(&q) { return None; }
            }
            Some((i, o))
        }).collect();
        rows_to_show.sort_by_key(|(_, o)| {
            let st = model::s(o.get("status"));
            if st == "pending" { (0, oe::days_left(o, today)) } else { (1, i64::MAX) }
        });
        ui.label(format!("Показано: {} из {}", rows_to_show.len(), total));

        let mut action_complete: Option<String> = None;
        let mut action_reopen: Option<String> = None;
        let mut action_skip: Option<String> = None;
        let mut action_generate: Option<Obj> = None;
        let mut action_select: Option<String> = None;

        egui::ScrollArea::both().auto_shrink([false, false]).show(ui, |ui| {
            egui::Grid::new("obligations_grid").striped(true).min_col_width(70.0).show(ui, |ui| {
                ui.strong("Работник"); ui.strong("Требование"); ui.strong("Модуль"); ui.strong("Срок"); ui.strong("Статус"); ui.strong("Основание"); ui.strong("Действия"); ui.end_row();
                for (_i, o) in &rows_to_show {
                    let status = model::s(o.get("status"));
                    let emp = oe::employee_name(&ent, &model::s(o.get("employeeRowId")));
                    ui.label(emp);
                    ui.label(model::s(o.get("title"))).on_hover_text(format!("id: {}\nсобытие: {}", model::s(o.get("id")), oe::event_label(&model::s(o.get("eventType")))));
                    ui.label(self.module_title(&model::s(o.get("moduleId"))));
                    ui.label(oe::due_label(&model::s(o.get("dueDate"))));
                    let label = oe::status_label(o, today);
                    let color = if status == "done" { egui::Color32::DARK_GREEN } else if status == "skipped" { egui::Color32::GRAY } else if oe::days_left(o, today) < 0 { egui::Color32::RED } else if oe::days_left(o, today) <= 7 { egui::Color32::from_rgb(190, 120, 0) } else { egui::Color32::from_rgb(40, 100, 170) };
                    ui.colored_label(color, label);
                    ui.label(model::s(o.get("legalBasis")));
                    ui.horizontal(|ui| {
                        let oid = model::s(o.get("id"));
                        if status == "pending" {
                            if ui.small_button("Выполнить").clicked() { action_complete = Some(oid.clone()); }
                            if ui.small_button("Пропустить").clicked() { action_skip = Some(oid.clone()); }
                        } else if status == "done" || status == "skipped" {
                            if ui.small_button("Вернуть").clicked() { action_reopen = Some(oid.clone()); }
                        }
                        if !model::s(o.get("templateId")).is_empty() {
                            if ui.small_button("Документ").on_hover_text("Сформировать DOCX по шаблону требования").clicked() { action_generate = Some(o.clone()); }
                        }
                    });
                    ui.end_row();
                }
            });
            if rows_to_show.is_empty() { ui.label("Нет обязательств по выбранному фильтру."); }
        });

        if let Some(oid) = action_complete {
            let mut new_count = 0usize;
            let res = self.store.update_active_entity(|ent| {
                let emp_id = model::arr(ent.get("employeeObligations")).iter().find_map(|o| { let oo = o.as_object()?; if model::s(oo.get("id")) == oid { Some(model::s(oo.get("employeeRowId"))) } else { None } }).unwrap_or_default();
                if let Some(created) = oe::complete_obligation(ent, &oid, dates::today()) {
                    new_count = created.len();
                    let emp = oe::employee_name(ent, &emp_id);
                    crate::audit::append_audit(ent, "obligation", "", "", &emp_id, &emp, "Обязательство выполнено", vec![]);
                }
            });
            match res { Ok(_) => self.set_status(if new_count > 0 { format!("Выполнено; создано следующее периодическое требование ({})", new_count) } else { "Обязательство выполнено".into() }), Err(e) => self.set_status(format!("Ошибка: {}", e)) }
        }
        if let Some(oid) = action_skip {
            let res = self.store.update_active_entity(|ent| {
                oe::skip_obligation(ent, &oid, "Пропущено пользователем");
                crate::audit::append_audit(ent, "obligation", "", "", "", "", "Обязательство пропущено", vec![]);
            });
            match res { Ok(_) => self.set_status("Обязательство пропущено"), Err(e) => self.set_status(format!("Ошибка: {}", e)) }
        }
        if let Some(oid) = action_reopen {
            let res = self.store.update_active_entity(|ent| {
                oe::reopen_obligation(ent, &oid);
                crate::audit::append_audit(ent, "obligation", "", "", "", "", "Обязательство возвращено в работу", vec![]);
            });
            match res { Ok(_) => self.set_status("Обязательство возвращено в работу"), Err(e) => self.set_status(format!("Ошибка: {}", e)) }
        }
        if let Some(o) = action_generate {
            let template_id = model::s(o.get("templateId"));
            let emp_id = model::s(o.get("employeeRowId"));
            self.generate_document_from_row(&template_id, &emp_id, Some(dates::today()));
        }
        let _ = action_select;
    }

}
