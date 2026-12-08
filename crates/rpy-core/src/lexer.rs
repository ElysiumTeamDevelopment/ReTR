//! Сканирование строк: отступы, первое слово, строковые литералы с escapes,
//! triple-quoted multiline-блоки, позиция комментария.

use std::collections::HashSet;
use std::sync::LazyLock;

use regex::Regex;

pub static RE_SCREEN_START: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^\s*screen\s+(\w+)\s*(\(.*\))?\s*:").expect("static regex"));
pub static RE_LABEL_START: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^\s*label\s+(\w+)\s*:").expect("static regex"));
pub static RE_PYTHON_START: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)^\s*(?:init(?:\s+[+-]?\d+)?\s+)?python(?:\s+(?:early|hide|in\s+\w+))*\s*:")
        .expect("static regex")
});
pub static RE_TRANSLATE_START: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^\s*translate\s+(\w+)\s+(\w+)\s*:").expect("static regex"));
pub static RE_MENU_START: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)^\s*menu(?:\s+\w+)?(?:\s*\([^)]*\))?\s*:").expect("static regex")
});
pub static RE_IMAGE_START: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?i)^\s*image\s+([\w."'=+\-*/\s]+)\s*:"#).expect("static regex")
});
pub static RE_TRANSFORM_START: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)^\s*transform\s+([\w.]+)\s*(\(.*\))?\s*:").expect("static regex")
});
pub static RE_STYLE_START: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)^\s*style\s+(\w+)\s*(?:is\s+(\w+))?\s*:").expect("static regex")
});
pub static RE_DEFINE_START: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)^\s*(define|default)\s+([a-zA-Z_]\w*)\s*=.*").expect("static regex")
});

pub static RE_VAR_ASSIGN_DOLLAR: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"^(\s*)\$\s+([a-zA-Z_]\w*)\s*=\s*"((?:\\.|[^"\\])*)"(.*)$"#).expect("static regex")
});
pub static RE_VAR_ASSIGN_PYTHON: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"^(\s*)([a-zA-Z_]\w*)\s*=\s*"((?:\\.|[^"\\])*)"(.*)$"#).expect("static regex")
});
pub static RE_DEFINE_ASSIGN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?i)^\s*(define|default)\s+([a-zA-Z_]\w*)\s*=\s*"((?:\\.|[^"\\])*)"(.*)$"#)
        .expect("static regex")
});

pub static RE_DIALOGUE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r#"^(\s*)([a-zA-Z0-9_]+)((?:\s+(?:@|-?[a-zA-Z0-9_]+))*)?(?:\s+([a-z]+))?\s+"((?:\\.|[^"\\])*)"(.*)$"#,
    )
    .expect("static regex")
});
pub static RE_DIALOGUE_COMMENT_CONTENT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r#"^([a-zA-Z0-9_]+)((?:\s+(?:@|-?[a-zA-Z0-9_]+))*)?(?:\s+([a-z]+))?\s+"((?:\\.|[^"\\])*)"(.*)$"#,
    )
    .expect("static regex")
});
pub static RE_QUOTED_DIALOGUE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"^(\s*)"((?:\\.|[^"\\])*)"\s+"((?:\\.|[^"\\])*)"(.*)$"#).expect("static regex")
});
pub static RE_QUOTED_DIALOGUE_COMMENT_CONTENT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"^"((?:\\.|[^"\\])*)"\s+"((?:\\.|[^"\\])*)"(.*)$"#).expect("static regex")
});
pub static RE_NARRATION: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"^(\s*)"((?:\\.|[^"\\])*)"(.*)$"#).expect("static regex"));
pub static RE_NARRATION_COMMENT_CONTENT: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"^"((?:\\.|[^"\\])*)"(.*)$"#).expect("static regex"));
pub static RE_MENU_CHOICE: LazyLock<Regex> = LazyLock::new(|| {
    // Суффикс `:` может быть пустым после двоеточия (исправление legacy-пропуска `"text":`).
    Regex::new(r#"^(\s*)"((?:\\.|[^"\\])*)"(\s*:.*)$"#).expect("static regex")
});

const TEXT_PATTERN: &str = r#"(?:_\(\s*"((?:\\.|[^"\\])*)"\s*\)|"((?:\\.|[^"\\])*)")"#;

pub static RE_SCREEN_TEXT_STMT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(r"(?i)^(\s*)(text)\s+{TEXT_PATTERN}(.*)$")).expect("static regex")
});
pub static RE_SCREEN_BUTTON: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(
        r"(?i)^(\s*)(button|textbutton)\s+{TEXT_PATTERN}(.*)$"
    ))
    .expect("static regex")
});
pub static RE_SCREEN_LABEL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(r"(?i)^(\s*)(label)\s+{TEXT_PATTERN}(.*)$")).expect("static regex")
});
pub static RE_SCREEN_PROP: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(
        r"(?i)^(\s*)(\w+\s*.*?)??\s*(text|tooltip|title|alt|placeholder)\s+{TEXT_PATTERN}(.*)$"
    ))
    .expect("static regex")
});

pub static RE_TRANSLATE_OLD: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"^(\s*)old\s+"((?:\\.|[^"\\])*)"(.*)$"#).expect("static regex"));
pub static RE_TRANSLATE_NEW: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"^(\s*)new\s+"((?:\\.|[^"\\])*)"(.*)$"#).expect("static regex"));
pub static RE_TRANSLATE_COMMENT: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^(\s*)#\s?(.*)").expect("static regex"));
pub static RE_PAREN_BLOCK: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"^"((?:\\.|[^"\\])*)"\s*,.*"#).expect("static regex"));
pub static RE_INTERPOLATION: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\[.*?\]").expect("static regex"));

/// Ключевые слова и свойства Ren'Py: первый слово строки из этого набора
/// не считается диалогом/повествованием (порт legacy-множества).
pub static RENPY_KEYWORDS: LazyLock<HashSet<&'static str>> = LazyLock::new(|| {
    HashSet::from([
        "play",
        "queue",
        "stop",
        "show",
        "scene",
        "hide",
        "with",
        "window",
        "image",
        "movie",
        "voice",
        "sound",
        "music",
        "style",
        "transform",
        "animation",
        "call",
        "jump",
        "return",
        "$",
        "init",
        "python",
        "label",
        "screen",
        "menu",
        "if",
        "elif",
        "else",
        "while",
        "for",
        "pass",
        "use",
        "tag",
        "layer",
        "zorder",
        "at",
        "as",
        "behind",
        "onlayer",
        "predict",
        "define",
        "default",
        "fixed",
        "has",
        "hbox",
        "vbox",
        "grid",
        "vpgrid",
        "side",
        "key",
        "timer",
        "on",
        "action",
        "sensitiveif",
        "imagemap",
        "hotspot",
        "hotbar",
        "drag",
        "draggroup",
        "bar",
        "vbar",
        "slider",
        "vslider",
        "scrollbar",
        "vscrollbar",
        "viewport",
        "input",
        "textbutton",
        "button",
        "imagebutton",
        "frame",
        "null",
        "add",
        "transclude",
        "font",
        "background",
        "thumb",
        "selected_idle_background",
        "selected_hover_background",
        "idle_background",
        "hover_background",
        "insensitive_background",
        "ground",
        "xpos",
        "ypos",
        "xanchor",
        "yanchor",
        "xalign",
        "yalign",
        "id",
        "style_prefix",
        "tooltip",
        "alt",
        "title",
        "text",
        "value",
        "hovered",
        "unhovered",
        "hover_sound",
        "activate_sound",
        "selected_activate_sound",
        "selected_hover_sound",
        "unscrollable",
        "scrollbars",
        "modal",
        "cols",
        "rows",
        "spacing",
        "padding",
        "margin",
        "xoffset",
        "yoffset",
        "xsize",
        "ysize",
        "xmaximum",
        "ymaximum",
        "xminimum",
        "yminimum",
        "size",
        "color",
        "hover_color",
        "idle_color",
        "selected_color",
        "selected_hover_color",
        "insensitive_color",
        "outlines",
        "hover_outlines",
        "selected_outlines",
        "insensitive_outlines",
        "properties",
        "layout",
        "text_align",
        "size_group",
        "base_bar",
        "top_bar",
        "bottom_bar",
        "caret",
        "left_bar",
        "right_bar",
        "left_gutter",
        "right_gutter",
        "top_gutter",
        "bottom_gutter",
        "mipmap",
        "subpixel",
        "alpha",
        "rotate",
        "zoom",
        "xzoom",
        "yzoom",
        "matrixcolor",
    ])
});

/// Отступ — только пробелы (как legacy `get_indentation`).
pub fn indent_len(line: &str) -> usize {
    line.len() - line.trim_start_matches(' ').len()
}

pub fn first_word(line: &str) -> &str {
    line.split_whitespace().next().unwrap_or("")
}

pub fn is_comment_line(lstripped: &str) -> bool {
    lstripped.starts_with('#')
}

/// Помечает строки, входящие в triple-quoted (`"""`/`'''`) литералы,
/// включая строки открытия и закрытия (урок legacy №15).
pub fn find_multiline_blocks(lines: &[String]) -> Vec<bool> {
    let mut flags = vec![false; lines.len()];
    let mut in_triple: Option<u8> = None;

    for (idx, line) in lines.iter().enumerate() {
        let b = line.as_bytes();
        let mut i = 0usize;
        if in_triple.is_some() {
            flags[idx] = true;
        }
        while i < b.len() {
            match in_triple {
                Some(q) => {
                    if b[i] == b'\\' {
                        i += 2;
                        continue;
                    }
                    if i + 2 < b.len() && b[i] == q && b[i + 1] == q && b[i + 2] == q {
                        in_triple = None;
                        i += 3;
                    } else {
                        i += 1;
                    }
                }
                None => {
                    let c = b[i];
                    if c == b'#' {
                        break;
                    }
                    if c == b'"' || c == b'\'' {
                        if i + 2 < b.len() && b[i + 1] == c && b[i + 2] == c {
                            flags[idx] = true;
                            in_triple = Some(c);
                            i += 3;
                        } else {
                            let q = c;
                            i += 1;
                            while i < b.len() {
                                if b[i] == b'\\' {
                                    i += 2;
                                    continue;
                                }
                                if b[i] == q {
                                    i += 1;
                                    break;
                                }
                                i += 1;
                            }
                        }
                    } else {
                        i += 1;
                    }
                }
            }
        }
    }
    flags
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn indent_counts_spaces_only() {
        assert_eq!(indent_len("    hello"), 4);
        assert_eq!(indent_len("hello"), 0);
        assert_eq!(indent_len("  \thello"), 2);
    }

    #[test]
    fn first_word_of_line() {
        assert_eq!(first_word("e happy \"hi\""), "e");
        assert_eq!(first_word(""), "");
        assert_eq!(first_word("  jump away"), "jump");
    }

    #[test]
    fn multiline_triple_quote_detection() {
        let lines: Vec<String> = [
            "init python:",
            "    x = \"normal\"",
            "    doc = \"\"\"",
            "    inside \"quotes\" here",
            "    \"\"\"",
            "    y = \"after\"",
        ]
        .iter()
        .map(|s| s.to_string())
        .collect();
        let flags = find_multiline_blocks(&lines);
        assert_eq!(flags, vec![false, false, true, true, true, false]);
    }

    #[test]
    fn multiline_single_line_triple_quote() {
        let lines: Vec<String> = ["$ d = \"\"\"a\"\"\" + b", "e \"next\""]
            .iter()
            .map(|s| s.to_string())
            .collect();
        let flags = find_multiline_blocks(&lines);
        assert_eq!(flags, vec![true, false]);
    }

    #[test]
    fn hash_inside_string_is_not_comment() {
        let lines: Vec<String> = ["e \"a # not comment\" # real comment"]
            .iter()
            .map(|s| s.to_string())
            .collect();
        let flags = find_multiline_blocks(&lines);
        assert_eq!(flags, vec![false]);
    }
}
