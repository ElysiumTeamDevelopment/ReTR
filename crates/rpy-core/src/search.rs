//! Поиск и замена только по редактируемому тексту Item.

use regex::Regex;

use crate::error::{Error, Result};
use crate::model::{Document, ItemId};
use crate::reconstruct::apply_edit;

#[derive(Clone, Debug, Default)]
pub struct SearchOptions {
    pub regex: bool,
    pub case_sensitive: bool,
}

fn build_regex(query: &str, opts: &SearchOptions) -> Result<Regex> {
    let pattern = if opts.regex {
        query.to_string()
    } else {
        format!("(?:{})", regex::escape(query))
    };
    let pattern = if opts.case_sensitive {
        pattern
    } else {
        format!("(?i){pattern}")
    };
    Regex::new(&pattern).map_err(|e| Error::InvalidRegex(e.to_string()))
}

/// Циклический поиск следующего Item, содержащего query в `item.text`.
/// `from` — Item, после которого начинается поиск (при None — с начала).
pub fn find_next(
    doc: &Document,
    query: &str,
    opts: &SearchOptions,
    from: Option<ItemId>,
) -> Result<Option<ItemId>> {
    if query.is_empty() || doc.items.is_empty() {
        return Ok(None);
    }
    let re = build_regex(query, opts)?;
    let start = from
        .and_then(|id| doc.item_index(id))
        .map(|i| i + 1)
        .unwrap_or(0);
    let n = doc.items.len();
    for off in 0..n {
        let i = (start + off) % n;
        if re.is_match(&doc.items[i].text) {
            return Ok(Some(doc.items[i].id));
        }
    }
    Ok(None)
}

/// Одна замена в тексте Item (как legacy: count=1). Возвращает число замен (0..=1).
pub fn replace_one(
    doc: &mut Document,
    item_id: ItemId,
    query: &str,
    replacement: &str,
    opts: &SearchOptions,
) -> Result<usize> {
    if query.is_empty() {
        return Ok(0);
    }
    let idx = doc
        .item_index(item_id)
        .ok_or(Error::ItemNotFound(item_id))?;
    let text = doc.items[idx].text.clone();
    let re = build_regex(query, opts)?;
    let (new_text, count) = if opts.regex {
        let replaced = re.replace(&text, replacement);
        let count = if replaced != text { 1 } else { 0 };
        (replaced.into_owned(), count)
    } else {
        let replaced = re.replacen(&text, 1, regex::NoExpand(replacement));
        let count = if replaced != text { 1 } else { 0 };
        (replaced.into_owned(), count)
    };
    if count > 0 {
        apply_edit(doc, item_id, &new_text)?;
    }
    Ok(count)
}

/// Замена всех вхождений во всех Item. Возвращает (всего замен, изменённые ItemId).
pub fn replace_all(
    doc: &mut Document,
    query: &str,
    replacement: &str,
    opts: &SearchOptions,
) -> Result<(usize, Vec<ItemId>)> {
    if query.is_empty() {
        return Ok((0, Vec::new()));
    }
    let re = build_regex(query, opts)?;
    let mut planned: Vec<(ItemId, String, usize)> = Vec::new();
    for item in &doc.items {
        let replaced = if opts.regex {
            re.replace_all(&item.text, replacement)
        } else {
            re.replace_all(&item.text, regex::NoExpand(replacement))
        };
        if replaced != item.text {
            let count = re.find_iter(&item.text).count();
            planned.push((item.id, replaced.into_owned(), count));
        }
    }
    let mut total = 0usize;
    let mut changed = Vec::new();
    for (id, new_text, count) in planned {
        apply_edit(doc, id, &new_text)?;
        total += count;
        changed.push(id);
    }
    Ok((total, changed))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Mode;
    use crate::parser::ParseOptions;

    fn doc() -> Document {
        let text = "label start:\n    e \"Hello world\"\n    \"hello there\"\n    e \"Goodbye\"\n";
        Document::from_text(text, Mode::Direct, ParseOptions::default())
    }

    #[test]
    fn find_next_case_insensitive_by_default() {
        let d = doc();
        let opts = SearchOptions::default();
        let found = find_next(&d, "HELLO", &opts, None).unwrap();
        assert_eq!(found, Some(d.items[0].id));
        let found2 = find_next(&d, "hello", &opts, found).unwrap();
        assert_eq!(found2, Some(d.items[1].id));
    }

    #[test]
    fn find_next_case_sensitive() {
        let d = doc();
        let opts = SearchOptions {
            case_sensitive: true,
            ..Default::default()
        };
        assert_eq!(find_next(&d, "HELLO", &opts, None).unwrap(), None);
        assert_eq!(
            find_next(&d, "Hello", &opts, None).unwrap(),
            Some(d.items[0].id)
        );
    }

    #[test]
    fn find_next_wraps_around() {
        let d = doc();
        let opts = SearchOptions::default();
        let last = d.items[2].id;
        let found = find_next(&d, "hello", &opts, Some(last)).unwrap();
        assert_eq!(found, Some(d.items[0].id));
    }

    #[test]
    fn find_next_regex_mode() {
        let d = doc();
        let opts = SearchOptions {
            regex: true,
            ..Default::default()
        };
        let found = find_next(&d, r"G\w+bye", &opts, None).unwrap();
        assert_eq!(found, Some(d.items[2].id));
        assert!(matches!(
            find_next(&d, r"[unclosed", &opts, None),
            Err(Error::InvalidRegex(_))
        ));
    }

    #[test]
    fn replace_one_replaces_single_occurrence() {
        let mut d = doc();
        let opts = SearchOptions::default();
        let id = d.items[0].id;
        let count = replace_one(&mut d, id, "world", "мир", &opts).unwrap();
        assert_eq!(count, 1);
        assert_eq!(d.items[0].text, "Hello мир");
        assert_eq!(d.lines[1], "    e \"Hello мир\"");
    }

    #[test]
    fn replace_all_counts_and_updates() {
        let mut d = doc();
        let opts = SearchOptions::default();
        let (total, changed) = replace_all(&mut d, "hello", "hi", &opts).unwrap();
        assert_eq!(total, 2);
        assert_eq!(changed.len(), 2);
        assert_eq!(d.items[0].text, "hi world");
        assert_eq!(d.items[1].text, "hi there");
        assert_eq!(d.items[2].text, "Goodbye");
    }

    #[test]
    fn replace_regex_expansion() {
        let mut d = doc();
        let opts = SearchOptions {
            regex: true,
            ..Default::default()
        };
        let id = d.items[0].id;
        let count = replace_one(&mut d, id, r"(\w+) (\w+)", "$2 $1", &opts).unwrap();
        assert_eq!(count, 1);
        assert_eq!(d.items[0].text, "world Hello");
    }

    #[test]
    fn replace_literal_dollar_is_verbatim() {
        let mut d = doc();
        let opts = SearchOptions::default();
        let id = d.items[0].id;
        replace_one(&mut d, id, "world", "$100", &opts).unwrap();
        assert_eq!(d.items[0].text, "Hello $100");
    }
}
