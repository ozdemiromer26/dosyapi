//! Belge şablonu HTML temizleyici (izin listesi). Kaydetmeden önce sunucuda çalışır;
//! istemcideki DOMPurify ve CSP ikinci ve üçüncü savunma hattıdır.

use ammonia::{Builder, UrlRelative};
use dosyapi_core::ports::HtmlSanitizer;
use std::borrow::Cow;
use std::collections::HashSet;

const TAGS: &[&str] = &[
    "p",
    "br",
    "div",
    "span",
    "b",
    "strong",
    "i",
    "em",
    "u",
    "s",
    "strike",
    "sub",
    "sup",
    "h1",
    "h2",
    "h3",
    "ul",
    "ol",
    "li",
    "blockquote",
    "hr",
    "table",
    "thead",
    "tbody",
    "tfoot",
    "tr",
    "th",
    "td",
    "colgroup",
    "col",
    "img",
    "font",
];

const ATTRIBUTES: &[&str] = &[
    "style",
    "align",
    "colspan",
    "rowspan",
    "width",
    "height",
    "data-v",
    "data-repeat",
    "data-pb",
    "data-sig",
    "data-tb",
    "data-float",
    "data-hdr",
    "data-band",
    "data-fc",
    "data-bc",
    "data-bw",
    "data-bm",
    "contenteditable",
    "color",
    "face",
    "size",
];

const STYLE_PROPERTIES: &[&str] = &[
    "color",
    "background",
    "background-color",
    "border",
    "border-top",
    "border-right",
    "border-bottom",
    "border-left",
    "border-collapse",
    "border-color",
    "border-style",
    "border-width",
    "border-radius",
    "font",
    "font-family",
    "font-size",
    "font-style",
    "font-weight",
    "text-align",
    "text-decoration",
    "text-indent",
    "text-transform",
    "line-height",
    "letter-spacing",
    "margin",
    "margin-top",
    "margin-right",
    "margin-bottom",
    "margin-left",
    "padding",
    "padding-top",
    "padding-right",
    "padding-bottom",
    "padding-left",
    "width",
    "height",
    "min-width",
    "min-height",
    "box-sizing",
    "max-width",
    "vertical-align",
    "table-layout",
    "page-break-before",
    "page-break-after",
    "page-break-inside",
    "break-before",
    "break-after",
    "break-inside",
    "box-decoration-break",
    "-webkit-box-decoration-break",
    "outline",
    "outline-offset",
    "display",
    "white-space",
    "float",
    "clear",
    "object-fit",
];

fn safe_style(value: &str) -> bool {
    let lower = value.to_ascii_lowercase();
    ![
        "url(",
        "expression",
        "@import",
        "javascript:",
        "behavior:",
        "\\",
    ]
    .iter()
    .any(|bad| lower.contains(bad))
}

const LOGO: &str = "/api/v1/public/logo";

fn safe_image(value: &str) -> bool {
    [
        "data:image/png;base64,",
        "data:image/jpeg;base64,",
        "data:image/webp;base64,",
    ]
    .iter()
    .any(|prefix| value.starts_with(prefix))
}

/// Şirket logosu: arayüz önbelleği aşmak için `?v=<sayı>` ekleyebilir. Sorgu atılıp sabit
/// adres saklanır; böylece logo değişince şablonlar da yenisini gösterir.
fn is_logo(value: &str) -> bool {
    match value.strip_prefix(LOGO) {
        Some("") => true,
        Some(query) => query
            .strip_prefix("?v=")
            .is_some_and(|v| !v.is_empty() && v.len() <= 20 && v.bytes().all(|b| b.is_ascii_digit())),
        None => false,
    }
}

pub struct AmmoniaSanitizer {
    builder: Builder<'static>,
}

impl Default for AmmoniaSanitizer {
    fn default() -> Self {
        let mut builder = Builder::empty();
        builder
            .tags(TAGS.iter().copied().collect())
            .generic_attributes(ATTRIBUTES.iter().copied().collect())
            .tag_attributes(
                [("img", ["src", "alt"].into_iter().collect::<HashSet<_>>())]
                    .into_iter()
                    .collect(),
            )
            .url_schemes(["data"].into_iter().collect())
            .url_relative(UrlRelative::PassThrough)
            .link_rel(None)
            .filter_style_properties(STYLE_PROPERTIES.iter().copied().collect())
            .attribute_filter(|element, attribute, value| match (element, attribute) {
                (_, "style") if !safe_style(value) => None,
                ("img", "src") if is_logo(value) => Some(Cow::Borrowed(LOGO)),
                ("img", "src") if !safe_image(value) => None,
                (_, "contenteditable") if value != "false" => None,
                _ => Some(Cow::Borrowed(value)),
            });
        Self { builder }
    }
}

impl HtmlSanitizer for AmmoniaSanitizer {
    fn sanitize(&self, html: &str) -> String {
        self.builder.clean(html).to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn clean(html: &str) -> String {
        AmmoniaSanitizer::default().sanitize(html)
    }

    #[test]
    fn removes_scripts_and_handlers() {
        let out =
            clean(r#"<p onclick="x()">a</p><script>alert(1)</script><img src=x onerror=alert(1)>"#);
        assert!(
            !out.contains("onclick") && !out.contains("script") && !out.contains("onerror"),
            "{out}"
        );
    }

    #[test]
    fn removes_dangerous_urls() {
        for payload in [
            r#"<a href="javascript:alert(1)">x</a>"#,
            r#"<iframe src="https://kotu.example"></iframe>"#,
            r#"<svg onload=alert(1)></svg>"#,
            r#"<img src="https://kotu.example/iz.png">"#,
            r#"<img src="data:text/html;base64,PHNjcmlwdD4=">"#,
            r#"<img src="data:image/svg+xml;base64,PHN2Zz4=">"#,
            r#"<p style="background:url(https://kotu.example/x)">a</p>"#,
            r#"<style>@import 'x';</style>"#,
            r#"<form action="/x"><input></form>"#,
            r#"<meta http-equiv="refresh" content="0;url=https://kotu.example">"#,
        ] {
            let out = clean(payload);
            assert!(
                !out.contains("kotu.example")
                    && !out.contains("javascript:")
                    && !out.contains("data:text")
                    && !out.contains("svg"),
                "{payload} -> {out}"
            );
        }
    }

    #[test]
    fn keeps_document_markup() {
        let html = r#"<table style="width:100%"><tbody><tr data-repeat="muellifler"><td style="border:1px solid #444"><span data-v="muellifler[].ad" contenteditable="false">Ad</span></td></tr></tbody></table><div data-pb="1"></div>"#;
        let out = clean(html);
        assert!(
            out.contains("data-repeat=\"muellifler\"")
                && out.contains("data-v=")
                && out.contains("data-pb")
                && out.contains("border:1px solid #444"),
            "{out}"
        );
    }

    #[test]
    fn keeps_variable_chip_formatting() {
        // Şablon düzenleyicisi seçili çipe boyut/renk verirken onu stilli bir <span> ile sarar.
        let html = r#"<p><span style="font-size: 14pt; color: rgb(27, 107, 58); font-weight: 700;"><span data-v="proje.adi" contenteditable="false">Proje adı</span></span></p>"#;
        let out = clean(html);
        assert!(
            out.contains("font-size")
                && out.contains("rgb(27, 107, 58)")
                && out.contains("font-weight")
                && out.contains("data-v=\"proje.adi\""),
            "{out}"
        );
    }

    #[test]
    fn keeps_inline_images() {
        let out = clean(
            r#"<img src="data:image/png;base64,iVBOR=" alt="x"><img src="/api/v1/public/logo">"#,
        );
        assert!(
            out.contains("data:image/png") && out.contains("/api/v1/public/logo"),
            "{out}"
        );
    }

    #[test]
    fn keeps_text_box() {
        let html = r#"<div data-tb="1" data-float="1" style="border:1px solid #444444;padding:6pt 8pt;width:60%;margin:6pt auto 6pt 0;box-sizing:border-box;min-height:20mm;background:#e9eefb"><p style="margin:0">Metin</p></div>"#;
        let out = AmmoniaSanitizer::default().sanitize(html);
        for part in ["data-tb=\"1\"", "data-float=\"1\"", "border:1px solid #444444", "box-sizing:border-box", "min-height:20mm", "width:60%", "background:#e9eefb"] {
            assert!(out.contains(part), "{part} kayboldu: {out}");
        }
        // Serbest yerleşim yalnız data-float işaretiyle olur; konum stili arayüzü örtemesin diye düşer.
        let out = AmmoniaSanitizer::default().sanitize(r#"<div data-tb="1" style="position:fixed;top:0;left:0;z-index:99">x</div>"#);
        assert!(!out.contains("position") && !out.contains("z-index"), "{out}");
    }

    #[test]
    fn logo_with_cache_buster_is_kept_as_plain_logo() {
        let clean = AmmoniaSanitizer::default();
        let out = clean.sanitize(r#"<img src="/api/v1/public/logo?v=1794829108749" alt="Logo">"#);
        assert!(out.contains(r#"src="/api/v1/public/logo""#), "{out}");
        for bad in [
            "/api/v1/public/logo?v=1&x=2",
            "/api/v1/public/logo?v=",
            "/api/v1/public/logo/../x",
            "/api/v1/files/abc",
        ] {
            let out = clean.sanitize(&format!(r#"<img src="{bad}">"#));
            assert!(!out.contains("src="), "{bad} -> {out}");
        }
        let out = clean.sanitize(r#"<img src="/api/v1/public/logo?v=1"onerror="alert(1)">"#);
        assert!(!out.contains("onerror") && out.contains(r#"src="/api/v1/public/logo""#), "{out}");
    }
}
