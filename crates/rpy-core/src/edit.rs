//! Вставка/удаление строк: `parse_single_line` (замена несуществующей
//! legacy `parse_line`) и пересчёт line_idx/span/marker.

use crate::error::{Error, Result};
use crate::lexer::RE_DEFINE_ASSIGN;
use crate::marker;
use crate::model::{Document, Item, ItemId, ItemKind, Mode, Span, VarKeyword};
use crate::parser::{extract_in_context, Ctx};
use crate::reconstruct::unescape;

/// Результат разбора одной строки.
#[derive(Clone, Debug)]
pub struct ParsedLine {
    pub kind: ItemKind,
    pub text: String,
    pub line: String,
    pub span: Span,
    pub char_tag: Option<String>,
    pub variable_name: Option<String>,
    pub var_keyword: Option<VarKeyword>,
}

/// Разбор одной строки с валидацией: kind должен быть редактируемым в direct-режиме.
pub fn parse_single_line(raw: &str) -> Result<ParsedLine> {
    let line = marker::strip_line(raw.trim_end_matches(['\r', '\n']));
    let lstripped = line.trim_start();
    if lstripped.is_empty() || lstripped.starts_with('#') {
        return Err(Error::NotEditable(raw.to_string()));
    }

    if let Some(c) = RE_DEFINE_ASSIGN.captures(&line) {
        let keyword = if c[1].eq_ignore_ascii_case("default") {
            VarKeyword::Default
        } else {
            VarKeyword::Define
        };
        let span = span_from_caps(&c, 3);
        let variable_name = Some(c[2].to_string());
        let text = unescape(c.get(3).map(|m| m.as_str()).unwrap_or(""));
        return Ok(ParsedLine {
            kind: ItemKind::Variable,
            text,
            line,
            span,
            char_tag: None,
            variable_name,
            var_keyword: Some(keyword),
        });
    }

    let contexts = [
        Ctx::Screen(String::new()),
        Ctx::Menu,
        Ctx::Label(String::new()),
        Ctx::Global,
    ];
    for ctx in &contexts {
        if let Some(raw_item) = extract_in_context(ctx, &line, lstripped, 0, false) {
            if raw_item.kind.editable_in_direct() {
                return Ok(ParsedLine {
                    kind: raw_item.kind,
                    text: raw_item.text,
                    line,
                    span: raw_item.span,
                    char_tag: raw_item.char_tag,
                    variable_name: raw_item.variable_name,
                    var_keyword: raw_item.var_keyword,
                });
            }
        }
    }
    Err(Error::NotEditable(raw.to_string()))
}

fn span_from_caps(caps: &regex::Captures, group: usize) -> Span {
    let m = caps.get(group).expect("string group matched");
    Span {
        line: 0,
        start: m.start(),
        end: m.end() + 1,
        quoted: true,
    }
}

/// Вставка строки после Item (или в начало, если None).
pub fn insert_line(doc: &mut Document, after_item_id: Option<ItemId>, raw: &str) -> Result<ItemId> {
    let parsed = parse_single_line(raw)?;
    if parsed.text.trim().is_empty()
        && !doc.allow_empty_strings
        && parsed.kind != ItemKind::Variable
    {
        return Err(Error::NotEditable(raw.to_string()));
    }

    let (line_idx, list_pos) = match after_item_id {
        Some(id) => {
            let i = doc.item_index(id).ok_or(Error::ItemNotFound(id))?;
            (doc.items[i].line_idx + 1, i + 1)
        }
        None => (0, 0),
    };
    if line_idx > doc.lines.len() {
        return Err(Error::LineOutOfRange(line_idx));
    }

    doc.lines.insert(line_idx, parsed.line);
    if line_idx <= doc.line_eols.len() {
        doc.line_eols.insert(line_idx, doc.eol);
    }
    for item in doc.items.iter_mut().filter(|it| it.line_idx >= line_idx) {
        item.line_idx += 1;
        item.span.line += 1;
    }
    doc.markers = doc
        .markers
        .iter()
        .map(|&m| if m >= line_idx { m + 1 } else { m })
        .collect();

    let id = doc.alloc_item_id();
    let item = Item {
        id,
        kind: parsed.kind,
        line_idx,
        text: parsed.text.clone(),
        initial_text: parsed.text,
        span: Span {
            line: line_idx,
            ..parsed.span
        },
        char_tag: parsed.char_tag,
        variable_name: parsed.variable_name,
        var_keyword: parsed.var_keyword,
        context: Default::default(),
        original: None,
        has_marker: false,
        modified: true,
    };
    doc.items.insert(list_pos, item);
    doc.refresh_modified();
    doc.modified = true;
    Ok(id)
}

/// Удаление строки Item (маркер на удаляемой строке снимается).
pub fn delete_line(doc: &mut Document, item_id: ItemId) -> Result<()> {
    let i = doc
        .item_index(item_id)
        .ok_or(Error::ItemNotFound(item_id))?;
    let line_idx = doc.items[i].line_idx;
    if line_idx >= doc.lines.len() {
        return Err(Error::LineOutOfRange(line_idx));
    }
    doc.lines.remove(line_idx);
    if line_idx < doc.line_eols.len() {
        doc.line_eols.remove(line_idx);
    }
    doc.items.remove(i);
    for item in doc.items.iter_mut().filter(|it| it.line_idx > line_idx) {
        item.line_idx -= 1;
        item.span.line -= 1;
    }
    doc.markers = doc
        .markers
        .iter()
        .filter_map(|&m| match m.cmp(&line_idx) {
            std::cmp::Ordering::Equal => None,
            std::cmp::Ordering::Greater => Some(m - 1),
            std::cmp::Ordering::Less => Some(m),
        })
        .collect();
    doc.refresh_modified();
    // Удаление строки меняет содержимое файла даже при чистых Item.
    doc.modified = true;
    Ok(())
}

/// Проверка режима для операций вставки/удаления (доступно в direct).
pub fn ensure_direct_mode(doc: &Document) -> Result<()> {
    if doc.mode != Mode::Direct {
        return Err(Error::NotEditable(
            "insert/delete is only available in direct mode".to_string(),
        ));
    }
    Ok(())
}

impl Document {
    #[cfg(test)]
    fn apply_edit_helper(&mut self, id: ItemId, text: &str) {
        crate::reconstruct::apply_edit(self, id, text).unwrap();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parser::ParseOptions;

    fn doc() -> Document {
        let text =
            "label start:\n    e \"One\" # rpyedit-breakpoint\n    e \"Two\"\n    e \"Three\"\n";
        Document::from_text(text, Mode::Direct, ParseOptions::default())
    }

    #[test]
    fn parse_single_line_dialogue() {
        let pl = parse_single_line("    m \"Inserted text\"").unwrap();
        assert_eq!(pl.kind, ItemKind::Dialogue);
        assert_eq!(pl.text, "Inserted text");
        assert_eq!(pl.char_tag.as_deref(), Some("m"));
    }

    #[test]
    fn parse_single_line_screen_button() {
        let pl = parse_single_line("        textbutton _(\"Save\")").unwrap();
        assert_eq!(pl.kind, ItemKind::ScreenButton);
        assert!(!pl.span.quoted);
    }

    #[test]
    fn parse_single_line_rejects_unknown() {
        assert!(parse_single_line("    jump somewhere").is_err());
        assert!(parse_single_line("    # comment").is_err());
        assert!(parse_single_line("").is_err());
    }

    #[test]
    fn insert_shifts_indices_and_markers() {
        let mut d = doc();
        let first_id = d.items[0].id;
        let new_id = insert_line(&mut d, Some(first_id), "    m \"Inserted\"").unwrap();

        assert_eq!(d.lines.len(), 5);
        assert_eq!(d.lines[2], "    m \"Inserted\"");

        let new_item = d.item(new_id).unwrap();
        assert_eq!(new_item.line_idx, 2);
        assert!(new_item.modified);

        assert_eq!(d.item(d.items[2].id).unwrap().line_idx, 3);
        assert_eq!(d.item(d.items[3].id).unwrap().line_idx, 4);
        // Маркер был на строке 1 — остался на ней.
        assert!(d.markers.contains(&1));
        assert_eq!(d.markers.len(), 1);

        d.apply_edit_helper(new_id, "Поменяли");
        assert!(d.to_text().contains("    m \"Поменяли\""));
    }

    #[test]
    fn insert_at_start_with_none() {
        let mut d = doc();
        let new_id = insert_line(&mut d, None, "\"Top narration\"").unwrap();
        assert_eq!(d.item(new_id).unwrap().line_idx, 0);
        assert_eq!(d.items[1].line_idx, 2);
        assert!(d.markers.contains(&2));
    }

    #[test]
    fn insert_marker_after_shifts_marker() {
        let mut d = doc();
        // Маркер на строке 1; вставка в начало сдвигает его на 2.
        insert_line(&mut d, None, "\"Top\"").unwrap();
        assert!(d.markers.contains(&2));
    }

    #[test]
    fn delete_removes_line_and_shifts() {
        let mut d = doc();
        let second = d.items[1].id;
        delete_line(&mut d, second).unwrap();
        assert_eq!(d.lines.len(), 3);
        assert_eq!(d.items.len(), 2);
        assert_eq!(d.items[1].line_idx, 2);
        assert!(d.markers.contains(&1));
    }

    #[test]
    fn delete_line_with_marker_removes_marker() {
        let mut d = doc();
        let first = d.items[0].id;
        delete_line(&mut d, first).unwrap();
        assert!(d.markers.is_empty());
        assert_eq!(d.items[0].line_idx, 1);
    }
}
