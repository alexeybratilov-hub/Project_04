use crate::catalog::Catalog;
use crate::model::{self, Obj, Arr};
use anyhow::{Context, Result};
use serde_json::{Map, Value};
use std::fs;
use std::path::{Path, PathBuf};
use chrono::Local;

pub struct Store {
    pub catalog: Catalog,
    pub data_root: PathBuf,
    pub db_path: PathBuf,
    pub db: Obj,
}

impl Store {
    pub fn open(catalog: Catalog) -> Result<Self> {
        let exe = std::env::current_exe().unwrap_or_else(|_| PathBuf::from("."));
        let exe_dir = exe.parent().unwrap_or(Path::new(".")).to_path_buf();
        let data_root = resolve_data_root(&exe_dir);
        Self::open_at(catalog, data_root)
    }

    pub fn open_at(catalog: Catalog, data_root: PathBuf) -> Result<Self> {
        let data_dir = data_root.join("data");
        let backups = data_dir.join("backups");
        fs::create_dir_all(&backups).context("create data/backups")?;
        for sub in ["documents", "templates", "normatives"] {
            let _ = fs::create_dir_all(data_root.join(sub));
        }
        let db_path = data_dir.join("ot_database.json");
        if !db_path.exists() {
            let initial = include_str!("../assets/initial_db.json");
            fs::write(&db_path, initial).context("write initial db")?;
        }
        let text = fs::read_to_string(&db_path).context("read db")?;
        let db_val: Value = serde_json::from_str(&text).context("parse db json")?;
        let mut db = db_val.as_object().cloned().unwrap_or_default();
        ensure_db_shape(&mut db, &catalog);
        let mut store = Self { catalog, data_root, db_path, db };
        store.ensure_active_entity_tabs()?;
        Ok(store)
    }

    pub fn save(&mut self) -> Result<()> {
        self.db.insert("updatedAt".into(), Value::String(model::now_iso()));
        let text = serde_json::to_string_pretty(&Value::Object(self.db.clone()))?;
        atomic_write(&self.db_path, &text)?;
        self.make_backup(&text)?;
        Ok(())
    }

    fn make_backup(&self, text: &str) -> Result<()> {
        let backups = self.data_root.join("data").join("backups");
        fs::create_dir_all(&backups)?;
        let name = format!("ot_database_{}.json", Local::now().format("%Y-%m-%d"));
        let path = backups.join(name);
        if !path.exists() {
            fs::write(&path, text)?;
        }
        // rotate: keep last 30
        let mut entries: Vec<_> = fs::read_dir(&backups)?
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().starts_with("ot_database_"))
            .collect();
        entries.sort_by_key(|e| e.file_name());
        if entries.len() > 30 {
            let excess = entries.len() - 30;
            for e in entries.into_iter().take(excess) {
                let _ = fs::remove_file(e.path());
            }
        }
        Ok(())
    }

    pub fn entities(&self) -> Arr { model::arr(self.db.get("entities")) }
    pub fn entities_mut(&mut self) -> &mut Vec<Value> {
        self.db.entry("entities".to_string()).or_insert_with(|| Value::Array(vec![])).as_array_mut().unwrap()
    }

    pub fn active_entity_id(&self) -> String { model::s(self.db.get("activeEntityId")) }

    pub fn set_active_entity_id(&mut self, id: &str) {
        self.db.insert("activeEntityId".into(), Value::String(id.into()));
    }

    pub fn active_entity_index(&self) -> Option<usize> {
        let active = self.active_entity_id();
        let entities = self.entities();
        if let Some(i) = entities.iter().position(|e| model::s(e.get("id")) == active) { return Some(i); }
        if !entities.is_empty() { return Some(0); }
        None
    }

    pub fn active_entity(&self) -> Option<Obj> {
        self.active_entity_index().and_then(|i| self.entities().get(i).and_then(|v| v.as_object().cloned()))
    }

    pub fn active_entity_mut(&mut self) -> Option<&mut Obj> {
        let idx = self.active_entity_index()?;
        self.entities_mut().get_mut(idx)?.as_object_mut()
    }

    pub fn ensure_active_entity_tabs(&mut self) -> Result<()> {
        let idx = match self.active_entity_index() { Some(i) => i, None => return Ok(()) };
        let catalog = self.catalog.clone();
        let ent = self.entities_mut().get_mut(idx).unwrap().as_object_mut().unwrap();
        ensure_entity_shape(ent, &catalog);
        ensure_module_tabs(ent, &catalog);
        Ok(())
    }

    pub fn update_active_entity<F: FnOnce(&mut Obj)>(&mut self, f: F) -> Result<()> {
        let idx = self.active_entity_index().context("no active entity")?;
        let catalog = self.catalog.clone();
        let ent = self.entities_mut().get_mut(idx).unwrap().as_object_mut().unwrap();
        ensure_entity_shape(ent, &catalog);
        f(ent);
        ensure_module_tabs(ent, &catalog);
        self.save()
    }

    /// Обновить конкретную организацию по id (для фоновых задач, пока пользователь мог переключить активную).
    pub fn update_entity<F: FnOnce(&mut Obj)>(&mut self, entity_id: &str, f: F) -> Result<()> {
        let idx = self.find_entity_index(entity_id).with_context(|| format!("организация {} не найдена", entity_id))?;
        let catalog = self.catalog.clone();
        let ent = self.entities_mut().get_mut(idx).unwrap().as_object_mut().unwrap();
        ensure_entity_shape(ent, &catalog);
        f(ent);
        ensure_module_tabs(ent, &catalog);
        self.save()
    }

    pub fn create_organization(&mut self, short_name: &str, full_name: &str) -> Result<String> {
        let name = if short_name.trim().is_empty() { "Новая организация" } else { short_name.trim() };
        let full = if full_name.trim().is_empty() { name } else { full_name.trim() };
        let mut profile = Map::new();
        for k in PROFILE_KEYS {
            profile.insert((*k).into(), Value::String(String::new()));
        }
        profile.insert("fullName".into(), Value::String(full.into()));
        profile.insert("shortName".into(), Value::String(name.into()));
        let mut ent = Map::new();
        let id = model::new_id("entity");
        ent.insert("id".into(), Value::String(id.clone()));
        ent.insert("profile".into(), Value::Object(profile));
        ent.insert("tabs".into(), Value::Array(vec![]));
        ent.insert("tags".into(), Value::Array(vec![]));
        ent.insert("templates".into(), Value::Array(vec![]));
        ent.insert("generatedDocs".into(), Value::Array(vec![]));
        ent.insert("employeeObligations".into(), Value::Array(vec![]));
        ent.insert("employeeEvents".into(), Value::Array(vec![]));
        ent.insert("auditLog".into(), Value::Array(vec![]));
        ent.insert("llmLogs".into(), Value::Array(vec![]));
        ent.insert("ppeItems".into(), Value::Array(vec![]));
        ent.insert("ppeMovements".into(), Value::Array(vec![]));
        ent.insert("medRecords".into(), Value::Array(vec![]));
        ent.insert("createdAt".into(), Value::String(model::now_iso()));
        ensure_entity_shape(&mut ent, &self.catalog);
        ensure_module_tabs(&mut ent, &self.catalog);
        self.entities_mut().push(Value::Object(ent));
        self.set_active_entity_id(&id);
        self.save()?;
        Ok(id)
    }

    pub fn switch_entity(&mut self, id: &str) -> Result<()> {
        if self.find_entity_index(id).is_none() { anyhow::bail!("Организация не найдена"); }
        self.set_active_entity_id(id);
        self.ensure_active_entity_tabs()?;
        self.save()
    }

    pub fn find_entity_index(&self, id: &str) -> Option<usize> {
        self.entities().iter().position(|e| model::s(e.get("id")) == id)
    }

    pub fn delete_entity(&mut self, id: &str) -> Result<()> {
        let entities = self.entities_mut();
        if entities.len() <= 1 { anyhow::bail!("Нельзя удалить единственную организацию"); }
        if let Some(pos) = entities.iter().position(|e| model::s(e.get("id")) == id) {
            entities.remove(pos);
        }
        let new_active = self.entities().get(0).and_then(|e| e.get("id")).and_then(|v| v.as_str()).unwrap_or("").to_string();
        self.set_active_entity_id(&new_active);
        self.save()
    }
}

fn resolve_data_root(exe_dir: &Path) -> PathBuf {
    // Portable: prefer exe dir if writable, else fallback to LOCALAPPDATA/OT-Baza
    let probe = exe_dir.join("data").join(".write_probe");
    if fs::create_dir_all(exe_dir.join("data")).is_ok() {
        if fs::write(&probe, b"ok").is_ok() {
            let _ = fs::remove_file(&probe);
            return exe_dir.to_path_buf();
        }
    }
    if let Some(base) = dirs_next() {
        return base.join("OT-Baza");
    }
    exe_dir.to_path_buf()
}

fn dirs_next() -> Option<PathBuf> {
    std::env::var_os("LOCALAPPDATA").map(PathBuf::from)
}

fn atomic_write(path: &Path, text: &str) -> Result<()> {
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, text).with_context(|| format!("write tmp {}", tmp.display()))?;
    fs::rename(&tmp, path).with_context(|| format!("rename tmp to {}", path.display()))?;
    Ok(())
}

fn ensure_db_shape(db: &mut Obj, _catalog: &Catalog) {
    db.entry("version".to_string()).or_insert(Value::Number(1.into()));
    if !db.get("entities").map(|v| v.is_array()).unwrap_or(false) { db.insert("entities".into(), Value::Array(vec![])); }
    if !db.get("activeEntityId").map(|v| v.is_string()).unwrap_or(false) { db.insert("activeEntityId".into(), Value::String(String::new())); }
    if db.get("entities").and_then(|v| v.as_array()).map(|a| a.is_empty()).unwrap_or(true) {
        // create default entity
        let mut ent = Map::new();
        ent.insert("id".into(), Value::String("entity_default".into()));
        let mut profile = Map::new();
        for k in PROFILE_KEYS {
            profile.insert((*k).into(), Value::String(String::new()));
        }
        profile.insert("shortName".into(), Value::String("Моя организация".into()));
        ent.insert("profile".into(), Value::Object(profile));
        ent.insert("tabs".into(), Value::Array(vec![]));
        db.get_mut("entities").unwrap().as_array_mut().unwrap().push(Value::Object(ent));
        db.insert("activeEntityId".into(), Value::String("entity_default".into()));
    }
    if model::s(db.get("activeEntityId")).is_empty() {
        let first = db.get("entities").and_then(|v| v.as_array()).and_then(|a| a.first())
            .and_then(|v| v.get("id")).and_then(|v| v.as_str()).unwrap_or("entity_default").to_string();
        db.insert("activeEntityId".into(), Value::String(first));
    }
    // global settings
    db.entry("settings".to_string()).or_insert_with(|| Value::Object(Map::new()));
}

pub const PROFILE_KEYS: &[&str] = &[
    "fullName","shortName","inn","kpp","ogrn","okpo","okved","bankDetails","bankIn",
    "legalAddress","email","phone","directorFio","city","directorPosition","directorShortFio",
    "otSpecialistFio","otSpecialistPosition","otSpecialistShortFio","medicalOrg",
    "medicalOrgAddress","medicalPaymentTerms",
];

fn ensure_entity_shape(ent: &mut Obj, _catalog: &Catalog) {
    for key in ["tabs","tags","templates","generatedDocs","employeeObligations","employeeEvents","auditLog","llmLogs","ppeItems","ppeMovements","medRecords"] {
        model::ensure_array_field(ent, key);
    }
    model::ensure_obj_field(ent, "profile");
    if let Some(profile) = ent.get_mut("profile").and_then(|v| v.as_object_mut()) {
        for k in PROFILE_KEYS {
            profile.entry((*k).to_string()).or_insert_with(|| Value::String(String::new()));
        }
    }
}

pub fn ensure_module_tabs(ent: &mut Obj, catalog: &Catalog) {
    let mut tabs = model::arr(ent.get("tabs"));
    for m in &catalog.modules {
        let tab_id = if m.tab_id.is_empty() { format!("tab_{}", m.id) } else { m.tab_id.clone() };
        let exists = tabs.iter().any(|t| model::s(t.get("id")) == tab_id || model::s(t.get("moduleId")) == m.id);
        if !exists {
            let mut tab = Map::new();
            tab.insert("id".into(), Value::String(tab_id.clone()));
            tab.insert("name".into(), Value::String(m.tab_name.clone().if_empty(m.title.clone())));
            tab.insert("moduleId".into(), Value::String(m.id.clone()));
            let cols: Vec<Value> = m.columns.iter().map(|c| serde_json::to_value(c).unwrap_or(Value::Null)).collect();
            tab.insert("columns".into(), Value::Array(cols));
            tab.insert("rows".into(), Value::Array(vec![]));
            tab.insert("attachedDocs".into(), Value::Array(vec![]));
            tabs.push(Value::Object(tab));
        } else {
            // ensure required columns exist
            for t in tabs.iter_mut() {
                let to = match t.as_object_mut() { Some(x) => x, None => continue };
                let is_match = model::s(to.get("id")) == tab_id || model::s(to.get("moduleId")) == m.id;
                if !is_match { continue; }
                if model::s(to.get("name")).trim().is_empty() { to.insert("name".into(), Value::String(m.tab_name.clone().if_empty(m.title.clone()))); }
                if !to.contains_key("moduleId") { to.insert("moduleId".into(), Value::String(m.id.clone())); }
                let mut cols = model::arr(to.get("columns"));
                for c in &m.columns {
                    let exists_col = cols.iter().any(|x| model::s(x.get("id")) == c.id);
                    if !exists_col {
                        cols.push(serde_json::to_value(c).unwrap_or(Value::Null));
                    }
                }
                to.insert("columns".into(), Value::Array(cols));
                if !to.get("rows").map(|v| v.is_array()).unwrap_or(false) { to.insert("rows".into(), Value::Array(vec![])); }
                if !to.get("attachedDocs").map(|v| v.is_array()).unwrap_or(false) { to.insert("attachedDocs".into(), Value::Array(vec![])); }
            }
        }
    }
    ent.insert("tabs".into(), Value::Array(tabs));
}

trait IfEmpty { fn if_empty(self, other: String) -> String; }
impl IfEmpty for String { fn if_empty(self, other: String) -> String { if self.trim().is_empty() { other } else { self } } }

pub fn find_tab<'a>(ent: &'a Obj, tab_id: &str) -> Option<&'a Obj> {
    ent.get("tabs")?.as_array()?.iter().find(|t| model::s(t.get("id")) == tab_id)?.as_object()
}
pub fn find_tab_mut<'a>(ent: &'a mut Obj, tab_id: &str) -> Option<&'a mut Obj> {
    ent.get_mut("tabs")?.as_array_mut()?.iter_mut().find(|t| model::s(t.get("id")) == tab_id)?.as_object_mut()
}
pub fn find_tab_by_module<'a>(ent: &'a Obj, module_id: &str) -> Option<&'a Obj> {
    ent.get("tabs")?.as_array()?.iter().find(|t| model::s(t.get("moduleId")) == module_id)?.as_object()
}
