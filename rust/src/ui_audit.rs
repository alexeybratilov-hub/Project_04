use crate::app::OtApp;
use crate::model::{self, Obj};
use eframe::egui;

#[derive(Default)]
pub struct AuditUi {
    pub query: String,
    pub action: String,
    pub confirm_clear: bool,
}

fn format_ts(ts: &str) -> String {
    chrono::DateTime::parse_from_rfc3339(ts).map(|d| d.with_timezone(&chrono::Local).format("%d.%m.%Y %H:%M:%S").to_string()).unwrap_or_else(|_| ts.to_string())
}

impl OtApp {
    pub(crate) fn ui_audit(&mut self, ui: &mut egui::Ui) {
        ui.heading("Журнал изменений");
        ui.label("Аудит действий по активной организации: строки, импорт, шаблоны, обязательства, профиль. Хранятся последние 1000 записей.");
        ui.separator();
        let ent = match self.active_entity() { Some(e) => e, None => { ui.label("Нет активной организации."); return; } };

        ui.horizontal(|ui| {
            ui.label("Поиск:");
            ui.add(egui::TextEdit::singleline(&mut self.audit_ui.query).desired_width(280.0).hint_text("ФИО, таблица, действие…"));
            ui.label("Действие:");
            let actions = [("all", "Все"), ("create", "Создание"), ("update", "Изменение"), ("delete", "Удаление"), ("import", "Импорт"), ("obligation", "Обязательство"), ("generate", "Документ"), ("structure", "Структура")];
            if self.audit_ui.action.is_empty() { self.audit_ui.action = "all".into(); }
            let cur_label = actions.iter().find(|(k, _)| *k == self.audit_ui.action).map(|(_, v)| *v).unwrap_or("Все");
            egui::ComboBox::from_id_salt("audit_action_filter").selected_text(cur_label).show_ui(ui, |ui| {
                for (k, label) in actions { if ui.selectable_label(self.audit_ui.action == k, label).clicked() { self.audit_ui.action = k.to_string(); } }
            });
            if ui.button("Очистить журнал…").clicked() { self.audit_ui.confirm_clear = true; }
        });
        if self.audit_ui.confirm_clear {
            ui.group(|ui| {
                ui.colored_label(egui::Color32::from_rgb(180, 60, 40), "Очистить журнал изменений? Записи будут удалены без возможности восстановления.");
                ui.horizontal(|ui| {
                    if ui.button("Да, очистить").clicked() {
                        let _ = self.store.update_active_entity(|e| crate::audit::clear_audit(e));
                        self.audit_ui.confirm_clear = false;
                        self.set_status("Журнал изменений очищен");
                    }
                    if ui.button("Отмена").clicked() { self.audit_ui.confirm_clear = false; }
                });
            });
        }
        ui.separator();
        let filter_action = if self.audit_ui.action.is_empty() { "all" } else { self.audit_ui.action.as_str() };
        let mut entries = crate::audit::filter_audit(&ent, &self.audit_ui.query, filter_action);
        entries.reverse();
        ui.label(format!("Записей: {} (всего в журнале: {})", entries.len(), model::arr(ent.get("auditLog")).len()));
        egui::ScrollArea::both().auto_shrink([false, false]).show(ui, |ui| {
            egui::Grid::new("audit_grid").striped(true).min_col_width(90.0).show(ui, |ui| {
                ui.strong("Время"); ui.strong("Действие"); ui.strong("Раздел"); ui.strong("Запись"); ui.strong("Сводка"); ui.strong("Изменения"); ui.end_row();
                for e in &entries {
                    let o: Obj = model::obj(Some(e));
                    ui.label(format_ts(&model::s(o.get("timestamp"))));
                    ui.label(crate::audit::action_label(&model::s(o.get("action"))));
                    ui.label(model::s(o.get("tabName")));
                    ui.label(model::s(o.get("rowIdentifier")));
                    ui.label(model::s(o.get("summary")));
                    let changes = model::arr(o.get("changes"));
                    if changes.is_empty() { ui.label("—"); }
                    else {
                        let parts: Vec<String> = changes.iter().map(|c| {
                            let co = model::obj(Some(c));
                            let old = model::s(co.get("oldValue")); let new = model::s(co.get("newValue"));
                            if old.is_empty() { format!("{}: {}", model::s(co.get("field")), new) }
                            else if new.is_empty() { format!("{}: {} → (пусто)", model::s(co.get("field")), old) }
                            else { format!("{}: {} → {}", model::s(co.get("field")), old, new) }
                        }).collect();
                        let text = parts.join("; ");
                        if text.chars().count() > 140 {
                            ui.label(format!("{}…", text.chars().take(140).collect::<String>())).on_hover_text(&text);
                        } else { ui.label(text); }
                    }
                    ui.end_row();
                }
            });
            if entries.is_empty() { ui.label("Записей по фильтру нет."); }
        });
    }
}
