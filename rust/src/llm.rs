use crate::model::{self, Obj};
use regex::Regex;
use serde_json::{json, Map, Value};
use std::time::Duration;

#[derive(Debug, Clone)]
pub struct LlmPreset {
    pub id: &'static str,
    pub name: &'static str,
    pub kind: &'static str,
    pub api_format: &'static str,
    pub default_endpoint: &'static str,
    pub default_model: &'static str,
    pub popular_models: &'static [&'static str],
    pub requires_api_key: bool,
}

pub fn presets() -> Vec<LlmPreset> {
    vec![
        LlmPreset { id: "ollama", name: "Ollama (локальный сервер)", kind: "local", api_format: "ollama", default_endpoint: "http://localhost:11434", default_model: "qwen2.5:7b", popular_models: &["qwen2.5:7b","qwen2.5:14b","llama3.1:8b","mistral:7b","gemma2:9b","deepseek-r1:8b"], requires_api_key: false },
        LlmPreset { id: "lmstudio", name: "LM Studio (локальный OpenAI API)", kind: "local", api_format: "openai", default_endpoint: "http://localhost:1234/v1", default_model: "qwen2.5-7b-instruct", popular_models: &["qwen2.5-7b-instruct","meta-llama-3.1-8b-instruct","mistral-7b-instruct-v0.3","deepseek-r1-distill-qwen-7b"], requires_api_key: false },
        LlmPreset { id: "vllm", name: "vLLM / LocalAI / Jan (OpenAI API)", kind: "local", api_format: "openai", default_endpoint: "http://localhost:8000/v1", default_model: "Qwen/Qwen2.5-7B-Instruct", popular_models: &["Qwen/Qwen2.5-7B-Instruct","meta-llama/Meta-Llama-3.1-8B-Instruct","mistralai/Mistral-7B-Instruct-v0.3"], requires_api_key: false },
        LlmPreset { id: "custom_local", name: "Другой локальный сервер (OpenAI-совместимый)", kind: "local", api_format: "openai", default_endpoint: "http://localhost:8080/v1", default_model: "local-model", popular_models: &["local-model","qwen2.5-7b-instruct","llama-3.1-8b-instruct"], requires_api_key: false },
        LlmPreset { id: "openai", name: "OpenAI (ChatGPT API)", kind: "api", api_format: "openai", default_endpoint: "https://api.openai.com/v1", default_model: "gpt-4o-mini", popular_models: &["gpt-4o-mini","gpt-4o","gpt-4.1-mini","gpt-4.1","o3-mini"], requires_api_key: true },
        LlmPreset { id: "anthropic", name: "Anthropic Claude API", kind: "api", api_format: "anthropic", default_endpoint: "https://api.anthropic.com/v1", default_model: "claude-3-7-sonnet-20250219", popular_models: &["claude-sonnet-4-20250514","claude-3-7-sonnet-20250219","claude-3-5-haiku-20241022"], requires_api_key: true },
        LlmPreset { id: "gemini", name: "Google Gemini API", kind: "api", api_format: "gemini", default_endpoint: "https://generativelanguage.googleapis.com/v1beta", default_model: "gemini-2.5-flash", popular_models: &["gemini-2.5-flash","gemini-2.5-pro","gemini-2.0-flash"], requires_api_key: true },
        LlmPreset { id: "deepseek", name: "DeepSeek API", kind: "api", api_format: "openai", default_endpoint: "https://api.deepseek.com/v1", default_model: "deepseek-chat", popular_models: &["deepseek-chat","deepseek-reasoner"], requires_api_key: true },
        LlmPreset { id: "openrouter", name: "OpenRouter API (единый шлюз моделей)", kind: "api", api_format: "openai", default_endpoint: "https://openrouter.ai/api/v1", default_model: "openai/gpt-4o-mini", popular_models: &["openai/gpt-4o-mini","anthropic/claude-3.5-sonnet","google/gemini-2.5-flash","qwen/qwen-2.5-72b-instruct","deepseek/deepseek-chat"], requires_api_key: true },
        LlmPreset { id: "groq", name: "Groq Cloud API", kind: "api", api_format: "openai", default_endpoint: "https://api.groq.com/openai/v1", default_model: "llama-3.3-70b-versatile", popular_models: &["llama-3.3-70b-versatile","llama-3.1-8b-instant","qwen-qwq-32b","mixtral-8x7b-32768"], requires_api_key: true },
        LlmPreset { id: "custom_api", name: "Другой внешний API (OpenAI-совместимый)", kind: "api", api_format: "openai", default_endpoint: "https://api.example.com/v1", default_model: "gpt-4o-mini", popular_models: &["gpt-4o-mini","yandexgpt","GigaChat"], requires_api_key: true },
    ]
}

pub fn preset(id: &str) -> LlmPreset {
    presets().into_iter().find(|p| p.id == id).unwrap_or_else(|| presets().into_iter().next().unwrap())
}

pub fn normalize_endpoint(endpoint: &str) -> String {
    endpoint.trim().trim_end_matches('/').to_string()
}

/// Удалённый ли endpoint (не loopback). Для удалённых адресов включаем режим облачного API:
/// маскирование ПДн по умолчанию и требование ключа.
pub fn endpoint_is_remote(endpoint: &str) -> bool {
    let ep = endpoint.trim();
    if ep.is_empty() { return false; }
    let rest = ep.split_once("://").map(|(_, r)| r).unwrap_or(ep);
    let authority = rest.split('/').next().unwrap_or("");
    let host_port = authority.rsplit('@').next().unwrap_or(authority);
    let host = if host_port.starts_with('[') {
        host_port.split(']').next().unwrap_or(host_port).trim_start_matches('[')
    } else { host_port.split(':').next().unwrap_or(host_port) };
    let h = host.to_lowercase();
    !(h == "localhost" || h == "127.0.0.1" || h == "::1" || h == "0.0.0.0")
}

/// Нормализует конфигурацию LLM (db.llmConfig) по пресету провайдера.
pub fn normalize_config(raw: Option<&Value>) -> Obj {
    let r = raw.and_then(|v| v.as_object());
    let pid = r.map(|o| model::s(o.get("providerId"))).unwrap_or_else(|| "ollama".into());
    let p = preset(if pid.is_empty() { "ollama" } else { &pid });
    let mut out = Map::new();
    let get_or = |key: &str, def: &str| -> String {
        match r.and_then(|o| o.get(key)) {
            Some(Value::String(s)) if !s.trim().is_empty() => s.clone(),
            _ => def.to_string(),
        }
    };
    out.insert("providerId".into(), Value::String(p.id.into()));
    out.insert("providerKind".into(), Value::String(get_or("providerKind", p.kind)));
    out.insert("apiFormat".into(), Value::String(get_or("apiFormat", p.api_format)));
    out.insert("endpoint".into(), Value::String(get_or("endpoint", p.default_endpoint)));
    out.insert("model".into(), Value::String(get_or("model", p.default_model)));
    out.insert("apiKey".into(), Value::String(r.map(|o| model::s(o.get("apiKey"))).unwrap_or_default()));
    let timeout = r.map(|o| model::i(o.get("timeoutMs"), 45000)).unwrap_or(45000);
    out.insert("timeoutMs".into(), Value::Number(if timeout > 0 { timeout } else { 45000 }.into()));
    let temp = r.and_then(|o| o.get("temperature")).and_then(|v| v.as_f64()).unwrap_or(0.3);
    out.insert("temperature".into(), json!(temp));
    out.insert("status".into(), Value::String(get_or("status", "idle")));
    if let Some(r) = r {
        if let Some(lc) = r.get("lastChecked") { out.insert("lastChecked".into(), lc.clone()); }
        if let Some(em) = r.get("errorMessage") { out.insert("errorMessage".into(), em.clone()); }
        let mut models: Vec<String> = model::arr(r.get("availableModels")).iter().map(|v| model::s(Some(v))).filter(|s| !s.is_empty()).collect();
        if models.is_empty() { models = p.popular_models.iter().map(|s| s.to_string()).collect(); }
        out.insert("availableModels".into(), Value::Array(models.into_iter().map(Value::String).collect()));
    } else {
        out.insert("availableModels".into(), Value::Array(p.popular_models.iter().map(|s| Value::String(s.to_string())).collect()));
    }
    let ep_final = model::s(out.get("endpoint"));
    let kind_final = if p.kind == "api" || endpoint_is_remote(&ep_final) { "api" } else { "local" };
    out.insert("providerKind".into(), Value::String(kind_final.into()));
    out
}

pub fn load_config(db: &Obj) -> Obj { normalize_config(db.get("llmConfig")) }

pub fn save_config(db: &mut Obj, cfg: &Obj) {
    db.insert("llmConfig".to_string(), Value::Object(cfg.clone()));
}

pub fn escape_regex(s: &str) -> String {
    let mut out = String::new();
    for ch in s.chars() {
        if "\\.+*?()|[]{}^$".contains(ch) { out.push('\\'); }
        out.push(ch);
    }
    out
}

pub fn mask_free_text_pii(input: &str) -> String {
    let mut s = input.to_string();
    let rules: &[(&str, &str)] = &[
        (r"\b\d{3}-\d{3}-\d{3}[-\s]\d{2}\b", "[СНИЛС скрыт]"),
        (r"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}", "[Email скрыт]"),
        (r"(?:\+7|8)[\s()-]*(?:\d[\s()-]*){10}\b", "[Телефон скрыт]"),
        (r"(?i)\bИНН\s*:?\s*\d{10,12}\b", "ИНН [скрыт]"),
    ];
    for (pat, rep) in rules {
        if let Ok(re) = Regex::new(pat) { s = re.replace_all(&s, *rep).to_string(); }
    }
    s
}

pub fn is_pii_column(col_id: &str, col_name: &str) -> bool {
    let lower_id = col_id.to_lowercase();
    for frag in ["fio","worker","victim","instructor","snils","inn","passport","phone","email","address","tab_num","birth"] {
        if lower_id.contains(frag) { return true; }
    }
    let re = Regex::new(r"(?i)фио|снилс|паспорт|телефон|почт|e-?mail|адрес|инн|табельный|дата\s*рождения|сотрудник|работник|пострадавш|физлицо|пациент").unwrap();
    re.is_match(col_name)
}

pub fn mask_pii_column_value(col_id: &str, col_name: &str, raw_val: &str) -> String {
    if raw_val.is_empty() { return "—".into(); }
    if is_pii_column(col_id, col_name) {
        let key = format!("{} {}", col_id, col_name).to_lowercase();
        let low = Regex::new(r"(?i)снилс|snils").unwrap().is_match(&key);
        if low { return "[СНИЛС скрыт]".into(); }
        if Regex::new(r"(?i)таб|tab_num").unwrap().is_match(&key) { return "[Таб.№ скрыт]".into(); }
        if key.contains("телефон") || key.contains("phone") { return "[Телефон скрыт]".into(); }
        if key.contains("email") || key.contains("e-mail") || key.contains("почт") { return "[Email скрыт]".into(); }
        if key.contains("адрес") || key.contains("address") { return "[Адрес скрыт]".into(); }
        if key.contains("паспорт") || key.contains("passport") { return "[Паспорт скрыт]".into(); }
        if key.contains("рожден") || key.contains("birth") { return "[Дата рождения скрыта]".into(); }
        if key.contains("инн") || key.contains("inn") { return "[ИНН скрыт]".into(); }
        return "[ФИО скрыто (ПДн)]".into();
    }
    mask_free_text_pii(raw_val)
}

pub fn should_anonymize(provider_kind: &str, anonymize_override: Option<bool>) -> bool {
    match anonymize_override { Some(v) => v, None => provider_kind == "api" }
}

#[derive(Debug, Clone, Default)]
pub struct PiiContext {
    pub fio: String, pub snils: String, pub tab_num: String, pub phone: String, pub email: String,
    pub address: String, pub inn: String, pub passport: String, pub birth: String,
    pub org_full: String, pub org_short: String, pub org_address: String,
    pub org_req: String, pub director: String,
}

fn inspect_row_pii(ctx: &mut PiiContext, tab: &Obj, row: &Obj) {
    for c in model::columns(tab) {
        let id = model::s(c.get("id"));
        let name = model::s(c.get("name"));
        let val = model::s(row.get(&id)).trim().to_string();
        if val.is_empty() { continue; }
        let key = format!("{} {}", id, name).to_lowercase();
        if ctx.snils.is_empty() && Regex::new(r"снилс|snils").unwrap().is_match(&key) { ctx.snils = val; }
        else if ctx.tab_num.is_empty() && Regex::new(r"таб|tab_num").unwrap().is_match(&key) { ctx.tab_num = val; }
        else if ctx.phone.is_empty() && (key.contains("телефон") || key.contains("phone")) { ctx.phone = val; }
        else if ctx.email.is_empty() && Regex::new(r"email|e-mail|почт").unwrap().is_match(&key) { ctx.email = val; }
        else if ctx.passport.is_empty() && (key.contains("паспорт") || key.contains("passport")) { ctx.passport = val; }
        else if ctx.birth.is_empty() && (key.contains("рожден") || key.contains("birth")) { ctx.birth = val; }
        else if ctx.address.is_empty() && (key.contains("адрес") || key.contains("address")) { ctx.address = val; }
        else if ctx.inn.is_empty() && (key.contains("инн") || key.contains("inn")) { ctx.inn = val; }
        else if ctx.fio.is_empty() && Regex::new(r"фио|fio|worker|victim|instructor|сотрудник|работник|пострадавш|физлицо|пациент|patient|employee").unwrap().is_match(&key) { ctx.fio = val; }
    }
}

pub fn extract_pii_context(ent: &Obj, tab: &Obj, row: &Obj) -> PiiContext {
    let mut ctx = PiiContext::default();
    inspect_row_pii(&mut ctx, tab, row);
    if !ctx.fio.is_empty() {
        if let Some(emp_tab) = crate::obligations_engine::find_tab_by_module(ent, "employees") {
            if model::s(emp_tab.get("id")) != model::s(tab.get("id")) {
                let fio_col = model::columns(emp_tab).iter().map(|c| (model::s(c.get("id")), model::s(c.get("name"))))
                    .find(|(id, name)| id == "emp_fio" || name.to_lowercase().contains("фио")).map(|(id, _)| id).unwrap_or_else(|| "emp_fio".into());
                for r in model::arr(emp_tab.get("rows")) {
                    let ro = match r.as_object() { Some(x) => x, None => continue };
                    if model::s(ro.get(&fio_col)).trim().to_lowercase() == ctx.fio.to_lowercase() {
                        inspect_row_pii(&mut ctx, emp_tab, ro);
                        break;
                    }
                }
            }
        }
    }
    let profile = model::obj(ent.get("profile"));
    if ctx.phone.is_empty() { ctx.phone = model::s(profile.get("phone")); }
    if ctx.email.is_empty() { ctx.email = model::s(profile.get("email")); }
    if ctx.address.is_empty() { ctx.address = model::s(profile.get("legalAddress")); }
    if ctx.inn.is_empty() { ctx.inn = model::s(profile.get("inn")); }
    ctx.org_full = model::s(profile.get("fullName"));
    ctx.org_short = model::s(profile.get("shortName"));
    if ctx.org_short.is_empty() { ctx.org_short = ctx.org_full.clone(); }
    if ctx.org_full.is_empty() { ctx.org_full = ctx.org_short.clone(); }
    let inn = model::s(profile.get("inn")); let kpp = model::s(profile.get("kpp")); let ogrn = model::s(profile.get("ogrn"));
    if !inn.is_empty() || !kpp.is_empty() || !ogrn.is_empty() {
        let dash = |s: String| if s.is_empty() { "—".to_string() } else { s };
        ctx.org_req = format!("{} / {} / {}", dash(inn), dash(kpp), dash(ogrn));
    }
    ctx.director = model::s(profile.get("directorFio"));
    ctx.org_address = model::s(profile.get("legalAddress"));
    ctx
}

pub fn rehydrate_pii(text: &str, ctx: &PiiContext) -> (String, usize) {
    if text.is_empty() { return (text.to_string(), 0); }
    let mut replacements: Vec<(&str, String)> = Vec::new();
    if !ctx.fio.is_empty() { replacements.push(("[ФИО скрыто (ПДн)]", ctx.fio.clone())); replacements.push(("[ФИО скрыто]", ctx.fio.clone())); }
    if !ctx.snils.is_empty() { replacements.push(("[СНИЛС скрыт]", ctx.snils.clone())); }
    if !ctx.tab_num.is_empty() { replacements.push(("[Таб.№ скрыт]", ctx.tab_num.clone())); }
    if !ctx.phone.is_empty() { replacements.push(("[Телефон скрыт]", ctx.phone.clone())); }
    if !ctx.email.is_empty() { replacements.push(("[Email скрыт]", ctx.email.clone())); }
    if !ctx.address.is_empty() { replacements.push(("[Адрес скрыт]", ctx.address.clone())); }
    if !ctx.org_address.is_empty() { replacements.push(("[Адрес организации скрыт]", ctx.org_address.clone())); }
    if !ctx.passport.is_empty() { replacements.push(("[Паспорт скрыт]", ctx.passport.clone())); }
    if !ctx.birth.is_empty() { replacements.push(("[Дата рождения скрыта]", ctx.birth.clone())); }
    if !ctx.org_full.is_empty() { replacements.push(("[Организация скрыта]", ctx.org_full.clone())); }
    if !ctx.org_short.is_empty() { replacements.push(("[Организация]", ctx.org_short.clone())); }
    if !ctx.inn.is_empty() { replacements.push(("ИНН [скрыт]", format!("ИНН {}", ctx.inn))); replacements.push(("[ИНН скрыт]", ctx.inn.clone())); }
    if !ctx.org_req.is_empty() { replacements.push(("[Скрыты]", ctx.org_req.clone())); }
    if !ctx.director.is_empty() { replacements.push(("[Руководитель скрыт]", ctx.director.clone())); }
    let mut result = text.to_string();
    let mut count = 0usize;
    for (token, value) in replacements {
        let pat = escape_regex(token);
        if let Ok(re) = Regex::new(&pat) {
            let n = re.find_iter(&result).count();
            if n > 0 { result = re.replace_all(&result, value.as_str()).to_string(); count += n; }
        }
    }
    (result, count)
}

pub fn build_prompt(ent: &Obj, tab: &Obj, row: &Obj, template_title: &str, template_requirements: &str, custom_instructions: &str, anonymize: bool) -> String {
    let profile = model::obj(ent.get("profile"));
    let mut field_lines = Vec::new();
    for c in model::columns(tab) {
        let id = model::s(c.get("id"));
        let name = model::s(c.get("name"));
        let raw = model::s(row.get(&id));
        let val = if anonymize { mask_pii_column_value(&id, &name, &raw) } else if raw.is_empty() { "—".into() } else { raw };
        field_lines.push(format!("• {}: {}", name, val));
    }
    let norm_lines: Vec<String> = model::arr(tab.get("attachedDocs")).iter().filter_map(|d| {
        let o = d.as_object()?;
        let snippet = model::s(o.get("contentSnippet"));
        if snippet.trim().is_empty() { return None; }
        Some(format!("[Нормативный документ: {}]\n{}", model::s(o.get("fileName")), snippet))
    }).collect();
    let org_header = if anonymize {
        "РЕКВИЗИТЫ ОРГАНИЗАЦИИ-РАБОТОДАТЕЛЯ (обезличены по 152-ФЗ):\n• Полное наименование: [Организация скрыта]\n• Краткое наименование: [Организация]\n• ИНН / КПП / ОГРН: [Скрыты]\n• Юридический адрес: [Адрес организации скрыт]\n• Руководитель: [Руководитель скрыт]\n\n".to_string()
    } else {
        format!("РЕКВИЗИТЫ ОРГАНИЗАЦИИ-РАБОТОДАТЕЛЯ:\n• Полное наименование: {}\n• Краткое наименование: {}\n• ИНН / КПП / ОГРН: {} / {} / {}\n• Юридический адрес: {}\n• Руководитель: {}\n\n",
            { let v = model::s(profile.get("fullName")); if v.is_empty() { model::s(profile.get("shortName")) } else { v } },
            { let v = model::s(profile.get("shortName")); if v.is_empty() { model::s(profile.get("fullName")) } else { v } },
            dash_empty(model::s(profile.get("inn"))), dash_empty(model::s(profile.get("kpp"))), dash_empty(model::s(profile.get("ogrn"))),
            dash_empty(model::s(profile.get("legalAddress"))), dash_empty(model::s(profile.get("directorFio"))))
    };
    let instructions = if anonymize { mask_free_text_pii(custom_instructions) } else { custom_instructions.to_string() };
    let reqs = if anonymize { mask_free_text_pii(template_requirements) } else { template_requirements.to_string() };
    format!(
        "Ты — главный специалист и юридический консультант по охране труда в РФ.\nТвоя задача — составить официальный, юридически выверенный локальный нормативный документ: \"{}\".\n\n{}ИДЕНТИФИКАЦИОННЫЕ ДАННЫЕ ИЗ БАЗЫ:\nТаблица: {}\n{}\n\nПРИКРЕПЛЕННАЯ НОРМАТИВНАЯ БАЗА (СП, ГОСТ, Приказы Минтруда):\n{}\n\nТРЕБОВАНИЯ К ДОКУМЕНТУ И ШАБЛОН:\n{}\n\nДОПОЛНИТЕЛЬНЫЕ УКАЗАНИЯ ПОЛЬЗОВАТЕЛЯ:\n{}\n\nПРАВИЛА ОФОРМЛЕНИЯ:\n1. Пиши строгим деловым канцелярским языком в соответствии с ГОСТ Р 7.0.97-2016.\n2. Не используй вымышленные статьи законов, опирайся на действующее законодательство РФ по охране труда.\n3. {}\n4. Выведи готовый текст документа от заголовка до подписей. Без вступительных фраз вроде \"Вот ваш документ\".",
        template_title, org_header, model::s(tab.get("name")), field_lines.join("\n"),
        if norm_lines.is_empty() { "Использовать общие стандарты ТК РФ, Приказ Минтруда №772н, Приказ Минздрава №29н.".to_string() } else { norm_lines.join("\n\n") },
        reqs,
        if instructions.trim().is_empty() { "Сформировать полный текст документа с реквизитами организации, вводной частью, пунктами приказа/инструкции, ссылками на законы и местом для подписей.".to_string() } else { instructions },
        if anonymize { "Сохраняй маркеры вида [ФИО скрыто (ПДн)] или оставь поля ФИО/реквизитов как ________________ для последующей подстановки." } else { "Полностью заполни реквизиты, ФИО и должности на основе переданных данных." }
    )
}

fn dash_empty(s: String) -> String { if s.trim().is_empty() { "—".into() } else { s } }

#[derive(Debug, Clone)]
pub struct ConnectionResult { pub ok: bool, pub models: Vec<String>, pub error: Option<String> }

fn agent_for(timeout_ms: i64) -> ureq::Agent {
    let t = if timeout_ms > 0 { timeout_ms as u64 } else { 45000 };
    ureq::AgentBuilder::new().timeout(Duration::from_millis(t.min(120_000))).build()
}

fn error_text(e: ureq::Error, prefix: &str) -> String {
    match e {
        ureq::Error::Status(code, resp) => {
            let body = resp.into_string().unwrap_or_default();
            let short: String = body.chars().take(180).collect();
            format!("{} HTTP {}: {}", prefix, code, if short.trim().is_empty() { "ошибка запроса".to_string() } else { short })
        }
        ureq::Error::Transport(t) => format!("{}: {}", prefix, t),
    }
}

pub fn check_connection(cfg: &Obj) -> ConnectionResult {
    let c = normalize_config(Some(&Value::Object(cfg.clone())));
    let endpoint = normalize_endpoint(&model::s(c.get("endpoint")));
    let api_format = model::s(c.get("apiFormat"));
    let api_key = model::s(c.get("apiKey"));
    let p = preset(&model::s(c.get("providerId")));
    if endpoint.is_empty() { return ConnectionResult { ok: false, models: vec![], error: Some("Не указан URL-адрес API провайдера.".into()) }; }
    if (p.requires_api_key || endpoint_is_remote(&endpoint)) && api_key.trim().is_empty() {
        return ConnectionResult { ok: false, models: vec![], error: Some(format!("Для провайдера «{}» требуется указать API-ключ.", p.name)) };
    }
    let agent = agent_for(model::i(c.get("timeoutMs"), 8000));
    let (url, req) = match api_format.as_str() {
        "ollama" => (format!("{}/api/tags", endpoint), agent.get(&format!("{}/api/tags", endpoint)).set("Accept", "application/json")),
        "gemini" => (format!("{}/models", endpoint), agent.get(&format!("{}/models", endpoint)).set("x-goog-api-key", api_key.trim())),
        "anthropic" => (format!("{}/models", endpoint), agent.get(&format!("{}/models", endpoint)).set("x-api-key", api_key.trim()).set("anthropic-version", "2023-06-01")),
        _ => {
            let mut r = agent.get(&format!("{}/models", endpoint)).set("Accept", "application/json");
            if !api_key.trim().is_empty() { r = r.set("Authorization", &format!("Bearer {}", api_key.trim())); }
            (format!("{}/models", endpoint), r)
        }
    };
    let _ = url;
    match req.call() {
        Ok(resp) => {
            let data: Value = resp.into_json().unwrap_or(Value::Null);
            let models: Vec<String> = match api_format.as_str() {
                "ollama" => data.get("models").and_then(|m| m.as_array()).map(|a| a.iter().filter_map(|x| { let n = model::s(x.get("name")); if n.is_empty() { Some(model::s(x.get("model"))) } else { Some(n) } }).filter(|s| !s.is_empty()).collect::<Vec<String>>()).unwrap_or_default(),
                "gemini" => data.get("models").and_then(|m| m.as_array()).map(|a| a.iter().filter_map(|x| { let id = model::s(x.get("name")).trim_start_matches("models/").to_string(); if id.contains("gemini") { Some(id) } else { None } }).collect::<Vec<String>>()).unwrap_or_default(),
                "anthropic" => data.get("data").and_then(|m| m.as_array()).map(|a| a.iter().filter_map(|x| { let id = model::s(x.get("id")); if id.is_empty() { None } else { Some(id) } }).collect::<Vec<String>>()).unwrap_or_default(),
                _ => data.get("data").and_then(|m| m.as_array()).map(|a| a.iter().filter_map(|x| { let id = model::s(x.get("id")); if id.is_empty() { Some(model::s(x.get("name"))) } else { Some(id) } }).filter(|s| !s.is_empty()).collect::<Vec<String>>()).unwrap_or_default(),
            };
            let models: Vec<String> = if models.is_empty() { p.popular_models.iter().map(|s| s.to_string()).collect() } else { models };
            ConnectionResult { ok: true, models, error: None }
        }
        Err(e) => ConnectionResult { ok: false, models: vec![], error: Some(error_text(e, &format!("Сервер ({})", p.name))) },
    }
}

/// Запрос генерации текста у выбранного провайдера. Возвращает текст ответа модели.
pub fn generate_text(cfg: &Obj, prompt: &str) -> Result<String, String> {
    let c = normalize_config(Some(&Value::Object(cfg.clone())));
    let endpoint = normalize_endpoint(&model::s(c.get("endpoint")));
    let api_format = model::s(c.get("apiFormat"));
    let api_key = model::s(c.get("apiKey"));
    let model_name = model::s(c.get("model"));
    let preset_info = preset(&model::s(c.get("providerId")));
    if endpoint.is_empty() { return Err("Не указан URL-адрес API провайдера.".into()); }
    if (preset_info.requires_api_key || endpoint_is_remote(&endpoint)) && api_key.trim().is_empty() { return Err(format!("Для провайдера «{}» требуется API-ключ.", preset_info.name)); }
    let agent = agent_for(model::i(c.get("timeoutMs"), 45000));
    let temperature = c.get("temperature").and_then(|v| v.as_f64()).unwrap_or(0.3);

    let (resp_result, format_kind) = match api_format.as_str() {
        "ollama" => {
            let url = format!("{}/api/generate", endpoint);
            let payload = json!({"model": model_name, "prompt": prompt, "stream": false, "options": {"temperature": temperature}});
            (agent.post(&url).set("Content-Type", "application/json").send_json(payload), "ollama")
        }
        "gemini" => {
            let url = format!("{}/models/{}:generateContent", endpoint, model_name);
            let payload = json!({"contents": [{"role": "user", "parts": [{"text": prompt}]}], "generationConfig": {"temperature": temperature}});
            (agent.post(&url).set("Content-Type", "application/json").set("x-goog-api-key", api_key.trim()).send_json(payload), "gemini")
        }
        "anthropic" => {
            let url = format!("{}/messages", endpoint);
            let payload = json!({"model": model_name, "max_tokens": 4096, "temperature": temperature, "messages": [{"role": "user", "content": prompt}]});
            (agent.post(&url).set("Content-Type", "application/json").set("x-api-key", api_key.trim()).set("anthropic-version", "2023-06-01").send_json(payload), "anthropic")
        }
        _ => {
            let url = format!("{}/chat/completions", endpoint);
            let payload = json!({"model": model_name, "temperature": temperature, "messages": [{"role": "user", "content": prompt}]});
            let mut req = agent.post(&url).set("Content-Type", "application/json");
            if !api_key.trim().is_empty() { req = req.set("Authorization", &format!("Bearer {}", api_key.trim())); }
            (req.send_json(payload), "openai")
        }
    };

    let resp = resp_result.map_err(|e| error_text(e, &format!("Сервер ({})", preset_info.name)))?;
    let data: Value = resp.into_json().map_err(|e| format!("Некорректный JSON ответа сервера: {}", e))?;
    let text = match format_kind {
        "ollama" => model::s(data.get("response")),
        "gemini" => data.pointer("/candidates/0/content/parts").and_then(|p| p.as_array()).map(|a| a.iter().map(|x| model::s(x.get("text"))).collect::<Vec<_>>().join("")).unwrap_or_default(),
        "anthropic" => data.get("content").and_then(|c| c.as_array()).map(|a| a.iter().map(|x| model::s(x.get("text"))).collect::<Vec<_>>().join("")).unwrap_or_default(),
        _ => model::s(data.pointer("/choices/0/message/content")),
    };
    let text = text.trim().to_string();
    if text.is_empty() {
        // некоторые серверы возвращают ошибку в теле с кодом 200
        let err = data.pointer("/error/message").map(|v| model::s(Some(v))).unwrap_or_else(|| "пустой ответ модели".into());
        return Err(format!("Сервер не вернул текст: {}", err));
    }
    Ok(text)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;

    fn mock_server(responses: Vec<String>) -> u16 {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for body in responses {
                let Ok((mut stream, _)) = listener.accept() else { return };
                let mut buf = [0u8; 65536];
                let mut data = Vec::new();
                // читаем заголовки и тело по Content-Length
                loop {
                    let n = match stream.read(&mut buf) { Ok(0) | Err(_) => break, Ok(n) => n };
                    data.extend_from_slice(&buf[..n]);
                    if let Some(pos) = data.windows(4).position(|w| w == b"\r\n\r\n") {
                        let head = String::from_utf8_lossy(&data[..pos]).to_lowercase();
                        let cl = head.lines().find_map(|l| l.strip_prefix("content-length:").map(|v| v.trim().parse::<usize>().unwrap_or(0))).unwrap_or(0);
                        if data.len() >= pos + 4 + cl { break; }
                    }
                }
                let _ = stream.write_all(body.as_bytes());
                let _ = stream.flush();
            }
        });
        port
    }

    #[test]
    fn normalizes_defaults_and_presets() {
        let cfg = normalize_config(Some(&json!({"providerId":"openai"})));
        assert_eq!(model::s(cfg.get("apiFormat")), "openai");
        assert_eq!(model::s(cfg.get("kind")), "");
        assert_eq!(model::s(cfg.get("endpoint")), "https://api.openai.com/v1");
        assert_eq!(model::s(cfg.get("model")), "gpt-4o-mini");
        assert_eq!(model::i(cfg.get("timeoutMs"), 0), 45000);
        let cfg2 = normalize_config(None);
        assert_eq!(model::s(cfg2.get("providerId")), "ollama");
        assert!(model::arr(cfg2.get("availableModels")).len() >= 3);
    }

    #[test]
    fn masks_and_rehydrates_pii() {
        assert_eq!(mask_pii_column_value("emp_fio", "ФИО", "Иванов Иван"), "[ФИО скрыто (ПДн)]");
        assert_eq!(mask_pii_column_value("emp_snils", "СНИЛС", "123-456-789 00"), "[СНИЛС скрыт]");
        assert_eq!(mask_pii_column_value("emp_tab_num", "Табельный №", "42"), "[Таб.№ скрыт]");
        assert_eq!(mask_free_text_pii("звонить +7 (999) 123-45-67, почта test@example.com"), "звонить [Телефон скрыт], почта [Email скрыт]");
        assert!(mask_free_text_pii("СНИЛС 123-456-789 00").contains("[СНИЛС скрыт]"));
        assert!(mask_free_text_pii("ИНН 7700000000").contains("ИНН [скрыт]"));
        let ctx = PiiContext { fio: "Иванов Иван".into(), email: "test@example.com".into(), ..Default::default() };
        let (text, n) = rehydrate_pii("Работник [ФИО скрыто (ПДн)], почта [Email скрыт]", &ctx);
        assert_eq!(text, "Работник Иванов Иван, почта test@example.com");
        assert_eq!(n, 2);
        assert!(should_anonymize("api", None));
        assert!(!should_anonymize("local", None));
    }

    #[test]
    fn builds_prompt_with_masking() {
        let ent = json!({"profile":{"fullName":"ООО Ромашка","shortName":"Ромашка","inn":"7700000000","directorFio":"Петров П.П."}});
        let tab = json!({"id":"tab_employees","name":"Сотрудники","columns":[{"id":"emp_fio","name":"ФИО","type":"text"},{"id":"emp_position","name":"Должность","type":"text"}],"rows":[],"attachedDocs":[{"fileName":"Приказ 29н","contentSnippet":"Порядок медосмотров"}]});
        let row = json!({"id":"r1","emp_fio":"Иванов Иван","emp_position":"Инженер"});
        let prompt = build_prompt(ent.as_object().unwrap(), tab.as_object().unwrap(), row.as_object().unwrap(), "Приказ", "требования", "инструкции", true);
        assert!(prompt.contains("[ФИО скрыто (ПДн)]"));
        assert!(!prompt.contains("Иванов Иван"));
        assert!(prompt.contains("Приказ 29н"));
        assert!(prompt.contains("ООО Ромашка") == false, "org must be masked too");
        let plain = build_prompt(ent.as_object().unwrap(), tab.as_object().unwrap(), row.as_object().unwrap(), "Приказ", "требования", "инструкции", false);
        assert!(plain.contains("Иванов Иван") && plain.contains("ООО Ромашка"));
        assert_eq!(should_anonymize("api", Some(false)), false);
    }

    #[test]
    fn openai_connection_and_ollama_generation_against_mock() {
        let body = r#"{"data":[{"id":"gpt-test"},{"id":"gpt-2"}]}"#;
        let resp = format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body.len(), body);
        let p1 = mock_server(vec![resp]);
        let cfg = json!({"providerId":"custom_local","apiFormat":"openai","providerKind":"local","endpoint": format!("http://127.0.0.1:{}", p1), "model":"gpt-test", "timeoutMs": 5000});
        let res = check_connection(cfg.as_object().unwrap());
        assert!(res.ok, "error: {:?}", res.error);
        assert_eq!(res.models, vec!["gpt-test", "gpt-2"]);

        let body2 = r#"{"response":"Текст документа"}"#;
        let resp2 = format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body2.len(), body2);
        let p2 = mock_server(vec![resp2]);
        let cfg2 = json!({"providerId":"ollama","apiFormat":"ollama","providerKind":"local","endpoint": format!("http://127.0.0.1:{}", p2), "model":"qwen", "timeoutMs": 5000});
        let text = generate_text(cfg2.as_object().unwrap(), "Привет").unwrap();
        assert_eq!(text, "Текст документа");
    }
    #[test]
    fn remote_endpoint_forces_cloud_mode() {
        assert!(!endpoint_is_remote("http://localhost:11434"));
        assert!(!endpoint_is_remote("http://127.0.0.1:1234/v1"));
        assert!(!endpoint_is_remote("http://[::1]:8080/v1"));
        assert!(endpoint_is_remote("https://api.example.com/v1"));
        assert!(endpoint_is_remote("http://192.168.1.5:11434"));
        let cfg = normalize_config(Some(&json!({"providerId":"custom_local","endpoint":"http://192.168.1.5:11434"})));
        assert_eq!(model::s(cfg.get("providerKind")), "api");
        let cfg_local = normalize_config(Some(&json!({"providerId":"ollama","endpoint":"http://localhost:11434"})));
        assert_eq!(model::s(cfg_local.get("providerKind")), "local");
        // удалённый endpoint без ключа не проходит проверку
        let bad = check_connection(&json!({"providerId":"custom_local","endpoint":"http://192.168.1.5:11434","apiFormat":"openai","timeoutMs":500}).as_object().unwrap().clone());
        assert!(!bad.ok && bad.error.unwrap_or_default().contains("API-ключ"));
    }

    #[test]
    fn column_categories_and_org_address_tokens() {
        let ent = json!({"profile":{"fullName":"ООО Ромашка","shortName":"Ромашка","inn":"7700000000","kpp":"770001001","ogrn":"1027700000000","legalAddress":"г. Москва, ул. Организационная, 1","directorFio":"Петров П.П."}});
        let tab = json!({"id":"tab_employees","name":"Сотрудники","columns":[
            {"id":"emp_fio","name":"ФИО","type":"text"},
            {"id":"emp_inn","name":"ИНН","type":"text"},
            {"id":"emp_passport","name":"Паспорт","type":"text"},
            {"id":"emp_birth","name":"Дата рождения","type":"date"},
            {"id":"emp_address","name":"Адрес","type":"text"}
        ],"rows":[],"attachedDocs":[]});
        let row = json!({"id":"r1","emp_fio":"Иванов Иван","emp_inn":"770123456789","emp_passport":"4500 123456","emp_birth":"1980-05-01","emp_address":"г. Тверь, ул. Работника, 2"});
        let (tabo, rowo) = (tab.as_object().unwrap(), row.as_object().unwrap());
        let prompt = build_prompt(ent.as_object().unwrap(), tabo, rowo, "Документ", "", "", true);
        assert!(!prompt.contains("Иванов Иван"));
        assert!(!prompt.contains("770123456789"));
        assert!(!prompt.contains("4500 123456"));
        assert!(!prompt.contains("ул. Работника"));
        assert!(prompt.contains("[ИНН скрыт]"));
        assert!(prompt.contains("[Паспорт скрыт]"));
        assert!(prompt.contains("[Дата рождения скрыта]"));
        assert!(prompt.contains("Юридический адрес: [Адрес организации скрыт]"));
        assert!(prompt.contains("Адрес: [Адрес скрыт]"));
        let ctx = extract_pii_context(ent.as_object().unwrap(), tabo, rowo);
        assert_eq!(ctx.fio, "Иванов Иван");
        assert_eq!(ctx.inn, "770123456789");
        assert_eq!(ctx.passport, "4500 123456");
        assert_eq!(ctx.birth, "1980-05-01");
        assert_eq!(ctx.address, "г. Тверь, ул. Работника, 2");
        assert_eq!(ctx.org_address, "г. Москва, ул. Организационная, 1");
        // обезличенный prompt → маркеры; восстановление возвращает разные адреса и все категории
        let (restored, n) = rehydrate_pii(&prompt, &ctx);
        assert!(n >= 7, "restored={}", n);
        assert!(restored.contains("Иванов Иван"));
        assert!(restored.contains("770123456789"));
        assert!(restored.contains("4500 123456"));
        assert!(restored.contains("1980-05-01"));
        assert!(restored.contains("г. Тверь, ул. Работника, 2"));
        assert!(restored.contains("Юридический адрес: г. Москва, ул. Организационная, 1"));
        assert!(!restored.contains("[ИНН скрыт]") && !restored.contains("[Адрес организации скрыт]"));
    }

}
