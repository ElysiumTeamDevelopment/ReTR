//! Детекция режима файла (порт legacy `detect_file_mode`).

use crate::lexer::{RE_SCREEN_START, RE_TRANSLATE_START};
use crate::marker;
use crate::model::Mode;

/// Определяет режим по строкам (без маркеров):
/// screen-определения → Direct; translate-блоки без screen → Translate; иначе Direct.
pub fn detect_mode(lines: &[String]) -> Mode {
    let mut has_translate = false;
    let mut has_screen = false;
    for line in lines {
        if line.trim_start().starts_with('#') {
            continue;
        }
        if RE_TRANSLATE_START.is_match(line) {
            has_translate = true;
        }
        if RE_SCREEN_START.is_match(line) {
            has_screen = true;
        }
    }
    if has_screen {
        Mode::Direct
    } else if has_translate {
        Mode::Translate
    } else {
        Mode::Direct
    }
}

/// Детекция режима по полному тексту файла (сам убирает BOM/EOL/маркеры).
pub fn detect_mode_text(text: &str) -> Mode {
    let mut t = text;
    if let Some(stripped) = t.strip_prefix('\u{feff}') {
        t = stripped;
    }
    let lines: Vec<String> = t
        .split('\n')
        .map(|l| l.strip_suffix('\r').unwrap_or(l).to_string())
        .collect();
    let (clean, _) = marker::strip_markers(&lines);
    detect_mode(&clean)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lines(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn screen_wins_over_translate() {
        let l = lines(&[
            "screen foo():",
            "    textbutton \"x\"",
            "translate ru strings:",
            "    old \"a\"",
            "    new \"b\"",
        ]);
        assert_eq!(detect_mode(&l), Mode::Direct);
    }

    #[test]
    fn translate_without_screen() {
        let l = lines(&["translate ru strings:", "    old \"a\"", "    new \"b\""]);
        assert_eq!(detect_mode(&l), Mode::Translate);
    }

    #[test]
    fn default_direct() {
        let l = lines(&["label start:", "    e \"hi\""]);
        assert_eq!(detect_mode(&l), Mode::Direct);
    }

    #[test]
    fn commented_translate_ignored() {
        let l = lines(&["# translate ru strings:", "label start:"]);
        assert_eq!(detect_mode(&l), Mode::Direct);
    }
}
