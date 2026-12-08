//! Парсер интерполяций `[var]` и text-тегов `{tag}` Ren'Py с учётом экранирования.
//!
//! Учитывает правила Ren'Py:
//! - `[[`, `]]`, `\[`, `\]` — литеральные скобки, не интерполяции;
//! - `{{`, `}}`, `\{`, `\}` — литеральные фигурные скобки, не теги;
//! - `{#...}` — тег-дизамбигуатор перевода (игнорируется при сравнении тегов);
//! - void-теги (`w`, `p`, `nw`, `fast`, `done`, `clear`, `space`, `vspace`, `image`)
//!   не требуют закрывающего тега.

use std::collections::BTreeMap;

/// Void-теги Ren'Py, которые не открывают парный блок.
pub fn is_void_tag(name: &str) -> bool {
    matches!(
        name,
        "w" | "p" | "nw" | "fast" | "done" | "clear" | "space" | "vspace" | "image"
    )
}

/// Результат извлечения интерполяций `[...]`.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct VarScan {
    pub counts: BTreeMap<String, usize>,
    pub unclosed: usize,
}

/// Извлекает интерполяции `[expr]` из текста, пропуская `[[` и `\[`.
pub fn scan_interpolations(text: &str) -> VarScan {
    let mut scan = VarScan::default();
    let chars: Vec<char> = text.chars().collect();
    let mut i = 0;

    while i < chars.len() {
        match chars[i] {
            '\\' => {
                // Экранированный символ (`\[`, `\]`, `\\`, ...).
                i += 2;
            }
            '[' => {
                if chars.get(i + 1) == Some(&'[') {
                    // `[[` — литеральная `[` в Ren'Py.
                    i += 2;
                    continue;
                }
                let start = i;
                let mut depth = 1usize;
                i += 1;
                while i < chars.len() && depth > 0 {
                    match chars[i] {
                        '\\' => i += 2,
                        '[' => {
                            depth += 1;
                            i += 1;
                        }
                        ']' => {
                            depth -= 1;
                            i += 1;
                        }
                        _ => i += 1,
                    }
                }
                if depth == 0 {
                    let token: String = chars[start..i].iter().collect();
                    *scan.counts.entry(token).or_insert(0) += 1;
                } else {
                    scan.unclosed += 1;
                }
            }
            _ => i += 1,
        }
    }

    scan
}

/// Один распознанный тег Ren'Py `{...}`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum TagToken {
    /// Открывающий парный тег (`{i}`, `{color=#fff}`, `{=style}`).
    Open { name: String, raw: String },
    /// Закрывающий тег (`{/i}`, `{/}`).
    Close { name: Option<String>, raw: String },
    /// Самозакрывающийся тег (`{w}`, `{w=0.5}`, `{p}`, `{nw}`, `{fast}`, `{image=x}`).
    Void { name: String, raw: String },
}

/// Результат сканирования тегов `{...}`.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct TagScan {
    pub tokens: Vec<TagToken>,
    /// Незакрытые `{` или лишние неэкранированные `}`.
    pub broken_braces: Vec<String>,
    /// Несовпадающие или лишние закрывающие теги (`{i}x{/b}`, `{/i}`).
    pub mismatched_closes: Vec<String>,
    /// Незакрытые парные теги на конце строки.
    pub unclosed_tags: Vec<String>,
}

fn parse_tag_inner(inner: &str) -> Option<TagToken> {
    if inner.is_empty() {
        return None;
    }
    // `{#disambiguation}` — комментарий для переводчика в Ren'Py, не влияет на рендер.
    if inner.starts_with('#') {
        return None;
    }
    let raw = format!("{{{inner}}}");
    if let Some(rest) = inner.strip_prefix('/') {
        let name = rest.trim();
        let name = if name.is_empty() {
            None
        } else {
            Some(name.to_ascii_lowercase())
        };
        return Some(TagToken::Close { name, raw });
    }
    // Кастомный стиль `{=mystyle}`: имя `=`.
    if inner.starts_with('=') {
        return Some(TagToken::Open {
            name: "=".to_string(),
            raw,
        });
    }
    let name = inner
        .split('=')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    if name.is_empty() {
        return None;
    }
    if is_void_tag(&name) {
        Some(TagToken::Void { name, raw })
    } else {
        Some(TagToken::Open { name, raw })
    }
}

/// Сканирует Ren'Py-теги `{...}`, проверяет баланс скобок и вложенность парных тегов.
pub fn scan_tags(text: &str) -> TagScan {
    let mut scan = TagScan::default();
    let chars: Vec<char> = text.chars().collect();
    let mut i = 0;

    while i < chars.len() {
        match chars[i] {
            '\\' => {
                i += 2;
            }
            '{' => {
                if chars.get(i + 1) == Some(&'{') {
                    // `{{` — литеральная `{` в Ren'Py.
                    i += 2;
                    continue;
                }
                let start = i + 1;
                i += 1;
                let mut closed = false;
                while i < chars.len() {
                    if chars[i] == '\\' {
                        i += 2;
                        continue;
                    }
                    if chars[i] == '{' {
                        // Вложенная `{` внутри тега — сломанный тег.
                        scan.broken_braces
                            .push("вложенная или незакрытая `{` внутри тега".to_string());
                        break;
                    }
                    if chars[i] == '}' {
                        let inner: String = chars[start..i].iter().collect();
                        if let Some(tok) = parse_tag_inner(&inner) {
                            scan.tokens.push(tok);
                        } else if inner.is_empty() {
                            scan.broken_braces.push("пустой тег `{}`".to_string());
                        }
                        i += 1;
                        closed = true;
                        break;
                    }
                    i += 1;
                }
                if !closed && i >= chars.len() {
                    scan.broken_braces.push("незакрытая `{`".to_string());
                }
            }
            '}' => {
                if chars.get(i + 1) == Some(&'}') {
                    i += 2;
                    continue;
                }
                scan.broken_braces
                    .push("лишняя закрывающая `}` без открывающей `{`".to_string());
                i += 1;
            }
            _ => i += 1,
        }
    }

    // Проверка стека парных тегов.
    let mut stack: Vec<String> = Vec::new();
    for tok in &scan.tokens {
        match tok {
            TagToken::Open { name, .. } => stack.push(name.clone()),
            TagToken::Void { .. } => {}
            TagToken::Close { name: None, raw } => {
                if stack.pop().is_none() {
                    scan.mismatched_closes
                        .push(format!("лишний закрывающий тег `{raw}`"));
                }
            }
            TagToken::Close {
                name: Some(close_name),
                raw,
            } => {
                if let Some(top) = stack.last() {
                    if top == close_name {
                        stack.pop();
                    } else if let Some(pos) = stack.iter().rposition(|t| t == close_name) {
                        // Неправильный порядок вложенности (`{i}{b}...{/i}{/b}`).
                        scan.mismatched_closes.push(format!(
                            "нарушен порядок закрытия тегов: `{raw}` при открытом `{{{top}}}`"
                        ));
                        stack.remove(pos);
                    } else {
                        scan.mismatched_closes
                            .push(format!("закрывающий тег `{raw}` без открывающего"));
                    }
                } else {
                    scan.mismatched_closes
                        .push(format!("закрывающий тег `{raw}` без открывающего"));
                }
            }
        }
    }
    scan.unclosed_tags = stack;
    scan
}

/// Удаляет `{tags}` и `[vars]` для оценки видимой длины и детекта непереведённых строк.
pub fn strip_markup(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::with_capacity(text.len());
    let mut i = 0;

    while i < chars.len() {
        match chars[i] {
            '\\' => {
                if let Some(&next) = chars.get(i + 1) {
                    out.push(next);
                    i += 2;
                } else {
                    i += 1;
                }
            }
            '{' => {
                if chars.get(i + 1) == Some(&'{') {
                    out.push('{');
                    i += 2;
                    continue;
                }
                i += 1;
                while i < chars.len() && chars[i] != '}' {
                    i += 1;
                }
                if i < chars.len() {
                    i += 1;
                }
            }
            '}' if chars.get(i + 1) == Some(&'}') => {
                out.push('}');
                i += 2;
            }
            '[' => {
                if chars.get(i + 1) == Some(&'[') {
                    out.push('[');
                    i += 2;
                    continue;
                }
                let mut depth = 1usize;
                i += 1;
                while i < chars.len() && depth > 0 {
                    match chars[i] {
                        '[' => depth += 1,
                        ']' => depth -= 1,
                        _ => {}
                    }
                    i += 1;
                }
            }
            ']' if chars.get(i + 1) == Some(&']') => {
                out.push(']');
                i += 2;
            }
            c => {
                out.push(c);
                i += 1;
            }
        }
    }

    out
}
