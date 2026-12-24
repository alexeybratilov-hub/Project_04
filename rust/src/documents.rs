use crate::model::{self, Obj};
use anyhow::{Context, Result};
use std::fs;
use std::io::Write;
use std::path::Path;
use zip::write::SimpleFileOptions;

pub fn generate_simple_docx(title: &str, lines: &[String], out_path: &Path) -> Result<()> {
    let mut body = String::new();
    body.push_str(&format!("<w:p><w:r><w:rPr><w:b/><w:sz w:val=\"28\"/></w:rPr><w:t>{}</w:t></w:r></w:p>", xml_escape(title)));
    for line in lines {
        body.push_str(&format!("<w:p><w:r><w:t>{}</w:t></w:r></w:p>", xml_escape(line)));
    }
    let document_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:wpc="http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:w10="urn:schemas-microsoft-com:office:word" xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:wne="http://schemas.microsoft.com/office/word/2006/wordml" mc:Ignorable="w14 wp14">
<w:body>{}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="850" w:bottom="1134" w:left="1701" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>"#,
        body
    );

    let content_types = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>"#;

    let rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>"#;

    let doc_rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>"#;

    let file = fs::File::create(out_path).context("create docx")?;
    let mut zip = zip::ZipWriter::new(file);
    let opts = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    zip.start_file("[Content_Types].xml", opts)?; zip.write_all(content_types.as_bytes())?;
    zip.start_file("_rels/.rels", opts)?; zip.write_all(rels.as_bytes())?;
    zip.start_file("word/document.xml", opts)?; zip.write_all(document_xml.as_bytes())?;
    zip.start_file("word/_rels/document.xml.rels", opts)?; zip.write_all(doc_rels.as_bytes())?;
    zip.finish()?;
    Ok(())
}

pub fn render_template_content(template_content: &str, row: &Obj, profile: &Obj, cols: &[serde_json::Value]) -> String {
    let mut out = template_content.to_string();
    // replace profile tags
    for (k, v) in profile.iter() {
        let val = model::s(Some(v));
        out = out.replace(&format!("{{{{{}}}}}", k), &val);
        // common russian aliases
    }
    // common aliases
    let map = [
        ("org_name", model::s(profile.get("shortName")).if_empty(model::s(profile.get("fullName")))),
        ("org_full", model::s(profile.get("fullName"))),
        ("director", model::s(profile.get("directorFio"))),
        ("inn", model::s(profile.get("inn"))),
        ("ogrn", model::s(profile.get("ogrn"))),
        ("kpp", model::s(profile.get("kpp"))),
        ("address", model::s(profile.get("legalAddress"))),
    ];
    for (k, v) in map { out = out.replace(&format!("{{{{{}}}}}", k), &v); }

    // replace column values by id and by name
    for c in cols {
        let id = model::s(c.get("id"));
        let name = model::s(c.get("name"));
        let val = model::s(row.get(&id));
        if !id.is_empty() { out = out.replace(&format!("{{{{{}}}}}", id), &val); }
        if !name.is_empty() { out = out.replace(&format!("{{{{{}}}}}", name), &val); }
    }
    out
}

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&apos;")
}

trait IfEmpty { fn if_empty(self, other: String) -> String; }
impl IfEmpty for String { fn if_empty(self, other: String) -> String { if self.trim().is_empty() { other } else { self } } }

pub fn generate_from_template(template: &Obj, row: &Obj, profile: &Obj, cols: &[serde_json::Value], out_path: &Path) -> Result<()> {
    let name = model::s(template.get("name"));
    let content = model::s(template.get("content"));
    let rendered = render_template_content(&content, row, profile, cols);
    let lines: Vec<String> = rendered.lines().map(|l| l.to_string()).collect();
    let title = if name.is_empty() { "Документ".into() } else { name };
    generate_simple_docx(&title, &lines, out_path)
}
