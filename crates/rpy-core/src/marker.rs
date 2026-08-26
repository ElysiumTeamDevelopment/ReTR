//! Маркеры `# rpyedit-breakpoint`: совместимость 1:1 с legacy.

use std::collections::BTreeSet;
use std::sync::LazyLock;

use regex::Regex;

pub const MARKER: &str = "# rpyedit-breakpoint";

static RE_MARKER_STRIP: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\s+# rpyedit-breakpoint\s*$").expect("static regex"));

/// Убирает маркер из одной строки (если есть).
pub fn strip_line(line: &str) -> String {
    match RE_MARKER_STRIP.find(line) {
        Some(m) => line[..m.start()].to_string(),
        None => line.to_string(),
    }
}

/// Возвращает строки без маркеров и множество индексов строк, где маркер был.
pub fn strip_markers(lines: &[String]) -> (Vec<String>, BTreeSet<usize>) {
    let mut clean = Vec::with_capacity(lines.len());
    let mut markers = BTreeSet::new();
    for (i, line) in lines.iter().enumerate() {
        match RE_MARKER_STRIP.find(line) {
            Some(m) => {
                clean.push(line[..m.start()].to_string());
                markers.insert(i);
            }
            None => clean.push(line.clone()),
        }
    }
    (clean, markers)
}

/// Инжектирует маркеры при сериализации. Строки без маркеров не изменяются
/// (lossless, в отличие от legacy, которая rstrip'ила всё).
pub fn inject_markers(lines: &[String], markers: &BTreeSet<usize>) -> Vec<String> {
    lines
        .iter()
        .enumerate()
        .map(|(i, line)| {
            if markers.contains(&i) {
                format!("{} {MARKER}", strip_line(line).trim_end())
            } else {
                line.clone()
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strip_and_inject_roundtrip() {
        let lines: Vec<String> = [
            "    e \"Hello\" # rpyedit-breakpoint",
            "    e \"World\"",
            "    \"narr\"   # rpyedit-breakpoint   ",
        ]
        .iter()
        .map(|s| s.to_string())
        .collect();
        let (clean, markers) = strip_markers(&lines);
        assert_eq!(clean[0], "    e \"Hello\"");
        assert_eq!(clean[1], "    e \"World\"");
        assert_eq!(clean[2], "    \"narr\"");
        assert_eq!(markers, BTreeSet::from([0, 2]));

        let back = inject_markers(&clean, &markers);
        assert_eq!(back[0], "    e \"Hello\" # rpyedit-breakpoint");
        assert_eq!(back[1], "    e \"World\"");
        assert_eq!(back[2], "    \"narr\" # rpyedit-breakpoint");
    }

    #[test]
    fn marker_only_line_is_a_comment_not_marker() {
        let lines = vec!["# rpyedit-breakpoint".to_string()];
        let (clean, markers) = strip_markers(&lines);
        assert_eq!(clean[0], "# rpyedit-breakpoint");
        assert!(markers.is_empty());
    }

    #[test]
    fn unmarked_lines_keep_trailing_whitespace() {
        let lines = vec!["    e \"Hi\"   ".to_string()];
        let (clean, markers) = strip_markers(&lines);
        let back = inject_markers(&clean, &markers);
        assert_eq!(back[0], "    e \"Hi\"   ");
    }
}
