use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ColumnDef {
    pub id: String,
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(default)]
    pub width: i64,
    #[serde(default)]
    pub required: bool,
    #[serde(default)]
    pub options: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ModuleDef {
    pub id: String,
    pub title: String,
    #[serde(rename = "tabId", default)]
    pub tab_id: String,
    #[serde(rename = "tabName", default)]
    pub tab_name: String,
    #[serde(default)]
    pub base: bool,
    #[serde(default)]
    pub custom: bool,
    #[serde(default)]
    pub columns: Vec<ColumnDef>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct TemplateDef {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub content: String,
    #[serde(default)]
    pub file: String,
    #[serde(default)]
    pub kind: String,
}

impl TemplateDef {
    pub fn is_docx(&self) -> bool {
        self.kind.eq_ignore_ascii_case("docx") || self.file.to_lowercase().ends_with(".docx")
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ObligationRule {
    pub id: String,
    #[serde(rename = "moduleId", default)]
    pub module_id: String,
    #[serde(default)]
    pub event: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub kind: String,
    #[serde(rename = "offsetDays", default)]
    pub offset_days: i64,
    #[serde(rename = "periodicityMonths", default)]
    pub periodicity_months: Option<i64>,
    #[serde(rename = "periodicityBySoutClass", default)]
    pub periodicity_by_sout_class: BTreeMap<String, i64>,
    #[serde(rename = "positionMatches", default)]
    pub position_matches: Vec<String>,
    #[serde(rename = "legalBasis", default)]
    pub legal_basis: String,
    #[serde(rename = "templateId", default)]
    pub template_id: String,
}

#[derive(Debug, Clone, Default)]
pub struct Catalog {
    pub modules: Vec<ModuleDef>,
    pub templates: Vec<TemplateDef>,
    pub rules: Vec<ObligationRule>,
    pub default_columns: Vec<ColumnDef>,
    raw: Value,
}

impl Catalog {
    pub fn load_embedded() -> Self {
        let json = include_str!("../assets/modules.json");
        Self::from_json_str(json).unwrap_or_default()
    }

    pub fn from_json_str(json: &str) -> Result<Self, serde_json::Error> {
        let raw: Value = serde_json::from_str(json)?;
        let modules: Vec<ModuleDef> = raw.get("modules")
            .and_then(|v| serde_json::from_value(v.clone()).ok())
            .unwrap_or_default();
        let templates: Vec<TemplateDef> = raw.get("templates")
            .and_then(|v| serde_json::from_value(v.clone()).ok())
            .unwrap_or_default();
        let rules: Vec<ObligationRule> = raw.get("rules")
            .and_then(|v| serde_json::from_value(v.clone()).ok())
            .unwrap_or_default();
        let default_columns: Vec<ColumnDef> = raw.get("defaultColumns")
            .and_then(|v| serde_json::from_value(v.clone()).ok())
            .unwrap_or_default();
        Ok(Self { modules, templates, rules, default_columns, raw })
    }

    pub fn module(&self, id: &str) -> Option<&ModuleDef> {
        self.modules.iter().find(|m| m.id == id)
    }

    pub fn template(&self, id: &str) -> Option<&TemplateDef> {
        self.templates.iter().find(|t| t.id == id)
    }

    pub fn raw(&self) -> &Value { &self.raw }
}
