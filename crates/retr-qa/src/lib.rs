//! Детерминированный QA-линтер для Ren'Py-переводов (RETR_ARCH §5).
//!
//! Синхронно проверяет пары `(original_text, translated_text)` за миллисекунды:
//! - `QA_VAR_MISMATCH` (Error): расхождение мультимножества `[var]` / `[var!t]`.
//! - `QA_TAG_MISMATCH` (Error): сломанные или потерянные Ren'Py-теги `{i}`, `{color=...}`, `{w}`, ...
//! - `QA_ESCAPE_BROKEN` (Error): `\r`, незакрытый `\`, лишние кавычки вокруг всей строки.
//! - `QA_EMPTY` (Error): пустой перевод при непустом оригинале.
//! - `QA_LLM_ARTIFACT` (Warning): мета-текст модели (`Перевод:`, `` ``` ``, `Here is the translation`).
//! - `QA_UNTRANSLATED` (Warning): перевод совпадает с оригиналом.
//! - `QA_GLOSSARY_MISS` (Warning): пропущен термин из глоссария или использована запрещённая калька.
//! - `QA_LENGTH_OVERFLOW` (Warning): для `string`-блоков перевод длиннее 2.2x оригинала.

pub mod checks;
pub mod tags;

use serde::{Deserialize, Serialize};

/// Серьёзность находки QA.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum QaSeverity {
    Warning,
    Error,
}

/// Агрегированный технический статус строки (`entries.qa_status` / `staged_edits.qa_status`).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum QaStatus {
    Ok,
    Warning,
    Error,
}

impl QaStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            QaStatus::Ok => "ok",
            QaStatus::Warning => "warning",
            QaStatus::Error => "error",
        }
    }

    pub fn from_issues(issues: &[QaIssue]) -> Self {
        let mut status = QaStatus::Ok;
        for issue in issues {
            match issue.severity {
                QaSeverity::Error => return QaStatus::Error,
                QaSeverity::Warning => status = QaStatus::Warning,
            }
        }
        status
    }
}

/// Тип блока перевода (`entries.block_kind`).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BlockKind {
    Dialogue,
    Narration,
    String,
    Choice,
}

impl BlockKind {
    pub fn as_str(self) -> &'static str {
        match self {
            BlockKind::Dialogue => "dialogue",
            BlockKind::Narration => "narration",
            BlockKind::String => "string",
            BlockKind::Choice => "choice",
        }
    }

    pub fn parse(s: &str) -> Self {
        match s {
            "dialogue" => BlockKind::Dialogue,
            "narration" => BlockKind::Narration,
            "choice" => BlockKind::Choice,
            _ => BlockKind::String,
        }
    }
}

/// Стабильные коды правил QA (RETR_ARCH §5).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum QaCode {
    QaVarMismatch,
    QaTagMismatch,
    QaEscapeBroken,
    QaEmpty,
    QaLlmArtifact,
    QaUntranslated,
    QaGlossaryMiss,
    QaLengthOverflow,
}

/// Отдельная находка QA-линтера.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct QaIssue {
    pub code: QaCode,
    pub severity: QaSeverity,
    pub message: String,
}

/// Термин глоссария для проверки `QA_GLOSSARY_MISS`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct GlossaryTerm {
    pub source_term: String,
    pub target_term: String,
    #[serde(default)]
    pub case_sensitive: bool,
    #[serde(default)]
    pub forbidden: Vec<String>,
}

/// Входные данные для проверки одной строки перевода.
#[derive(Clone, Debug)]
pub struct QaInput<'a> {
    pub original_text: &'a str,
    pub translated_text: &'a str,
    pub block_kind: BlockKind,
    pub glossary: &'a [GlossaryTerm],
    /// Разрешить пустой перевод (например, при первичном импорте ещё не переведённых строк).
    pub allow_empty: bool,
}

/// Результат проверки одной строки.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct QaReport {
    pub status: QaStatus,
    pub issues: Vec<QaIssue>,
}

/// Прогоняет все детерминированные правила RETR_ARCH §5 над одной строкой.
pub fn lint_entry(input: &QaInput<'_>) -> QaReport {
    let mut issues = Vec::new();

    // 1. QA_EMPTY
    if checks::check_empty(
        input.original_text,
        input.translated_text,
        input.allow_empty,
        &mut issues,
    ) {
        // Для пустой строки остальные проверки (var/tag/glossary/untranslated) бессмысленны и шумят.
        return QaReport {
            status: QaStatus::from_issues(&issues),
            issues,
        };
    }

    // 2. QA_ESCAPE_BROKEN
    checks::check_escapes(input.original_text, input.translated_text, &mut issues);

    // 3. QA_VAR_MISMATCH
    checks::check_vars(input.original_text, input.translated_text, &mut issues);

    // 4. QA_TAG_MISMATCH
    checks::check_tags(input.original_text, input.translated_text, &mut issues);

    // 5. QA_LLM_ARTIFACT
    checks::check_llm_artifacts(input.original_text, input.translated_text, &mut issues);

    // 6. QA_UNTRANSLATED
    checks::check_untranslated(
        input.original_text,
        input.translated_text,
        input.glossary,
        &mut issues,
    );

    // 7. QA_GLOSSARY_MISS
    checks::check_glossary(
        input.original_text,
        input.translated_text,
        input.glossary,
        &mut issues,
    );

    // 8. QA_LENGTH_OVERFLOW
    checks::check_length_overflow(
        input.original_text,
        input.translated_text,
        input.block_kind,
        &mut issues,
    );

    QaReport {
        status: QaStatus::from_issues(&issues),
        issues,
    }
}
