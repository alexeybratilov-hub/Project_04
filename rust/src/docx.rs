use crate::tags::{self, TagContext};
use anyhow::{Context, Result};
use regex::Regex;
use std::fs::File;
use std::io::{Read, Write};
use std::path::Path;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

fn is_text_part(name: &str) -> bool {
    if name == "word/document.xml" || name == "word/footnotes.xml" || name == "word/endnotes.xml" { return true; }
    let lower = name.to_ascii_lowercase();
    if !lower.starts_with("word/") { return false; }
    let rest = &lower[5..];
    (rest.starts_with("header") || rest.starts_with("footer")) && rest.ends_with(".xml")
}

pub fn decode_xml(s: &str) -> String {
    let mut out = s.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'");
    out = out.replace("&#xA;", "\n").replace("&#xD;", "\r");
    // числовые ссылки &#123;
    let re = Regex::new(r"&#(x?[0-9A-Fa-f]+);").unwrap();
    out = re.replace_all(&out, |caps: &regex::Captures| {
        let raw = caps[1].trim_start_matches('x');
        let cp = if caps[1].starts_with('x') || caps[1].starts_with('X') {
            u32::from_str_radix(raw, 16).ok()
        } else { raw.parse::<u32>().ok() };
        cp.and_then(char::from_u32).map(|c| c.to_string()).unwrap_or_default()
    }).to_string();
    out.replace("&amp;", "&")
}

pub fn encode_xml(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&apos;")
}

/// Замена тегов внутри одного абзаца с сохранением прогонов Word.
pub fn replace_in_paragraph(paragraph_xml: &str, ctx: &TagContext) -> String {
    let run_re = Regex::new(r"(?s)<w:t(?:\s[^>]*)?>(.*?)</w:t>").unwrap();
    let matches: Vec<regex::Match> = run_re.find_iter(paragraph_xml).collect();
    if matches.is_empty() { return paragraph_xml.to_string(); }

    let mut texts: Vec<Vec<char>> = Vec::new();
    let mut full: Vec<char> = Vec::new();
    let mut owner: Vec<usize> = Vec::new();
    for (idx, m) in matches.iter().enumerate() {
        let inner = run_re.captures(m.as_str()).and_then(|c| c.get(1)).map(|g| g.as_str()).unwrap_or("");
        let decoded: Vec<char> = decode_xml(inner).chars().collect();
        for ch in &decoded { full.push(*ch); owner.push(idx); }
        texts.push(decoded);
    }
    if texts.is_empty() { return paragraph_xml.to_string(); }

    // поиск тегов в объединённом тексте абзаца
    let mut edits: Vec<(usize, usize, String)> = Vec::new();
    let mut i = 0usize;
    while i < full.len() {
        if full[i] == '{' {
            let start = if i + 1 < full.len() && full[i + 1] == '{' { i + 2 } else { i + 1 };
            let mut j = start;
            while j < full.len() && j - start <= 64 && full[j] != '}' && full[j] != '{' && full[j] != '\n' && full[j] != '\r' { j += 1; }
            if j < full.len() && full[j] == '}' {
                let name: String = full[start..j].iter().collect();
                if let Some(val) = ctx.resolve(&name) {
                    let end = if j + 1 < full.len() && full[j + 1] == '}' && start == i + 2 { j + 2 } else { j + 1 };
                    edits.push((i, end, val));
                    i = end;
                    continue;
                }
            }
        }
        i += 1;
    }
    if edits.is_empty() { return paragraph_xml.to_string(); }

    let mut final_chars: Vec<char> = Vec::new();
    let mut final_owner: Vec<usize> = Vec::new();
    let mut cursor = 0usize;
    for (start, end, val) in &edits {
        let s = (*start).max(cursor);
        while cursor < s && cursor < full.len() { final_chars.push(full[cursor]); final_owner.push(owner[cursor]); cursor += 1; }
        let holder = if *start < owner.len() { owner[*start] } else { texts.len().saturating_sub(1) };
        for ch in val.chars() { final_chars.push(ch); final_owner.push(holder); }
        cursor = (*end).max(cursor);
    }
    while cursor < full.len() { final_chars.push(full[cursor]); final_owner.push(owner[cursor]); cursor += 1; }

    let mut per_run: Vec<String> = vec![String::new(); texts.len()];
    for (ch, run_idx) in final_chars.iter().zip(final_owner.iter()) {
        if *run_idx < per_run.len() { per_run[*run_idx].push(*ch); }
    }

    // Пересобираем XML: заменяем содержимое каждого <w:t> на его часть
    let mut out = String::with_capacity(paragraph_xml.len());
    let mut last = 0usize;
    for (idx, m) in matches.iter().enumerate() {
        let caps = run_re.captures(m.as_str()).unwrap();
        let inner = caps.get(1).unwrap();
        let abs_start = m.start() + inner.start();
        let abs_end = m.start() + inner.end();
        out.push_str(&paragraph_xml[last..abs_start]);
        out.push_str(&encode_xml(&per_run[idx]));
        last = abs_end;
    }
    out.push_str(&paragraph_xml[last..]);
    out
}

pub fn replace_in_xml(xml: &str, ctx: &TagContext) -> String {
    // Вложенные абзацы (например, текст в надписях/текстовых полях) нельзя разбирать
    // жадным regex до первого </w:p>: считаем глубину <w:p>…</w:p>.
    let token_re = Regex::new(r"<w:p(?:\s[^>]*)?>|</w:p>").unwrap();
    let mut out = String::with_capacity(xml.len());
    let mut cursor = 0usize;
    let mut depth = 0i32;
    let mut para_start = 0usize;
    for m in token_re.find_iter(xml) {
        let tok = m.as_str();
        if tok == "</w:p>" {
            if depth > 0 {
                depth -= 1;
                if depth == 0 {
                    out.push_str(&xml[cursor..para_start]);
                    out.push_str(&replace_in_paragraph(&xml[para_start..m.end()], ctx));
                    cursor = m.end();
                }
            }
        } else if !tok.ends_with("/>") {
            if depth == 0 { para_start = m.start(); }
            depth += 1;
        }
    }
    out.push_str(&xml[cursor..]);
    out
}

pub fn render_docx_bytes(template_path: &Path, ctx: &TagContext) -> Result<Vec<u8>> {
    let file = File::open(template_path).with_context(|| format!("открытие шаблона {}", template_path.display()))?;
    render_docx_bytes_from_reader(file, ctx)
}

/// Рендер DOCX из байтов в памяти (встроенные шаблоны, архив, тесты).
pub fn render_docx_bytes_from_bytes(template: &[u8], ctx: &TagContext) -> Result<Vec<u8>> {
    render_docx_bytes_from_reader(std::io::Cursor::new(template), ctx)
}

fn render_docx_bytes_from_reader<R: Read + std::io::Seek>(reader: R, ctx: &TagContext) -> Result<Vec<u8>> {
    let mut archive = ZipArchive::new(reader).context("чтение zip шаблона .docx")?;
    let mut out = Vec::new();
    {
        let cursor = std::io::Cursor::new(&mut out);
        let mut writer = ZipWriter::new(cursor);
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        for i in 0..archive.len() {
            let mut entry = archive.by_index(i)?;
            let name = entry.name().to_string();
            let mut data = Vec::new();
            entry.read_to_end(&mut data)?;
            if is_text_part(&name) {
                let xml = String::from_utf8_lossy(&data).to_string();
                let replaced = replace_in_xml(&xml, ctx);
                let replaced = replaced.trim_start_matches('\u{feff}').to_string();
                writer.start_file(name, options)?;
                writer.write_all(replaced.as_bytes())?;
            } else {
                writer.start_file(name, options)?;
                writer.write_all(&data)?;
            }
        }
        writer.finish()?;
    }
    Ok(out)
}

pub fn render_docx_template(template_path: &Path, ctx: &TagContext, out_path: &Path) -> Result<()> {
    let bytes = render_docx_bytes(template_path, ctx)?;
    if let Some(parent) = out_path.parent() { std::fs::create_dir_all(parent)?; }
    std::fs::write(out_path, bytes)?;
    Ok(())
}

/// Извлекает теги и текстовый предпросмотр из готового .docx-шаблона.
pub fn inspect_docx(path: &Path) -> Result<(Vec<String>, String)> {
    let file = File::open(path).with_context(|| format!("открытие {}", path.display()))?;
    let mut archive = ZipArchive::new(file).context("чтение zip .docx")?;
    let para_re = Regex::new(r"(?s)<w:p\b[^>]*>.*?</w:p>").unwrap();
    let text_re = Regex::new(r"(?s)<w:t(?:\s[^>]*)?>(.*?)</w:t>").unwrap();
    let mut preview = String::new();
    let mut tags: Vec<String> = Vec::new();
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i)?;
        let name = entry.name().to_string();
        if !is_text_part(&name) { continue; }
        let mut data = Vec::new();
        let _ = entry.read_to_end(&mut data);
        let xml = String::from_utf8_lossy(&data).to_string();
        for p in para_re.find_iter(&xml) {
            let mut ptext = String::new();
            for c in text_re.captures_iter(p.as_str()) {
                if let Some(g) = c.get(1) { ptext.push_str(&decode_xml(g.as_str())); }
            }
            for t in tags::list_tags(&ptext) {
                if !tags.iter().any(|x| x.eq_ignore_ascii_case(&t)) { tags.push(t); }
            }
            if name == "word/document.xml" && preview.chars().count() < 800 && !ptext.trim().is_empty() {
                preview.push_str(ptext.trim());
                preview.push('\n');
            }
        }
    }
    Ok((tags, preview.trim().to_string()))
}

/// Собирает простой .docx из заголовка и строк текста (абзацы).
pub fn build_simple_docx(title: &str, lines: &[String]) -> Result<Vec<u8>> {
    let mut body = String::new();
    body.push_str(&format!("<w:p><w:r><w:rPr><w:b/><w:sz w:val=\"28\"/></w:rPr><w:t xml:space=\"preserve\">{}</w:t></w:r></w:p>", encode_xml(title)));
    for line in lines {
        let lead = line.chars().take_while(|c| *c == ' ').count();
        let mut props = String::new();
        if lead > 0 { props.push_str(&format!("<w:ind w:left=\"{}0\"/>", lead.min(8))); }
        body.push_str(&format!("<w:p><w:pPr>{}</w:pPr><w:r><w:t xml:space=\"preserve\">{}</w:t></w:r></w:p>", props, encode_xml(line)));
    }
    let document_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>{}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="850" w:bottom="1134" w:left="1701" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>"#,
        body
    );
    let content_types = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>"#;
    let rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>"#;
    let doc_rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>"#;
    let mut out = Vec::new();
    {
        let mut zip = ZipWriter::new(std::io::Cursor::new(&mut out));
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        zip.start_file("[Content_Types].xml", opts)?; zip.write_all(content_types.as_bytes())?;
        zip.start_file("_rels/.rels", opts)?; zip.write_all(rels.as_bytes())?;
        zip.start_file("word/document.xml", opts)?; zip.write_all(document_xml.as_bytes())?;
        zip.start_file("word/_rels/document.xml.rels", opts)?; zip.write_all(doc_rels.as_bytes())?;
        zip.finish()?;
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_template_xml(path: &Path, body_xml: &str) {
        let file = File::create(path).unwrap();
        let mut zip = ZipWriter::new(file);
        let opts = SimpleFileOptions::default();
        zip.start_file("word/document.xml", opts).unwrap();
        zip.write_all(body_xml.as_bytes()).unwrap();
        zip.start_file("word/header1.xml", opts).unwrap();
        zip.write_all(r#"<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>Header {Организация}</w:t></w:r></w:p></w:hdr>"#.as_bytes()).unwrap();
        zip.finish().unwrap();
    }

    #[test]
    fn replaces_split_runs_and_keeps_formatting() {
        let tmp = std::env::temp_dir().join("ot_baza_docx_test1.docx");
        let xml = r#"<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Добрый день, </w:t></w:r><w:r><w:t>{ФИ</w:t></w:r><w:r><w:t>О}</w:t></w:r><w:r><w:t xml:space="preserve">!</w:t></w:r></w:p><w:p><w:r><w:t>Неизвестный {Нет_такого} тег</w:t></w:r></w:p></w:body></w:document>"#;
        make_template_xml(&tmp, xml);
        let mut ctx = TagContext::default();
        ctx.insert("ФИО", "Иванов И. И.");
        let (tags_list, preview) = inspect_docx(&tmp).unwrap();
        assert!(tags_list.iter().any(|t| t == "ФИО"));
        assert!(preview.contains("Добрый день, {ФИО}!"));
        let out = std::env::temp_dir().join("ot_baza_docx_test1_out.docx");
        render_docx_template(&tmp, &ctx, &out).unwrap();
        let file = File::open(&out).unwrap();
        let mut zip = ZipArchive::new(file).unwrap();
        let mut doc = String::new();
        zip.by_name("word/document.xml").unwrap().read_to_string(&mut doc).unwrap();
        assert!(doc.contains("Добрый день, ") && doc.contains("Иванов И. И."), "doc: {}", doc);
        assert!(!doc.contains("{ФИ") && !doc.contains("О}"), "tag runs must be replaced");
        assert!(doc.contains("{Нет_такого}"));
        assert!(doc.contains("<w:b/>"), "formatting run should remain");
        let mut hdr = String::new();
        zip.by_name("word/header1.xml").unwrap().read_to_string(&mut hdr).unwrap();
        assert!(hdr.contains("Header"));
    }

    #[test]
    fn builds_simple_docx_with_cyrillic() {
        let bytes = build_simple_docx("Приказ", &["Текст приказа".to_string()]).unwrap();
        let mut zip = ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
        let mut doc = String::new();
        zip.by_name("word/document.xml").unwrap().read_to_string(&mut doc).unwrap();
        assert!(doc.contains("Приказ") && doc.contains("Текст приказа"));
    }
    #[test]
    fn handles_nested_paragraphs_in_textboxes() {
        let tmp = std::env::temp_dir().join(format!("ot_baza_docx_nested_{}.docx", uuid::Uuid::new_v4().simple()));
        let xml = r#"<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>{ФИО}</w:t></w:r><w:r><w:txbxContent><w:p><w:r><w:t>{Организация}</w:t></w:r></w:p></w:txbxContent></w:r><w:r><w:t> после поля</w:t></w:r></w:p></w:body></w:document>"#;
        make_template_xml(&tmp, xml);
        let mut ctx = TagContext::default();
        ctx.insert("ФИО", "Иванов И. И.");
        ctx.insert("Организация", "ООО Ромашка");
        let out = std::env::temp_dir().join(format!("ot_baza_docx_nested_out_{}.docx", uuid::Uuid::new_v4().simple()));
        render_docx_template(&tmp, &ctx, &out).unwrap();
        let file = File::open(&out).unwrap();
        let mut zip = ZipArchive::new(file).unwrap();
        let mut doc = String::new();
        zip.by_name("word/document.xml").unwrap().read_to_string(&mut doc).unwrap();
        assert!(doc.contains("Иванов И. И."), "doc: {}", doc);
        assert!(doc.contains("ООО Ромашка"), "doc: {}", doc);
        assert!(doc.contains("после поля"), "run after textbox must be preserved: {}", doc);
        assert!(!doc.contains("{ФИО}") && !doc.contains("{Организация}"));
    }

}
