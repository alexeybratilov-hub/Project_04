use crate::app::{OtApp, Screen};
use crate::dates;
use crate::medical;
use crate::model::{self, Obj};
use crate::reminders;
use crate::sout;
use eframe::egui;
use serde_json::Value;

#[derive(Default, Clone)]
pub struct MedAction {
    pub mode: String, // referral | exam
    pub kind: String, // mo | pso
    pub employee_id: String,
    pub employee_name: String,
    pub date: String,
    pub result: String,
    pub next_override: String,
}

pub struct HealthUi {
    pub med_sub: String,
    pub med_filter: String,
    pub med_action: Option<MedAction>,
    pub med_form_error: String,
    pub sout_filter: String,
    pub rem_filter: String,
}

impl Default for HealthUi {
    fn default() -> Self {
        Self { med_sub: "control".into(), med_filter: String::new(), med_action: None, med_form_error: String::new(), sout_filter: String::new(), rem_filter: String::new() }
    }
}

fn status_color(code: &str) -> egui::Color32 {
    match code {
        "overdue" | "referral_overdue" => egui::Color32::RED,
        "soon" | "referral" => egui::Color32::from_rgb(200, 120, 0),
        "ok" => egui::Color32::DARK_GREEN,
        "required" | "no_date" => egui::Color32::from_rgb(160, 80, 0),
        _ => egui::Color32::GRAY,
    }
}

fn status_text(code: &str) -> &'static str {
    match code {
        "overdue" => "ПРОСРОЧЕНО",
        "soon" => "СКОРО",
        "ok" => "ОК",
        "required" => "ТРЕБУЕТСЯ",
        "referral" => "НАПРАВЛЕНИЕ ВЫДАНО",
        "referral_overdue" => "НАПРАВЛЕНИЕ НЕ ЗАКРЫТО",
        "no_date" => "НЕТ ДАТЫ",
        "not_required" => "НЕ ТРЕБУЕТСЯ",
        _ => "—",
    }
}

impl OtApp {
    pub(crate) fn ui_med(&mut self, ui: &mut egui::Ui) {
        let ent = match self.active_entity() { Some(e) => e, None => { ui.label("Нет активной организации."); return; } };
        let today = dates::today();
        let rows = medical::med_rows(&ent, today);
        ui.heading("Медосмотры и МО");
        ui.label("Контроль предварительных, периодических и внеочередных медосмотров (приказ 29н) и психиатрических освидетельствований (342н). Периодичность берётся из данных должности (лист ДАННЫЕ).");
        ui.horizontal(|ui| {
            for (k, l) in [("control", "Контроль МО и ПСО"), ("journal", "Журнал направлений и осмотров")] {
                if ui.selectable_label(self.health_ui.med_sub == k, l).clicked() { self.health_ui.med_sub = k.to_string(); }
            }
        });
        ui.separator();
        if self.health_ui.med_sub == "journal" {
            self.ui_med_journal(ui, &ent);
            return;
        }
        let mut cnt = [0usize; 5]; // required, referral, overdue, soon, ok
        for r in &rows {
            for st in [&r.mo_status, &r.pso_status] {
                match st.code.as_str() {
                    "required" => cnt[0] += 1, "referral" | "referral_overdue" => cnt[1] += 1,
                    "overdue" => cnt[2] += 1, "soon" => cnt[3] += 1, "ok" => cnt[4] += 1, _ => {}
                }
            }
        }
        ui.horizontal_wrapped(|ui| {
            ui.label(format!("Сотрудников: {}", rows.len()));
            ui.colored_label(egui::Color32::from_rgb(160, 80, 0), format!("Требуется оформить: {}", cnt[0]));
            ui.label(format!("Направления выданы: {}", cnt[1]));
            ui.colored_label(egui::Color32::RED, format!("Просрочено: {}", cnt[2]));
            ui.colored_label(egui::Color32::from_rgb(200, 120, 0), format!("Скоро: {}", cnt[3]));
            ui.colored_label(egui::Color32::DARK_GREEN, format!("В норме/пройдено: {}", cnt[4]));
        });
        ui.horizontal(|ui| {
            ui.label("Фильтр:");
            for (k, l) in [("", "Все"), ("required", "Требуется"), ("overdue", "Просрочено"), ("soon", "Скоро"), ("referral", "Направления"), ("ok", "В норме")] {
                if ui.selectable_label(self.health_ui.med_filter == k, l).clicked() { self.health_ui.med_filter = k.to_string(); }
            }
            if ui.button("🔄 Пересчитать").clicked() { self.set_status("Данные медосмотров пересчитаны"); }
        });
        let filter = self.health_ui.med_filter.clone();
        let filtered: Vec<&medical::MedRow> = rows.iter().filter(|r| {
            match filter.as_str() {
                "" => true,
                "required" => r.mo_status.code == "required" || r.pso_status.code == "required",
                "overdue" => r.mo_status.code == "overdue" || r.pso_status.code == "overdue" || r.mo_status.code == "referral_overdue" || r.pso_status.code == "referral_overdue",
                "soon" => r.mo_status.code == "soon" || r.pso_status.code == "soon",
                "referral" => r.mo_status.code == "referral" || r.pso_status.code == "referral",
                "ok" => r.mo_status.code == "ok" || r.pso_status.code == "ok",
                _ => true,
            }
        }).collect();
        let mut action: Option<(String, String, String, String)> = None; // emp_id, fio, kind, mode
        egui::ScrollArea::both().auto_shrink([false, false]).show(ui, |ui| {
            egui::Grid::new("med_control_grid").striped(true).min_col_width(50.0).show(ui, |ui| {
                for h in ["ФИО", "Должность", "Подразделение", "Дата приёма", "Факторы", "Период МО, мес.", "МО: направление", "МО: осмотр", "МО: следующий", "Статус МО", "ПСО: направление", "ПСО: осмотр", "ПСО: следующее", "Статус ПСО", "Действия"] { ui.strong(h); }
                ui.end_row();
                for r in &filtered {
                    ui.label(&r.fio); ui.label(&r.position); ui.label(&r.dept);
                    ui.label(r.hire_date.map(dates::fmt_date).unwrap_or_default());
                    ui.label(&r.factors); ui.label(if r.mo_period_months > 0 { r.mo_period_months.to_string() } else { "—".into() });
                    ui.label(r.mo_referral.map(dates::fmt_date).unwrap_or_default());
                    ui.label(r.mo_date.map(dates::fmt_date).unwrap_or_default());
                    ui.label(r.mo_next.map(dates::fmt_date).unwrap_or_default());
                    ui.colored_label(status_color(&r.mo_status.code), status_text(&r.mo_status.code)).on_hover_text(&r.mo_status.label);
                    ui.label(r.pso_referral.map(dates::fmt_date).unwrap_or_default());
                    ui.label(r.pso_date.map(dates::fmt_date).unwrap_or_default());
                    ui.label(r.pso_next.map(dates::fmt_date).unwrap_or_default());
                    ui.colored_label(status_color(&r.pso_status.code), status_text(&r.pso_status.code)).on_hover_text(&r.pso_status.label);
                    ui.horizontal(|ui| {
                        if ui.small_button("Напр. МО").on_hover_text("Сформировать направление на медосмотр").clicked() { action = Some((r.employee_id.clone(), r.fio.clone(), "mo".into(), "referral".into())); }
                        if ui.small_button("Осмотр МО").on_hover_text("Отметить прохождение медосмотра").clicked() { action = Some((r.employee_id.clone(), r.fio.clone(), "mo".into(), "exam".into())); }
                        if r.pso_required {
                            if ui.small_button("Напр. ПСО").clicked() { action = Some((r.employee_id.clone(), r.fio.clone(), "pso".into(), "referral".into())); }
                            if ui.small_button("Осмотр ПСО").clicked() { action = Some((r.employee_id.clone(), r.fio.clone(), "pso".into(), "exam".into())); }
                        }
                    });
                    ui.end_row();
                }
            });
            if filtered.is_empty() { ui.label("Нет сотрудников по выбранному фильтру."); }
        });
        if let Some((emp_id, fio, kind, mode)) = action {
            self.health_ui.med_action = Some(MedAction {
                mode, kind, employee_id: emp_id, employee_name: fio, date: dates::fmt_date(today), result: "годен".into(), next_override: String::new(),
            });
            self.health_ui.med_form_error.clear();
        }
        self.ui_med_action_window(ui.ctx());
    }

    fn ui_med_journal(&mut self, ui: &mut egui::Ui, ent: &Obj) {
        let recs = model::arr(ent.get("medRecords"));
        ui.label(format!("Записей в журнале: {}", recs.len()));
        if recs.is_empty() { ui.label("Журнал пуст. Выдача направлений и отметки о прохождении появляются здесь."); return; }
        egui::ScrollArea::both().auto_shrink([false, false]).show(ui, |ui| {
            egui::Grid::new("med_journal_grid").striped(true).show(ui, |ui| {
                for h in ["Дата", "Сотрудник", "Вид", "Событие", "Результат", "Следующая дата", "Документ", "Создано"] { ui.strong(h); }
                ui.end_row();
                for rv in recs.iter().rev().take(300) {
                    let r = model::obj(Some(rv));
                    let kind = if model::s(r.get("kind")) == "pso" { "ПСО" } else { "МО" };
                    let event = if model::s(r.get("event")) == "exam" { "Осмотр проведён" } else { "Направление выдано" };
                    ui.label(dates::parse_date(&model::s(r.get("date"))).map(dates::fmt_date).unwrap_or_else(|| model::s(r.get("date"))));
                    ui.label(model::s(r.get("employeeName"))); ui.label(kind); ui.label(event);
                    ui.label(model::s(r.get("result")));
                    ui.label(dates::parse_date(&model::s(r.get("nextDate"))).map(dates::fmt_date).unwrap_or_default());
                    ui.label(model::s(r.get("document")));
                    ui.label(model::s(r.get("createdAt")));
                    ui.end_row();
                }
            });
        });
    }

    fn ui_med_action_window(&mut self, ctx: &egui::Context) {
        let mut act = match self.health_ui.med_action.clone() { Some(a) => a, None => return };
        let mut open = true;
        let mut submit = false;
        let mut cancel = false;
        let kind_label = if act.kind == "pso" { "ПСО" } else { "МО" };
        let mode_label = if act.mode == "exam" { "Отметка о прохождении" } else { "Выдача направления" };
        egui::Window::new(format!("{} {} — {}", mode_label, kind_label, act.employee_name)).open(&mut open).collapsible(false).resizable(true).default_width(480.0).show(ctx, |ui| {
            ui.label(format!("Сотрудник: {}", act.employee_name));
            egui::Grid::new("med_action_grid").num_columns(2).spacing([8.0, 6.0]).show(ui, |ui| {
                ui.label("Сотрудник"); ui.label(&act.employee_name); ui.end_row();
                ui.label("Вид"); ui.label(format!("{} / {}", kind_label, mode_label)); ui.end_row();
                ui.label(if act.mode == "exam" { "Дата проведения * (ДД.ММ.ГГГГ)" } else { "Дата направления * (ДД.ММ.ГГГГ)" });
                ui.add(egui::TextEdit::singleline(&mut act.date).desired_width(140.0)); ui.end_row();
                if act.mode == "exam" {
                    ui.label("Результат"); ui.add(egui::TextEdit::singleline(&mut act.result).desired_width(360.0).hint_text("годен / годен с ограничениями / не годен")); ui.end_row();
                    ui.label("Следующая дата (необяз.)"); ui.add(egui::TextEdit::singleline(&mut act.next_override).desired_width(140.0).hint_text("рассчитается автоматически")); ui.end_row();
                }
            });
            if act.mode == "referral" {
                ui.label("Будет сформирован DOCX по встроенному шаблону (МО или ПСО) с подстановкой данных сотрудника, должности, организации и медорганизации из профиля.");
                if act.kind == "pso" { ui.label("После выдачи направления ПСО отмечается как требуемое (колонка ПСО = «да»)."); }
            } else {
                ui.label("Следующая дата рассчитывается по периодичности должности (МО) или 60 мес. (ПСО), если не указана вручную.");
            }
            if !self.health_ui.med_form_error.is_empty() { ui.colored_label(egui::Color32::RED, &self.health_ui.med_form_error); }
            ui.horizontal(|ui| {
                if ui.button(if act.mode == "exam" { "Отметить прохождение" } else { "Сформировать направление" }).clicked() { submit = true; }
                if ui.button("Отмена").clicked() { cancel = true; }
            });
        });
        if submit {
            self.health_ui.med_action = Some(act.clone());
            self.health_ui.med_form_error.clear();
            let date = match dates::parse_date(&act.date) { Some(d) => d, None => { self.health_ui.med_form_error = "Введите дату в формате ДД.ММ.ГГГГ".into(); return; } };
            let mut result: Result<String, String> = Ok(String::new());
            if act.mode == "referral" {
                let catalog = self.store.catalog.clone();
                let root = self.store.data_root.clone();
                let emp = act.employee_id.clone(); let kind = act.kind.clone();
                let res = self.store.update_active_entity(|ent| {
                    result = medical::issue_referral(ent, &catalog, &root, &emp, &kind, date).map(|i| format!("Направление сформировано: {}", i.relative_path));
                });
                if let Err(e) = res { result = Err(format!("Ошибка сохранения: {}", e)); }
            } else {
                let emp = act.employee_id.clone(); let kind = act.kind.clone(); let result_text = act.result.clone();
                let next = if act.next_override.trim().is_empty() { None } else { match dates::parse_date(&act.next_override) { Some(d) => Some(d), None => { self.health_ui.med_form_error = "Дата следующего осмотра — в формате ДД.ММ.ГГГГ или оставьте пустым".into(); return; } } };
                let res = self.store.update_active_entity(|ent| {
                    result = medical::mark_exam(ent, &emp, &kind, date, &result_text, next).map(|next| format!("Осмотр отмечен. Следующая дата: {}", dates::parse_date(&next).map(dates::fmt_date).unwrap_or(next)));
                });
                if let Err(e) = res { result = Err(format!("Ошибка сохранения: {}", e)); }
            }
            match result {
                Ok(msg) => { self.set_status(msg); self.health_ui.med_action = None; }
                Err(e) => { self.health_ui.med_form_error = e.clone(); self.set_status(format!("Ошибка: {}", e)); }
            }
        } else if cancel || !open {
            self.health_ui.med_action = None;
        } else if self.health_ui.med_action.is_some() {
            if let Some(a) = self.health_ui.med_action.as_mut() {
                a.date = act.date.clone(); a.result = act.result.clone(); a.next_override = act.next_override.clone();
            }
        }
    }

    pub(crate) fn ui_sout(&mut self, ui: &mut egui::Ui) {
        let ent = match self.active_entity() { Some(e) => e, None => { ui.label("Нет активной организации."); return; } };
        let today = dates::today();
        let rows = sout::sout_rows(&ent, today);
        let factor_count = sout::factor_records(&ent).len();
        ui.heading("СОУТ и гарантии");
        ui.label("Результаты специальной оценки условий труда по должностям (из штатного расписания) и гарантии/компенсации работникам. Данные редактируются в карточке должности.");
        ui.horizontal_wrapped(|ui| {
            ui.label(format!("Строк по сотрудникам: {}", rows.len()));
            let overdue = rows.iter().filter(|r| r.status.code == "overdue").count();
            let soon = rows.iter().filter(|r| r.status.code == "soon").count();
            let no_date = rows.iter().filter(|r| r.status.code == "no_date").count();
            ui.colored_label(egui::Color32::RED, format!("Просрочено СОУТ: {}", overdue));
            ui.colored_label(egui::Color32::from_rgb(200, 120, 0), format!("Скоро: {}", soon));
            ui.colored_label(egui::Color32::from_rgb(160, 80, 0), format!("Нет даты оценки: {}", no_date));
            ui.label(format!("Записей листа «Вредные факторы (СОУТ)»: {}", factor_count));
            if ui.small_button("Открыть таблицу факторов").clicked() { self.screen = Screen::Module("sout".into()); }
        });
        ui.horizontal(|ui| {
            ui.label("Фильтр:");
            for (k, l) in [("", "Все"), ("overdue", "Просрочено"), ("soon", "Скоро"), ("no_date", "Нет даты"), ("ok", "В норме"), ("has_class", "Есть класс/факторы")] {
                if ui.selectable_label(self.health_ui.sout_filter == k, l).clicked() { self.health_ui.sout_filter = k.to_string(); }
            }
        });
        let filter = self.health_ui.sout_filter.clone();
        let filtered: Vec<&sout::SoutRow> = rows.iter().filter(|r| match filter.as_str() {
            "" => true,
            "has_class" => !r.work_class.is_empty() || !r.factors.is_empty(),
            code => r.status.code == code,
        }).collect();
        let mut open_position: Option<String> = None;
        egui::ScrollArea::both().auto_shrink([false, false]).show(ui, |ui| {
            egui::Grid::new("sout_guarantees_grid").striped(true).min_col_width(55.0).show(ui, |ui| {
                for h in ["ФИО", "Должность", "Подразделение", "Категория", "Класс условий труда", "Вредность/факторы", "Карта СОУТ", "Карта рисков", "Дата оценки", "Следующая СОУТ", "Статус", "Гарантии и компенсации", "Действия"] { ui.strong(h); }
                ui.end_row();
                for r in &filtered {
                    ui.label(&r.fio); ui.label(&r.position); ui.label(&r.dept); ui.label(&r.category);
                    ui.label(if r.work_class.is_empty() { "—" } else { &r.work_class });
                    ui.label(if r.factors.is_empty() { "—" } else { &r.factors });
                    ui.label(&r.sout_card); ui.label(&r.risk_card);
                    ui.label(r.sout_date.map(dates::fmt_date).unwrap_or_default());
                    ui.label(r.sout_next.map(dates::fmt_date).unwrap_or_default());
                    ui.colored_label(status_color(&r.status.code), status_text(&r.status.code)).on_hover_text(&r.status.label);
                    ui.add(egui::Label::new(if r.guarantees.is_empty() { "—".into() } else { r.guarantees.clone() }).wrap());
                    if !r.position_id.is_empty() {
                        if ui.small_button("Изменить должность").clicked() { open_position = Some(r.position_id.clone()); }
                    } else { ui.label("—"); }
                    ui.end_row();
                }
            });
            if filtered.is_empty() { ui.label("Нет данных для отображения. Заполните класс условий труда, факторы/вредность, карты СОУТ и рисков, даты в штатном расписании (должность должна совпадать с должностью сотрудника)."); }
        });
        if let Some(pid) = open_position {
            let row = crate::store::find_tab_by_module(&ent, "staffing").and_then(|t| model::arr(t.get("rows")).into_iter().find(|r| model::s(r.get("id")) == pid));
            if let Some(row) = row.and_then(|r| r.as_object().cloned()) {
                self.screen = Screen::Module("staffing".into());
                self.open_edit_row(row);
            }
        }
    }

    pub(crate) fn ui_reminders(&mut self, ui: &mut egui::Ui) {
        let ent = match self.active_entity() { Some(e) => e, None => { ui.label("Нет активной организации."); return; } };
        let today = dates::today();
        let all = reminders::collect_reminders(&ent, &self.store.catalog, today);
        let (overdue, soon, attention) = reminders::counts(&all);
        ui.heading("Напоминания о сроках");
        ui.label("Сводный контроль: плановая выдача СИЗ, медосмотры и ПСО, сроки СОУТ, обязательства по событиям работников и сроки из таблиц. Просроченные и ближайшие (≤ 30 дней) сроки показываются при запуске приложения.");
        ui.horizontal(|ui| {
            ui.label(format!("Всего: {}", all.len()));
            ui.colored_label(egui::Color32::RED, format!("Просрочено: {}", overdue));
            ui.colored_label(egui::Color32::from_rgb(200, 120, 0), format!("Скоро: {}", soon));
            ui.colored_label(egui::Color32::from_rgb(160, 80, 0), format!("Требуют внимания: {}", attention));
        });
        ui.horizontal(|ui| {
            ui.label("Фильтр:");
            for (k, l) in [("", "Все"), ("overdue", "Просрочено"), ("soon", "Скоро"), ("attention", "Внимание"), ("ppe", "СИЗ"), ("mo", "МО"), ("pso", "ПСО"), ("sout", "СОУТ"), ("obligation", "Обязательства"), ("deadline", "Сроки таблиц")] {
                if ui.selectable_label(self.health_ui.rem_filter == k, l).clicked() { self.health_ui.rem_filter = k.to_string(); }
            }
        });
        let filter = self.health_ui.rem_filter.clone();
        let filtered: Vec<&reminders::Reminder> = all.iter().filter(|r| match filter.as_str() {
            "" => true,
            "overdue" | "soon" | "attention" => r.status == filter,
            kind => r.kind == kind,
        }).collect();
        let mut go: Option<Screen> = None;
        egui::ScrollArea::vertical().id_salt("reminders_scroll").auto_shrink([false, false]).show(ui, |ui| {
            for r in &filtered {
                let (label, color) = match r.status.as_str() {
                    "overdue" => ("ПРОСРОЧЕНО", egui::Color32::RED),
                    "soon" => ("СКОРО", egui::Color32::from_rgb(200, 120, 0)),
                    _ => ("ВНИМАНИЕ", egui::Color32::from_rgb(160, 80, 0)),
                };
                let kind_label = match r.kind.as_str() { "ppe" => "СИЗ", "mo" => "Медосмотр", "pso" => "ПСО", "sout" => "СОУТ", "obligation" => "Обязательство", "deadline" => "Срок таблицы", other => other };
                let scr = match r.kind.as_str() { "ppe" => Screen::Ppe, "mo" | "pso" => Screen::Med, "sout" => Screen::Sout, "obligation" => Screen::Obligations, "deadline" => Screen::Deadlines, _ => Screen::Dashboard };
                ui.group(|ui| {
                    ui.horizontal_wrapped(|ui| {
                        ui.colored_label(color, label);
                        ui.strong(&r.title);
                        ui.label(format!("• {}", kind_label));
                        if let Some(due) = r.due { ui.label(format!("срок: {}", dates::fmt_date(due))); }
                        if let Some(d) = r.days_left { ui.colored_label(color, if d < 0 { format!("просрочено на {} дн.", -d) } else if d == 0 { "срок сегодня".to_string() } else { format!("осталось {} дн.", d) }); }
                        if ui.small_button("Перейти").clicked() { go = Some(scr); }
                    });
                    ui.add(egui::Label::new(&r.detail).wrap());
                });
            }
            if filtered.is_empty() { ui.label("Нет напоминаний по выбранному фильтру. Сроки появятся после заполнения СИЗ, медосмотров, СОУТ и дат в таблицах."); }
        });
        if let Some(scr) = go { self.screen = scr; }
    }

    /// Однократное окно при запуске с просроченными/ближайшими сроками.
    pub(crate) fn ui_reminders_popup(&mut self, ctx: &egui::Context) {
        if !self.reminders_popup_checked {
            self.reminders_popup_checked = true;
            let urgent = self.active_entity().map(|ent| {
                let today = dates::today();
                reminders::collect_reminders(&ent, &self.store.catalog, today).into_iter().filter(|r| r.status == "overdue" || r.status == "soon").collect::<Vec<_>>()
            }).unwrap_or_default();
            if !urgent.is_empty() { self.reminders_popup_open = true; }
        }
        if !self.reminders_popup_open { return; }
        let urgent: Vec<reminders::Reminder> = self.active_entity().map(|ent| {
            let today = dates::today();
            reminders::collect_reminders(&ent, &self.store.catalog, today).into_iter().filter(|r| r.status == "overdue" || r.status == "soon").collect()
        }).unwrap_or_default();
        let mut open = true;
        let mut go_reminders = false;
        let mut close = false;
        egui::Window::new("🔔 Напоминания о сроках").open(&mut open).collapsible(false).resizable(true).default_width(680.0).show(ctx, |ui| {
            let (overdue, soon, _) = reminders::counts(&urgent);
            ui.colored_label(egui::Color32::RED, format!("Просрочено: {}", overdue));
            ui.colored_label(egui::Color32::from_rgb(200, 120, 0), format!("Скоро (≤ 30 дней): {}", soon));
            ui.separator();
            egui::ScrollArea::vertical().max_height(360.0).show(ui, |ui| {
                for r in urgent.iter().take(40) {
                    let color = if r.status == "overdue" { egui::Color32::RED } else { egui::Color32::from_rgb(200, 120, 0) };
                    ui.horizontal_wrapped(|ui| {
                        ui.colored_label(color, r.due.map(dates::fmt_date).unwrap_or_default());
                        ui.strong(&r.title);
                        if let Some(d) = r.days_left { ui.label(if d < 0 { format!("(просрочено на {} дн.)", -d) } else { format!("(через {} дн.)", d) }); }
                    });
                    ui.label(&r.detail);
                }
                if urgent.len() > 40 { ui.label(format!("… и ещё {} напоминаний — откройте раздел «Напоминания».", urgent.len() - 40)); }
            });
            ui.separator();
            ui.horizontal(|ui| {
                if ui.button("Открыть раздел «Напоминания»").clicked() { go_reminders = true; }
                if ui.button("Закрыть").clicked() { close = true; }
            });
        });
        if go_reminders { self.screen = Screen::Reminders; self.reminders_popup_open = false; }
        else if close || !open { self.reminders_popup_open = false; }
    }
}
