//! Roundtrip-инвариант: serialize(parse(file)) == file для всех фикстур.

use rpy_core::{detect_mode_text, Document, ParseOptions};

const FIXTURES: &[&str] = &[
    "dialogue_basic.rpy",
    "narration.rpy",
    "menu.rpy",
    "screens.rpy",
    "translate_strings.rpy",
    "translate_dialogue.rpy",
    "variables.rpy",
    "python_blocks.rpy",
    "escaped.rpy",
    "multiline.rpy",
    "markers.rpy",
    "mixed_crlf.rpy",
];

fn fixture(name: &str) -> String {
    std::fs::read_to_string(format!("tests/fixtures/{name}"))
        .unwrap_or_else(|e| panic!("fixture {name}: {e}"))
}

#[test]
fn roundtrip_all_fixtures_direct() {
    for name in FIXTURES {
        let text = fixture(name);
        let mode = detect_mode_text(&text);
        let doc = Document::from_text(&text, mode, ParseOptions::default());
        assert_eq!(doc.to_text(), text, "roundtrip failed for {name}");
    }
}

#[test]
fn roundtrip_holds_in_both_modes() {
    for name in FIXTURES {
        let text = fixture(name);
        for mode in [rpy_core::Mode::Direct, rpy_core::Mode::Translate] {
            let doc = Document::from_text(&text, mode, ParseOptions::default());
            assert_eq!(
                doc.to_text(),
                text,
                "roundtrip failed for {name} in {mode:?}"
            );
        }
    }
}

#[test]
fn mixed_crlf_bom_detected() {
    let text = fixture("mixed_crlf.rpy");
    let doc = Document::from_text(&text, rpy_core::Mode::Direct, ParseOptions::default());
    assert_eq!(doc.eol, rpy_core::Eol::Crlf);
    assert!(doc.has_bom);
    assert!(doc.trailing_newline);
}

#[test]
fn markers_survive_roundtrip() {
    let text = fixture("markers.rpy");
    let doc = Document::from_text(&text, rpy_core::Mode::Direct, ParseOptions::default());
    assert_eq!(doc.markers.len(), 3);
    assert!(doc.markers.contains(&1));
    assert!(doc.markers.contains(&3));
    assert!(doc.markers.contains(&5));
    for line in &doc.lines {
        assert!(!line.contains("rpyedit-breakpoint"));
    }
}

#[test]
fn edited_file_keeps_other_lines_byte_identical() {
    let text = fixture("dialogue_basic.rpy");
    let mut doc = Document::from_text(&text, rpy_core::Mode::Direct, ParseOptions::default());
    let target = doc
        .items
        .iter()
        .find(|i| i.text == "Welcome to the demo.")
        .expect("item exists");
    let id = target.id;
    let line_idx = target.line_idx;
    rpy_core::apply_edit(&mut doc, id, "Привет.").unwrap();

    let original: Vec<&str> = text.lines().collect();
    let updated_text = doc.to_text();
    let updated: Vec<&str> = updated_text.lines().collect();
    assert_eq!(original.len(), updated.len());
    for (i, (a, b)) in original.iter().zip(&updated).enumerate() {
        if i == line_idx {
            assert_ne!(a, b);
            assert_eq!(b, &"    e \"Привет.\"");
        } else {
            assert_eq!(a, b, "line {} changed unexpectedly", i + 1);
        }
    }
}
