//! Очистка ответа модели и проверка `[переменных]` (урок legacy №5: явная
//! очистка вместо мёртвой `startswith('')`; урок №3: одна функция валидации).

use std::sync::OnceLock;

use regex::Regex;

fn vars_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"\[.*?\]").expect("static regex valid"))
}

/// Очистка ответа модели: code-fence ```…```, парные кавычки, пробелы по краям.
pub fn clean_response(raw: &str) -> String {
    let t = raw.trim();
    if let Some(rest) = t.strip_prefix("```") {
        // Первая строка fence может содержать метку языка: ```text\n…
        let body = match rest.split_once('\n') {
            Some((first, tail)) if !first.trim_end().ends_with('`') => tail,
            _ => rest,
        };
        let body = body.trim_end().strip_suffix("```").unwrap_or(body);
        return body.trim().to_string();
    }
    if t.len() >= 2 && t.starts_with('"') && t.ends_with('"') {
        return t[1..t.len() - 1].trim().to_string();
    }
    t.to_string()
}

/// Все вхождения `[...]` по порядку (как legacy `re.findall(r'(\[.*?\])')`).
pub fn extract_vars(text: &str) -> Vec<String> {
    vars_re()
        .find_iter(text)
        .map(|m| m.as_str().to_string())
        .collect()
}

/// Сравнение наборов `[переменных]` (мультимножество, без учёта порядка).
pub fn vars_equal(original: &str, new_text: &str) -> bool {
    let mut a = extract_vars(original);
    let mut b = extract_vars(new_text);
    a.sort();
    b.sort();
    a == b
}

/// Предупреждение об изменении набора `[...]`, если наборы не совпадают.
pub fn validate_vars(original: &str, new_text: &str) -> Option<String> {
    if vars_equal(original, new_text) {
        return None;
    }
    Some(format!(
        "variable set [...] might have changed: original {:?}, new {:?}",
        extract_vars(original),
        extract_vars(new_text)
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_plain_whitespace() {
        assert_eq!(clean_response("  hello  \n"), "hello");
    }

    #[test]
    fn strips_surrounding_double_quotes() {
        assert_eq!(clean_response("\"Привет, мир!\""), "Привет, мир!");
        // кавычка внутри не трогается
        assert_eq!(clean_response("\"a \"b\" c\""), "a \"b\" c");
    }

    #[test]
    fn does_not_strip_single_leading_quote() {
        assert_eq!(clean_response("\"hello"), "\"hello");
    }

    #[test]
    fn strips_code_fence_plain() {
        assert_eq!(clean_response("```\nhello\n```"), "hello");
    }

    #[test]
    fn strips_code_fence_with_language_tag() {
        assert_eq!(clean_response("```text\nhello world\n```"), "hello world");
    }

    #[test]
    fn strips_code_fence_without_closing() {
        assert_eq!(clean_response("```\nhello"), "hello");
    }

    #[test]
    fn keeps_inner_content_verbatim() {
        assert_eq!(clean_response("line one\nline two"), "line one\nline two");
    }

    #[test]
    fn unicode_quotes_safe() {
        assert_eq!(clean_response("«Привет»"), "«Привет»");
    }

    #[test]
    fn extract_vars_finds_all_in_order() {
        assert_eq!(
            extract_vars("Hi [name], you have [count] items [name]"),
            vec!["[name]", "[count]", "[name]"]
        );
        assert!(extract_vars("no vars here").is_empty());
    }

    #[test]
    fn vars_equal_ignores_order_but_not_count() {
        assert!(vars_equal("[a][b]", "[b][a]"));
        assert!(!vars_equal("[a][a]", "[a]"));
        assert!(vars_equal("nothing", "also nothing"));
    }

    #[test]
    fn validate_vars_none_when_same() {
        assert_eq!(validate_vars("Hello [name]", "Привет, [name]"), None);
    }

    #[test]
    fn validate_vars_warns_on_change() {
        let w = validate_vars("Hello [name]", "Привет").unwrap();
        assert!(w.contains("[name]"));
        let w2 = validate_vars("Hi [a]", "Hi [b]").unwrap();
        assert!(w2.contains("[a]") && w2.contains("[b]"));
    }

    #[test]
    fn validate_vars_warns_on_duplicate_count_change() {
        assert!(validate_vars("[x][x]", "[x]").is_some());
    }
}
