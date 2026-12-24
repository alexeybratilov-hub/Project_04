use anyhow::{Context, Result};
use printpdf::*;
use std::fs::File;
use std::io::BufWriter;
use std::path::Path;

pub const PDF_FONT_BYTES: &[u8] = include_bytes!("../assets/DejaVuSans.ttf");

/// Генерация PDF с встроенным DejaVuSans: кириллица отображается и копируется.
pub fn generate_simple_pdf(title: &str, lines: &[String], out_path: &Path) -> Result<()> {
    let bytes = generate_simple_pdf_bytes(title, lines)?;
    if let Some(parent) = out_path.parent() { std::fs::create_dir_all(parent)?; }
    std::fs::write(out_path, bytes)?;
    Ok(())
}

pub fn generate_simple_pdf_bytes(title: &str, lines: &[String]) -> Result<Vec<u8>> {
    let (doc, page1, layer1) = PdfDocument::new(title, Mm(210.0), Mm(297.0), "Layer 1");
    let font = doc.add_external_font(PDF_FONT_BYTES).context("встраивание шрифта DejaVuSans")?;
    let mut layer = doc.get_page(page1).get_layer(layer1);
    let mut y: f32 = 280.0;
    let x: f32 = 18.0;

    layer.use_text(title, 14.0, Mm(x), Mm(y), &font);
    y -= 10.0;
    for line in lines {
        let text = if line.trim().is_empty() { " ".to_string() } else { line.clone() };
        for chunk in wrap(&text, 92) {
            if y < 20.0 {
                let (p, l) = doc.add_page(Mm(210.0), Mm(297.0), "Layer");
                layer = doc.get_page(p).get_layer(l);
                y = 280.0;
            }
            layer.use_text(chunk, 10.0, Mm(x), Mm(y), &font);
            y -= 5.2;
        }
    }

    let mut out = Vec::new();
    doc.save(&mut BufWriter::new(&mut out))?;
    Ok(out)
}

fn wrap(s: &str, max: usize) -> Vec<String> {
    if s.chars().count() <= max { return vec![s.to_string()]; }
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut count = 0usize;
    for word in s.split_inclusive(' ') {
        let wlen = word.chars().count();
        if count + wlen > max && count > 0 {
            out.push(cur.trim_end().to_string());
            cur.clear();
            count = 0;
        }
        if wlen > max {
            for ch in word.chars() {
                cur.push(ch);
                count += 1;
                if count >= max {
                    out.push(cur.trim_end().to_string());
                    cur.clear();
                    count = 0;
                }
            }
        } else {
            cur.push_str(word);
            count += wlen;
        }
    }
    if !cur.trim().is_empty() { out.push(cur.trim_end().to_string()); }
    if out.is_empty() { out.push(String::new()); }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn embeds_cyrillic_font_and_generates_pdf() {
        let bytes = generate_simple_pdf_bytes("Сводка по организации", &["Организация: ООО «Ромашка»".to_string(), "Работник: Иванов Иван Иванович".to_string(), "ИНН 7700000000".to_string()]).unwrap();
        assert!(bytes.starts_with(b"%PDF-"));
        let text = String::from_utf8_lossy(&bytes);
        assert!(text.contains("/FontFile2") || text.contains("/CIDFontType2"), "font not embedded");
        assert!(text.contains("DejaVu"), "DejaVu font name missing");
        assert!(bytes.len() > 20_000, "pdf too small: {}", bytes.len());
        assert!(!text.contains("Ivanov"), "old transliteration should not be used");
    }
}
