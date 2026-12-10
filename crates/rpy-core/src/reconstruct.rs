//! Реконструкция строк: escape/unescape (исправляет дефект legacy №8),
//! замена span'а, валидация интерполяций.

use crate::error::{Error, Result};
use crate::lexer::RE_INTERPOLATION;
use crate::model::{Document, ItemId};

/// Unescape текста из файла: `\\`→`\`, `\"`→`"`, `\n`→NL, `\t`→TAB;
/// остальные `\X`-последовательности (`\[`, `\{`, ...) сохраняются как есть.
pub fn unescape(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut chars = raw.chars();
    while let Some(c) = chars.next() {
        if c == '\\' {
            match chars.next() {
                Some('\\') => out.push('\\'),
                Some('"') => out.push('"'),
                Some('n') => out.push('\n'),
                Some('t') => out.push('\t'),
                Some(other) => {
                    out.push('\\');
                    out.push(other);
                }
                None => out.push('\\'),
            }
        } else {
            out.push(c);
        }
    }
    out
}

/// Escape текста для записи в файл: `\`→`\\`, `"`→`\"`, NL→`\n`, TAB→`\t`;
/// `\[`, `\]`, `\{`, `\}`, `\%`, `\'` и валидные Python-escape последовательности
/// (`\uXXXX`, `\UXXXXXXXX`, `\xXX`, `\N{...}`, `\r`, `\a`, `\b`, `\f`, `\v`, восьмеричные `\0`..`\7`)
/// сохраняются как есть, чтобы редактирование соседнего текста не портило символы в Ren'Py.
pub fn escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 8);
    let chars: Vec<char> = text.chars().collect();
    let mut i = 0usize;
    while i < chars.len() {
        match chars[i] {
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            '\t' => out.push_str("\\t"),
            '\\' => match chars.get(i + 1) {
                Some('[') | Some(']') | Some('{') | Some('}') | Some('%') | Some('\'')
                | Some('r') | Some('a') | Some('b') | Some('f') | Some('v') => {
                    out.push('\\');
                    out.push(chars[i + 1]);
                    i += 1;
                }
                Some('x')
                    if chars
                        .get(i + 2..i + 4)
                        .is_some_and(|h| h.iter().all(|c| c.is_ascii_hexdigit())) =>
                {
                    out.push('\\');
                    out.push('x');
                    i += 1;
                }
                Some('u')
                    if chars
                        .get(i + 2..i + 6)
                        .is_some_and(|h| h.iter().all(|c| c.is_ascii_hexdigit())) =>
                {
                    out.push('\\');
                    out.push('u');
                    i += 1;
                }
                Some('U')
                    if chars
                        .get(i + 2..i + 10)
                        .is_some_and(|h| h.iter().all(|c| c.is_ascii_hexdigit())) =>
                {
                    out.push('\\');
                    out.push('U');
                    i += 1;
                }
                Some('N') if chars.get(i + 2) == Some(&'{') => {
                    out.push('\\');
                    out.push('N');
                    i += 1;
                }
                Some(c) if ('0'..='7').contains(c) => {
                    out.push('\\');
                    out.push(*c);
                    i += 1;
                }
                _ => out.push_str("\\\\"),
            },
            c => out.push(c),
        }
        i += 1;
    }
    out
}

/// Интерполяции вида `[...]` в тексте.
pub fn interpolations(text: &str) -> Vec<String> {
    RE_INTERPOLATION
        .find_iter(text)
        .map(|m| m.as_str().to_string())
        .collect()
}

fn interpolation_warnings(before: &str, after: &str) -> Vec<String> {
    let a = interpolations(before);
    let b = interpolations(after);
    if a == b {
        Vec::new()
    } else {
        vec![format!("interpolation set changed: {a:?} -> {b:?}")]
    }
}

#[derive(Debug, Default, PartialEq)]
pub struct EditOutcome {
    pub warnings: Vec<String>,
}

/// Замена текста Item: правит только span в строке, суффикс за кавычкой не трогается.
pub fn apply_edit(doc: &mut Document, item_id: ItemId, new_text: &str) -> Result<EditOutcome> {
    if new_text.contains('\r') {
        return Err(Error::CarriageReturnInText);
    }
    let idx = doc
        .item_index(item_id)
        .ok_or(Error::ItemNotFound(item_id))?;
    let before = doc.items[idx].text.clone();
    if before == new_text {
        return Ok(EditOutcome::default());
    }
    let mut warnings = interpolation_warnings(&before, new_text);
    if before.contains('\n') != new_text.contains('\n') {
        warnings.push("newline escapes changed in single-line text".to_string());
    }

    let span = doc.items[idx].span;
    let line = doc
        .lines
        .get(span.line)
        .ok_or(Error::LineOutOfRange(span.line))?;
    debug_assert_eq!(line.as_bytes().get(span.end - 1), Some(&b'"'));
    let escaped = escape(new_text);
    let mut new_line = String::with_capacity(line.len());
    new_line.push_str(&line[..span.start]);
    new_line.push_str(&escaped);
    new_line.push_str(&line[span.end - 1..]);
    doc.lines[span.line] = new_line;

    let item = &mut doc.items[idx];
    item.span.end = span.start + escaped.len() + 1;
    item.text = new_text.to_string();
    item.modified = item.text != item.initial_text;
    doc.refresh_modified();
    Ok(EditOutcome { warnings })
}

/// Откат Item к initial_text.
pub fn revert_item(doc: &mut Document, item_id: ItemId) -> Result<EditOutcome> {
    let idx = doc
        .item_index(item_id)
        .ok_or(Error::ItemNotFound(item_id))?;
    let initial = doc.items[idx].initial_text.clone();
    apply_edit(doc, item_id, &initial)
}

/// Откат всех изменённых Item.
pub fn revert_all(doc: &mut Document) -> Result<usize> {
    let ids: Vec<ItemId> = doc
        .items
        .iter()
        .filter(|i| i.modified)
        .map(|i| i.id)
        .collect();
    let mut count = 0usize;
    for id in ids {
        revert_item(doc, id)?;
        count += 1;
    }
    Ok(count)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Mode;
    use crate::parser::ParseOptions;

    #[test]
    fn escape_unescape_roundtrip() {
        for raw in [
            r#"plain text"#,
            r#"with \"quotes\" inside"#,
            r#"back\\slash"#,
            r#"new\nline and tab\there"#,
            r#"interp [name] and tag {w}"#,
            r#"escaped bracket \[x\]"#,
            r#"percent 100\% and apostrophe \'hi\'"#,
            r#"mixed \\ and \" and \n"#,
            r#"trailing backslash \\"#,
        ] {
            assert_eq!(escape(&unescape(raw)), raw, "roundtrip failed for {raw}");
        }
    }

    #[test]
    fn escape_fixes_legacy_quote_only_bug() {
        // Дефект legacy №8: экранировалась только `"`, не `\`.
        assert_eq!(escape(r#"a\"b"#), r#"a\\\"b"#);
        assert_eq!(unescape(r#"a\\\"b"#), r#"a\"b"#);
    }

    #[test]
    fn escape_preserves_python_escape_sequences() {
        for raw in [
            r#"Значок \u2014 тире"#,
            r#"HEX \x41 буква"#,
            r#"Unicode \U0001F600 смайл"#,
            r#"Named \N{EM DASH} dash"#,
            r#"Carriage \r and bell \a and octal \012"#,
        ] {
            assert_eq!(
                escape(&unescape(raw)),
                raw,
                "Python escape sequence corrupted for {raw}"
            );
        }
        // Невалидный \uZZ — не Python escape, должен экранироваться как литеральный backslash.
        assert_eq!(escape(r#"\uZZ"#), r#"\\uZZ"#);
    }

    #[test]
    fn apply_edit_replaces_span_only() {
        let text = "label start:\n    e happy \"Hello there\" with fade\n";
        let mut doc = Document::from_text(text, Mode::Direct, ParseOptions::default());
        let item = doc.items.iter().find(|i| i.text == "Hello there").unwrap();
        let id = item.id;
        let outcome = apply_edit(&mut doc, id, "Привет").unwrap();
        assert!(outcome.warnings.is_empty());
        assert_eq!(doc.lines[1], "    e happy \"Привет\" with fade");
        assert!(doc.items[0].modified);
        assert!(doc.modified);
    }

    #[test]
    fn apply_edit_preserves_underscore_form() {
        let text = "screen s():\n    textbutton _(\"Start\") action Start()\n";
        let mut doc = Document::from_text(text, Mode::Direct, ParseOptions::default());
        let id = doc.items[0].id;
        apply_edit(&mut doc, id, "Начать").unwrap();
        assert_eq!(doc.lines[1], "    textbutton _(\"Начать\") action Start()");
    }

    #[test]
    fn apply_edit_warns_on_interpolation_change() {
        let text = "label start:\n    e \"Hi [name]!\"\n";
        let mut doc = Document::from_text(text, Mode::Direct, ParseOptions::default());
        let id = doc.items[0].id;
        let outcome = apply_edit(&mut doc, id, "Hi [player]!").unwrap();
        assert_eq!(outcome.warnings.len(), 1);
    }

    #[test]
    fn apply_edit_rejects_carriage_return() {
        let text = "label start:\n    e \"Hi\"\n";
        let mut doc = Document::from_text(text, Mode::Direct, ParseOptions::default());
        let id = doc.items[0].id;
        assert!(matches!(
            apply_edit(&mut doc, id, "a\rb"),
            Err(Error::CarriageReturnInText)
        ));
    }

    #[test]
    fn revert_restores_initial() {
        let text = "label start:\n    e \"Hi\"\n";
        let mut doc = Document::from_text(text, Mode::Direct, ParseOptions::default());
        let id = doc.items[0].id;
        apply_edit(&mut doc, id, "Changed").unwrap();
        revert_item(&mut doc, id).unwrap();
        assert_eq!(doc.items[0].text, "Hi");
        assert!(!doc.items[0].modified);
        assert!(!doc.modified);
        assert_eq!(doc.lines[1], "    e \"Hi\"");
    }
}
