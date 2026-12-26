use crate::app::OtApp;
use crate::documents;
use crate::llm::{self, ConnectionResult, PiiContext};
use crate::model::{self, Obj};
use eframe::egui;
use serde_json::{Map, Value};
use std::sync::mpsc::{self, Receiver};

pub struct LlmUi {
    pub sub: String,
    pub initialized: bool,
    pub provider_id: String,
    pub endpoint: String,
    pub model: String,
    pub api_key: String,
    pub timeout_ms: String,
    pub temperature: String,
    pub show_key: bool,
    pub custom_model: String,
    pub available_models: Vec<String>,
    pub connection_message: String,
    pub connection_ok: Option<bool>,
    pub gen_tab_id: String,
    pub gen_row_id: String,
    pub doc_type: String,
    pub custom_title: String,
    pub requirements: String,
    pub custom_instructions: String,
    pub anonymize: bool,
    pub pending: Option<Receiver<Result<(String, String), String>>>,
    pub conn_pending: Option<Receiver<ConnectionResult>>,
    pub last_output: String,
    pub last_masked: String,
    pub last_model: String,
    pub last_prompt: String,
    pub last_error: String,
    pub last_doc_type: String,
    pub last_tab_id: String,
    pub last_row_id: String,
    pub last_row_name: String,
    pub last_entity_id: String,
    pub last_anonymize: bool,
    pub last_pii: Option<PiiContext>,
    pub last_rehydrated: usize,
    pub history_search: String,
    pub norm: crate::ui_norm_kit::NormKitUi,
}

impl Default for LlmUi {
    fn default() -> Self {
        Self {
            sub: "generate".into(), initialized: false, provider_id: String::new(), endpoint: String::new(), model: String::new(),
            api_key: String::new(), timeout_ms: "45000".into(), temperature: "0.3".into(), show_key: false, custom_model: String::new(),
            available_models: vec![], connection_message: String::new(), connection_ok: None,
            gen_tab_id: String::new(), gen_row_id: String::new(), doc_type: "Инструкция по охране труда (ИОТ)".into(), custom_title: String::new(),
            requirements: String::new(), custom_instructions: String::new(), anonymize: true,
            pending: None, conn_pending: None, last_output: String::new(), last_masked: String::new(), last_model: String::new(),
            last_prompt: String::new(), last_error: String::new(), last_doc_type: String::new(), last_tab_id: String::new(),
            last_row_id: String::new(), last_row_name: String::new(), last_entity_id: String::new(), last_anonymize: false, last_pii: None, last_rehydrated: 0,
            history_search: String::new(),
            norm: Default::default(),
        }
    }
}

const DOC_TYPE_PRESETS: &[&str] = &[
    "Инструкция по охране труда (ИОТ)",
    "Приказ о назначении ответственных лиц по ОТ",
    "Положение о системе управления охраной труда (СУОТ)",
    "Протокол проверки знаний требований охраны труда",
    "Акт расследования обстоятельств микротравмы",
    "Программа первичного инструктажа на рабочем месте",
];

impl OtApp {
    fn llm_load_from_db(&mut self) {
        let ent = self.active_entity().unwrap_or_default();
        let _ = ent;
        let cfg = llm::load_config(&self.store.db);
        let preset = llm::preset(&model::s(cfg.get("providerId")));
        self.llm_ui.provider_id = model::s(cfg.get("providerId"));
        self.llm_ui.endpoint = model::s(cfg.get("endpoint"));
        self.llm_ui.model = model::s(cfg.get("model"));
        self.llm_ui.api_key = model::s(cfg.get("apiKey"));
        self.llm_ui.timeout_ms = model::i(cfg.get("timeoutMs"), 45000).to_string();
        self.llm_ui.temperature = cfg.get("temperature").and_then(|v| v.as_f64()).unwrap_or(0.3).to_string();
        self.llm_ui.available_models = model::arr(cfg.get("availableModels")).iter().map(|v| model::s(Some(v))).filter(|s| !s.is_empty()).collect();
        if self.llm_ui.available_models.is_empty() { self.llm_ui.available_models = preset.popular_models.iter().map(|s| s.to_string()).collect(); }
        self.llm_ui.anonymize = model::s(cfg.get("providerKind")) == "api";
        self.llm_ui.custom_model = if self.llm_ui.available_models.iter().any(|m| *m == self.llm_ui.model) { String::new() } else { self.llm_ui.model.clone() };
        self.llm_ui.initialized = true;
    }

    pub(crate) fn llm_cfg_from_ui(&self) -> Obj {
        let mut m = Map::new();
        let pid = if self.llm_ui.provider_id.is_empty() { "ollama".to_string() } else { self.llm_ui.provider_id.clone() };
        let preset = llm::preset(&pid);
        let model_choice = if self.llm_ui.model.trim().is_empty() || self.llm_ui.model == "__custom__" { self.llm_ui.custom_model.trim().to_string() } else { self.llm_ui.model.clone() };
        let model_final = if model_choice.is_empty() { preset.default_model.to_string() } else { model_choice };
        m.insert("providerId".into(), Value::String(pid.clone()));
        m.insert("apiFormat".into(), Value::String(preset.api_format.into()));
        let ep_final = if self.llm_ui.endpoint.trim().is_empty() { preset.default_endpoint.to_string() } else { self.llm_ui.endpoint.trim().to_string() };
        let kind_final = if preset.kind == "api" || llm::endpoint_is_remote(&ep_final) { "api" } else { "local" };
        m.insert("providerKind".into(), Value::String(kind_final.into()));
        m.insert("endpoint".into(), Value::String(ep_final));
        m.insert("model".into(), Value::String(model_final));
        m.insert("apiKey".into(), Value::String(self.llm_ui.api_key.clone()));
        let timeout = self.llm_ui.timeout_ms.trim().parse::<i64>().unwrap_or(45000);
        m.insert("timeoutMs".into(), Value::Number(if timeout > 0 { timeout } else { 45000 }.into()));
        let temp = self.llm_ui.temperature.trim().replace(',', ".").parse::<f64>().unwrap_or(0.3);
        m.insert("temperature".into(), json_num(temp));
        m.insert("status".into(), Value::String(if self.llm_ui.connection_ok == Some(true) { "connected".into() } else { "idle".into() }));
        m.insert("availableModels".into(), Value::Array(self.llm_ui.available_models.iter().map(|s| Value::String(s.clone())).collect()));
        if self.llm_ui.connection_ok == Some(true) { m.insert("lastChecked".into(), Value::String(model::now_iso())); }
        if self.llm_ui.connection_ok == Some(false) { m.insert("errorMessage".into(), Value::String(self.llm_ui.connection_message.clone())); }
        m
    }

    fn llm_save_config(&mut self) {
        let cfg = self.llm_cfg_from_ui();
        llm::save_config(&mut self.store.db, &cfg);
        match self.store.save() {
            Ok(_) => self.set_status("Настройки LLM сохранены"),
            Err(e) => self.set_status(format!("Ошибка сохранения настроек LLM: {}", e)),
        }
    }

    pub(crate) fn ui_llm_studio(&mut self, ui: &mut egui::Ui) {
        if !self.llm_ui.initialized { self.llm_load_from_db(); }
        // ---- poll async results ----
        let mut finished: Option<Result<(String, String), String>> = None;
        if let Some(rx) = &self.llm_ui.pending {
            match rx.try_recv() {
                Ok(res) => { finished = Some(res); }
                Err(mpsc::TryRecvError::Empty) => { ui.ctx().request_repaint_after(std::time::Duration::from_millis(250)); }
                Err(mpsc::TryRecvError::Disconnected) => { finished = Some(Err("Поток генерации завершился неожиданно".into())); }
            }
        }
        if let Some(res) = finished {
            self.llm_ui.pending = None;
            match res {
                Ok((raw, model_used)) => {
                    let mut output = raw.clone();
                    let mut rehydrated = 0usize;
                    if self.llm_ui.last_anonymize {
                        if let Some(ctx) = &self.llm_ui.last_pii {
                            let (restored, n) = llm::rehydrate_pii(&raw, ctx);
                            output = restored; rehydrated = n;
                        }
                    }
                    self.llm_ui.last_masked = raw;
                    self.llm_ui.last_output = output.clone();
                    self.llm_ui.last_model = model_used.clone();
                    self.llm_ui.last_rehydrated = rehydrated;
                    self.llm_ui.last_error.clear();
                    // log into entity.llmLogs
                    let title = self.llm_ui.last_doc_type.clone();
                    let prompt = self.llm_ui.last_prompt.clone();
                    let tab_id = self.llm_ui.last_tab_id.clone();
                    let row_id = self.llm_ui.last_row_id.clone();
                    let row_name = self.llm_ui.last_row_name.clone();
                    let model_for_log = model_used.clone();
                    let output_snippet: String = output.chars().take(240).collect();
                    let output_full = output.clone();
                    let prompt_summary: String = prompt.chars().take(400).collect();
                    if self.store.active_entity_id() == self.llm_ui.last_entity_id {
                        let _ = self.store.update_active_entity(|ent| {
                            if !ent.get("llmLogs").map(|v| v.is_array()).unwrap_or(false) { ent.insert("llmLogs".into(), Value::Array(vec![])); }
                            let tab_name = model::arr(ent.get("tabs")).iter().map(|t| model::obj(Some(t))).find(|t| model::s(t.get("id")) == tab_id).map(|t| model::s(t.get("name"))).unwrap_or_default();
                            let mut m = Map::new();
                            m.insert("id".into(), Value::String(format!("llm_{}", uuid::Uuid::new_v4().simple())));
                            m.insert("timestamp".into(), Value::String(model::now_iso()));
                            m.insert("templateName".into(), Value::String(title.clone()));
                            m.insert("tabName".into(), Value::String(tab_name));
                            m.insert("rowIdentifier".into(), Value::String(row_name.clone()));
                            m.insert("modelUsed".into(), Value::String(model_for_log.clone()));
                            m.insert("promptSummary".into(), Value::String(prompt_summary));
                            m.insert("outputSnippet".into(), Value::String(output_snippet));
                            m.insert("fullOutput".into(), Value::String(output_full));
                            ent.get_mut("llmLogs").unwrap().as_array_mut().unwrap().push(Value::Object(m));
                            crate::audit::append_audit(ent, "generate", "", "", &row_id, &row_name, &format!("LLM-генерация: {} ({})", title, model_for_log), vec![]);
                        });

                    self.set_status(if rehydrated > 0 { format!("Готово: {} (восстановлено ПДн-маркеров: {})", model_used, rehydrated) } else { format!("Готово: {}", model_used) });
                    } else {
                        self.set_status("Организация сменилась во время генерации — результат показан, но не записан в её журнал");
                    }
                }
                Err(e) => {
                    self.llm_ui.last_error = e.clone();
                    self.set_status(format!("Ошибка LLM: {}", e));
                }
            }
        }
        let mut conn_finished: Option<ConnectionResult> = None;
        if let Some(rx) = &self.llm_ui.conn_pending {
            match rx.try_recv() {
                Ok(res) => conn_finished = Some(res),
                Err(mpsc::TryRecvError::Empty) => ui.ctx().request_repaint_after(std::time::Duration::from_millis(250)),
                Err(mpsc::TryRecvError::Disconnected) => conn_finished = Some(ConnectionResult { ok: false, models: vec![], error: Some("Поток проверки соединения завершился".into()) }),
            }
        }
        if let Some(res) = conn_finished {
            self.llm_ui.conn_pending = None;
            self.llm_ui.connection_ok = Some(res.ok);
            if res.ok {
                let mut models = res.models.clone();
                if !self.llm_ui.model.is_empty() && !models.contains(&self.llm_ui.model) { models.insert(0, self.llm_ui.model.clone()); }
                self.llm_ui.available_models = models.clone();
                self.llm_ui.connection_message = format!("Подключение успешно. Моделей: {}", res.models.len());
                let mut cfg = self.llm_cfg_from_ui();
                cfg.insert("status".into(), Value::String("connected".into()));
                cfg.insert("availableModels".into(), Value::Array(models.into_iter().map(Value::String).collect()));
                llm::save_config(&mut self.store.db, &cfg);
                let _ = self.store.save();
            } else {
                self.llm_ui.connection_message = res.error.unwrap_or_else(|| "Ошибка подключения".into());
            }
        }

        ui.heading("LLM-студия");
        ui.label("Генерация документов через Ollama / OpenAI-совместимые API (а также Anthropic и Gemini). Для облачных API ПДн маскируются по умолчанию.");
        ui.separator();
        ui.horizontal(|ui| {
            for (k, label) in [("generate", "Генерация"), ("normative", "Нормокомплект"), ("settings", "Настройки"), ("history", "История")] {
                if ui.selectable_label(self.llm_ui.sub == k, label).clicked() { self.llm_ui.sub = k.to_string(); }
            }
        });
        ui.separator();
        match self.llm_ui.sub.as_str() {
            "settings" => self.ui_llm_settings(ui),
            "history" => self.ui_llm_history(ui),
            "normative" => self.ui_llm_normative(ui),
            _ => self.ui_llm_generate(ui),
        }
    }

    fn ui_llm_settings(&mut self, ui: &mut egui::Ui) {
        let presets = llm::presets();
        ui.group(|ui| {
            egui::Grid::new("llm_settings_grid").num_columns(2).spacing([10.0, 6.0]).show(ui, |ui| {
                ui.label("Провайдер");
                let cur = presets.iter().find(|p| p.id == self.llm_ui.provider_id).map(|p| p.name).unwrap_or("—");
                let mut new_pid: Option<String> = None;
                egui::ComboBox::from_id_salt("llm_provider_combo").width(420.0).selected_text(cur).show_ui(ui, |ui| {
                    for p in &presets { if ui.selectable_label(self.llm_ui.provider_id == p.id, p.name).clicked() { new_pid = Some(p.id.to_string()); } }
                });
                if let Some(pid) = new_pid {
                    let p = llm::preset(&pid);
                    self.llm_ui.provider_id = p.id.into();
                    self.llm_ui.endpoint = p.default_endpoint.into();
                    self.llm_ui.model = p.default_model.into();
                    self.llm_ui.custom_model.clear();
                    self.llm_ui.available_models = p.popular_models.iter().map(|s| s.to_string()).collect();
                    self.llm_ui.connection_ok = None;
                    self.llm_ui.connection_message.clear();
                    self.llm_ui.anonymize = p.kind == "api" || llm::endpoint_is_remote(&self.llm_ui.endpoint);
                }
                ui.end_row();
                ui.label("Endpoint (URL API)"); ui.add(egui::TextEdit::singleline(&mut self.llm_ui.endpoint).desired_width(480.0)); ui.end_row();
                ui.label("Модель");
                ui.vertical(|ui| {
                    let model_choice = if self.llm_ui.model == "__custom__" { "__custom__".to_string() } else { self.llm_ui.model.clone() };
                    egui::ComboBox::from_id_salt("llm_model_combo").width(420.0).selected_text(if model_choice == "__custom__" { "— своя модель —".into() } else if model_choice.is_empty() { "— выберите —".into() } else { model_choice.clone() }).show_ui(ui, |ui| {
                        for m in &self.llm_ui.available_models { if ui.selectable_label(self.llm_ui.model == *m, m).clicked() { self.llm_ui.model = m.clone(); } }
                        if ui.selectable_label(self.llm_ui.model == "__custom__", "— своя модель —").clicked() { self.llm_ui.model = "__custom__".into(); }
                    });
                    if self.llm_ui.model == "__custom__" {
                        ui.add(egui::TextEdit::singleline(&mut self.llm_ui.custom_model).desired_width(420.0).hint_text("Имя модели, например: qwen2.5:7b"));
                    }
                });
                ui.end_row();
                ui.label("API-ключ");
                ui.horizontal(|ui| {
                    let mut key = self.llm_ui.api_key.clone();
                    if self.llm_ui.show_key { ui.add(egui::TextEdit::singleline(&mut key).desired_width(360.0)); }
                    else { ui.add(egui::TextEdit::singleline(&mut key).desired_width(360.0).password(true)); }
                    self.llm_ui.api_key = key;
                    ui.checkbox(&mut self.llm_ui.show_key, "показать");
                    let p = llm::preset(&self.llm_ui.provider_id);
                    if p.requires_api_key { ui.label("обязателен"); } else { ui.label("не требуется для локального сервера"); }
                });
                ui.end_row();
                ui.label("Температура"); ui.add(egui::TextEdit::singleline(&mut self.llm_ui.temperature).desired_width(80.0)); ui.end_row();
                ui.label("Тайм-аут, мс"); ui.add(egui::TextEdit::singleline(&mut self.llm_ui.timeout_ms).desired_width(100.0)); ui.end_row();
            });
            ui.horizontal(|ui| {
                if ui.button("💾 Сохранить настройки").clicked() { self.llm_save_config(); }
                let checking = self.llm_ui.conn_pending.is_some();
                if ui.add_enabled(!checking, egui::Button::new(if checking { "Проверка…" } else { "🔌 Проверить подключение" })).clicked() {
                    let cfg = self.llm_cfg_from_ui();
                    let (tx, rx) = mpsc::channel();
                    std::thread::spawn(move || { let res = llm::check_connection(&cfg); let _ = tx.send(res); });
                    self.llm_ui.conn_pending = Some(rx);
                    self.llm_ui.connection_message = "Проверка подключения…".into();
                    self.llm_ui.connection_ok = None;
                }
                // provider change: keep endpoint/model edits in cfg on save
            });
            if !self.llm_ui.connection_message.is_empty() {
                match self.llm_ui.connection_ok {
                    Some(true) => { ui.colored_label(egui::Color32::DARK_GREEN, format!("✔ {}", self.llm_ui.connection_message)); }
                    Some(false) => { ui.colored_label(egui::Color32::RED, format!("✖ {}", self.llm_ui.connection_message)); }
                    None => { ui.label(&self.llm_ui.connection_message); }
                }
            }
            let p = llm::preset(&self.llm_ui.provider_id);
            ui.separator();
            ui.label(format!("Формат API: {} | Тип: {} | Ключ: {}", p.api_format, if p.kind == "api" { "облачный API" } else { "локальный сервер" }, if p.requires_api_key { "требуется" } else { "не требуется" }));
            if !self.llm_ui.api_key.is_empty() { ui.label("API-ключ хранится в data/ot_database.json; не передавайте файл базы третьим лицам."); }
        });
        ui.add_space(6.0);
        ui.group(|ui| {
            ui.strong("Защита персональных данных");
            ui.label("Скрываются: ФИО и контакты в колонках, распознанных как персональные данные (ФИО, сотрудник, СНИЛС, таб. №, телефон, e-mail, адрес, ИНН), а также СНИЛС, e-mail, телефон и ИНН внутри текста.");
            ui.label("НЕ скрываются: имена в свободном тексте, нестандартные колонки, данные самой организации (для API-провайдеров маскируются и реквизиты организации). Для полной приватности используйте Ollama.");
            ui.label("После ответа модели скрытые значения восстанавливаются локально по маркерам.");
        });
    }

    fn ui_llm_generate(&mut self, ui: &mut egui::Ui) {
        let ent = match self.active_entity() { Some(e) => e, None => { ui.label("Нет активной организации."); return; } };
        let tabs = model::arr(ent.get("tabs"));
        if self.llm_ui.gen_tab_id.is_empty() {
            // prefer employees
            let emp = tabs.iter().map(|t| model::obj(Some(t))).find(|t| model::s(t.get("moduleId")) == "employees");
            self.llm_ui.gen_tab_id = emp.map(|t| model::s(t.get("id"))).or_else(|| tabs.first().map(|t| model::s(model::obj(Some(t)).get("id")))).unwrap_or_default();
        }
        let rows: Vec<(String, String)> = {
            let mut v = Vec::new();
            for tv in &tabs {
                let tab = model::obj(Some(tv));
                if model::s(tab.get("id")) == self.llm_ui.gen_tab_id {
                    let cols = model::columns(&tab);
                    for r in model::arr(tab.get("rows")) {
                        let o = model::obj(Some(&r));
                        let id = model::s(o.get("id"));
                        let name = model::display_name(&o, &cols);
                        let is_id = name == id;
                        v.push((id.clone(), if is_id { format!("{} [{}]", name, id) } else { name }));
                    }
                    break;
                }
            }
            v
        };
        ui.group(|ui| {
            egui::Grid::new("llm_gen_grid").num_columns(2).spacing([10.0, 6.0]).show(ui, |ui| {
                ui.label("Таблица (запись)");
                ui.horizontal(|ui| {
                    let cur_tab = tabs.iter().map(|t| model::obj(Some(t))).find(|t| model::s(t.get("id")) == self.llm_ui.gen_tab_id).map(|t| model::s(t.get("name"))).unwrap_or_else(|| "— выберите —".into());
                    egui::ComboBox::from_id_salt("llm_gen_tab").width(200.0).selected_text(cur_tab).show_ui(ui, |ui| {
                        for tv in &tabs {
                            let tab = model::obj(Some(tv));
                            let id = model::s(tab.get("id"));
                            if ui.selectable_label(self.llm_ui.gen_tab_id == id, model::s(tab.get("name"))).clicked() { self.llm_ui.gen_tab_id = id; self.llm_ui.gen_row_id.clear(); }
                        }
                    });
                    let cur_row = rows.iter().find(|(id, _)| *id == self.llm_ui.gen_row_id).map(|(_, n)| n.clone()).unwrap_or_else(|| "— выберите запись —".into());
                    egui::ComboBox::from_id_salt("llm_gen_row").width(300.0).selected_text(cur_row).show_ui(ui, |ui| {
                        for (id, name) in &rows { if ui.selectable_label(self.llm_ui.gen_row_id == *id, name).clicked() { self.llm_ui.gen_row_id = id.clone(); } }
                    });
                });
                ui.end_row();
                ui.label("Тип документа");
                ui.vertical(|ui| {
                    egui::ComboBox::from_id_salt("llm_doc_type_combo").width(420.0).selected_text(&self.llm_ui.doc_type).show_ui(ui, |ui| {
                        for p in DOC_TYPE_PRESETS { if ui.selectable_label(self.llm_ui.doc_type == *p, *p).clicked() { self.llm_ui.doc_type = p.to_string(); self.llm_ui.custom_title.clear(); } }
                        if ui.selectable_label(self.llm_ui.doc_type == "__custom__", "— свой заголовок —").clicked() { self.llm_ui.doc_type = "__custom__".into(); }
                    });
                    if self.llm_ui.doc_type == "__custom__" { ui.add(egui::TextEdit::singleline(&mut self.llm_ui.custom_title).desired_width(420.0).hint_text("Заголовок документа")); }
                });
                ui.end_row();
                ui.label("Требования к документу"); ui.add(egui::TextEdit::multiline(&mut self.llm_ui.requirements).desired_rows(3).desired_width(520.0).hint_text("Структура/требования к содержанию (необязательно)")); ui.end_row();
                ui.label("Доп. указания"); ui.add(egui::TextEdit::multiline(&mut self.llm_ui.custom_instructions).desired_rows(2).desired_width(520.0).hint_text("Особые пожелания к документу (необязательно)")); ui.end_row();
            });
            ui.horizontal(|ui| {
                ui.checkbox(&mut self.llm_ui.anonymize, "Обезличивать ПДн перед отправкой в LLM");
                if llm::preset(&self.llm_ui.provider_id).kind == "local" { ui.label("(локальный сервер — можно оставить включённым)"); }
                else { ui.label("(настоятельно рекомендуется для облачных API)"); }
            });
        });
        ui.separator();
        let busy = self.llm_ui.pending.is_some();
        ui.horizontal(|ui| {
            let can = !busy && !self.llm_ui.gen_row_id.is_empty();
            if ui.add_enabled(can, egui::Button::new(if busy { "⏳ Генерация…" } else { "✨ Сгенерировать документ" })).clicked() {
                self.llm_start_generation();
            }
            if busy { ui.spinner(); ui.label("Ожидание ответа модели…"); }
            if !self.llm_ui.last_output.is_empty() && !busy {
                if ui.button("💾 Сохранить в DOCX").clicked() { self.llm_save_output_docx(); }
            }
            if ui.button("Очистить результат").clicked() { self.llm_ui.last_output.clear(); self.llm_ui.last_error.clear(); self.llm_ui.last_masked.clear(); }
        });
        if !self.llm_ui.last_error.is_empty() {
            ui.colored_label(egui::Color32::RED, format!("Ошибка: {}", self.llm_ui.last_error));
            ui.label("Проверьте настройки подключения (endpoint, модель, API-ключ) или запустите локальный сервер Ollama.");
        }
        if !self.llm_ui.last_model.is_empty() && !self.llm_ui.last_output.is_empty() {
            ui.horizontal_wrapped(|ui| {
                ui.label(format!("Модель: {}", self.llm_ui.last_model));
                if self.llm_ui.last_rehydrated > 0 { ui.label(format!("Восстановлено ПДн-маркеров: {}", self.llm_ui.last_rehydrated)); }
            });
        }
        if !self.llm_ui.last_output.is_empty() {
            ui.separator();
            ui.strong("Результат (можно отредактировать перед сохранением в DOCX)");
            egui::ScrollArea::vertical().max_height(420.0).id_salt("llm_output_scroll").show(ui, |ui| {
                ui.add(egui::TextEdit::multiline(&mut self.llm_ui.last_output).desired_rows(16).desired_width(f32::INFINITY));
            });
        }
    }

    fn llm_start_generation(&mut self) {
        let ent = match self.active_entity() { Some(e) => e, None => return };
        let title = if self.llm_ui.doc_type == "__custom__" { self.llm_ui.custom_title.trim().to_string() } else { self.llm_ui.doc_type.clone() };
        let title = if title.is_empty() { "Документ по охране труда".to_string() } else { title };
        let tab_id = self.llm_ui.gen_tab_id.clone();
        let row_id = self.llm_ui.gen_row_id.clone();
        let mut found: Option<(Obj, Obj, String)> = None;
        for tv in model::arr(ent.get("tabs")) {
            let tab = match tv.as_object() { Some(t) => t, None => continue };
            if model::s(tab.get("id")) != tab_id { continue; }
            let cols = model::columns(tab);
            for rv in model::arr(tab.get("rows")) {
                let row = match rv.as_object() { Some(r) => r, None => continue };
                if model::s(row.get("id")) == row_id {
                    let name = model::display_name(row, &cols);
                    found = Some((tab.clone(), row.clone(), name));
                    break;
                }
            }
            break;
        }
        let (tab, row, row_name) = match found { Some(v) => v, None => { self.set_status("Выберите таблицу и запись"); return; } };
        let cfg = self.llm_cfg_from_ui();
        let anonymize = self.llm_ui.anonymize || llm::endpoint_is_remote(&model::s(cfg.get("endpoint")));
        let entity_id = self.store.active_entity_id();
        let prompt = llm::build_prompt(&ent, &tab, &row, &title, &self.llm_ui.requirements, &self.llm_ui.custom_instructions, anonymize);
        let pii = llm::extract_pii_context(&ent, &tab, &row);
        let preset_info = llm::preset(&model::s(cfg.get("providerId")));
        let model_label = format!("{}: {}", preset_info.name, model::s(cfg.get("model")));
        self.llm_ui.last_doc_type = title;
        self.llm_ui.last_entity_id = entity_id;
        self.llm_ui.last_tab_id = tab_id;
        self.llm_ui.last_row_id = row_id;
        self.llm_ui.last_row_name = row_name;
        self.llm_ui.last_prompt = prompt.clone();
        self.llm_ui.last_anonymize = anonymize;
        self.llm_ui.last_pii = Some(pii);
        self.llm_ui.last_error.clear();
        self.llm_ui.last_output.clear();
        self.llm_ui.last_masked.clear();
        self.llm_ui.last_rehydrated = 0;
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            let res = llm::generate_text(&cfg, &prompt).map(|text| (text, model_label));
            let _ = tx.send(res);
        });
        self.llm_ui.pending = Some(rx);
        self.set_status("Запрос отправлен в LLM…");
    }

    fn llm_save_output_docx(&mut self) {
        let text = self.llm_ui.last_output.clone();
        if text.trim().is_empty() { self.set_status("Нет текста для сохранения"); return; }
        if !self.llm_ui.last_entity_id.is_empty() && self.store.active_entity_id() != self.llm_ui.last_entity_id {
            self.set_status("Результат относится к другой организации — переключитесь обратно, чтобы сохранить документ");
            return;
        }
        let title = if self.llm_ui.last_doc_type.is_empty() { "Документ LLM".to_string() } else { self.llm_ui.last_doc_type.clone() };
        let stem = format!("{}_{}", documents::safe_file_name(&title), chrono::Local::now().format("%Y%m%d_%H%M%S"));
        let row_id = self.llm_ui.last_row_id.clone();
        let row_name = self.llm_ui.last_row_name.clone();
        let tab_id = self.llm_ui.last_tab_id.clone();
        let root = self.store.data_root.clone();
        let mut msg = String::new();
        let res = self.store.update_active_entity(|ent| {
            let tab_owned = model::arr(ent.get("tabs")).into_iter().find(|t| model::s(t.get("id")) == tab_id);
            let tab_name = tab_owned.as_ref().map(|t| model::s(t.get("name"))).unwrap_or_default();
            match documents::save_text_document(ent, &root, &title, "Документы", &stem, &text, tab_owned.as_ref().and_then(|v| v.as_object()), &row_name) {
                Ok(info) => {
                    crate::audit::append_audit(ent, "generate", &tab_id, &tab_name, &row_id, &row_name, &format!("Сохранён документ LLM: {}", info.file_name), vec![crate::audit::AuditChange::new("Файл", "", info.relative_path.clone())]);
                    msg = format!("Документ сохранён: {}", info.relative_path);
                }
                Err(e) => msg = format!("Ошибка сохранения документа: {}", e),
            }
        });
        match res { Ok(_) => self.set_status(msg), Err(e) => self.set_status(format!("Ошибка: {}", e)) }
    }

    fn ui_llm_history(&mut self, ui: &mut egui::Ui) {
        let ent = match self.active_entity() { Some(e) => e, None => { ui.label("Нет активной организации."); return; } };
        ui.horizontal(|ui| { ui.label("Поиск:"); ui.add(egui::TextEdit::singleline(&mut self.llm_ui.history_search).desired_width(300.0)); });
        ui.separator();
        let q = self.llm_ui.history_search.trim().to_lowercase();
        let logs = model::arr(ent.get("llmLogs"));
        let mut save_idx: Option<usize> = None;
        let mut delete_idx: Option<usize> = None;
        egui::ScrollArea::vertical().show(ui, |ui| {
            if logs.is_empty() { ui.label("История генераций пуста."); return; }
            for (i, lv) in logs.iter().enumerate().rev() {
                let l = model::obj(Some(lv));
                let hay = format!("{} {} {} {}", model::s(l.get("templateName")), model::s(l.get("modelUsed")), model::s(l.get("rowIdentifier")), model::s(l.get("outputSnippet"))).to_lowercase();
                if !q.is_empty() && !hay.contains(&q) { continue; }
                ui.group(|ui| {
                    ui.horizontal_wrapped(|ui| {
                        ui.strong(model::s(l.get("templateName")));
                        ui.label(format!("| {}", model::s(l.get("modelUsed"))));
                        ui.label(format!("| {}", model::s(l.get("timestamp"))));
                        ui.label(format!("| {} / {}", model::s(l.get("tabName")), model::s(l.get("rowIdentifier"))));
                    });
                    ui.label(model::s(l.get("outputSnippet"))).on_hover_text(model::s(l.get("fullOutput")));
                    ui.horizontal(|ui| {
                        ui.collapsing("Полный ответ", |ui| { ui.label(model::s(l.get("fullOutput"))); });
                        ui.collapsing("Промпт (фрагмент)", |ui| { ui.label(model::s(l.get("promptSummary"))); });
                        if ui.small_button("Сохранить в DOCX").clicked() { save_idx = Some(i); }
                        if ui.small_button("Удалить запись").clicked() { delete_idx = Some(i); }
                    });
                });
            }
        });
        if let Some(i) = save_idx {
            let logs = model::arr(ent.get("llmLogs"));
            let l = model::obj(logs.get(i));
            let text = model::s(l.get("fullOutput"));
            let title = model::s(l.get("templateName"));
            let stem = format!("{}_{}", documents::safe_file_name(&title), chrono::Local::now().format("%Y%m%d_%H%M%S"));
            let row_name = model::s(l.get("rowIdentifier"));
            let root = self.store.data_root.clone();
            let mut msg = String::new();
            let res = self.store.update_active_entity(|ent| {
                match documents::save_text_document(ent, &root, &title, "Документы", &stem, &text, None, &row_name) {
                    Ok(info) => { msg = format!("Документ сохранён: {}", info.relative_path); crate::audit::append_audit(ent, "generate", "", "", "", &row_name, &format!("Сохранён документ из истории LLM: {}", info.file_name), vec![]); }
                    Err(e) => msg = format!("Ошибка: {}", e),
                }
            });
            match res { Ok(_) => self.set_status(msg), Err(e) => self.set_status(format!("Ошибка: {}", e)) }
        }
        if let Some(i) = delete_idx {
            let _ = self.store.update_active_entity(|ent| {
                if let Some(arr) = ent.get_mut("llmLogs").and_then(|v| v.as_array_mut()) {
                    if i < arr.len() { arr.remove(i); }
                }
            });
            self.set_status("Запись истории удалена");
        }
    }
}

fn json_num(v: f64) -> Value { serde_json::Number::from_f64(v).map(Value::Number).unwrap_or(Value::Null) }
