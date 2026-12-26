use crate::app::OtApp;
use crate::dates;
use crate::model::{self, Obj};
use crate::ppe;
use eframe::egui;
use serde_json::{Map, Value};

#[derive(Default, Clone)]
pub struct PpeItemForm {
    pub id: String,
    pub name: String,
    pub category: String,
    pub unit: String,
    pub model: String,
    pub norm_qty: String,
    pub period_months: String,
    pub min_stock: String,
    pub norm_basis: String,
}

pub struct PpeUi {
    pub sub: String,
    pub form_visible: bool,
    pub item_form: PpeItemForm,
    pub move_kind: String,
    pub move_date: String,
    pub move_item_id: String,
    pub move_employee_id: String,
    pub move_qty: String,
    pub move_doc: String,
    pub move_comment: String,
    pub move_error: String,
    pub filter_kind: String,
    pub search: String,
}

impl Default for PpeUi {
    fn default() -> Self {
        Self {
            sub: "stock".into(), form_visible: false, item_form: PpeItemForm::default(),
            move_kind: "receipt".into(), move_date: dates::fmt_date(dates::today()), move_item_id: String::new(),
            move_employee_id: String::new(), move_qty: "1".into(), move_doc: String::new(), move_comment: String::new(),
            move_error: String::new(), filter_kind: String::new(), search: String::new(),
        }
    }
}

fn employees(ent: &Obj) -> Vec<(String, String)> {
    let mut out = Vec::new();
    if let Some(tab) = crate::obligations_engine::find_tab_by_module(ent, "employees") {
        for rv in model::arr(tab.get("rows")) {
            let r = model::obj(Some(&rv));
            let fio = model::s(r.get("emp_fio"));
            if fio.trim().is_empty() { continue; }
            out.push((model::s(r.get("id")), fio));
        }
    }
    out
}

impl OtApp {
    pub(crate) fn ui_ppe(&mut self, ui: &mut egui::Ui) {
        if self.ppe_ui.sub.is_empty() { self.ppe_ui.sub = "stock".into(); }
        let ent = match self.active_entity() { Some(e) => e, None => { ui.label("Нет активной организации."); return; } };
        ui.heading("СИЗ: приём, учёт, выдача");
        ui.label("Складской учёт: номенклатура и нормы, приход, выдача сотрудникам, возврат, списание, остатки и сроки следующей выдачи.");
        ui.horizontal(|ui| {
            for (k, label) in [("stock", "Остатки и номенклатура"), ("movements", "Движения (журнал)"), ("employees", "СИЗ у сотрудников")] {
                if ui.selectable_label(self.ppe_ui.sub == k, label).clicked() { self.ppe_ui.sub = k.to_string(); }
            }
        });
        ui.separator();
        match self.ppe_ui.sub.as_str() {
            "movements" => self.ui_ppe_movements(ui, &ent),
            "employees" => self.ui_ppe_employees(ui, &ent),
            _ => self.ui_ppe_stock(ui, &ent),
        }
        self.ui_ppe_item_form(ui.ctx());
    }

    fn ui_ppe_stock(&mut self, ui: &mut egui::Ui, ent: &Obj) {
        let items_count = ppe::items(ent).len();
        ui.horizontal(|ui| {
            if ui.button("＋ Номенклатура").clicked() {
                self.ppe_ui.item_form = PpeItemForm { unit: "шт".into(), norm_qty: "1".into(), period_months: "12".into(), min_stock: "0".into(), ..Default::default() };
                self.ppe_ui.form_visible = true;
            }
            if ui.button("Типовой набор СИЗ (техник)").clicked() {
                let typical = ppe::typical_items();
                let existing: Vec<String> = ppe::items(ent).iter().map(|i| model::s(i.get("name")).to_lowercase()).collect();
                let mut added = 0usize;
                let res = self.store.update_active_entity(|ent2| {
                    for it in typical {
                        let name = model::s(it.get("name")).to_lowercase();
                        if existing.iter().any(|x| *x == name) { continue; }
                        if ppe::save_item(ent2, it).is_ok() { added += 1; }
                    }
                });
                match res { Ok(_) => self.set_status(format!("Добавлено позиций номенклатуры: {}", added)), Err(e) => self.set_status(format!("Ошибка: {}", e)) }
            }
            if ui.button("Приход…").clicked() { self.ppe_ui.move_kind = "receipt".into(); self.ppe_ui.sub = "movements".into(); }
            if ui.button("Выдать СИЗ…").clicked() {
                if self.ppe_ui.move_kind != "issue" { self.ppe_ui.move_kind = "issue".into(); }
                if self.ppe_ui.move_date.trim().is_empty() { self.ppe_ui.move_date = dates::fmt_date(dates::today()); }
                self.ppe_ui.sub = "movements".into();
            }
            ui.separator();
            ui.label(format!("Позиций: {}", items_count));
        });
        if items_count == 0 { ui.label("Номенклатура пуста. Добавьте позиции вручную или загрузите типовой набор СИЗ."); return; }
        let rows = ppe::stock_rows(ent);
        let mut edit_row: Option<Obj> = None;
        let mut delete_id: Option<String> = None;
        egui::ScrollArea::both().auto_shrink([false, false]).show(ui, |ui| {
            egui::Grid::new("ppe_stock_grid").striped(true).min_col_width(60.0).show(ui, |ui| {
                for h in ["Наименование", "Категория", "Ед.", "Норма", "Срок, мес.", "Мин. остаток", "Приход", "Выдано", "Возврат", "Списано", "Остаток", "Действия"] { ui.strong(h); }
                ui.end_row();
                for r in &rows {
                    ui.label(&r.name);
                    ui.label(&r.category);
                    ui.label(&r.unit);
                    ui.label(if r.norm_qty.is_empty() { "—".into() } else { r.norm_qty.clone() });
                    ui.label(if r.period_months > 0 { r.period_months.to_string() } else { "—".into() });
                    ui.label(r.min_stock.to_string());
                    ui.label(r.received.to_string());
                    ui.label(r.issued.to_string());
                    ui.label(r.returned.to_string());
                    ui.label(r.written_off.to_string());
                    if r.min_stock > 0 && r.stock < r.min_stock { ui.colored_label(egui::Color32::RED, format!("{} (ниже минимума)", r.stock)); } else { ui.strong(r.stock.to_string()); }
                    ui.horizontal(|ui| {
                        if ui.small_button("✎").on_hover_text("Изменить").clicked() {
                            if let Some(it) = ppe::find_item(ent, &r.item_id) {
                                edit_row = Some(it);
                            }
                        }
                        if ui.small_button("🗑").on_hover_text("Удалить номенклатуру (если нет движений)").clicked() { delete_id = Some(r.item_id.clone()); }
                    });
                    ui.end_row();
                }
            });
        });
        if let Some(it) = edit_row {
            self.ppe_ui.item_form = PpeItemForm {
                id: model::s(it.get("id")), name: model::s(it.get("name")), category: model::s(it.get("category")),
                unit: model::s(it.get("unit")), model: model::s(it.get("model")), norm_qty: model::s(it.get("normQty")),
                period_months: model::i(it.get("periodMonths"), 0).to_string(), min_stock: model::i(it.get("minStock"), 0).to_string(),
                norm_basis: model::s(it.get("normBasis")),
            };
            self.ppe_ui.form_visible = true;
        }
        if let Some(id) = delete_id {
            let mut msg = String::new();
            let res = self.store.update_active_entity(|ent2| { match ppe::delete_item(ent2, &id) { Ok(_) => msg = "Номенклатура удалена".into(), Err(e) => msg = format!("Нельзя удалить: {}", e) } });
            match res { Ok(_) => self.set_status(msg), Err(e) => self.set_status(format!("Ошибка: {}", e)) }
        }
    }

    fn ui_ppe_item_form(&mut self, ctx: &egui::Context) {
        if !self.ppe_ui.form_visible { return; }
        let mut open = self.ppe_ui.form_visible;
        let mut save = false;
        let mut cancel = false;
        egui::Window::new("Номенклатура СИЗ").open(&mut open).collapsible(false).resizable(true).default_width(560.0).show(ctx, |ui| {
            let f = &mut self.ppe_ui.item_form;
            egui::Grid::new("ppe_item_form_grid").num_columns(2).spacing([8.0, 6.0]).show(ui, |ui| {
                ui.label("Наименование *"); ui.add(egui::TextEdit::singleline(&mut f.name).desired_width(420.0)); ui.end_row();
                ui.label("Категория"); ui.add(egui::TextEdit::singleline(&mut f.category).desired_width(420.0)); ui.end_row();
                ui.label("Модель / артикул"); ui.add(egui::TextEdit::singleline(&mut f.model).desired_width(420.0)); ui.end_row();
                ui.label("Единица"); ui.add(egui::TextEdit::singleline(&mut f.unit).desired_width(100.0)); ui.end_row();
                ui.label("Норма (кол-во)"); ui.add(egui::TextEdit::singleline(&mut f.norm_qty).desired_width(100.0)); ui.end_row();
                ui.label("Срок носки, мес."); ui.add(egui::TextEdit::singleline(&mut f.period_months).desired_width(100.0)); ui.end_row();
                ui.label("Мин. остаток"); ui.add(egui::TextEdit::singleline(&mut f.min_stock).desired_width(100.0)); ui.end_row();
                ui.label("Основание выдачи"); ui.add(egui::TextEdit::multiline(&mut f.norm_basis).desired_rows(2).desired_width(420.0)); ui.end_row();
            });
            ui.horizontal(|ui| {
                if ui.button("Сохранить").clicked() { save = true; }
                if ui.button("Отмена").clicked() { cancel = true; }
            });
        });
        if save {
            let f = self.ppe_ui.item_form.clone();
            let period: i64 = f.period_months.trim().parse().unwrap_or(0);
            let min_stock: i64 = f.min_stock.trim().parse().unwrap_or(0);
            let mut m = Map::new();
            m.insert("id".into(), Value::String(f.id.clone()));
            m.insert("name".into(), Value::String(f.name.clone()));
            m.insert("category".into(), Value::String(f.category.clone()));
            m.insert("unit".into(), Value::String(f.unit.clone()));
            m.insert("model".into(), Value::String(f.model.clone()));
            m.insert("normQty".into(), Value::String(f.norm_qty.clone()));
            m.insert("periodMonths".into(), Value::Number(period.into()));
            m.insert("minStock".into(), Value::Number(min_stock.into()));
            m.insert("normBasis".into(), Value::String(f.norm_basis.clone()));
            let mut msg = String::new();
            let res = self.store.update_active_entity(|ent| { match ppe::save_item(ent, m) { Ok(_) => msg = "Номенклатура сохранена".into(), Err(e) => msg = format!("Ошибка: {}", e) } });
            match res { Ok(_) => { self.set_status(msg); self.ppe_ui.form_visible = false; } Err(e) => self.set_status(format!("Ошибка: {}", e)) }
        } else if cancel || !open {
            self.ppe_ui.form_visible = false;
        }
    }

    fn ui_ppe_movements(&mut self, ui: &mut egui::Ui, ent: &Obj) {
        let items = ppe::items(ent);
        let emps = employees(ent);
        if items.is_empty() { ui.label("Сначала добавьте номенклатуру СИЗ на вкладке «Остатки и номенклатура»."); return; }
        if self.ppe_ui.move_item_id.is_empty() || !items.iter().any(|i| model::s(i.get("id")) == self.ppe_ui.move_item_id) {
            self.ppe_ui.move_item_id = model::s(items.first().and_then(|i| i.get("id")));
        }
        let kind = self.ppe_ui.move_kind.clone();
        ui.group(|ui| {
            ui.strong("Провести операцию");
            egui::Grid::new("ppe_move_form").num_columns(2).spacing([8.0, 5.0]).show(ui, |ui| {
                ui.label("Операция");
                let label = ppe::kind_label(&self.ppe_ui.move_kind);
                egui::ComboBox::from_id_salt("ppe_move_kind").width(220.0).selected_text(label).show_ui(ui, |ui| {
                    for (k, l) in [("receipt", "Приход (на склад)"), ("issue", "Выдача сотруднику"), ("return", "Возврат от сотрудника"), ("writeoff", "Списание (износ/утрата у сотрудника)")] {
                        if ui.selectable_label(self.ppe_ui.move_kind == k, l).clicked() { self.ppe_ui.move_kind = k.to_string(); self.ppe_ui.move_error.clear(); }
                    }
                });
                ui.end_row();
                ui.label("Дата (ДД.ММ.ГГГГ)"); ui.add(egui::TextEdit::singleline(&mut self.ppe_ui.move_date).desired_width(140.0)); ui.end_row();
                ui.label("СИЗ");
                let cur_item = items.iter().find(|i| model::s(i.get("id")) == self.ppe_ui.move_item_id).map(|i| model::s(i.get("name"))).unwrap_or_else(|| "— выберите —".into());
                egui::ComboBox::from_id_salt("ppe_move_item").width(460.0).selected_text(cur_item).show_ui(ui, |ui| {
                    for it in &items {
                        let id = model::s(it.get("id"));
                        let name = format!("{} ({})", model::s(it.get("name")), model::s(it.get("unit")));
                        if ui.selectable_label(self.ppe_ui.move_item_id == id, name).clicked() { self.ppe_ui.move_item_id = id; self.ppe_ui.move_error.clear(); }
                    }
                });
                ui.end_row();
                if self.ppe_ui.move_kind != "receipt" {
                    ui.label("Сотрудник");
                    let cur_emp = emps.iter().find(|(id, _)| *id == self.ppe_ui.move_employee_id).map(|(_, n)| n.clone()).unwrap_or_else(|| "— выберите сотрудника —".into());
                    egui::ComboBox::from_id_salt("ppe_move_emp").width(460.0).selected_text(cur_emp).show_ui(ui, |ui| {
                        for (id, name) in &emps {
                            if ui.selectable_label(*id == self.ppe_ui.move_employee_id, name).clicked() { self.ppe_ui.move_employee_id = id.clone(); self.ppe_ui.move_error.clear(); }
                        }
                    });
                    ui.end_row();
                }
                ui.label("Количество"); ui.add(egui::TextEdit::singleline(&mut self.ppe_ui.move_qty).desired_width(100.0)); ui.end_row();
                ui.label("Документ (накладная/ведомость)"); ui.add(egui::TextEdit::singleline(&mut self.ppe_ui.move_doc).desired_width(300.0)); ui.end_row();
                ui.label("Комментарий"); ui.add(egui::TextEdit::singleline(&mut self.ppe_ui.move_comment).desired_width(460.0)); ui.end_row();
            });
            ui.horizontal(|ui| {
                if ui.button("Провести операцию").clicked() {
                    let qty: i64 = self.ppe_ui.move_qty.trim().parse().unwrap_or(0);
                    let kind = self.ppe_ui.move_kind.clone();
                    let date = self.ppe_ui.move_date.clone();
                    let item_id = self.ppe_ui.move_item_id.clone();
                    let emp_id = if kind == "receipt" { String::new() } else { self.ppe_ui.move_employee_id.clone() };
                    let doc = self.ppe_ui.move_doc.clone();
                    let comment = self.ppe_ui.move_comment.clone();
                    let mut result: Result<String, String> = Ok(String::new());
                    let res = self.store.update_active_entity(|ent2| { result = ppe::add_movement(ent2, &kind, &date, &item_id, qty, &emp_id, &doc, &comment); });
                    if let Err(e) = res { result = Err(format!("Ошибка сохранения: {}", e)); }
                    match result {
                        Ok(_) => { self.ppe_ui.move_error.clear(); self.ppe_ui.move_qty = "1".into(); self.ppe_ui.move_doc.clear(); self.ppe_ui.move_comment.clear(); self.set_status(format!("Операция «{}» проведена", ppe::kind_label(&kind))); }
                        Err(e) => { self.ppe_ui.move_error = e.clone(); self.set_status(format!("Операция не проведена: {}", e)); }
                    }
                }
                ui.label(format!("Остаток выбранного СИЗ: {}", ppe::stock_by_item(ent, &self.ppe_ui.move_item_id)));
            });
            if !self.ppe_ui.move_error.is_empty() { ui.colored_label(egui::Color32::RED, &self.ppe_ui.move_error); }
            if self.ppe_ui.move_kind == "writeoff" { ui.label("Списание уменьшает задолженность сотрудника (износ/утрата); остаток склада не меняет — он уже уменьшен при выдаче."); }
        });
        ui.separator();
        ui.horizontal(|ui| {
            ui.label("Фильтр:");
            for (k, l) in [("", "Все"), ("receipt", "Приход"), ("issue", "Выдача"), ("return", "Возврат"), ("writeoff", "Списание")] {
                if ui.selectable_label(self.ppe_ui.filter_kind == k, l).clicked() { self.ppe_ui.filter_kind = k.to_string(); }
            }
            ui.separator();
            ui.label("Поиск:"); ui.add(egui::TextEdit::singleline(&mut self.ppe_ui.search).desired_width(200.0));
        });
        let q = self.ppe_ui.search.trim().to_lowercase();
        let mut movs = ppe::movements(ent);
        movs.sort_by(|a, b| model::s(b.get("date")).cmp(&model::s(a.get("date"))).then(model::s(b.get("createdAt")).cmp(&model::s(a.get("createdAt")))));
        let filtered: Vec<Obj> = movs.into_iter().filter(|m| {
            if !self.ppe_ui.filter_kind.is_empty() && model::s(m.get("kind")) != self.ppe_ui.filter_kind { return false; }
            if q.is_empty() { return true; }
            format!("{} {} {} {} {}", model::s(m.get("itemName")), model::s(m.get("employeeName")), model::s(m.get("documentNo")), model::s(m.get("comment")), ppe::kind_label(&model::s(m.get("kind")))).to_lowercase().contains(&q)
        }).collect();
        ui.label(format!("Операций: {} (всего {})", filtered.len(), ppe::movements(ent).len()));
        egui::ScrollArea::both().auto_shrink([false, false]).show(ui, |ui| {
            egui::Grid::new("ppe_mov_grid").striped(true).min_col_width(55.0).show(ui, |ui| {
                for h in ["Дата", "Операция", "СИЗ", "Кол-во", "Сотрудник", "Следующая выдача", "Документ", "Комментарий"] { ui.strong(h); }
                ui.end_row();
                for m in &filtered {
                    let d = dates::parse_date(&model::s(m.get("date"))).map(dates::fmt_date).unwrap_or_else(|| model::s(m.get("date")));
                    let due = dates::parse_date(&model::s(m.get("dueDate"))).map(dates::fmt_date).unwrap_or_default();
                    ui.label(d); ui.label(ppe::kind_label(&model::s(m.get("kind")))); ui.label(model::s(m.get("itemName")));
                    ui.label(format!("{} {}", model::s(m.get("qty")), model::s(m.get("unit")))); ui.label(model::s(m.get("employeeName")));
                    ui.label(due); ui.label(model::s(m.get("documentNo"))); ui.label(model::s(m.get("comment"))); ui.end_row();
                }
            });
            if filtered.is_empty() { ui.label("Операций пока нет."); }
        });
    }

    fn ui_ppe_employees(&mut self, ui: &mut egui::Ui, ent: &Obj) {
        let today = dates::today();
        let rows = ppe::outstanding_rows(ent);
        let active: Vec<_> = rows.iter().filter(|r| r.outstanding > 0).collect();
        ui.label(format!("Выдано и не возвращено/не списано: позиций у сотрудников — {}.", active.len()));
        if active.is_empty() { ui.label("Нет выданных СИЗ. Проведите приход и выдачу на вкладке «Движения (журнал)»."); return; }
        ui.horizontal(|ui| {
            if ui.button("Оформить выдачу…").clicked() { self.ppe_ui.move_kind = "issue".into(); self.ppe_ui.sub = "movements".into(); }
            if ui.button("Оформить возврат…").clicked() { self.ppe_ui.move_kind = "return".into(); self.ppe_ui.sub = "movements".into(); }
            if ui.button("Оформить списание…").clicked() { self.ppe_ui.move_kind = "writeoff".into(); self.ppe_ui.sub = "movements".into(); }
        });
        ui.separator();
        egui::ScrollArea::both().auto_shrink([false, false]).show(ui, |ui| {
            egui::Grid::new("ppe_emp_grid").striped(true).min_col_width(55.0).show(ui, |ui| {
                for h in ["Сотрудник", "СИЗ", "Ед.", "Выдано", "Возвращено", "Списано", "На руках", "Последняя выдача", "Следующая выдача", "Статус"] { ui.strong(h); }
                ui.end_row();
                for r in &active {
                    ui.label(&r.employee_name); ui.label(&r.item_name); ui.label(&r.unit); ui.label(r.issued.to_string()); ui.label(r.returned.to_string()); ui.label(r.written_off.to_string());
                    ui.strong(r.outstanding.to_string());
                    ui.label(r.last_issue.map(dates::fmt_date).unwrap_or_default());
                    ui.label(r.next_due.map(dates::fmt_date).unwrap_or_default());
                    match r.next_due {
                        Some(d) => {
                            let days = (d - today).num_days();
                            if days < 0 { ui.colored_label(egui::Color32::RED, format!("Просрочено на {} дн.", -days)); }
                            else if days <= 30 { ui.colored_label(egui::Color32::from_rgb(200, 120, 0), format!("Скоро: {} дн.", days)); }
                            else { ui.colored_label(egui::Color32::DARK_GREEN, format!("В норме: {} дн.", days)); }
                        }
                        None => { ui.label("Срок не задан"); }
                    }
                    ui.end_row();
                }
            });
        });
    }
}
