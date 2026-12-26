use crate::catalog::Catalog;
use crate::dates;
use crate::docgen;
use crate::excel_import;
use crate::model;
use crate::store::{self, Store};
use crate::xlsx_io;
use std::path::PathBuf;

pub fn run_cli(args: &[String]) -> i32 {
    let mut data_root: Option<PathBuf> = None;
    let mut import: Option<PathBuf> = None;
    let mut export: Option<PathBuf> = None;
    let mut replace = false;
    let mut gen_marked = false;
    let mut gen_all = false;
    let mut summary = false;
    let mut i = 0usize;
    while i < args.len() {
        match args[i].as_str() {
            "--data-dir" if i + 1 < args.len() => { data_root = Some(PathBuf::from(&args[i + 1])); i += 1; }
            "--import" if i + 1 < args.len() => { import = Some(PathBuf::from(&args[i + 1])); i += 1; }
            "--export-all" if i + 1 < args.len() => { export = Some(PathBuf::from(&args[i + 1])); i += 1; }
            "--replace" => replace = true,
            "--generate-marked" => gen_marked = true,
            "--generate-all" => gen_all = true,
            "--summary" => summary = true,
            "--help" | "-h" => {
                println!("ОТ-База CLI: --cli --data-dir <папка> [--import <файл.xlsm> [--replace]] [--generate-marked] [--generate-all] [--export-all <файл.xlsx>] [--summary]");
                return 0;
            }
            other => { eprintln!("Неизвестный параметр CLI: {}", other); return 2; }
        }
        i += 1;
    }
    let catalog = Catalog::load_embedded();
    let mut store = match match &data_root { Some(d) => Store::open_at(catalog, d.clone()), None => Store::open(catalog) } {
        Ok(s) => s,
        Err(e) => { eprintln!("Не удалось открыть базу: {:#}", e); return 1; }
    };
    if let Some(wb) = import {
        let auto_replace = store.active_entity().map(|ent| {
            store::find_tab_by_module(&ent, "employees").map(|t| {
                let rows = model::arr(t.get("rows"));
                !rows.is_empty() && !rows.iter().any(|r| !model::s(r.get("emp_seq")).trim().is_empty() || !model::s(r.get("emp_birth_date")).trim().is_empty())
            }).unwrap_or(false)
        }).unwrap_or(false);
        let do_replace = replace || auto_replace;
        let today = dates::today();
        let mut result: Result<excel_import::ImportReport, String> = Err("не выполнялся".into());
        let res = store.update_active_entity(|ent| { result = excel_import::import_workbook(ent, &wb, today, do_replace).map_err(|e| format!("{}", e)); });
        if let Err(e) = res { eprintln!("Ошибка сохранения импорта: {}", e); return 1; }
        match result {
            Ok(rep) => {
                println!("Импорт: {} ({})", rep.summary(), if do_replace { "замена" } else { "обновление" });
                for w in &rep.warnings { println!("  предупреждение: {}", w); }
            }
            Err(e) => { eprintln!("Ошибка импорта: {}", e); return 1; }
        }
    }
    if gen_all {
        let _ = store.update_active_entity(|ent| {
            if let Some(tab) = store::find_tab_by_module(ent, "employees") {
                let tid = model::s(tab.get("id"));
                if let Some(t) = store::find_tab_mut(ent, &tid) {
                    if let Some(rows) = t.get_mut("rows").and_then(|v| v.as_array_mut()) {
                        for rv in rows.iter_mut() {
                            if let Some(o) = rv.as_object_mut() {
                                if !model::s(o.get("emp_fio")).trim().is_empty() && !model::s(o.get("emp_position")).trim().is_empty() {
                                    o.insert("emp_generate_flag".into(), serde_json::Value::String("да".into()));
                                }
                            }
                        }
                    }
                }
            }
        });
        gen_marked = true;
    }
    if gen_marked {
        let root = store.data_root.clone();
        let today = dates::today();
        let mut rep = docgen::PackageReport::default();
        let res = store.update_active_entity(|ent| { rep = docgen::generate_for_marked(ent, &root, today, None); });
        if let Err(e) = res { eprintln!("Ошибка генерации: {}", e); return 1; }
        println!("Пакетная генерация: обработано строк — {}, сформировано файлов — {}, предупреждений — {}", rep.processed_rows, rep.generated_files, rep.warnings.len());
        for f in &rep.files { println!("  файл: {}", f); }
        for w in &rep.warnings { println!("  предупреждение: {}", w); }
    }
    if let Some(out) = export {
        let ent = match store.active_entity() { Some(e) => e, None => { eprintln!("Нет активной организации"); return 1; } };
        match xlsx_io::export_all_xlsx(&ent, &store.catalog, &out, dates::today()) {
            Ok(s) => println!("Экспорт Excel: листов — {}, строк — {}, файл: {}", s.sheets, s.rows, out.display()),
            Err(e) => { eprintln!("Ошибка экспорта Excel: {}", e); return 1; }
        }
    }
    if summary {
        if let Some(ent) = store.active_entity() {
            let p = model::obj(ent.get("profile"));
            println!("Организация: {}", model::s(p.get("shortName")));
            println!("Сотрудники: {}", store::find_tab_by_module(&ent, "employees").map(|t| model::arr(t.get("rows")).len()).unwrap_or(0));
            println!("Должности: {}", store::find_tab_by_module(&ent, "staffing").map(|t| model::arr(t.get("rows")).len()).unwrap_or(0));
            println!("Номенклатура СИЗ: {}, движений: {}", model::arr(ent.get("ppeItems")).len(), model::arr(ent.get("ppeMovements")).len());
            println!("Записей медосмотров/направлений: {}", model::arr(ent.get("medRecords")).len());
            println!("Документов в реестре: {}", model::arr(ent.get("generatedDocs")).len());
            let r = crate::reminders::collect_reminders(&ent, &store.catalog, dates::today());
            let (o, s, a) = crate::reminders::counts(&r);
            println!("Напоминания: просрочено {}, скоро {}, требуют внимания {}", o, s, a);
        }
    }
    0
}