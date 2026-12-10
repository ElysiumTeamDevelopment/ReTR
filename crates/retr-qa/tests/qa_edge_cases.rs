use retr_qa::{
    apply_rules_and_resolutions, lint_entry, BlockKind, GlossaryTerm, QaCode, QaInput,
    QaRuleContext, QaSeverity, QaStatus, QaSuppressionRule,
};

fn base_input<'a>(orig: &'a str, trans: &'a str) -> QaInput<'a> {
    QaInput {
        original_text: orig,
        translated_text: trans,
        block_kind: BlockKind::Dialogue,
        glossary: &[],
        allow_empty: false,
    }
}

#[test]
fn var_mismatch_checks_multiset_counts_and_flags() {
    // Повторяющаяся переменная должна встречаться столько же раз.
    let rep = lint_entry(&base_input("[a] meets [a]", "[a] встречает кого-то"));
    assert_eq!(rep.status, QaStatus::Error);
    assert!(rep.issues.iter().any(|i| i.code == QaCode::QaVarMismatch));

    // Перестановка порядка допустима при совпадении мультимножества.
    let ok = lint_entry(&base_input("[a] and [b!t]", "[b!t] и [a]"));
    assert_eq!(ok.status, QaStatus::Ok);
}

#[test]
fn tag_mismatch_catches_unclosed_and_mismatched_tags() {
    let unclosed = lint_entry(&base_input("{i}Hello{/i}", "{i}Привет"));
    assert_eq!(unclosed.status, QaStatus::Error);
    assert!(unclosed
        .issues
        .iter()
        .any(|i| i.code == QaCode::QaTagMismatch));

    let wrong_close = lint_entry(&base_input("{i}Hello{/i}", "{i}Привет{/b}"));
    assert_eq!(wrong_close.status, QaStatus::Error);
    assert!(wrong_close
        .issues
        .iter()
        .any(|i| i.code == QaCode::QaTagMismatch));
}

#[test]
fn llm_artifact_detects_prefixes_and_code_fences() {
    let fenced = lint_entry(&base_input("Hello", "```\nПривет\n```"));
    assert!(fenced
        .issues
        .iter()
        .any(|i| i.code == QaCode::QaLlmArtifact));

    let prefix = lint_entry(&base_input("Hello", "Перевод: Привет"));
    assert!(prefix
        .issues
        .iter()
        .any(|i| i.code == QaCode::QaLlmArtifact));
}

#[test]
fn glossary_checks_forbidden_and_case_sensitivity() {
    let glossary = vec![GlossaryTerm {
        source_term: "Club".into(),
        target_term: "клуб".into(),
        case_sensitive: true,
        forbidden: vec!["кружок".into()],
    }];
    // Регистр не совпал -> правило не срабатывает на "club"
    let no_hit = lint_entry(&QaInput {
        original_text: "in the club",
        translated_text: "в кружке",
        block_kind: BlockKind::Dialogue,
        glossary: &glossary,
        allow_empty: false,
    });
    assert!(!no_hit
        .issues
        .iter()
        .any(|i| i.code == QaCode::QaGlossaryMiss));

    // Регистр совпал + запрещённая калька -> QA_GLOSSARY_MISS
    let forbidden = lint_entry(&QaInput {
        original_text: "Join the Club",
        translated_text: "Вступай в кружок",
        block_kind: BlockKind::Dialogue,
        glossary: &glossary,
        allow_empty: false,
    });
    assert!(forbidden
        .issues
        .iter()
        .any(|i| i.code == QaCode::QaGlossaryMiss));
}

#[test]
fn length_overflow_only_applies_to_ui_strings() {
    let ui_btn = lint_entry(&QaInput {
        original_text: "Load",
        translated_text: "Загрузить сохранённую игру",
        block_kind: BlockKind::String,
        glossary: &[],
        allow_empty: false,
    });
    assert!(ui_btn
        .issues
        .iter()
        .any(|i| i.code == QaCode::QaLengthOverflow));

    let dialogue = lint_entry(&QaInput {
        original_text: "Load",
        translated_text: "Загрузить сохранённую игру",
        block_kind: BlockKind::Dialogue,
        glossary: &[],
        allow_empty: false,
    });
    assert!(!dialogue
        .issues
        .iter()
        .any(|i| i.code == QaCode::QaLengthOverflow));
}

#[test]
fn suppression_rules_never_silence_error_severity() {
    let raw = lint_entry(&base_input("Hi [player]!", "Привет!"));
    assert_eq!(raw.status, QaStatus::Error);
    assert_eq!(raw.issues[0].severity, QaSeverity::Error);

    // Даже wildcard-правило на весь проект не может подавить Error.
    let rule = QaSuppressionRule {
        qa_code: "*".into(),
        scope: "project".into(),
        scope_value: None,
        pattern_type: "always".into(),
        pattern_value: String::new(),
        enabled: true,
    };
    let filtered = apply_rules_and_resolutions(
        raw.clone(),
        "Hi [player]!",
        "Привет!",
        &QaRuleContext::default(),
        &[rule],
        &[("QA_VAR_MISMATCH".into(), "needs_human_review".into())],
    );
    assert_eq!(filtered.status, QaStatus::Error);
    assert_eq!(filtered.issues.len(), 1);

    // Явное человеческое `ignore` снимает находку.
    let ignored = apply_rules_and_resolutions(
        raw,
        "Hi [player]!",
        "Привет!",
        &QaRuleContext::default(),
        &[],
        &[("QA_VAR_MISMATCH".into(), "ignore".into())],
    );
    assert_eq!(ignored.status, QaStatus::Ok);
    assert!(ignored.issues.is_empty());
}
