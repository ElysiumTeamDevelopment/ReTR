use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use retr_project::{
    BibleWritePolicy, CharacterCard, EntryFilter, GlossaryTermInput, MergeScope, ProjectDb,
    ProjectError, QaAction, QaSuppressionRuleInput, RejectTarget, ReviewStatus, StageEditInput,
};
use retr_qa::QaStatus;

fn temp_dir(name: &str) -> PathBuf {
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let dir =
        std::env::temp_dir().join(format!("retr-proj-test-{name}-{}-{ts}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn setup_sample_project(name: &str) -> (PathBuf, PathBuf, ProjectDb) {
    let dir = temp_dir(name);
    let tl_dir = dir.join("tl/russian");
    std::fs::create_dir_all(&tl_dir).unwrap();
    std::fs::write(
        tl_dir.join("day1.rpy"),
        r#"# day1.rpy:10
translate russian day1_aaaa1111:

    # m "Hello, [player]!"
    m ""

# day1.rpy:14
translate russian day1_bbbb2222:

    # "The rain started pouring."
    ""

translate russian strings:

    # day1.rpy:20
    old "Save"
    new ""
"#,
    )
    .unwrap();

    let mut db = ProjectDb::open_in_memory().unwrap();
    db.import_tl_dir(&tl_dir, None).unwrap();
    (dir, tl_dir, db)
}

#[test]
fn staging_same_run_supersedes_while_different_runs_create_candidates() {
    let (dir, _tl, mut db) = setup_sample_project("candidates");
    let entries = db.query_entries(&EntryFilter::default()).unwrap();
    let e0 = entries[0].id;

    let run1 = db
        .start_agent_run("builtin_api", Some("m1"), Some("run1"))
        .unwrap();
    // Первая попытка run1 с ошибкой (потерян [player])
    let r1 = db
        .stage_edits(
            Some(run1),
            &[StageEditInput {
                entry_id: e0,
                proposed_text: "Привет!".into(),
                expected_rev: Some(1),
                reason: Some("attempt 1".into()),
            }],
        )
        .unwrap();
    assert_eq!(r1.error_count, 1);

    // Вторая попытка в ТОМ ЖЕ run1 заменяет первую (superseded) — остаётся 1 pending!
    let r2 = db
        .stage_edits(
            Some(run1),
            &[StageEditInput {
                entry_id: e0,
                proposed_text: "Привет, [player]!".into(),
                expected_rev: Some(1),
                reason: Some("attempt 2".into()),
            }],
        )
        .unwrap();
    assert_eq!(r2.error_count, 0);
    let after_retry = db.query_entries(&EntryFilter::default()).unwrap();
    assert_eq!(after_retry[0].pending_staged.len(), 1);
    assert_eq!(
        after_retry[0].pending_staged[0].proposed_text,
        "Привет, [player]!"
    );

    // Второй независимый run2 создаёт конкурирующего кандидата (1/2).
    let run2 = db
        .start_agent_run("codex", Some("m2"), Some("run2"))
        .unwrap();
    db.stage_edits(
        Some(run2),
        &[StageEditInput {
            entry_id: e0,
            proposed_text: "Здравствуй, [player]!".into(),
            expected_rev: Some(1),
            reason: Some("alt".into()),
        }],
    )
    .unwrap();
    let with_two = db.query_entries(&EntryFilter::default()).unwrap();
    assert_eq!(with_two[0].pending_staged.len(), 2);

    // Массовый accept_scope пропускает строку с >1 кандидатом (competing).
    let mass = db.accept_scope(&MergeScope::All, true).unwrap();
    assert_eq!(mass.accepted_count, 0);
    assert_eq!(mass.skipped_competing, 1);

    // accept_single выбирает один вариант и переводит остальные в superseded.
    let chosen_id = with_two[0].pending_staged[1].id;
    let single = db.accept_single(chosen_id, None, true).unwrap();
    assert_eq!(single.accepted_count, 1);
    let final_rows = db.query_entries(&EntryFilter::default()).unwrap();
    assert_eq!(final_rows[0].current_text, "Здравствуй, [player]!");
    assert_eq!(final_rows[0].review_status, ReviewStatus::Approved);
    assert!(final_rows[0].pending_staged.is_empty());

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn stale_conflict_blocks_bulk_merge_and_can_be_rejected() {
    let (dir, _tl, mut db) = setup_sample_project("stale");
    let entries = db.query_entries(&EntryFilter::default()).unwrap();
    let e0 = entries[0].id;
    let e1 = entries[1].id;

    // Пользователь вручную правит e0 -> rev становится 2.
    db.update_entry_text(e0, "Ручная правка, [player]!", None)
        .unwrap();

    // Агент присылает staged с base_rev = 1 -> e0 помечается stale, e1 чистая.
    let staged = db
        .stage_edits(
            None,
            &[
                StageEditInput {
                    entry_id: e0,
                    proposed_text: "Устаревшее, [player]!".into(),
                    expected_rev: Some(1),
                    reason: None,
                },
                StageEditInput {
                    entry_id: e1,
                    proposed_text: "Начался ливень.".into(),
                    expected_rev: Some(1),
                    reason: None,
                },
            ],
        )
        .unwrap();
    assert_eq!(staged.stale_count, 1);

    let report = db.accept_scope(&MergeScope::All, true).unwrap();
    assert_eq!(report.accepted_count, 1);
    assert_eq!(report.skipped_conflicts, 1);

    let rejected = db
        .reject_scope(&RejectTarget::Entry { entry_id: e0 })
        .unwrap();
    assert_eq!(rejected, 1);
    let rows = db.query_entries(&EntryFilter::default()).unwrap();
    assert_eq!(rows[0].current_text, "Ручная правка, [player]!");
    assert!(rows[0].pending_staged.is_empty());

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn bible_read_only_policy_blocks_agent_writes_and_allows_human() {
    let (dir, _tl, mut db) = setup_sample_project("bible-ro");
    db.set_bible_write_policy(BibleWritePolicy::ReadOnly)
        .unwrap();

    // Агент не может менять правила, персонажей или глоссарий в режиме ReadOnly.
    assert!(matches!(
        db.update_style_rules("new rules", true, None),
        Err(ProjectError::BibleReadOnly)
    ));
    assert!(matches!(
        db.upsert_character(
            &CharacterCard {
                tag: "m".into(),
                original_name: "Monika".into(),
                translated_name: "Моника".into(),
                gender: Some("f".into()),
                speech_style: None,
                addressing: Default::default(),
                notes: None,
            },
            true,
            None,
        ),
        Err(ProjectError::BibleReadOnly)
    ));
    assert!(matches!(
        db.upsert_glossary_term(
            &GlossaryTermInput {
                source_term: "rain".into(),
                target_term: "дождь".into(),
                case_sensitive: false,
                forbidden: vec![],
                notes: None,
            },
            true,
            None,
        ),
        Err(ProjectError::BibleReadOnly)
    ));

    // Человек (by_agent = false) всё ещё может обновлять и откатывать Библию.
    let cp = db.update_style_rules("Тёплый стиль.", false, None).unwrap();
    assert_eq!(db.get_bible().unwrap().style_rules_md, "Тёплый стиль.");
    db.rollback_checkpoint(cp).unwrap();
    assert_eq!(db.get_bible().unwrap().style_rules_md, "");

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn qa_resolution_guardrail_and_rev_invalidation() {
    let (dir, _tl, mut db) = setup_sample_project("qa-guard");
    let entries = db.query_entries(&EntryFilter::default()).unwrap();
    let e0 = entries[0].id;
    let e2 = entries[2].id;

    // 1. Критическая Error (потерян [player]): агент НЕ может подавить её через Ignore -> переводится в NeedsHumanReview и остаётся Error!
    db.update_entry_text(e0, "Привет без переменной!", None)
        .unwrap();
    let res = db
        .resolve_qa_issue(
            e0,
            "QA_VAR_MISMATCH",
            QaAction::Ignore,
            "пробую скрыть",
            true, // by_agent
            None,
        )
        .unwrap();
    assert_eq!(res.action, QaAction::NeedsHumanReview);
    let row0 = db
        .query_entries(&EntryFilter::default())
        .unwrap()
        .into_iter()
        .find(|e| e.id == e0)
        .unwrap();
    assert_eq!(row0.qa_status, QaStatus::Error);

    // 2. Warning (QA_LENGTH_OVERFLOW на UI-кнопке Save): агент МОЖЕТ проигнорировать,
    // но при изменении текста (rev++) резолв автоматически устаревает!
    db.update_entry_text(e2, "Сохранить текущую игру прямо сейчас", None)
        .unwrap();
    let before = db
        .query_entries(&EntryFilter::default())
        .unwrap()
        .into_iter()
        .find(|e| e.id == e2)
        .unwrap();
    assert_eq!(before.qa_status, QaStatus::Warning);

    db.resolve_qa_issue(
        e2,
        "QA_LENGTH_OVERFLOW",
        QaAction::Ignore,
        "широкая кнопка",
        true,
        None,
    )
    .unwrap();
    let after_ignore = db
        .query_entries(&EntryFilter::default())
        .unwrap()
        .into_iter()
        .find(|e| e.id == e2)
        .unwrap();
    assert_eq!(after_ignore.qa_status, QaStatus::Ok);

    // Редактируем строку -> rev растёт -> QA перепроверяет заново!
    db.update_entry_text(e2, "Сохранить прогресс прямо сейчас немедленно", None)
        .unwrap();
    let after_edit = db
        .query_entries(&EntryFilter::default())
        .unwrap()
        .into_iter()
        .find(|e| e.id == e2)
        .unwrap();
    assert_eq!(after_edit.qa_status, QaStatus::Warning);

    // Проектное правило QA можно добавить и откатить через чекпоинт.
    let (_rule, cp) = db
        .upsert_qa_rule(
            &QaSuppressionRuleInput {
                id: None,
                qa_code: "QA_LENGTH_OVERFLOW".into(),
                scope: "project".into(),
                scope_value: None,
                pattern_type: "length_ratio".into(),
                pattern_value: "15.0".into(),
                reason: "wide buttons".into(),
                enabled: true,
            },
            false,
            None,
        )
        .unwrap();
    assert_eq!(db.list_qa_rules().unwrap().len(), 1);
    db.rollback_checkpoint(cp).unwrap();
    assert!(db.list_qa_rules().unwrap().is_empty());

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn export_matches_by_tl_id_even_when_external_lines_shift() {
    let (dir, tl_dir, mut db) = setup_sample_project("export-shift");
    let entries = db.query_entries(&EntryFilter::default()).unwrap();
    let file_id = entries[0].file_id;
    db.update_entry_text(entries[0].id, "Привет, [player]!", None)
        .unwrap();
    db.update_entry_text(entries[1].id, "Хлынул дождь.", None)
        .unwrap();
    db.update_entry_text(entries[2].id, "Сохранить", None)
        .unwrap();

    // Внешний инструмент вставил новый блок в начало файла (сдвинув order_index всех блоков!).
    let tl_file = tl_dir.join("day1.rpy");
    std::fs::write(
        &tl_file,
        r#"# inserted externally at top
translate russian day1_00000000:

    # m "Brand new intro"
    m ""

# day1.rpy:10
translate russian day1_aaaa1111:

    # m "Hello, [player]!"
    m ""

# day1.rpy:14
translate russian day1_bbbb2222:

    # "The rain started pouring."
    ""

translate russian strings:

    # day1.rpy:20
    old "Save"
    new ""
"#,
    )
    .unwrap();

    // Без force экспорт обязан вернуть ExternalFileModified.
    assert!(matches!(
        db.export_file(&tl_dir, file_id, false),
        Err(ProjectError::ExternalFileModified { .. })
    ));

    // С force экспорт обязан сопоставить переводы по tl_id и original_text (для strings),
    // не тронув вставленный в начало блок day1_00000000!
    let written = db.export_file(&tl_dir, file_id, true).unwrap();
    assert_eq!(written, 3);
    let disk = std::fs::read_to_string(&tl_file).unwrap();
    assert!(disk
        .contains("translate russian day1_00000000:\n\n    # m \"Brand new intro\"\n    m \"\""));
    assert!(disk.contains("translate russian day1_aaaa1111:\n\n    # m \"Hello, [player]!\"\n    m \"Привет, [player]!\""));
    assert!(disk.contains("translate russian day1_bbbb2222:\n\n    # \"The rain started pouring.\"\n    \"Хлынул дождь.\""));
    assert!(disk.contains("old \"Save\"\n    new \"Сохранить\""));

    std::fs::remove_dir_all(&dir).ok();
}
