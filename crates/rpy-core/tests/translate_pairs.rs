//! Тесты translate-пар: old/new, комментарии-оригиналы, пропуск несовместимых типов.

use rpy_core::{apply_edit, Document, ItemKind, Mode, OriginalVia, ParseOptions};

fn load(name: &str) -> Document {
    let text = std::fs::read_to_string(format!("tests/fixtures/{name}")).unwrap();
    Document::from_text(&text, Mode::Translate, ParseOptions::default())
}

#[test]
fn translate_strings_old_new_pairs() {
    let doc = load("translate_strings.rpy");
    assert_eq!(doc.detected_lang.as_deref(), Some("russian"));
    assert_eq!(doc.items.len(), 3);
    for item in &doc.items {
        assert_eq!(item.kind, ItemKind::TranslateNew);
        let orig = item.original.as_ref().expect("original ref");
        assert_eq!(orig.via, OriginalVia::OldString);
    }
    let texts: Vec<(&str, &str)> = doc
        .items
        .iter()
        .map(|i| (i.original.as_ref().unwrap().text.as_str(), i.text.as_str()))
        .collect();
    assert_eq!(
        texts,
        vec![
            ("Start", "Начать"),
            ("Load", "Загрузить"),
            ("Quit", "Выход"),
        ]
    );
}

#[test]
fn translate_comment_originals() {
    let doc = load("translate_dialogue.rpy");
    assert_eq!(doc.items.len(), 3);

    let first = &doc.items[0];
    assert_eq!(first.kind, ItemKind::Dialogue);
    assert_eq!(first.char_tag.as_deref(), Some("e"));
    let orig = first.original.as_ref().expect("original");
    assert_eq!(orig.via, OriginalVia::Comment);
    assert_eq!(orig.text, "Welcome to the demo.");

    let second = &doc.items[1];
    assert_eq!(second.kind, ItemKind::Narration);
    assert_eq!(
        second.original.as_ref().unwrap().text,
        "The sun was setting."
    );

    let third = &doc.items[2];
    assert_eq!(third.kind, ItemKind::Dialogue);
    assert_eq!(third.text, "Рада, что ты пришёл.");
}

#[test]
fn translate_edit_touches_translation_line_only() {
    let mut doc = load("translate_dialogue.rpy");
    let item = &doc.items[0];
    let id = item.id;
    let line_idx = item.line_idx;
    let orig_line_idx = item.original.as_ref().unwrap().line_idx;
    apply_edit(&mut doc, id, "Новый перевод.").unwrap();
    assert!(doc.lines[line_idx].contains("Новый перевод."));
    assert!(doc.lines[orig_line_idx].contains("Welcome to the demo."));
}

#[test]
fn direct_mode_ignores_translate_blocks() {
    let text = std::fs::read_to_string("tests/fixtures/translate_strings.rpy").unwrap();
    let doc = Document::from_text(&text, Mode::Direct, ParseOptions::default());
    assert!(doc.items.is_empty());
}

#[test]
fn unmatched_new_without_old_is_skipped() {
    let text = "translate ru strings:\n    new \"Orphan\"\n";
    let doc = Document::from_text(text, Mode::Translate, ParseOptions::default());
    assert!(doc.items.is_empty());
}

#[test]
fn mismatched_comment_type_skips_translation() {
    // Комментарий-повествование, но строка перевода — диалог: пара не образуется.
    let text = "translate ru x_1:\n    # \"Just narration\"\n    e \"Но это диалог.\"\n";
    let doc = Document::from_text(text, Mode::Translate, ParseOptions::default());
    assert!(doc.items.is_empty());
}

#[test]
fn unpaired_translate_dialogue_skipped() {
    let text = "translate ru x_2:\n    e \"Без оригинала.\"\n";
    let doc = Document::from_text(text, Mode::Translate, ParseOptions::default());
    assert!(doc.items.is_empty());
}
