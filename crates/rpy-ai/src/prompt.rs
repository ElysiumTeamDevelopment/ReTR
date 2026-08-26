//! Сборка промптов AI refine (порт legacy `rpyedit_ai.py:refine_text_with_gemini`
//! и контекстов `rpyedit_core.py:get_context_for_*_item`).

use std::sync::OnceLock;

use regex::Regex;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PromptMode {
    Translate,
    Direct,
}

/// Строка контекста ±N вокруг целевой (зеркало legacy-словаря context_info).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct ContextLine {
    pub line_index: usize,
    pub is_target: bool,
    /// Сырое содержимое строки файла.
    pub content: String,
    pub original: Option<String>,
    pub translated: Option<String>,
    pub is_translation_line: bool,
    pub is_original_comment: bool,
    pub is_editable: bool,
    pub current_text: Option<String>,
    pub char_tag: Option<String>,
}

/// Вход для сборки промпта.
#[derive(Debug)]
pub struct RefineInput<'a> {
    pub mode: PromptMode,
    /// Оригинал (translate-режим); в direct legacy передавал current_text.
    pub original_text: Option<&'a str>,
    pub current_text: &'a str,
    pub instruction: &'a str,
    pub source_lang: Option<&'a str>,
    pub target_lang: &'a str,
    pub character_tag: Option<&'a str>,
    pub context: &'a [ContextLine],
}

const RAW_LINE_TRUNCATE: usize = 75;

fn truncate_chars(s: &str, max: usize) -> String {
    if s.chars().count() > max {
        format!("{}...", s.chars().take(max).collect::<String>())
    } else {
        s.to_string()
    }
}

fn dialogue_char_re() -> &'static Regex {
    // legacy RE_DIALOGUE: первое слово перед строковым литералом.
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r#"^\s*([a-zA-Z0-9_]+)(?:\s+[a-zA-Z0-9_]+)*(?:\s+[a-z]+)?\s+"(?:\\.|[^"\\])*""#)
            .expect("static regex valid")
    })
}

/// Character tag сырой строки диалога (legacy: `RE_DIALOGUE.match(...).group(2)`).
pub fn char_tag_of_raw_line(line: &str) -> Option<String> {
    dialogue_char_re().captures(line).map(|c| c[1].to_string())
}

fn render_context(mode: PromptMode, input: &RefineInput<'_>) -> String {
    let mut out = String::from("Context (surrounding lines):\n");
    for info in input.context {
        let marker = if info.is_target { ">> " } else { "   " };
        let line_num = format!("L{}:", info.line_index + 1);
        let tag_prefix = info
            .char_tag
            .as_ref()
            .map(|t| format!("[{t}] "))
            .unwrap_or_default();
        match mode {
            PromptMode::Translate => {
                if info.is_translation_line {
                    let original = info.original.as_deref().unwrap_or_default();
                    let translated = info.translated.as_deref().unwrap_or_default();
                    let source = input.source_lang.unwrap_or_default();
                    out.push_str(&format!(
                        "{marker}{line_num} Original ({source}): {tag_prefix}{original}\n"
                    ));
                    out.push_str(&format!(
                        "{marker}{line_num} Current Translation ({target}): {tag_prefix}{translated}\n\n",
                        target = input.target_lang
                    ));
                } else if info.is_original_comment {
                    let original = info.original.as_deref().unwrap_or_default();
                    let source = input.source_lang.unwrap_or_default();
                    out.push_str(&format!(
                        "{marker}{line_num} Original Line ({source}): {tag_prefix}{original}\n\n"
                    ));
                } else {
                    let display = truncate_chars(&info.content, RAW_LINE_TRUNCATE);
                    out.push_str(&format!(
                        "{marker}{line_num} Raw Line: {tag_prefix}{display}\n\n"
                    ));
                }
            }
            PromptMode::Direct => {
                let editable_text = if info.is_editable {
                    info.current_text.as_deref()
                } else {
                    None
                };
                if let Some(text) = editable_text {
                    out.push_str(&format!(
                        "{marker}{line_num} Editable Text ({target}): {tag_prefix}{text}\n\n",
                        target = input.target_lang
                    ));
                } else {
                    // legacy: в direct сырые строки рендерятся без tag_prefix.
                    let display = truncate_chars(&info.content, RAW_LINE_TRUNCATE);
                    out.push_str(&format!("{marker}{line_num} Raw Line: {display}\n\n"));
                }
            }
        }
    }
    out
}

/// Промпт refine, разнесённый на системное сообщение (роль + правила) и
/// пользовательское (данные: тексты, инструкция, контекст).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RefinePrompt {
    pub system: String,
    pub user: String,
}

pub fn build_refine_prompt(input: &RefineInput<'_>) -> RefinePrompt {
    let character_info = match input.character_tag {
        Some(tag) => format!("The character speaking is '{tag}'."),
        None => "This is narration or menu text.".to_string(),
    };
    let context_prompt = render_context(input.mode, input);
    let output_rule = match input.mode {
        PromptMode::Translate => "Output ONLY the refined translation text",
        PromptMode::Direct => "Output ONLY the refined text",
    };
    let constraints = format!(
        "Constraints:\n\
         - Preserve the original meaning and intent.\n\
         - Maintain the character's voice and tone (if applicable).\n\
         - Ensure grammatical correctness and natural phrasing in the *{target}* language.\n\
         - Keep Ren'Py tags (like {{w}}, {{p}}) and text variables (like [variable_name]) unchanged.\n\
         - {output_rule}: no explanations, no quotation marks, no markdown, no prefixes or labels.\n",
        target = input.target_lang
    );
    match input.mode {
        PromptMode::Translate => {
            let original = input.original_text.unwrap_or(input.current_text);
            let source = input.source_lang.unwrap_or_default();
            let system = format!(
                "You are an expert editor revising translations for a Ren'Py visual novel script.\n\
                 Your task is to refine the 'Current Translation' based on the 'Original Text' and the 'User Instruction', considering the provided 'Context'.\n\
                 {character_info}\n\
                 Source Language: {source}\n\
                 Target Language: {target}\n\n\
                 {constraints}",
                target = input.target_lang,
            );
            let user = format!(
                "Original Text:\n\"\"\"\n{original}\n\"\"\"\n\n\
                 Current Translation:\n\"\"\"\n{current}\n\"\"\"\n\n\
                 User Instruction:\n\"\"\"\n{instruction}\n\"\"\"\n\n\
                 {context_prompt}\
                 Refined Translation ({target}):\n",
                target = input.target_lang,
                current = input.current_text,
                instruction = input.instruction,
            );
            RefinePrompt { system, user }
        }
        PromptMode::Direct => {
            let system = format!(
                "You are an expert editor revising a script for a Ren'Py visual novel.\n\
                 Your task is to refine the 'Current Text' based on the 'User Instruction', considering the provided 'Context'.\n\
                 {character_info}\n\
                 Language: {target}\n\n\
                 {constraints}",
                target = input.target_lang,
            );
            let user = format!(
                "Current Text:\n\"\"\"\n{current}\n\"\"\"\n\n\
                 User Instruction:\n\"\"\"\n{instruction}\n\"\"\"\n\n\
                 {context_prompt}\
                 Refined Text ({target}):\n",
                target = input.target_lang,
                current = input.current_text,
                instruction = input.instruction,
            );
            RefinePrompt { system, user }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ctx(lines: Vec<ContextLine>) -> Vec<ContextLine> {
        lines
    }

    #[test]
    fn translate_prompt_contains_all_sections() {
        let input = RefineInput {
            mode: PromptMode::Translate,
            original_text: Some("Hello there"),
            current_text: "Привет",
            instruction: "make it friendlier",
            source_lang: Some("en"),
            target_lang: "ru",
            character_tag: Some("e"),
            context: &[],
        };
        let p = build_refine_prompt(&input);
        assert!(p.system.contains("expert editor revising translations"));
        assert!(p.system.contains("The character speaking is 'e'."));
        assert!(p.system.contains("Source Language: en"));
        assert!(p.system.contains("Target Language: ru"));
        assert!(p.system.contains("Keep Ren'Py tags (like {w}, {p})"));
        assert!(p.system.contains("[variable_name]"));
        assert!(p
            .system
            .contains("Output ONLY the refined translation text"));
        assert!(!p.system.contains("Original Text:"));
        assert!(p
            .user
            .contains("Original Text:\n\"\"\"\nHello there\n\"\"\""));
        assert!(p
            .user
            .contains("Current Translation:\n\"\"\"\nПривет\n\"\"\""));
        assert!(p
            .user
            .contains("User Instruction:\n\"\"\"\nmake it friendlier\n\"\"\""));
        assert!(p.user.ends_with("Refined Translation (ru):\n"));
    }

    #[test]
    fn direct_prompt_has_no_original_block() {
        let input = RefineInput {
            mode: PromptMode::Direct,
            original_text: None,
            current_text: "Текст",
            instruction: "короче",
            source_lang: None,
            target_lang: "ru",
            character_tag: None,
            context: &[],
        };
        let p = build_refine_prompt(&input);
        assert!(p.system.contains("expert editor revising a script"));
        assert!(p.system.contains("This is narration or menu text."));
        assert!(p.system.contains("Language: ru"));
        assert!(p.system.contains("Output ONLY the refined text"));
        assert!(!p.system.contains("Source Language"));
        assert!(!p.user.contains("Original Text:"));
        assert!(p.user.contains("Current Text:\n\"\"\"\nТекст\n\"\"\""));
        assert!(p.user.ends_with("Refined Text (ru):\n"));
    }

    #[test]
    fn translate_context_renders_pairs_and_markers() {
        let context = ctx(vec![
            ContextLine {
                line_index: 4,
                is_target: false,
                content: "    # comment".into(),
                original: Some("Original line".into()),
                is_original_comment: true,
                char_tag: Some("e".into()),
                ..Default::default()
            },
            ContextLine {
                line_index: 5,
                is_target: true,
                content: "    e \"Привет\"".into(),
                original: Some("Hello".into()),
                translated: Some("Привет".into()),
                is_translation_line: true,
                char_tag: Some("e".into()),
                ..Default::default()
            },
            ContextLine {
                line_index: 6,
                content: "x".repeat(100),
                char_tag: Some("m".into()),
                ..Default::default()
            },
        ]);
        let input = RefineInput {
            mode: PromptMode::Translate,
            original_text: Some("Hello"),
            current_text: "Привет",
            instruction: "",
            source_lang: Some("en"),
            target_lang: "ru",
            character_tag: None,
            context: &context,
        };
        let p = build_refine_prompt(&input);
        assert!(p
            .user
            .contains("   L5: Original Line (en): [e] Original line\n\n"));
        assert!(p.user.contains(">> L6: Original (en): [e] Hello\n"));
        assert!(p
            .user
            .contains(">> L6: Current Translation (ru): [e] Привет\n\n"));
        // сырые строки обрезаются до 75 символов + "..."
        assert!(p
            .user
            .contains(&format!("   L7: Raw Line: [m] {}...", "x".repeat(75))));
    }

    #[test]
    fn direct_context_renders_editable_and_raw() {
        let context = ctx(vec![
            ContextLine {
                line_index: 1,
                is_target: true,
                content: "    e \"Текст\"".into(),
                is_editable: true,
                current_text: Some("Текст".into()),
                char_tag: Some("e".into()),
                ..Default::default()
            },
            ContextLine {
                line_index: 2,
                content: "    jump somewhere".into(),
                char_tag: Some("jump".into()),
                ..Default::default()
            },
        ]);
        let input = RefineInput {
            mode: PromptMode::Direct,
            original_text: None,
            current_text: "Текст",
            instruction: "",
            source_lang: None,
            target_lang: "ru",
            character_tag: None,
            context: &context,
        };
        let p = build_refine_prompt(&input);
        assert!(p.user.contains(">> L2: Editable Text (ru): [e] Текст\n\n"));
        // direct: сырая строка без tag_prefix (паритет с legacy).
        assert!(p.user.contains("   L3: Raw Line:     jump somewhere\n\n"));
    }

    #[test]
    fn char_tag_of_raw_line_matches_legacy_dialogue_regex() {
        assert_eq!(
            char_tag_of_raw_line("    e happy \"Hello\"").as_deref(),
            Some("e")
        );
        assert_eq!(
            char_tag_of_raw_line("    narrator \"Voice\"").as_deref(),
            Some("narrator")
        );
        assert_eq!(char_tag_of_raw_line("    \"Narration\""), None);
        assert_eq!(char_tag_of_raw_line("    jump somewhere"), None);
        assert_eq!(char_tag_of_raw_line("    # comment"), None);
        // первое слово до кавычки — как в legacy, даже если это keyword.
        assert_eq!(
            char_tag_of_raw_line("    play sound \"boom.mp3\"").as_deref(),
            Some("play")
        );
    }
}
