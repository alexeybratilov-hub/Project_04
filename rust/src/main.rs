mod app;
mod audit;
mod builtin_templates;
mod docgen;
mod excel_import;
mod csv_import;
mod llm;
mod medical;
mod obligations_engine;
mod catalog;
mod cli;
mod csv_export;
mod dates;
mod docx;
mod documents;
mod model;
mod normative_kit;
mod obligations;
mod pdf_gen;
mod ppe;
mod readiness;
mod reminders;
mod sout;
mod store;
mod tags;
mod ui_audit;
mod ui_docgen;
mod ui_health;
mod ui_llm;
mod ui_norm_kit;
mod ui_normatives;
mod ui_obligations;
mod ui_ppe;
mod ui_templates;
mod xlsx_io;

use eframe::egui;

fn main() -> eframe::Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.first().map(|s| s == "--cli").unwrap_or(false) {
        std::process::exit(cli::run_cli(&args[1..]));
    }
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_inner_size([1400.0, 860.0])
            .with_min_inner_size([980.0, 640.0])
            .with_title("ОТ-База — охрана труда"),
        ..Default::default()
    };
    eframe::run_native(
        "ОТ-База",
        options,
        Box::new(|cc| Ok(Box::new(app::OtApp::new(cc)))),
    )
}
