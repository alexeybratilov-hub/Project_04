use crate::model::{self, Obj};
use anyhow::Result;
use printpdf::*;
use std::fs::File;
use std::io::BufWriter;
use std::path::Path;

pub fn generate_simple_pdf(title: &str, lines: &[String], out_path: &Path) -> Result<()> {
    let (doc, page1, layer1) = PdfDocument::new(title, Mm(210.0), Mm(297.0), "Layer 1");
    let font = doc.add_builtin_font(BuiltinFont::Helvetica)?;
    let mut current_layer = doc.get_page(page1).get_layer(layer1);
    let mut y = 280.0_f64;
    let x = 20.0_f64;

    current_layer.use_text(safe_pdf_text(title), 14.0, Mm(x as f32), Mm(y as f32), &font);
    y -= 10.0;
    for line in lines {
        if y < 20.0 {
            let (page, layer) = doc.add_page(Mm(210.0), Mm(297.0), "Layer");
            current_layer = doc.get_page(page).get_layer(layer);
            y = 280.0;
        }
        let text = safe_pdf_text(line);
        // split long lines
        for chunk in wrap(&text, 90) {
            if y < 20.0 {
                let (page, layer) = doc.add_page(Mm(210.0), Mm(297.0), "Layer");
                current_layer = doc.get_page(page).get_layer(layer);
                y = 280.0;
            }
            current_layer.use_text(chunk, 10.0, Mm(x as f32), Mm(y as f32), &font);
            y -= 5.0;
        }
    }

    let file = File::create(out_path)?;
    doc.save(&mut BufWriter::new(file))?;
    Ok(())
}

fn safe_pdf_text(s: &str) -> String {
    // printpdf builtin fonts don't support Cyrillic; transliterate minimally for readability
    // Keep ASCII and replace common Cyrillic chars.
    let mut out = String::new();
    for ch in s.chars() {
        if ch.is_ascii() {
            out.push(ch);
        } else {
            out.push(translit(ch));
        }
    }
    out
}

fn translit(c: char) -> char {
    // basic mapping; better than dropping chars
    match c {
        'А'|'а' => 'a', 'Б'|'б' => 'b', 'В'|'в' => 'v', 'Г'|'г' => 'g', 'Д'|'д' => 'd',
        'Е'|'е'|'Ё'|'ё' => 'e', 'Ж'|'ж' => 'z', 'З'|'з' => 'z', 'И'|'и'|'Й'|'й' => 'i',
        'К'|'к' => 'k', 'Л'|'л' => 'l', 'М'|'м' => 'm', 'Н'|'н' => 'n', 'О'|'о' => 'o',
        'П'|'п' => 'p', 'Р'|'р' => 'r', 'С'|'с' => 's', 'Т'|'т' => 't', 'У'|'у' => 'u',
        'Ф'|'ф' => 'f', 'Х'|'х' => 'h', 'Ц'|'ц' => 'c', 'Ч'|'ч' => 'c', 'Ш'|'ш'|'Щ'|'щ' => 's',
        'Ы'|'ы' => 'y', 'Э'|'э' => 'e', 'Ю'|'ю' => 'u', 'Я'|'я' => 'y', 'Ь'|'ь'|'Ъ'|'ъ' => '?',
        '№' => '#', '—' => '-', '–' => '-', '«'|'»' => '"', _ => '?'
    }
}

fn wrap(s: &str, max: usize) -> Vec<String> {
    if s.chars().count() <= max { return vec![s.to_string()]; }
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut count = 0usize;
    for ch in s.chars() {
        cur.push(ch);
        count += 1;
        if count >= max {
            out.push(cur.clone());
            cur.clear();
            count = 0;
        }
    }
    if !cur.is_empty() { out.push(cur); }
    out
}
