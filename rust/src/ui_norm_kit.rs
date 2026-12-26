use crate::app::OtApp;
use crate::llm;
use crate::model::{self, Obj};
use crate::normative_kit::{self, BatchEvent};
use eframe::egui;
use serde_json::{Map, Value};
use std::collections::BTreeSet;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver};
use std::sync::Arc;

pub struct NormKitUi {
    pub initialized: bool,
    pub selected: BTreeSet<String>,
    pub year: String,
    pub extra: String,
    pub anonymize: bool,
    pub running: bool,
    pub total: usize,
    pub done: usize,
    pub failed: usize,
    pub current: String,
    pub messages: Vec<String>,
    pub last_dir: String,
    pub pending: Option<Receiver<BatchEvent>>,
    pub stop: Option<Arc<AtomicBool>>,
    pub entity_id: String,
}

impl Default for NormKitUi {
    fn default() -> Self {
        Self {
            initialized: false, selected: BTreeSet::new(), year: String::new(), extra: String::new(), anonymize: true,
            running: false, total: 0, done: 0, failed: 0, current: String::new(), messages: Vec::new(), last_dir: String::new(),
            pending: None, stop: None, entity_id: String::new(),
        }
    }
}

fn selected_vec(set: &BTreeSet<String>) -> Vec<String> { set.iter().cloned().collect() }

impl OtApp {
    pub(crate) fn ui_llm_normative(&mut self, ui: &mut egui::Ui) {
        // Вся вкладка прокручивается: журнал запуска и прогресс не должны уходить за нижнюю границу окна.
        egui::ScrollArea::vertical().id_salt("normkit_scroll").auto_shrink([false, false]).show(ui, |ui| {
            self.ui_llm_normative_body(ui);
        });
    }

    fn ui_llm_normative_body(&mut self, ui: &mut egui::Ui) {
        let ent = match self.active_entity() { Some(e) => e, None => { ui.label("Нет активной организации."); return; } };
        let catalog = normative_kit::catalog();
        if !self.llm_ui.norm.initialized {
            self.llm_ui.norm.initialized = true;
            for d in &catalog { if d.default_selected { self.llm_ui.norm.selected.insert(d.id.to_string()); } }
            self.llm_ui.norm.year = chrono::Local::now().format("%Y").to_string();
            let remote_or_api = llm::endpoint_is_remote(&self.llm_ui.endpoint) || llm::preset(&self.llm_ui.provider_id).kind == "api";
            self.llm_ui.norm.anonymize = remote_or_api;
            self.llm_ui.norm.last_dir = self.store.data_root.join("documents").join("Нормокомплект").join(&self.llm_ui.norm.year).display().to_string();
        }
        ui.heading("Нормокомплект: разработка нормативной базы организации через LLM");
        ui.label("Выберите виды документов — приложение последовательно запросит модель и сохранит каждый документ в DOCX: documents/Нормокомплект/<год>/<категория>/. Для должностных инструкций, программ инструктажей и стажировки создаётся отдельный документ на каждую должность из штатного расписания.");
        ui.label("Без LLM приложение работает автономно: заполняет шаблоны и ведёт учёт. Этот раздел требует настроенного подключения LLM (Ollama / LM Studio / OpenAI-совместимый API и др.) — настройки на вкладке «Настройки».");
        ui.separator();
        ui.horizontal_wrapped(|ui| {
            if ui.button("Отметить базовые положения").clicked() {
                self.llm_ui.norm.selected.clear();
                for d in &catalog { if d.default_selected { self.llm_ui.norm.selected.insert(d.id.to_string()); } }
            }
            if ui.button("Отметить всё").clicked() {
                self.llm_ui.norm.selected = catalog.iter().map(|d| d.id.to_string()).collect();
            }
            if ui.button("Снять всё").clicked() { self.llm_ui.norm.selected.clear(); }
            ui.separator();
            let count = normative_kit::count_tasks(&ent, &selected_vec(&self.llm_ui.norm.selected));
            ui.label(format!("Выбрано видов: {}; документов к генерации: {}", self.llm_ui.norm.selected.len(), count));
        });
        ui.add_space(4.0);
        let mut groups: Vec<&str> = Vec::new();
        for d in &catalog { if !groups.contains(&d.group) { groups.push(d.group); } }
        ui.group(|ui| {
            egui::ScrollArea::vertical().max_height(300.0).id_salt("norm_catalog_scroll").show(ui, |ui| {
                for g in groups {
                    ui.strong(g);
                    for d in catalog.iter().filter(|d| d.group == g) {
                        let mut on = self.llm_ui.norm.selected.contains(d.id);
                        let extra = if d.per_position == normative_kit::PositionScope::None { String::new() } else { format!("  [по должностям: {} поз.]", normative_kit::positions_count(&ent, d)) };
                        if ui.checkbox(&mut on, format!("{}{}", d.title, extra)).changed() {
                            if on { self.llm_ui.norm.selected.insert(d.id.to_string()); } else { self.llm_ui.norm.selected.remove(d.id); }
                        }
                    }
                    ui.add_space(4.0);
                }
            });
        });
        ui.add_space(4.0);
        egui::Grid::new("norm_params_grid").num_columns(2).spacing([8.0, 6.0]).show(ui, |ui| {
            ui.label("Год нормокомплекта"); ui.add(egui::TextEdit::singleline(&mut self.llm_ui.norm.year).desired_width(100.0)); ui.end_row();
            ui.label("Доп. указания для модели"); ui.add(egui::TextEdit::multiline(&mut self.llm_ui.norm.extra).desired_rows(2).desired_width(560.0).hint_text("Например: численность 45 человек, основной вид деятельности — склад и сервисное обслуживание; учесть работу на высоте и электробезопасность")); ui.end_row();
        });
        let provider = llm::preset(&self.llm_ui.provider_id);
        let forced_remote = llm::endpoint_is_remote(&self.llm_ui.endpoint) || provider.kind == "api";
        ui.horizontal(|ui| {
            ui.checkbox(&mut self.llm_ui.norm.anonymize, "Обезличивать реквизиты организации перед отправкой в LLM");
            if forced_remote { ui.label("(для облачного API / не-loopback адреса включено принудительно)"); } else { ui.label("(локальный сервер — можно выключить, чтобы модель видела реальные реквизиты)"); }
        });
        let effective_anon = self.llm_ui.norm.anonymize || forced_remote;
        if effective_anon { ui.label("В промпт не попадают наименование, адрес, ИНН/КПП/ОГРН и ФИО руководителя — используются маркеры, которые восстанавливаются в готовом документе локально. Персональные данные работников в промпт не включаются."); }
        ui.separator();
        let selected = selected_vec(&self.llm_ui.norm.selected);
        let count = normative_kit::count_tasks(&ent, &selected);
        ui.horizontal_wrapped(|ui| {
            let can_start = !self.llm_ui.norm.running && count > 0;
            if ui.add_enabled(can_start, egui::Button::new(if self.llm_ui.norm.running { "⏳ Генерация…" } else { "▶ Сформировать нормокомплект" })).clicked() {
                self.start_normative_batch(count);
            }
            if self.llm_ui.norm.running {
                ui.spinner();
                let stopping = self.llm_ui.norm.stop.as_ref().map(|s| s.load(Ordering::SeqCst)).unwrap_or(false);
                if ui.add_enabled(!stopping, egui::Button::new(if stopping { "Останавливается…" } else { "■ Остановить после текущего" })).clicked() {
                    if let Some(s) = &self.llm_ui.norm.stop { s.store(true, Ordering::SeqCst); }
                }
            }
            if ui.button("📂 Открыть папку нормокомплекта").clicked() {
                let dir = if self.llm_ui.norm.last_dir.is_empty() { self.store.data_root.join("documents").join("Нормокомплект") } else { std::path::PathBuf::from(&self.llm_ui.norm.last_dir) };
                let _ = std::fs::create_dir_all(&dir);
                let _ = open::that(&dir);
            }
        });
        if self.llm_ui.norm.running || self.llm_ui.norm.total > 0 {
            let total = self.llm_ui.norm.total.max(1);
            let frac = self.llm_ui.norm.done as f32 / total as f32;
            ui.add(egui::ProgressBar::new(frac.clamp(0.0, 1.0)).show_percentage().text(format!("{}/{}", self.llm_ui.norm.done, self.llm_ui.norm.total)));
            if self.llm_ui.norm.running {
                ui.label(format!("Текущий документ: {}", if self.llm_ui.norm.current.is_empty() { "…" } else { &self.llm_ui.norm.current }));
                if !effective_anon { ui.label("Модель видит реквизиты организации (обезличивание выключено)."); }
            } else {
                let ok = self.llm_ui.norm.done.saturating_sub(self.llm_ui.norm.failed);
                ui.label(format!("Готово: успешно — {}, ошибок — {}, всего обработано — {} из {}", ok, self.llm_ui.norm.failed, self.llm_ui.norm.done, self.llm_ui.norm.total));
            }
        }
        if !self.llm_ui.norm.last_dir.is_empty() { ui.label(format!("Папка результата: {}", self.llm_ui.norm.last_dir)); }
        if !self.llm_ui.norm.messages.is_empty() {
            ui.separator();
            ui.strong("Журнал запуска");
            egui::ScrollArea::vertical().max_height(320.0).id_salt("norm_log_scroll").show(ui, |ui| {
                for m in self.llm_ui.norm.messages.iter().rev() {
                    let color = if m.starts_with('✖') { egui::Color32::RED } else if m.starts_with('✓') { egui::Color32::DARK_GREEN } else { ui.visuals().text_color() };
                    ui.colored_label(color, m);
                }
            });
        }
    }

    fn start_normative_batch(&mut self, expected: usize) {
        let ent = match self.active_entity() { Some(e) => e, None => return };
        let cfg = self.llm_cfg_from_ui();
        let endpoint = model::s(cfg.get("endpoint"));
        let provider_id = model::s(cfg.get("providerId"));
        let preset = llm::preset(&provider_id);
        let api_key = model::s(cfg.get("apiKey"));
        if endpoint.trim().is_empty() { self.llm_ui.norm.messages.push("✖ Не указан URL-адрес API в настройках LLM.".into()); self.set_status("Не указан URL API"); return; }
        if (preset.requires_api_key || llm::endpoint_is_remote(&endpoint)) && api_key.trim().is_empty() {
            let msg = format!("✖ Для провайдера «{}» требуется API-ключ. Укажите его на вкладке «Настройки» LLM-студии.", preset.name);
            self.llm_ui.norm.messages.push(msg.clone()); self.set_status(msg); return;
        }
        let year = { let y = self.llm_ui.norm.year.trim().to_string(); if y.is_empty() { chrono::Local::now().format("%Y").to_string() } else { y } };
        let effective_anon = self.llm_ui.norm.anonymize || llm::endpoint_is_remote(&endpoint) || preset.kind == "api";
        let tasks = normative_kit::build_tasks(&ent, &selected_vec(&self.llm_ui.norm.selected), &year, &self.llm_ui.norm.extra, effective_anon);
        if tasks.is_empty() {
            self.llm_ui.norm.messages.push("✖ Нет документов для генерации: выберите виды документов (для должностных документов нужно заполненное штатное расписание).".into());
            self.set_status("Нет выбранных документов"); return;
        }
        let total = tasks.len();
        let model_label = format!("{}: {}", preset.name, model::s(cfg.get("model")));
        let (tx, rx) = mpsc::channel();
        let stop = Arc::new(AtomicBool::new(false));
        let stop_worker = stop.clone();
        let cfg_worker = cfg.clone();
        let handle = std::thread::spawn(move || { normative_kit::run_batch(tasks, cfg_worker, stop_worker, tx, model_label); });
        drop(handle);
        self.llm_ui.norm.running = true;
        self.llm_ui.norm.total = total;
        self.llm_ui.norm.done = 0;
        self.llm_ui.norm.failed = 0;
        self.llm_ui.norm.current.clear();
        self.llm_ui.norm.messages.clear();
        self.llm_ui.norm.messages.push(format!("▶ Запуск нормокомплекта: документов — {} ({}), обезличивание: {}", total, if expected != total { "пересчитано" } else { "выбрано" }, if effective_anon { "да" } else { "нет" }));
        self.llm_ui.norm.last_dir = self.store.data_root.join("documents").join("Нормокомплект").join(&year).display().to_string();
        self.llm_ui.norm.entity_id = self.store.active_entity_id();
        self.llm_ui.norm.stop = Some(stop);
        self.llm_ui.norm.pending = Some(rx);
        self.set_status(format!("Нормокомплект: запущено документов — {}", total));
    }

    /// Опрос фоновой очереди нормокомплекта; вызывается каждый кадр из OtApp::update.
    pub(crate) fn poll_normative_batch(&mut self, ctx: &egui::Context) {
        if self.llm_ui.norm.pending.is_none() { return; }
        let mut events: Vec<BatchEvent> = Vec::new();
        let mut disconnected = false;
        if let Some(rx) = &self.llm_ui.norm.pending {
            loop {
                match rx.try_recv() {
                    Ok(ev) => events.push(ev),
                    Err(mpsc::TryRecvError::Empty) => { ctx.request_repaint_after(std::time::Duration::from_millis(300)); break; }
                    Err(mpsc::TryRecvError::Disconnected) => { disconnected = true; break; }
                }
            }
        }
        let mut terminal = false;
        for ev in events {
            match ev {
                BatchEvent::Started { total } => { self.llm_ui.norm.total = total; self.llm_ui.norm.done = 0; self.llm_ui.norm.failed = 0; self.llm_ui.norm.running = true; }
                BatchEvent::Progress { done, total, title } => { self.llm_ui.norm.done = done; self.llm_ui.norm.total = total; self.llm_ui.norm.current = title; }
                BatchEvent::Doc { done, total, task, text, error, model, rehydrated } => {
                    self.llm_ui.norm.done = done; self.llm_ui.norm.total = total;
                    if let Some(text) = text {
                        let root = self.store.data_root.clone();
                        let entity_id = self.llm_ui.norm.entity_id.clone();
                        let model_used = model.clone();
                        let title = task.title.clone();
                        let task_for_save = task.clone();
                        let text_for_log = text.clone();
                        let mut msg = String::new();
                        let res = if entity_id.is_empty() {
                            Err(anyhow::anyhow!("не указана организация запуска"))
                        } else {
                            self.store.update_entity(&entity_id, |ent| {
                                match normative_kit::save_normative_document(ent, &root, &task_for_save, &text_for_log) {
                                    Ok(info) => {
                                        // журнал LLM-студии (в ту же организацию, для которой шёл запуск)
                                        model::ensure_array_field(ent, "llmLogs");
                                        let mut log = Map::new();
                                        log.insert("id".into(), Value::String(model::new_id("llm")));
                                        log.insert("timestamp".into(), Value::String(model::now_iso()));
                                        log.insert("templateName".into(), Value::String(task_for_save.title.clone()));
                                        log.insert("tabName".into(), Value::String(format!("Нормокомплект {}", task_for_save.year)));
                                        log.insert("rowIdentifier".into(), Value::String(task_for_save.position.clone()));
                                        log.insert("modelUsed".into(), Value::String(model_used.clone()));
                                        log.insert("promptSummary".into(), Value::String(task_for_save.prompt.chars().take(400).collect()));
                                        log.insert("outputSnippet".into(), Value::String(text_for_log.chars().take(240).collect()));
                                        log.insert("fullOutput".into(), Value::String(text_for_log.clone()));
                                        if let Some(arr) = ent.get_mut("llmLogs").and_then(|v| v.as_array_mut()) { arr.push(Value::Object(log)); }
                                        msg = format!("✓ {} → {} (ПДн-маркеров восстановлено: {})", info.title, info.relative_path, rehydrated);
                                    }
                                    Err(e) => { msg = format!("✖ {}: ошибка сохранения: {}", title, e); }
                                }
                            }).map_err(|e| anyhow::anyhow!("{}", e))
                        };
                        if let Err(e) = res { msg = format!("✖ {}: ошибка БД: {}", title, e); }
                        let ok = msg.starts_with('✓');
                        if !ok { self.llm_ui.norm.failed += 1; }
                        self.llm_ui.norm.messages.push(msg.clone());
                        self.set_status(msg);
                    } else {
                        let e = error.unwrap_or_else(|| "неизвестная ошибка LLM".into());
                        self.llm_ui.norm.failed += 1;
                        let msg = format!("✖ {}: {}", task.title, e);
                        self.llm_ui.norm.messages.push(msg.clone());
                        self.set_status(msg);
                    }
                    if self.llm_ui.norm.messages.len() > 80 { let drain = self.llm_ui.norm.messages.len() - 80; self.llm_ui.norm.messages.drain(0..drain); }
                }
                BatchEvent::Finished { done, total, failed } => {
                    terminal = true;
                    let failed_total = failed.max(self.llm_ui.norm.failed);
                    self.llm_ui.norm.running = false; self.llm_ui.norm.done = done; self.llm_ui.norm.total = total; self.llm_ui.norm.failed = failed_total;
                    self.llm_ui.norm.messages.push(format!("■ Готово: успешно — {}, ошибок — {}, всего — {}", done.saturating_sub(failed_total), failed_total, total));
                    self.set_status(format!("Нормокомплект готов: успешно {}, ошибок {}", done.saturating_sub(failed_total), failed_total));
                }
                BatchEvent::Cancelled { done, total, failed } => {
                    terminal = true;
                    let failed_total = failed.max(self.llm_ui.norm.failed);
                    self.llm_ui.norm.running = false; self.llm_ui.norm.done = done; self.llm_ui.norm.total = total; self.llm_ui.norm.failed = failed_total;
                    self.llm_ui.norm.messages.push(format!("■ Остановлено: обработано {} из {}, успешно — {}, ошибок — {}", done, total, done.saturating_sub(failed_total), failed_total));
                    self.set_status(format!("Нормокомплект остановлен: обработано {} из {}", done, total));
                }
            }
        }
        if disconnected && self.llm_ui.norm.running {
            self.llm_ui.norm.running = false;
            self.llm_ui.norm.messages.push("✖ Поток генерации завершился неожиданно.".into());
            terminal = true;
        }
        if terminal {
            self.llm_ui.norm.pending = None;
            self.llm_ui.norm.stop = None;
            self.llm_ui.norm.current.clear();
        }
    }
}
