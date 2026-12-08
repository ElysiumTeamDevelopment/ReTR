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

#[test]
fn quoted_speaker_dialogue_direct_and_translate() {
    let direct_src =
        "label start:\n    \"???\" \"\\\"{i}hey{/i}\\\"\"\n    \"Monika\" \"Hello!\"\n";
    let mut doc = Document::from_text(direct_src, Mode::Direct, ParseOptions::default());
    assert_eq!(doc.items.len(), 2);
    assert_eq!(doc.items[0].kind, ItemKind::Dialogue);
    assert_eq!(doc.items[0].char_tag.as_deref(), Some("???"));
    assert_eq!(doc.items[0].text, "\"{i}hey{/i}\"");
    assert_eq!(doc.items[1].kind, ItemKind::Dialogue);
    assert_eq!(doc.items[1].char_tag.as_deref(), Some("Monika"));
    assert_eq!(doc.items[1].text, "Hello!");

    let id = doc.items[1].id;
    apply_edit(&mut doc, id, "Привет!").unwrap();
    assert_eq!(doc.lines[2], "    \"Monika\" \"Привет!\"");

    let tl_src = concat!(
        "translate russian start_001:\n",
        "    # \"Monika\" \"Hello!\"\n",
        "    \"Monika\" \"Привет!\"\n",
    );
    let tl_doc = Document::from_text(tl_src, Mode::Translate, ParseOptions::default());
    assert_eq!(tl_doc.items.len(), 1);
    assert_eq!(tl_doc.items[0].kind, ItemKind::Dialogue);
    assert_eq!(tl_doc.items[0].char_tag.as_deref(), Some("Monika"));
    assert_eq!(tl_doc.items[0].text, "Привет!");
    assert_eq!(
        tl_doc.items[0].original.as_ref().map(|o| o.text.as_str()),
        Some("Hello!")
    );
}

#[test]
fn python_hide_early_and_init_priority_blocks_ignored() {
    let src = concat!(
        "init -1 python:\n",
        "    a \"ignored 1\"\n",
        "python hide:\n",
        "    b \"ignored 2\"\n",
        "python early:\n",
        "    c \"ignored 3\"\n",
        "label start:\n",
        "    e \"Kept\"\n",
    );
    let doc = Document::from_text(src, Mode::Direct, ParseOptions::default());
    let texts: Vec<&str> = doc.items.iter().map(|i| i.text.as_str()).collect();
    assert_eq!(texts, vec!["Kept"]);
}

#[test]
fn named_menu_with_args_and_elif_keyword() {
    let src = concat!(
        "label start:\n",
        "    if x == 1:\n",
        "        e \"One\"\n",
        "    elif \"foo\" in x:\n",
        "        e \"Two\"\n",
        "    menu accept_now(screen=\"choice\", ya=0.5):\n",
        "        \"Accept\":\n",
        "            pass\n",
    );
    let doc = Document::from_text(src, Mode::Direct, ParseOptions::default());
    let kinds_texts: Vec<(ItemKind, &str)> = doc
        .items
        .iter()
        .map(|i| (i.kind, i.text.as_str()))
        .collect();
    assert_eq!(
        kinds_texts,
        vec![
            (ItemKind::Dialogue, "One"),
            (ItemKind::Dialogue, "Two"),
            (ItemKind::Choice, "Accept"),
        ]
    );
}
