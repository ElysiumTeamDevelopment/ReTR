//! Тесты на каждый ItemKind: извлечение текста, span, реконструкция правки.

use rpy_core::{apply_edit, Document, ItemKind, Mode, ParseOptions, VarKeyword};

fn load(name: &str, mode: Mode) -> Document {
    let text = std::fs::read_to_string(format!("tests/fixtures/{name}")).unwrap();
    Document::from_text(&text, mode, ParseOptions::default())
}

#[test]
fn dialogue_kind() {
    let mut doc = load("dialogue_basic.rpy", Mode::Direct);
    let item = doc
        .items
        .iter()
        .find(|i| i.kind == ItemKind::Dialogue && i.char_tag.as_deref() == Some("m"))
        .expect("m dialogue");
    assert_eq!(item.text, "Thanks!");
    assert!(item.original.is_none());
    assert_eq!(item.context.label.as_deref(), Some("start"));

    let with_attrs = doc
        .items
        .iter()
        .find(|i| i.text == "Glad you made it.")
        .expect("attrs dialogue");
    assert_eq!(with_attrs.char_tag.as_deref(), Some("e"));

    let id = item.id;
    let line_idx = item.line_idx;
    apply_edit(&mut doc, id, "Спасибо!").unwrap();
    assert_eq!(doc.lines[line_idx], "    m \"Спасибо!\"");
}

#[test]
fn dialogue_escaped_quotes() {
    let mut doc = load("dialogue_basic.rpy", Mode::Direct);
    let item = doc
        .items
        .iter()
        .find(|i| i.text == "Say \"hello\" back.")
        .expect("escaped dialogue");
    assert_eq!(item.text, "Say \"hello\" back.");
    let id = item.id;
    let line_idx = item.line_idx;
    apply_edit(&mut doc, id, "Крикни \"привет\".").unwrap();
    assert_eq!(doc.lines[line_idx], "    e \"Крикни \\\"привет\\\".\"");
}

#[test]
fn narration_kind_including_empty_string() {
    let doc = load("narration.rpy", Mode::Direct);
    let texts: Vec<&str> = doc
        .items
        .iter()
        .filter(|i| i.kind == ItemKind::Narration)
        .map(|i| i.text.as_str())
        .collect();
    assert!(texts.contains(&"The sun was setting."));
    assert!(texts.contains(&""), "empty string editable by default");
    assert!(texts.contains(&"It was quiet."));
}

#[test]
fn empty_strings_disabled_excludes_empty() {
    let text = std::fs::read_to_string("tests/fixtures/narration.rpy").unwrap();
    let doc = Document::from_text(
        &text,
        Mode::Direct,
        ParseOptions {
            allow_empty_strings: false,
        },
    );
    assert!(doc.items.iter().all(|i| !i.text.trim().is_empty()));
}

#[test]
fn choice_kind() {
    let mut doc = load("menu.rpy", Mode::Direct);
    let choices: Vec<&str> = doc
        .items
        .iter()
        .filter(|i| i.kind == ItemKind::Choice)
        .map(|i| i.text.as_str())
        .collect();
    assert_eq!(choices, vec!["Go left", "Go right", "Stay here"]);

    let item = doc
        .items
        .iter()
        .find(|i| i.text == "Go left")
        .expect("choice");
    let id = item.id;
    let line_idx = item.line_idx;
    apply_edit(&mut doc, id, "Налево").unwrap();
    assert_eq!(doc.lines[line_idx], "        \"Налево\":");
}

#[test]
fn screen_kinds() {
    let doc = load("screens.rpy", Mode::Direct);
    let by_kind = |k: ItemKind| -> Vec<String> {
        doc.items
            .iter()
            .filter(|i| i.kind == k)
            .map(|i| i.text.clone())
            .collect()
    };
    assert_eq!(
        by_kind(ItemKind::ScreenButton),
        vec!["Start", "Load", "Quit"]
    );
    assert_eq!(by_kind(ItemKind::ScreenLabel), vec!["Character Name"]);
    assert!(by_kind(ItemKind::ScreenTextProperty).contains(&"Some static text".to_string()));
    assert!(by_kind(ItemKind::ScreenTextProperty).contains(&"Hover help".to_string()));
    assert!(by_kind(ItemKind::ScreenTextProperty).contains(&"Accessible label".to_string()));
    assert!(by_kind(ItemKind::ScreenTextProperty).contains(&"Window Title".to_string()));
    assert!(by_kind(ItemKind::ScreenTextProperty).contains(&"Type here".to_string()));

    let start = doc
        .items
        .iter()
        .find(|i| i.kind == ItemKind::ScreenButton && i.text == "Start")
        .expect("start button");
    assert!(!start.span.quoted, "_() form");
    assert_eq!(start.context.screen.as_deref(), Some("main_menu"));
}

#[test]
fn screen_underscore_edit_keeps_paren() {
    let mut doc = load("screens.rpy", Mode::Direct);
    let item = doc
        .items
        .iter()
        .find(|i| i.text == "Start")
        .expect("start button");
    let id = item.id;
    let line_idx = item.line_idx;
    apply_edit(&mut doc, id, "Начать").unwrap();
    assert_eq!(
        doc.lines[line_idx],
        "        textbutton _(\"Начать\") action Start()"
    );
}

#[test]
fn variable_kind_all_keywords() {
    let mut doc = load("variables.rpy", Mode::Direct);
    let vars: Vec<(&str, VarKeyword)> = doc
        .items
        .iter()
        .filter(|i| i.kind == ItemKind::Variable)
        .map(|i| {
            (
                i.variable_name.as_deref().unwrap_or("?"),
                i.var_keyword.unwrap(),
            )
        })
        .collect();
    assert_eq!(
        vars,
        vec![
            ("player_name", VarKeyword::Define),
            ("story_mode", VarKeyword::Default),
            ("greeting", VarKeyword::Dollar),
            ("farewell", VarKeyword::Dollar),
        ]
    );

    let item = doc
        .items
        .iter()
        .find(|i| i.variable_name.as_deref() == Some("player_name"))
        .expect("define var");
    let id = item.id;
    let line_idx = item.line_idx;
    apply_edit(&mut doc, id, "Незнакомец").unwrap();
    assert_eq!(doc.lines[line_idx], "define player_name = \"Незнакомец\"");
}

#[test]
fn python_block_content_ignored() {
    let doc = load("python_blocks.rpy", Mode::Direct);
    let texts: Vec<&str> = doc.items.iter().map(|i| i.text.as_str()).collect();
    assert_eq!(texts, vec!["After python."]);
}

#[test]
fn escaped_fixture_texts() {
    let doc = load("escaped.rpy", Mode::Direct);
    let texts: Vec<&str> = doc.items.iter().map(|i| i.text.as_str()).collect();
    assert!(texts.contains(&"She said \"hi\" loudly."));
    assert!(texts.contains(&"Path: C:\\games\\demo"));
    assert!(texts.contains(&"Wait [player_name]!{w} Next line.{p} Done."));
    assert!(texts.contains(&"Line with \n newline escape."));
}

#[test]
fn multiline_triple_quotes_uneditable_but_preserved() {
    let doc = load("multiline.rpy", Mode::Direct);
    let texts: Vec<&str> = doc.items.iter().map(|i| i.text.as_str()).collect();
    assert_eq!(texts, vec!["Before triple.", "After triple."]);
}
