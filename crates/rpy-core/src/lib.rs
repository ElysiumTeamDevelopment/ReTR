//! rpy-core: lossless-парсер и модель редактирования скриптов Ren'Py (`.rpy`).
//!
//! Спецификация: `ARCH.md` §3. Ключевые инварианты:
//! - roundtrip: `serialize(parse(file)) == file` без правок (EOL/BOM/маркеры);
//! - правка заменяет только span текста, суффикс строки не трогается;
//! - нераспознанные строки остаются uneditable («не уверен — не трогай»).

pub mod edit;
pub mod error;
pub mod lexer;
pub mod marker;
pub mod mode;
pub mod model;
pub mod parser;
pub mod reconstruct;
pub mod search;

pub use edit::{delete_line, insert_line, parse_single_line, ParsedLine};
pub use error::{Error, Result};
pub use mode::{detect_mode, detect_mode_text};
pub use model::{
    ContextInfo, DocId, Document, Eol, Item, ItemId, ItemKind, Mode, OriginalRef, OriginalVia,
    Span, VarKeyword,
};
pub use parser::ParseOptions;
pub use reconstruct::{
    apply_edit, escape, interpolations, revert_all, revert_item, unescape, EditOutcome,
};
pub use search::{find_next, replace_all, replace_one, SearchOptions};

impl Document {
    /// Разбор текста файла в Document (BOM/EOL/маркеры/multiline учитываются).
    pub fn from_text(text: &str, mode: Mode, opts: ParseOptions) -> Document {
        let mut t = text;
        let has_bom = t.starts_with('\u{feff}');
        if has_bom {
            t = &t['\u{feff}'.len_utf8()..];
        }
        let eol = if t.contains("\r\n") {
            Eol::Crlf
        } else {
            Eol::Lf
        };
        let trailing_newline = t.ends_with('\n');
        let mut parts: Vec<&str> = t.split('\n').collect();
        if trailing_newline {
            parts.pop();
        }
        let lines: Vec<String> = parts
            .iter()
            .map(|l| {
                if eol == Eol::Crlf {
                    l.strip_suffix('\r').unwrap_or(l).to_string()
                } else {
                    (*l).to_string()
                }
            })
            .collect();

        let (clean, markers) = marker::strip_markers(&lines);
        let multiline = lexer::find_multiline_blocks(&clean);
        let (items, detected_lang, next_id) =
            parser::build_items(&clean, &multiline, &markers, mode, &opts);

        let mut doc = Document::new(mode);
        doc.lines = clean;
        doc.eol = eol;
        doc.has_bom = has_bom;
        doc.trailing_newline = trailing_newline;
        doc.items = items;
        doc.markers = markers;
        doc.detected_lang = detected_lang;
        doc.allow_empty_strings = opts.allow_empty_strings;
        doc.set_next_item_id(next_id);
        doc
    }

    /// Сериализация обратно в текст (инжект маркеров, EOL, BOM, финальный перевод).
    pub fn to_text(&self) -> String {
        let lines = marker::inject_markers(&self.lines, &self.markers);
        let mut s = lines.join(self.eol.as_str());
        if self.trailing_newline {
            s.push_str(self.eol.as_str());
        }
        if self.has_bom {
            s.insert(0, '\u{feff}');
        }
        s
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn from_text_detects_eol_bom_trailing() {
        let doc = Document::from_text("a\r\nb\r\n", Mode::Direct, ParseOptions::default());
        assert_eq!(doc.eol, Eol::Crlf);
        assert!(doc.trailing_newline);
        assert!(!doc.has_bom);
        assert_eq!(doc.lines, vec!["a".to_string(), "b".to_string()]);
        assert_eq!(doc.to_text(), "a\r\nb\r\n");

        let doc = Document::from_text("\u{feff}x\ny", Mode::Direct, ParseOptions::default());
        assert!(doc.has_bom);
        assert!(!doc.trailing_newline);
        assert_eq!(doc.to_text(), "\u{feff}x\ny");
    }

    #[test]
    fn empty_text_roundtrip() {
        let doc = Document::from_text("", Mode::Direct, ParseOptions::default());
        assert_eq!(doc.to_text(), "");
    }
}
