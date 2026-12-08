//! Интеграционные тесты команд через mock-рантайм Tauri (ARCH §8.2).

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use retr_app_lib::commands;
use retr_app_lib::AppState;
use serde::de::DeserializeOwned;
use serde_json::{json, Value};
use tauri::ipc::{CallbackFn, InvokeBody};
use tauri::test::{
    get_ipc_response, mock_builder, mock_context, noop_assets, MockRuntime, INVOKE_KEY,
};
use tauri::webview::InvokeRequest;
use tauri::Manager;

type MockApp = tauri::App<MockRuntime>;
type MockWebview = tauri::WebviewWindow<MockRuntime>;

/// Локальный протокол IPC-запросов: на Windows/Android — `http://tauri.localhost`,
/// на остальных ОС — `tauri://localhost` (см. `tauri_protocol_url` в tauri). С другим
/// URL mock-рантайм считает запрос remote и отклоняет его по ACL («Plugin not found»).
#[cfg(any(windows, target_os = "android"))]
const LOCAL_URL: &str = "http://tauri.localhost";
#[cfg(not(any(windows, target_os = "android")))]
const LOCAL_URL: &str = "tauri://localhost";

fn build_app_with_state(state: AppState) -> (MockApp, MockWebview) {
    let app = mock_builder()
        .manage(state)
        .invoke_handler(tauri::generate_handler![
            commands::doc::doc_open,
            commands::doc::doc_close,
            commands::doc::doc_get,
            commands::doc::doc_save,
            commands::doc::doc_save_as,
            commands::doc::doc_save_all,
            commands::doc::doc_edit_item,
            commands::doc::doc_revert_items,
            commands::doc::doc_revert_all,
            commands::doc::doc_toggle_marker,
            commands::doc::doc_clear_markers,
            commands::doc::doc_next_marker,
            commands::doc::doc_search_next,
            commands::doc::doc_replace,
            commands::doc::doc_replace_all,
            commands::doc::doc_insert_line,
            commands::doc::doc_delete_line,
            commands::doc::doc_delete_lines,
            commands::doc::doc_set_markers,
            commands::doc::doc_undo,
            commands::doc::doc_redo,
            commands::session::session_state,
            commands::session::session_set_active,
            commands::session::session_reorder,
            commands::settings::settings_get,
            commands::settings::settings_set,
            commands::settings::apikey_set,
            commands::settings::apikey_status,
            commands::settings::apikey_delete,
            commands::ai::ai_providers,
            commands::ai::ai_languages,
            commands::ai::ai_list_models,
            commands::ai::ai_refine,
            commands::project::project_open,
            commands::project::project_prepare,
            commands::project::project_tree,
            commands::retr::retr_list_recent_projects,
            commands::retr::retr_remove_recent_project,
            commands::retr::retr_detect_languages,
            commands::retr::retr_open_project,
            commands::retr::retr_prepare_project,
            commands::retr::retr_project_state,
            commands::retr::retr_list_scenes,
            commands::retr::retr_query_entries,
            commands::retr::retr_search_entries,
            commands::retr::retr_update_entry,
            commands::retr::retr_set_bookmarked,
            commands::retr::retr_set_review_status,
            commands::retr::retr_approve_entries,
            commands::retr::retr_stage_edits,
            commands::retr::retr_accept_single,
            commands::retr::retr_accept_scope,
            commands::retr::retr_reject_scope,
            commands::retr::retr_list_checkpoints,
            commands::retr::retr_rollback_checkpoint,
            commands::retr::retr_get_bible,
            commands::retr::retr_update_style_rules,
            commands::retr::retr_set_bible_write_policy,
            commands::retr::retr_upsert_character,
            commands::retr::retr_delete_character,
            commands::retr::retr_upsert_glossary_term,
            commands::retr::retr_delete_glossary_term,
            commands::retr::retr_recompute_qa,
            commands::retr::retr_export_tl,
            commands::retr::retr_find_tm_exact,
            commands::retr::retr_open_in_explorer,
            commands::agent::retr_endpoints_list,
            commands::agent::retr_endpoint_upsert,
            commands::agent::retr_endpoint_delete,
            commands::agent::retr_endpoint_set_active,
            commands::agent::retr_endpoint_key_set,
            commands::agent::retr_endpoint_key_delete,
            commands::agent::retr_endpoint_list_models,
            commands::agent::retr_endpoint_probe_models,
            commands::agent::retr_endpoint_list_models_info,
            commands::agent::retr_endpoint_probe_models_info,
            commands::agent::retr_resolve_qa_issue,
            commands::agent::retr_clear_qa_resolution,
            commands::agent::retr_list_qa_rules,
            commands::agent::retr_upsert_qa_rule,
            commands::agent::retr_delete_qa_rule,
            commands::agent::retr_list_sessions,
            commands::agent::retr_create_session,
            commands::agent::retr_rename_session,
            commands::agent::retr_delete_session,
            commands::agent::retr_list_messages,
            commands::agent::retr_preview_message_rewind,
            commands::agent::retr_delete_chat_message,
            commands::agent::retr_edit_chat_message,
            commands::agent::retr_agent_send,
            commands::agent::retr_agent_retry,
            commands::agent::retr_agent_compact_session,
            commands::agent::retr_agent_cancel,
            commands::agent::retr_agent_build_bible,
            commands::agent::retr_agent_inline_edit,
            commands::agent::retr_batch_list,
            commands::agent::retr_batch_start,
            commands::agent::retr_batch_pause,
            commands::agent::retr_batch_resume,
            commands::agent::retr_batch_cancel,
            commands::app::app_about,
        ])
        .build(mock_context(noop_assets()))
        .expect("failed to build mock app");
    let webview = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .expect("failed to build webview");
    (app, webview)
}

fn build_app(config_dir: Option<PathBuf>) -> (MockApp, MockWebview) {
    build_app_with_state(AppState::new(config_dir))
}

/// Приложение с in-memory keyring — тесты apikey/ai не зависят от OS keychain.
fn build_app_memory_keys(config_dir: Option<PathBuf>) -> (MockApp, MockWebview) {
    build_app_with_state(AppState::with_key_store(
        config_dir,
        Box::new(retr_app_lib::keystore::MemoryKeyStore::new()),
    ))
}

fn invoke_cmd<T: DeserializeOwned>(
    webview: &MockWebview,
    cmd: &str,
    args: Value,
) -> Result<T, Value> {
    let map = match args {
        Value::Object(map) => map,
        Value::Null => serde_json::Map::new(),
        other => panic!("expected object args, got {other}"),
    };
    let request = InvokeRequest {
        cmd: cmd.into(),
        callback: CallbackFn(0),
        error: CallbackFn(1),
        url: LOCAL_URL.parse().unwrap(),
        body: InvokeBody::Json(Value::Object(map)),
        headers: Default::default(),
        invoke_key: INVOKE_KEY.to_string(),
    };
    get_ipc_response(webview, request).map(|b| b.deserialize::<T>().expect("deserialize response"))
}

fn invoke_ok<T: DeserializeOwned>(webview: &MockWebview, cmd: &str, args: Value) -> T {
    match invoke_cmd(webview, cmd, args) {
        Ok(v) => v,
        Err(e) => panic!("command {cmd} failed: {e}"),
    }
}

fn invoke_err(webview: &MockWebview, cmd: &str, args: Value) -> Value {
    match invoke_cmd::<Value>(webview, cmd, args) {
        Ok(v) => panic!("command {cmd} unexpectedly succeeded: {v}"),
        Err(e) => e,
    }
}

fn temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "rpyedit-test-{name}-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn write_rpy(dir: &Path, name: &str, content: &str) -> PathBuf {
    let p = dir.join(name);
    std::fs::write(&p, content).unwrap();
    p
}

const FIXTURE: &str = "label start:\n    e \"Hello world\" # rpyedit-breakpoint\n    \"Narration line\"\n    e \"Goodbye\"\n";

fn open_fixture(webview: &MockWebview, path: &Path) -> Value {
    invoke_ok(
        webview,
        "doc_open",
        json!({ "path": path.to_string_lossy(), "mode_hint": "auto" }),
    )
}

#[test]
fn doc_open_get_edit_save_flow() {
    let dir = temp_dir("flow");
    let file = write_rpy(&dir, "script.rpy", FIXTURE);
    let (_app, webview) = build_app(None);

    // Открытие: direct, 3 item'а, detected_mode=direct.
    let opened: Value = open_fixture(&webview, &file);
    assert_eq!(opened["mode"], "direct");
    assert_eq!(opened["detected_mode"], "direct");
    assert_eq!(opened["needs_mode_selection"], false);
    assert_eq!(opened["meta"]["item_count"], 3);
    assert_eq!(opened["meta"]["markers_count"], 1);
    let doc_id = opened["doc_id"].as_u64().unwrap();

    // Снапшот.
    let snap: Value = invoke_ok(&webview, "doc_get", json!({ "doc_id": doc_id }));
    assert_eq!(snap["items"].as_array().unwrap().len(), 3);
    assert_eq!(snap["items"][0]["text"], "Hello world");
    let item_id = snap["items"][0]["id"].as_u64().unwrap();

    // Правка с warning по интерполяциям.
    let edited: Value = invoke_ok(
        &webview,
        "doc_edit_item",
        json!({ "doc_id": doc_id, "item_id": item_id, "text": "Привет, мир" }),
    );
    assert!(edited["warnings"].as_array().unwrap().is_empty());
    assert_eq!(edited["item"]["text"], "Привет, мир");
    assert_eq!(edited["item"]["modified"], true);

    // Сессия отражает modified.
    let st: Value = invoke_ok(&webview, "session_state", Value::Null);
    assert_eq!(st["tabs"][0]["modified"], true);
    assert_eq!(st["active"], doc_id);

    // Сохранение: файл изменён ровно в одной строке, маркер сохранён.
    let report: Value = invoke_ok(&webview, "doc_save", json!({ "doc_id": doc_id }));
    assert_eq!(report["changed_lines"], 1);
    let saved = std::fs::read_to_string(&file).unwrap();
    assert!(saved.contains("    e \"Привет, мир\" # rpyedit-breakpoint"));

    // После save modified снят.
    let st: Value = invoke_ok(&webview, "session_state", Value::Null);
    assert_eq!(st["tabs"][0]["modified"], false);

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn save_without_edits_is_byte_identical() {
    let dir = temp_dir("roundtrip");
    let file = write_rpy(&dir, "exact.rpy", FIXTURE);
    let (_app, webview) = build_app(None);
    let opened: Value = open_fixture(&webview, &file);
    let doc_id = opened["doc_id"].as_u64().unwrap();

    let report: Value = invoke_ok(&webview, "doc_save", json!({ "doc_id": doc_id }));
    assert_eq!(report["changed_lines"], 0);
    assert_eq!(std::fs::read_to_string(&file).unwrap(), FIXTURE);
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn undo_redo_edit_text() {
    let dir = temp_dir("undo");
    let file = write_rpy(&dir, "script.rpy", FIXTURE);
    let (_app, webview) = build_app(None);
    let opened: Value = open_fixture(&webview, &file);
    let doc_id = opened["doc_id"].as_u64().unwrap();
    let snap: Value = invoke_ok(&webview, "doc_get", json!({ "doc_id": doc_id }));
    let item_id = snap["items"][0]["id"].as_u64().unwrap();

    invoke_ok::<Value>(
        &webview,
        "doc_edit_item",
        json!({ "doc_id": doc_id, "item_id": item_id, "text": "Changed" }),
    );
    let undo: Value = invoke_ok(&webview, "doc_undo", json!({ "doc_id": doc_id }));
    assert_eq!(undo["applied"], "edit_text");
    let snap: Value = invoke_ok(&webview, "doc_get", json!({ "doc_id": doc_id }));
    assert_eq!(snap["items"][0]["text"], "Hello world");

    let redo: Value = invoke_ok(&webview, "doc_redo", json!({ "doc_id": doc_id }));
    assert_eq!(redo["applied"], "edit_text");
    let snap: Value = invoke_ok(&webview, "doc_get", json!({ "doc_id": doc_id }));
    assert_eq!(snap["items"][0]["text"], "Changed");
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn search_replace_and_replace_all() {
    let dir = temp_dir("search");
    let file = write_rpy(&dir, "script.rpy", FIXTURE);
    let (_app, webview) = build_app(None);
    let opened: Value = open_fixture(&webview, &file);
    let doc_id = opened["doc_id"].as_u64().unwrap();
    let snap: Value = invoke_ok(&webview, "doc_get", json!({ "doc_id": doc_id }));
    let ids: Vec<u64> = snap["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["id"].as_u64().unwrap())
        .collect();

    // Поиск: циклический, case-insensitive по умолчанию.
    let found: Value = invoke_ok(
        &webview,
        "doc_search_next",
        json!({ "doc_id": doc_id, "query": "HELLO", "regex": false, "case_sensitive": false }),
    );
    assert_eq!(found["item_id"], ids[0]);

    // Ошибка regex наружу.
    let err = invoke_err(
        &webview,
        "doc_search_next",
        json!({ "doc_id": doc_id, "query": "[bad", "regex": true, "case_sensitive": false }),
    );
    assert_eq!(err["code"], "E_VALIDATION");

    // Одна замена + авто-переход.
    let rep: Value = invoke_ok(
        &webview,
        "doc_replace",
        json!({
            "doc_id": doc_id, "item_id": ids[0],
            "query": "world", "replacement": "мир",
            "regex": false, "case_sensitive": false
        }),
    );
    assert_eq!(rep["replaced"], 1);
    assert_eq!(rep["item"]["text"], "Hello мир");

    // Replace all (undo одной операцией).
    let rep_all: Value = invoke_ok(
        &webview,
        "doc_replace_all",
        json!({
            "doc_id": doc_id, "query": "e ", "replacement": "E ",
            "regex": true, "case_sensitive": true
        }),
    );
    assert_eq!(rep_all["total"], 0); // текст Item не содержит префикс "e "
    let rep_all: Value = invoke_ok(
        &webview,
        "doc_replace_all",
        json!({
            "doc_id": doc_id, "query": "line", "replacement": "LINE",
            "regex": false, "case_sensitive": false
        }),
    );
    assert_eq!(rep_all["total"], 1);
    assert_eq!(rep_all["items_changed"].as_array().unwrap().len(), 1);

    let undo: Value = invoke_ok(&webview, "doc_undo", json!({ "doc_id": doc_id }));
    assert_eq!(undo["applied"], "replace");
    let snap: Value = invoke_ok(&webview, "doc_get", json!({ "doc_id": doc_id }));
    assert_eq!(snap["items"][1]["text"], "Narration line");
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn markers_toggle_next_clear_and_persist() {
    let dir = temp_dir("markers");
    let file = write_rpy(&dir, "script.rpy", FIXTURE);
    let (_app, webview) = build_app(None);
    let opened: Value = open_fixture(&webview, &file);
    let doc_id = opened["doc_id"].as_u64().unwrap();
    let snap: Value = invoke_ok(&webview, "doc_get", json!({ "doc_id": doc_id }));
    let ids: Vec<u64> = snap["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["id"].as_u64().unwrap())
        .collect();

    // Уже есть маркер на первом item (из фикстуры).
    assert_eq!(snap["items"][0]["has_marker"], true);

    // next_marker циклически: от последнего → первый.
    let next: Value = invoke_ok(
        &webview,
        "doc_next_marker",
        json!({ "doc_id": doc_id, "from_item_id": ids[2] }),
    );
    assert_eq!(next["item_id"], ids[0]);

    // Toggle на второй item.
    let t: Value = invoke_ok(
        &webview,
        "doc_toggle_marker",
        json!({ "doc_id": doc_id, "item_id": ids[1] }),
    );
    assert_eq!(t["has_marker"], true);

    // Сохранение фиксирует оба маркера.
    invoke_ok::<Value>(&webview, "doc_save", json!({ "doc_id": doc_id }));
    let saved = std::fs::read_to_string(&file).unwrap();
    assert!(saved.contains("    e \"Hello world\" # rpyedit-breakpoint"));
    assert!(saved.contains("    \"Narration line\" # rpyedit-breakpoint"));

    // Clear markers + undo возвращает оба.
    let cleared: Value = invoke_ok(&webview, "doc_clear_markers", json!({ "doc_id": doc_id }));
    assert_eq!(cleared["removed"], 2);
    invoke_ok::<Value>(&webview, "doc_undo", json!({ "doc_id": doc_id }));
    let snap: Value = invoke_ok(&webview, "doc_get", json!({ "doc_id": doc_id }));
    assert_eq!(snap["meta"]["markers_count"], 2);
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn insert_and_delete_line_direct_mode() {
    let dir = temp_dir("insert");
    let file = write_rpy(&dir, "script.rpy", FIXTURE);
    let (_app, webview) = build_app(None);
    let opened: Value = open_fixture(&webview, &file);
    let doc_id = opened["doc_id"].as_u64().unwrap();
    let snap: Value = invoke_ok(&webview, "doc_get", json!({ "doc_id": doc_id }));
    let first_id = snap["items"][0]["id"].as_u64().unwrap();

    let ins: Value = invoke_ok(
        &webview,
        "doc_insert_line",
        json!({ "doc_id": doc_id, "after_item_id": first_id, "raw_line": "    m \"Inserted\"" }),
    );
    let new_id = ins["item_id"].as_u64().unwrap();
    assert_eq!(ins["item"]["text"], "Inserted");
    assert_eq!(ins["item"]["char_tag"], "m");

    let snap: Value = invoke_ok(&webview, "doc_get", json!({ "doc_id": doc_id }));
    assert_eq!(snap["meta"]["item_count"], 4);

    // Невалидная строка отклоняется.
    let err = invoke_err(
        &webview,
        "doc_insert_line",
        json!({ "doc_id": doc_id, "raw_line": "    jump somewhere" }),
    );
    assert_eq!(err["code"], "E_VALIDATION");

    // Удаление + undo восстанавливает.
    invoke_ok::<Value>(
        &webview,
        "doc_delete_line",
        json!({ "doc_id": doc_id, "item_id": new_id }),
    );
    let snap: Value = invoke_ok(&webview, "doc_get", json!({ "doc_id": doc_id }));
    assert_eq!(snap["meta"]["item_count"], 3);
    invoke_ok::<Value>(&webview, "doc_undo", json!({ "doc_id": doc_id }));
    let snap: Value = invoke_ok(&webview, "doc_get", json!({ "doc_id": doc_id }));
    assert_eq!(snap["meta"]["item_count"], 4);
    assert_eq!(snap["items"][1]["text"], "Inserted");
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn batch_delete_lines_and_undo_single_op() {
    let dir = temp_dir("batch_delete");
    let file = write_rpy(&dir, "script.rpy", FIXTURE);
    let (_app, webview) = build_app(None);
    let opened: Value = open_fixture(&webview, &file);
    let doc_id = opened["doc_id"].as_u64().unwrap();
    let snap: Value = invoke_ok(&webview, "doc_get", json!({ "doc_id": doc_id }));
    let ids: Vec<u64> = snap["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["id"].as_u64().unwrap())
        .collect();
    assert_eq!(ids.len(), 3);

    // Удаление двух строк одним вызовом; документ помечен изменённым.
    let del: Value = invoke_ok(
        &webview,
        "doc_delete_lines",
        json!({ "doc_id": doc_id, "item_ids": [ids[0], ids[2]] }),
    );
    assert_eq!(del["deleted"], 2);
    let snap: Value = invoke_ok(&webview, "doc_get", json!({ "doc_id": doc_id }));
    assert_eq!(snap["meta"]["item_count"], 1);
    assert_eq!(snap["items"][0]["text"], "Narration line");
    assert_eq!(snap["meta"]["modified"], true);
    assert_eq!(snap["meta"]["markers_count"], 0); // маркер удалён вместе со строкой

    // Один undo возвращает всё удаление (вместе с маркером).
    let undo: Value = invoke_ok(&webview, "doc_undo", json!({ "doc_id": doc_id }));
    assert_eq!(undo["applied"], "delete_lines");
    let snap: Value = invoke_ok(&webview, "doc_get", json!({ "doc_id": doc_id }));
    assert_eq!(snap["meta"]["item_count"], 3);
    assert_eq!(snap["meta"]["markers_count"], 1);

    // Redo повторяет пакетное удаление и снова помечает документ.
    let redo: Value = invoke_ok(&webview, "doc_redo", json!({ "doc_id": doc_id }));
    assert_eq!(redo["applied"], "delete_lines");
    let snap: Value = invoke_ok(&webview, "doc_get", json!({ "doc_id": doc_id }));
    assert_eq!(snap["meta"]["item_count"], 1);
    assert_eq!(snap["meta"]["modified"], true);

    // Дубликаты id игнорируются (остаётся одна строка).
    let del: Value = invoke_ok(
        &webview,
        "doc_delete_lines",
        json!({ "doc_id": doc_id, "item_ids": [ids[1], ids[1]] }),
    );
    assert_eq!(del["deleted"], 1);
    let snap: Value = invoke_ok(&webview, "doc_get", json!({ "doc_id": doc_id }));
    assert_eq!(snap["meta"]["item_count"], 0);

    // Неизвестный item — ошибка без частичных изменений.
    let err = invoke_err(
        &webview,
        "doc_delete_lines",
        json!({ "doc_id": doc_id, "item_ids": [9999_u64] }),
    );
    assert_eq!(err["code"], "E_NOT_FOUND");
    let snap: Value = invoke_ok(&webview, "doc_get", json!({ "doc_id": doc_id }));
    assert_eq!(snap["meta"]["item_count"], 0);
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn batch_set_markers_and_undo_single_op() {
    let dir = temp_dir("batch_markers");
    let file = write_rpy(&dir, "script.rpy", FIXTURE);
    let (_app, webview) = build_app(None);
    let opened: Value = open_fixture(&webview, &file);
    let doc_id = opened["doc_id"].as_u64().unwrap();
    let snap: Value = invoke_ok(&webview, "doc_get", json!({ "doc_id": doc_id }));
    let ids: Vec<u64> = snap["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["id"].as_u64().unwrap())
        .collect();

    // Установка маркеров на все три строки (одна уже с маркером — меняется 2).
    let res: Value = invoke_ok(
        &webview,
        "doc_set_markers",
        json!({ "doc_id": doc_id, "item_ids": ids, "set": true }),
    );
    assert_eq!(res["changed"], 2);
    let snap: Value = invoke_ok(&webview, "doc_get", json!({ "doc_id": doc_id }));
    assert_eq!(snap["meta"]["markers_count"], 3);

    // Снятие со всех.
    let res: Value = invoke_ok(
        &webview,
        "doc_set_markers",
        json!({ "doc_id": doc_id, "item_ids": ids, "set": false }),
    );
    assert_eq!(res["changed"], 3);
    let snap: Value = invoke_ok(&webview, "doc_get", json!({ "doc_id": doc_id }));
    assert_eq!(snap["meta"]["markers_count"], 0);

    // undo возвращает состояние «все с маркерами», ещё один undo — исходное.
    let undo: Value = invoke_ok(&webview, "doc_undo", json!({ "doc_id": doc_id }));
    assert_eq!(undo["applied"], "set_markers");
    let snap: Value = invoke_ok(&webview, "doc_get", json!({ "doc_id": doc_id }));
    assert_eq!(snap["meta"]["markers_count"], 3);
    let undo: Value = invoke_ok(&webview, "doc_undo", json!({ "doc_id": doc_id }));
    assert_eq!(undo["applied"], "set_markers");
    let snap: Value = invoke_ok(&webview, "doc_get", json!({ "doc_id": doc_id }));
    assert_eq!(snap["meta"]["markers_count"], 1);
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn translate_mode_detection_and_manual_hint() {
    let dir = temp_dir("translate");
    let content = "translate ru strings:\n    old \"Start\"\n    new \"Начать\"\n";
    let file = write_rpy(&dir, "gui.rpy", content);
    let (_app, webview) = build_app(None);

    let opened: Value = open_fixture(&webview, &file);
    assert_eq!(opened["mode"], "translate");
    assert_eq!(opened["detected_mode"], "translate");
    let doc_id = opened["doc_id"].as_u64().unwrap();
    assert_eq!(opened["meta"]["detected_lang"], "ru");

    // Повторный вызов с явным hint переоткрывает в другом режиме (дедупликация).
    let reopened: Value = invoke_ok(
        &webview,
        "doc_open",
        json!({ "path": file.to_string_lossy(), "mode_hint": "direct" }),
    );
    assert_eq!(reopened["doc_id"], doc_id);
    assert_eq!(reopened["mode"], "direct");
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn save_as_and_save_all() {
    let dir = temp_dir("saveas");
    let file = write_rpy(&dir, "script.rpy", FIXTURE);
    let (_app, webview) = build_app(None);
    let opened: Value = open_fixture(&webview, &file);
    let doc_id = opened["doc_id"].as_u64().unwrap();
    let snap: Value = invoke_ok(&webview, "doc_get", json!({ "doc_id": doc_id }));
    let item_id = snap["items"][0]["id"].as_u64().unwrap();
    invoke_ok::<Value>(
        &webview,
        "doc_edit_item",
        json!({ "doc_id": doc_id, "item_id": item_id, "text": "New text" }),
    );

    let target = dir.join("copy.rpy");
    invoke_ok::<Value>(
        &webview,
        "doc_save_as",
        json!({ "doc_id": doc_id, "path": target.to_string_lossy() }),
    );
    let saved = std::fs::read_to_string(&target).unwrap();
    assert!(saved.contains("    e \"New text\""));
    // Исходник не тронут.
    assert_eq!(std::fs::read_to_string(&file).unwrap(), FIXTURE);

    // Save all: второй документ с ошибкой (нет прав на каталог не моделируем —
    // просто проверяем структуру ответа).
    let all: Value = invoke_ok(&webview, "doc_save_all", Value::Null);
    let entries = all.as_array().unwrap();
    assert_eq!(entries.len(), 1);
    assert_eq!(entries[0]["ok"], true);
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn revert_items_and_all() {
    let dir = temp_dir("revert");
    let file = write_rpy(&dir, "script.rpy", FIXTURE);
    let (_app, webview) = build_app(None);
    let opened: Value = open_fixture(&webview, &file);
    let doc_id = opened["doc_id"].as_u64().unwrap();
    let snap: Value = invoke_ok(&webview, "doc_get", json!({ "doc_id": doc_id }));
    let ids: Vec<u64> = snap["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["id"].as_u64().unwrap())
        .collect();

    invoke_ok::<Value>(
        &webview,
        "doc_edit_item",
        json!({ "doc_id": doc_id, "item_id": ids[0], "text": "A" }),
    );
    invoke_ok::<Value>(
        &webview,
        "doc_edit_item",
        json!({ "doc_id": doc_id, "item_id": ids[1], "text": "B" }),
    );

    let rev: Value = invoke_ok(
        &webview,
        "doc_revert_items",
        json!({ "doc_id": doc_id, "item_ids": [ids[0]] }),
    );
    assert_eq!(rev["reverted"], 1);

    let rev_all: Value = invoke_ok(&webview, "doc_revert_all", json!({ "doc_id": doc_id }));
    assert_eq!(rev_all["reverted"], 1);
    let snap: Value = invoke_ok(&webview, "doc_get", json!({ "doc_id": doc_id }));
    assert_eq!(snap["meta"]["modified"], false);
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn error_codes_for_missing_doc_and_file() {
    let (_app, webview) = build_app(None);
    let err = invoke_err(&webview, "doc_get", json!({ "doc_id": 9999_u64 }));
    assert_eq!(err["code"], "E_NOT_FOUND");

    let err = invoke_err(
        &webview,
        "doc_open",
        json!({ "path": "Z:/no/such/file.rpy" }),
    );
    assert_eq!(err["code"], "E_NOT_FOUND");
}

#[test]
fn settings_get_set_persist() {
    let cfg = temp_dir("settings");
    let (_app, webview) = build_app(Some(cfg.clone()));

    let got: Value = invoke_ok(&webview, "settings_get", Value::Null);
    assert_eq!(got["settings"]["schema_version"], 4);
    assert_eq!(got["settings"]["default_reasoning"], "auto");
    assert_eq!(got["settings"]["check_updates_on_start"], true);
    assert_eq!(got["settings"]["crash_reports"], false);

    let set: Value = invoke_ok(
        &webview,
        "settings_set",
        json!({ "patch": { "context_lines": 9, "mode_selection_method": "manual" } }),
    );
    assert_eq!(set["settings"]["context_lines"], 9);
    assert_eq!(set["settings"]["mode_selection_method"], "manual");

    let on_disk: Value =
        serde_json::from_str(&std::fs::read_to_string(cfg.join("settings.json")).unwrap()).unwrap();
    assert_eq!(on_disk["context_lines"], 9);
    std::fs::remove_dir_all(&cfg).ok();
}

#[test]
fn app_about_returns_version_and_tools() {
    let (_app, webview) = build_app(None);
    let got: Value = invoke_ok(&webview, "app_about", Value::Null);
    assert!(got["name"].as_str().is_some_and(|n| !n.is_empty()));
    assert!(got["version"].as_str().is_some_and(|v| !v.is_empty()));
    assert!(got["unrpyc_available"].is_boolean());
}

/// Реальные .rpy из `test-rpy/` (direct + tl): открытие, детект режима,
/// сохранение без правок байт-в-байт (критерий M2). `test-rpy/` в git не
/// хранится — без фикстур тест пропускается (как testmod-тесты).
#[test]
fn real_game_files_open_and_roundtrip() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../test-rpy");
    let mut samples: Vec<(PathBuf, &'static str)> = Vec::new();
    for (sub, expected_mode) in [("direct", "direct"), ("tl", "translate")] {
        let dir = root.join(sub);
        let entries = match std::fs::read_dir(&dir) {
            Ok(entries) => entries,
            Err(_) => continue,
        };
        for entry in entries {
            let path = entry.unwrap().path();
            if path.extension().is_some_and(|e| e == "rpy") {
                samples.push((path, expected_mode));
            }
        }
    }
    if samples.len() < 10 {
        eprintln!("test-rpy отсутствует — тест пропущен");
        return;
    }

    let work = temp_dir("real-files");
    let (_app, webview) = build_app(None);

    for (src, expected_mode) in &samples {
        // Работаем на копии, чтобы не трогать исходники.
        let file = work.join(src.file_name().unwrap());
        std::fs::copy(src, &file).unwrap();
        let original = std::fs::read(&file).unwrap();

        let opened: Value = open_fixture(&webview, &file);
        assert_eq!(
            opened["mode"],
            *expected_mode,
            "mode mismatch for {}",
            file.display()
        );
        let doc_id = opened["doc_id"].as_u64().unwrap();
        assert!(
            opened["meta"]["item_count"].as_u64().unwrap() > 0,
            "no items extracted from {}",
            file.display()
        );

        let report: Value = invoke_ok(&webview, "doc_save", json!({ "doc_id": doc_id }));
        assert_eq!(
            report["changed_lines"],
            0,
            "save without edits changed lines in {}",
            file.display()
        );
        assert_eq!(
            std::fs::read(&file).unwrap(),
            original,
            "byte-level roundtrip failed for {}",
            file.display()
        );
    }
    std::fs::remove_dir_all(&work).ok();
}

#[test]
fn manual_mode_selection_method_requests_dialog() {
    let cfg = temp_dir("manual");
    let (_app, webview) = build_app(Some(cfg.clone()));
    invoke_ok::<Value>(
        &webview,
        "settings_set",
        json!({ "patch": { "mode_selection_method": "manual" } }),
    );

    let dir = temp_dir("manual-files");
    let file = write_rpy(&dir, "script.rpy", FIXTURE);
    let opened: Value = open_fixture(&webview, &file);
    assert_eq!(opened["needs_mode_selection"], true);
    assert_eq!(opened["mode"], "direct");

    // Выбор пользователя: повторный вызов с явным hint.
    let reopened: Value = invoke_ok(
        &webview,
        "doc_open",
        json!({ "path": file.to_string_lossy(), "mode_hint": "translate" }),
    );
    assert_eq!(reopened["doc_id"], opened["doc_id"]);
    assert_eq!(reopened["mode"], "translate");
    assert_eq!(reopened["needs_mode_selection"], false);
    std::fs::remove_dir_all(&dir).ok();
    std::fs::remove_dir_all(&cfg).ok();
}

// --- Фаза 3: проект и декомпиляция (ARCH §5.3) ---

/// Синтетический проект: `game/main.rpa` (с script.rpy внутри) + заглушка `.rpyc`.
fn build_synthetic_project() -> PathBuf {
    let dir = temp_dir("project");
    let game = dir.join("game");
    std::fs::create_dir_all(&game).unwrap();
    let content = b"label start:\n    e \"Hello\"\n";
    let files = vec![rpy_rpa::testutil::SynthFile {
        path: "script.rpy",
        content,
        prefix_len: 0,
        split_at: 0,
    }];
    let archive = rpy_rpa::testutil::build_archive(&files, rpy_rpa::RpaVersion::Rpa2, 0);
    std::fs::write(game.join("main.rpa"), archive).unwrap();
    std::fs::write(game.join("other.rpyc"), b"not-a-real-rpyc").unwrap();
    dir
}

/// Ждёт выполнения условия (фоновый job подготовки) до таймаута.
fn wait_for<F: Fn() -> bool>(cond: F, timeout: Duration) -> bool {
    let start = Instant::now();
    while start.elapsed() < timeout {
        if cond() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    cond()
}

#[test]
fn project_tree_lists_rpy_and_dirs_only() {
    let project = build_synthetic_project();
    // Реальный .rpy (из архива он появится только после подготовки).
    std::fs::write(project.join("game/editable.rpy"), FIXTURE).unwrap();
    // Шумовые файлы, которые не должны попасть в дерево.
    std::fs::write(project.join("game/notes.txt"), b"x").unwrap();
    std::fs::create_dir_all(project.join("game/__pycache__")).unwrap();
    std::fs::write(project.join("game/__pycache__/c.rpy"), b"x").unwrap();

    let (_app, webview) = build_app(None);
    let tree: Value = invoke_ok(
        &webview,
        "project_tree",
        json!({ "path": project.join("game").to_string_lossy() }),
    );
    let names: Vec<String> = tree
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["name"].as_str().unwrap().to_string())
        .collect();
    // В дереве только папки и `.rpy` (ARCH §5.3).
    assert!(names.contains(&"editable.rpy".to_string()));
    assert!(!names.contains(&"main.rpa".to_string()));
    assert!(!names.contains(&"notes.txt".to_string()));
    assert!(!names.contains(&"__pycache__".to_string()));
    assert!(!names.contains(&"other.rpyc".to_string()));
    std::fs::remove_dir_all(&project).ok();
}

#[test]
fn project_open_detects_missing_game_dir() {
    let dir = temp_dir("no-game");
    let (_app, webview) = build_app(None);
    let opened: Value = invoke_ok(
        &webview,
        "project_open",
        json!({ "path": dir.to_string_lossy(), "auto_prepare": false }),
    );
    assert_eq!(opened["has_game_dir"], false);
    assert!(opened["job_id"].is_null());
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn project_open_prepares_synthetic_project() {
    let project = build_synthetic_project();
    let (_app, webview) = build_app(None);

    let opened: Value = invoke_ok(
        &webview,
        "project_open",
        json!({ "path": project.to_string_lossy(), "auto_prepare": true }),
    );
    assert_eq!(opened["has_game_dir"], true);
    assert!(
        opened["job_id"].is_number(),
        "prepare job должен быть запущен"
    );

    let game = project.join("game");
    let extracted = game.join("script.rpy");
    let marker = game.join("main.rpa.extracted_by_rpyedit");
    let done = wait_for(
        || extracted.exists() && marker.exists(),
        Duration::from_secs(10),
    );
    assert!(done, "RPA не был распакован фоновым job'ом");
    assert!(extracted.exists());
    assert!(marker.exists());
    // Содержимое извлечённого файла совпадает.
    assert_eq!(
        std::fs::read(&extracted).unwrap(),
        b"label start:\n    e \"Hello\"\n"
    );
    std::fs::remove_dir_all(&project).ok();
}

#[test]
fn project_open_invalid_path_errors() {
    let (_app, webview) = build_app(None);
    let err = invoke_err(
        &webview,
        "project_open",
        json!({ "path": "/definitely/not/a/dir", "auto_prepare": false }),
    );
    assert_eq!(err["code"], "E_NOT_FOUND");
}

/// M3-сценарий с настоящим `.rpyc` (фикстура из `sidecar/build/make_sample_rpyc.py`):
/// `project_prepare` декомпилирует его sidecar'ом, рядом появляется `.rpy`.
/// Пропускается, если sidecar-бинарник не собран (заглушка/CI без PyInstaller).
#[test]
fn project_prepare_decompiles_real_rpyc_when_sidecar_available() {
    if retr_app_lib::sidecar::resolve_unrpyc_bin().is_none() {
        eprintln!("sidecar не собран — тест пропущен");
        return;
    }
    let project = temp_dir("project-rpyc");
    let game = project.join("game");
    std::fs::create_dir_all(&game).unwrap();
    std::fs::write(
        game.join("sample.rpyc"),
        include_bytes!("fixtures/sample.rpyc"),
    )
    .unwrap();

    let (_app, webview) = build_app(None);
    let res: Value = invoke_ok(
        &webview,
        "project_prepare",
        json!({ "path": project.to_string_lossy(), "force": false }),
    );
    assert!(res["job_id"].is_number());

    let rpy = game.join("sample.rpy");
    let done = wait_for(
        || rpy.exists() && rpy.metadata().map(|m| m.len() > 0).unwrap_or(false),
        Duration::from_secs(30),
    );
    assert!(done, "sidecar не декомпилировал .rpyc");
    let text = std::fs::read_to_string(&rpy).unwrap();
    assert!(text.contains("label start:"));
    assert!(text.contains("\"Hello, world!\""));
    std::fs::remove_dir_all(&project).ok();
}

#[test]
fn project_prepare_manual_force() {
    let project = build_synthetic_project();
    let (_app, webview) = build_app(None);
    let res: Value = invoke_ok(
        &webview,
        "project_prepare",
        json!({ "path": project.to_string_lossy(), "force": false }),
    );
    assert!(res["job_id"].is_number());
    let marker = project.join("game/main.rpa.extracted_by_rpyedit");
    let done = wait_for(|| marker.exists(), Duration::from_secs(10));
    assert!(done, "project_prepare не распаковал RPA");
    std::fs::remove_dir_all(&project).ok();
}

// --- Фаза 3: реальный мод (test-rpy/testmod) ---

fn testmod_game() -> Option<PathBuf> {
    let p = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../test-rpy/testmod/RoseBonds-1-Renpy7Mod/game");
    if p.is_dir() {
        Some(p)
    } else {
        eprintln!("test-rpy/testmod отсутствует — тест пропущен");
        None
    }
}

/// Копирует дерево, беря только файлы с расширением `ext` (в `testmod` рядом с
/// `.rpyc` лежат готовые `.rpy` — их копировать нельзя, иначе sidecar не
/// запустится: подготовка пропускает файлы с существующим `.rpy`).
fn copy_dir_ext(src: &Path, dst: &Path, ext: &str) {
    std::fs::create_dir_all(dst).unwrap();
    for entry in std::fs::read_dir(src).unwrap().flatten() {
        let from = entry.path();
        let to = dst.join(entry.file_name());
        if from.is_dir() {
            copy_dir_ext(&from, &to, ext);
        } else if from.extension().is_some_and(|e| e == ext) {
            std::fs::copy(&from, &to).unwrap();
        }
    }
}

fn count_files_with_ext(root: &Path, ext: &str) -> usize {
    let mut n = 0usize;
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        for entry in std::fs::read_dir(&dir).unwrap().flatten() {
            let path = entry.path();
            if path.is_dir() {
                stack.push(path);
            } else if path.extension().is_some_and(|e| e == ext) {
                n += 1;
            }
        }
    }
    n
}

/// Полный сценарий M3 на реальном моде: `project_prepare` нативно распаковывает
/// RPA-3.0 (`scripts.rpa`) и декомпилирует реальные `.rpyc` sidecar'ом —
/// появляются извлечённые файлы и `.rpy`. Пропускается без sidecar/testmod.
#[test]
fn real_mod_project_prepare_full_pipeline() {
    if retr_app_lib::sidecar::resolve_unrpyc_bin().is_none() {
        eprintln!("sidecar не собран — тест пропущен");
        return;
    }
    let Some(game) = testmod_game() else {
        return;
    };

    // Лёгкая часть проекта: scripts.rpa (1.4 МБ) + phone/ (22 реальных .rpyc).
    let project = temp_dir("real-mod");
    let dst_game = project.join("game");
    std::fs::create_dir_all(&dst_game).unwrap();
    std::fs::copy(game.join("scripts.rpa"), dst_game.join("scripts.rpa")).unwrap();
    copy_dir_ext(&game.join("phone"), &dst_game.join("phone"), "rpyc");

    let (_app, webview) = build_app(None);
    let res: Value = invoke_ok(
        &webview,
        "project_prepare",
        json!({ "path": project.to_string_lossy(), "force": false }),
    );
    assert!(res["job_id"].is_number());

    let marker = dst_game.join("scripts.rpa.extracted_by_rpyedit");
    let done = wait_for(
        || marker.exists() && count_files_with_ext(&dst_game, "rpy") >= 22,
        Duration::from_secs(180),
    );
    assert!(
        done,
        "подготовка реального мода не завершилась (маркер={})",
        marker.exists()
    );
    // RPA-3.0 извлечён: в game появились .rpyc из архива (50 в индексе; 22 из
    // них уже существовали в phone/ и пропущены — итого ≥ 50 на диске).
    assert!(count_files_with_ext(&dst_game, "rpyc") >= 50);
    // Реальные .rpyc декомпилированы в .rpy.
    assert!(count_files_with_ext(&dst_game, "rpy") >= 22);
    std::fs::remove_dir_all(&project).ok();
}

/// Декомпилированные sidecar'ом .rpy (реальный Ren'Py 7) должны открываться
/// rpy-core и сохраняться байт-в-байт без правок (lossless-инвариант).
#[test]
fn real_mod_decompiled_rpy_roundtrip() {
    if retr_app_lib::sidecar::resolve_unrpyc_bin().is_none() {
        eprintln!("sidecar не собран — тест пропущен");
        return;
    }
    let Some(game) = testmod_game() else {
        return;
    };

    let project = temp_dir("real-mod-rt");
    let dst_game = project.join("game");
    copy_dir_ext(&game.join("phone"), &dst_game.join("phone"), "rpyc");

    let (_app, webview) = build_app(None);
    let _: Value = invoke_ok(
        &webview,
        "project_prepare",
        json!({ "path": project.to_string_lossy(), "force": false }),
    );
    let done = wait_for(
        || count_files_with_ext(&dst_game, "rpy") >= 22,
        Duration::from_secs(180),
    );
    assert!(done, "декомпиляция не завершилась");

    // Собираем все появившиеся .rpy.
    let mut rpy_files = Vec::new();
    let mut stack = vec![dst_game.clone()];
    while let Some(dir) = stack.pop() {
        for entry in std::fs::read_dir(&dir).unwrap().flatten() {
            let path = entry.path();
            if path.is_dir() {
                stack.push(path);
            } else if path.extension().is_some_and(|e| e == "rpy") {
                rpy_files.push(path);
            }
        }
    }
    assert!(!rpy_files.is_empty());

    for file in &rpy_files {
        let original = std::fs::read(file).unwrap();
        let opened: Value = open_fixture(&webview, file);
        assert!(
            opened["doc_id"].is_number(),
            "не открылся {}",
            file.display()
        );
        let doc_id = opened["doc_id"].as_u64().unwrap();
        let report: Value = invoke_ok(&webview, "doc_save", json!({ "doc_id": doc_id }));
        assert_eq!(
            report["changed_lines"],
            0,
            "сохранение без правок изменило строки {}",
            file.display()
        );
        assert_eq!(
            &std::fs::read(file).unwrap(),
            &original,
            "файл {} не сохранён байт-в-байт",
            file.display()
        );
    }
    std::fs::remove_dir_all(&project).ok();
}

// ---------------------------------------------------------------------------
// Фаза 4 (этап 4.1): ИИ и перевод
// ---------------------------------------------------------------------------

#[test]
fn ai_languages_returns_static_table() {
    let (_app, webview) = build_app(None);
    let res: Value = invoke_ok(&webview, "ai_languages", Value::Null);
    let langs = res["languages"].as_array().unwrap();
    assert!(langs.len() > 90);
    let ru = langs.iter().find(|l| l["code"] == "ru").unwrap();
    assert_eq!(ru["name_en"], "Russian");
    assert_eq!(ru["name_ru"], "Русский");
}

#[test]
fn apikey_set_status_delete_flow() {
    let (_app, webview) = build_app_memory_keys(None);

    let status: Value = invoke_ok(&webview, "apikey_status", json!({ "provider": "gemini" }));
    assert_eq!(status["present"], false);
    assert!(status["masked_tail"].is_null());

    invoke_ok::<Value>(
        &webview,
        "apikey_set",
        json!({ "provider": "gemini", "key": "AIzaSyD-test-key-1234" }),
    );

    let status: Value = invoke_ok(&webview, "apikey_status", json!({ "provider": "gemini" }));
    assert_eq!(status["present"], true);
    assert_eq!(status["masked_tail"], "...1234");

    invoke_ok::<Value>(&webview, "apikey_delete", json!({ "provider": "gemini" }));
    let status: Value = invoke_ok(&webview, "apikey_status", json!({ "provider": "gemini" }));
    assert_eq!(status["present"], false);
}

#[test]
fn apikey_validates_provider_and_key() {
    let (_app, webview) = build_app_memory_keys(None);

    let err = invoke_err(
        &webview,
        "apikey_set",
        json!({ "provider": "unknown", "key": "x" }),
    );
    assert_eq!(err["code"], "E_VALIDATION");

    // Ollama удалён из провайдеров — сохраняется как «неизвестный».
    let err = invoke_err(
        &webview,
        "apikey_set",
        json!({ "provider": "ollama", "key": "x" }),
    );
    assert_eq!(err["code"], "E_VALIDATION");

    let err = invoke_err(
        &webview,
        "apikey_set",
        json!({ "provider": "gemini", "key": "   " }),
    );
    assert_eq!(err["code"], "E_VALIDATION");
}

#[test]
fn ai_providers_reflects_keyring_and_settings() {
    let (_app, webview) = build_app_memory_keys(None);

    let res: Value = invoke_ok(&webview, "ai_providers", Value::Null);
    let providers = res["providers"].as_array().unwrap();
    assert_eq!(providers.len(), 2);
    let by_id = |id: &str| providers.iter().find(|p| p["id"] == id).unwrap().clone();

    assert_eq!(by_id("gemini")["configured"], false);
    assert_eq!(by_id("openai_compat")["configured"], false);

    invoke_ok::<Value>(
        &webview,
        "apikey_set",
        json!({ "provider": "gemini", "key": "secret-key" }),
    );
    invoke_ok::<Value>(
        &webview,
        "apikey_set",
        json!({ "provider": "openai_compat", "key": "sk-test" }),
    );

    let res: Value = invoke_ok(&webview, "ai_providers", Value::Null);
    let providers = res["providers"].as_array().unwrap();
    let by_id = |id: &str| providers.iter().find(|p| p["id"] == id).unwrap().clone();
    assert_eq!(by_id("gemini")["configured"], true);
    // openai_compat: ключ есть, но base_url не задан — не configured.
    assert_eq!(by_id("openai_compat")["configured"], false);

    invoke_ok::<Value>(
        &webview,
        "settings_set",
        json!({ "patch": { "openai_base_url": "https://api.example.com/v1" } }),
    );
    let res: Value = invoke_ok(&webview, "ai_providers", Value::Null);
    let providers = res["providers"].as_array().unwrap();
    let by_id = |id: &str| providers.iter().find(|p| p["id"] == id).unwrap().clone();
    assert_eq!(by_id("openai_compat")["configured"], true);
}

#[test]
fn ai_list_models_requires_configuration() {
    let (_app, webview) = build_app_memory_keys(None);

    // Нет ключа — E_AUTH.
    let err = invoke_err(&webview, "ai_list_models", json!({ "provider": "gemini" }));
    assert_eq!(err["code"], "E_AUTH");

    // Неизвестный провайдер — E_VALIDATION.
    let err = invoke_err(&webview, "ai_list_models", json!({ "provider": "nope" }));
    assert_eq!(err["code"], "E_VALIDATION");
}

#[test]
fn ai_refine_validates_inputs() {
    let dir = temp_dir("ai-refine");
    let file = write_rpy(&dir, "ai.rpy", FIXTURE);
    let (_app, webview) = build_app_memory_keys(None);
    let opened = open_fixture(&webview, &file);
    let doc_id = opened["doc_id"].as_u64().unwrap();
    let snap: Value = invoke_ok(&webview, "doc_get", json!({ "doc_id": doc_id }));
    let item_id = snap["items"][0]["id"].as_u64().unwrap();

    // Неизвестный провайдер.
    let err = invoke_err(
        &webview,
        "ai_refine",
        json!({
            "doc_id": doc_id, "item_id": item_id,
            "instruction": "покороче", "provider": "nope", "model": ""
        }),
    );
    assert_eq!(err["code"], "E_VALIDATION");

    // Пустая инструкция.
    let err = invoke_err(
        &webview,
        "ai_refine",
        json!({
            "doc_id": doc_id, "item_id": item_id,
            "instruction": "  ", "provider": "gemini", "model": ""
        }),
    );
    assert_eq!(err["code"], "E_VALIDATION");

    // Нет ключа Gemini — E_AUTH (до сетевых запросов).
    let err = invoke_err(
        &webview,
        "ai_refine",
        json!({
            "doc_id": doc_id, "item_id": item_id,
            "instruction": "покороче", "provider": "gemini", "model": ""
        }),
    );
    assert_eq!(err["code"], "E_AUTH");

    // Reasoning принимается (off) — та же ветка E_AUTH, без ошибки валидации.
    let err = invoke_err(
        &webview,
        "ai_refine",
        json!({
            "doc_id": doc_id, "item_id": item_id,
            "instruction": "покороче", "provider": "gemini", "model": "",
            "reasoning": "off"
        }),
    );
    assert_eq!(err["code"], "E_AUTH");

    // Неизвестный reasoning не роняет команду (fallback на настройку/_auto).
    let err = invoke_err(
        &webview,
        "ai_refine",
        json!({
            "doc_id": doc_id, "item_id": item_id,
            "instruction": "покороче", "provider": "gemini", "model": "",
            "reasoning": "bogus"
        }),
    );
    assert_eq!(err["code"], "E_AUTH");

    // Нет документа — E_NOT_FOUND.
    let err = invoke_err(
        &webview,
        "ai_refine",
        json!({
            "doc_id": 999, "item_id": item_id,
            "instruction": "x", "provider": "gemini", "model": ""
        }),
    );
    assert_eq!(err["code"], "E_NOT_FOUND");

    // Нет item'а — E_NOT_FOUND.
    let err = invoke_err(
        &webview,
        "ai_refine",
        json!({
            "doc_id": doc_id, "item_id": 999,
            "instruction": "x", "provider": "gemini", "model": ""
        }),
    );
    assert_eq!(err["code"], "E_NOT_FOUND");

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn manual_mode_reparse_preserves_path_and_allows_save() {
    let dir = temp_dir("manual-reparse");
    let file = write_rpy(&dir, "mixed.rpy", FIXTURE);
    let (_app, webview) = build_app(None);

    // Первый open в direct, затем повторный open с другим mode_hint (как в Manual-диалоге).
    let first: Value = invoke_ok(
        &webview,
        "doc_open",
        json!({ "path": file.to_string_lossy(), "mode_hint": "direct" }),
    );
    let doc_id = first["doc_id"].as_u64().unwrap();
    let second: Value = invoke_ok(
        &webview,
        "doc_open",
        json!({ "path": file.to_string_lossy(), "mode_hint": "translate" }),
    );
    assert_eq!(second["doc_id"].as_u64().unwrap(), doc_id);
    assert_eq!(second["mode"], "translate");
    assert_eq!(
        PathBuf::from(second["meta"]["path"].as_str().unwrap()),
        file
    );
    assert_eq!(
        PathBuf::from(second["meta"]["output_path"].as_str().unwrap()),
        file
    );

    // Сохранение после смены режима должно успешно писать в тот же файл.
    let saved: Value = invoke_ok(&webview, "doc_save", json!({ "doc_id": doc_id }));
    assert!(saved["changed_lines"].is_u64());

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn retr_settings_defaults_graphite_and_d6_logo() {
    let dir = temp_dir("retr-settings-defaults");
    let (_app, webview) = build_app(Some(dir.clone()));

    let s: Value = invoke_ok(&webview, "settings_get", Value::Null);
    assert_eq!(s["settings"]["theme"], "graphite");
    assert_eq!(s["settings"]["logo_variant"], "d6");
    assert_eq!(s["settings"]["default_tl_language"], "russian");

    let patched: Value = invoke_ok(
        &webview,
        "settings_set",
        json!({ "patch": { "theme": "obsidian", "logo_variant": "d3" } }),
    );
    assert_eq!(patched["settings"]["theme"], "obsidian");
    assert_eq!(patched["settings"]["logo_variant"], "d3");

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn retr_stage2_full_ipc_review_merge_bible_rollback_export() {
    let dir = temp_dir("retr-stage2-ipc");
    let game_root = dir.join("my_vn");
    let tl_dir = game_root.join("game/tl/russian");
    std::fs::create_dir_all(&tl_dir).unwrap();
    let tl_file = tl_dir.join("script.rpy");
    std::fs::write(
        &tl_file,
        r#"# script.rpy:10
translate russian start_11111111:

    # s "Good morning, [player]!"
    s ""

# script.rpy:14
translate russian start_22222222:

    # "Welcome to the Literature Club."
    ""

translate russian strings:

    # script.rpy:30
    old "Start Game"
    new ""
"#,
    )
    .unwrap();

    let (_app, webview) = build_app(Some(dir.join("cfg")));

    // 1. Автодетект языков и открытие проекта.
    let detected: Value = invoke_ok(
        &webview,
        "retr_detect_languages",
        json!({ "game_root": game_root.to_string_lossy() }),
    );
    assert_eq!(detected["languages"], json!(["russian"]));
    assert_eq!(detected["recommended_lang"], "russian");

    let opened: Value = invoke_ok(
        &webview,
        "retr_open_project",
        json!({ "game_root": game_root.to_string_lossy(), "target_lang": "russian" }),
    );
    assert_eq!(opened["name"], "my_vn");
    assert_eq!(opened["overview"]["total_entries"], 3);
    assert_eq!(opened["files"].as_array().unwrap().len(), 1);
    let file_id = opened["files"][0]["id"].as_i64().unwrap();

    // Проект появился в списке недавних с живой сводкой.
    let recents: Value = invoke_ok(&webview, "retr_list_recent_projects", Value::Null);
    assert_eq!(recents.as_array().unwrap().len(), 1);
    assert_eq!(recents[0]["overview"]["total_entries"], 3);

    // 2. Выборка строк и FTS5 поиск.
    let entries: Value = invoke_ok(
        &webview,
        "retr_query_entries",
        json!({ "filter": { "file_id": file_id, "only_staged": false, "only_conflicts": false, "only_qa_issues": false, "only_bookmarked": false } }),
    );
    let rows = entries.as_array().unwrap();
    assert_eq!(rows.len(), 3);
    let e0 = rows[0]["id"].as_i64().unwrap();
    let e1 = rows[1]["id"].as_i64().unwrap();
    let e2 = rows[2]["id"].as_i64().unwrap();

    let fts: Value = invoke_ok(
        &webview,
        "retr_search_entries",
        json!({ "query": "Literature", "limit": 20 }),
    );
    assert_eq!(fts.as_array().unwrap().len(), 1);
    assert_eq!(fts[0]["id"].as_i64().unwrap(), e1);

    // 3. Staging: e0 — с QA-ошибкой (потерян [player]), e1 — чистая, e2 — чистая.
    let staged: Value = invoke_ok(
        &webview,
        "retr_stage_edits",
        json!({
            "edits": [
                { "entry_id": e0, "proposed_text": "Доброе утро!", "expected_rev": 1, "reason": "draft" },
                { "entry_id": e1, "proposed_text": "Добро пожаловать в Литературный клуб.", "expected_rev": 1, "reason": "ok" },
                { "entry_id": e2, "proposed_text": "Начать игру", "expected_rev": 1, "reason": "ui" }
            ],
            "driver_kind": "builtin_api",
            "model": "test-model",
            "summary": "stage test"
        }),
    );
    assert_eq!(staged["error_count"], 1);

    // Accept Clean → Draft пропускает e0 (QA error), принимает e1 и e2 строго в `draft`.
    let merged: Value = invoke_ok(
        &webview,
        "retr_accept_scope",
        json!({ "scope": { "kind": "all" }, "clean_only": true }),
    );
    assert_eq!(merged["report"]["accepted_count"], 2);
    assert_eq!(merged["report"]["skipped_qa"], 1);
    assert_eq!(merged["overview"]["draft_count"], 2);
    assert_eq!(merged["overview"]["approved_count"], 0);
    let cp_merge = merged["report"]["checkpoint_id"].as_i64().unwrap();

    // Ручная правка e0 + закладка + approve.
    let upd: Value = invoke_ok(
        &webview,
        "retr_update_entry",
        json!({ "entry_id": e0, "new_text": "Доброе утро, [player]!", "review_status": null }),
    );
    assert_eq!(upd["entry"]["qa_status"], "ok");
    let bm: Value = invoke_ok(
        &webview,
        "retr_set_bookmarked",
        json!({ "entry_id": e0, "bookmarked": true }),
    );
    assert_eq!(bm["bookmarked"], true);
    let ov_app: Value = invoke_ok(
        &webview,
        "retr_approve_entries",
        json!({ "entry_ids": [e0] }),
    );
    assert_eq!(ov_app["approved_count"], 1);

    // 4. Библия: правила, персонажи, глоссарий, удаление и откат.
    let b1: Value = invoke_ok(
        &webview,
        "retr_update_style_rules",
        json!({ "rules_md": "Используйте букву ё." }),
    );
    assert_eq!(b1["bible"]["style_rules_md"], "Используйте букву ё.");

    let b2: Value = invoke_ok(
        &webview,
        "retr_upsert_character",
        json!({
            "card": {
                "tag": "s",
                "original_name": "Sayori",
                "translated_name": "Сайори",
                "gender": "f",
                "speech_style": "живая",
                "addressing": { "mc": "ты" },
                "notes": null
            }
        }),
    );
    assert_eq!(b2["bible"]["characters"].as_array().unwrap().len(), 1);

    let b3: Value = invoke_ok(
        &webview,
        "retr_upsert_glossary_term",
        json!({
            "term": {
                "source_term": "Literature Club",
                "target_term": "Литературный клуб",
                "case_sensitive": false,
                "forbidden": ["Клуб литературы"],
                "notes": null
            }
        }),
    );
    assert_eq!(b3["bible"]["glossary"].as_array().unwrap().len(), 1);

    let b_del: Value = invoke_ok(&webview, "retr_delete_character", json!({ "tag": "s" }));
    assert!(b_del["bible"]["characters"].as_array().unwrap().is_empty());
    let cp_del_char = b_del["checkpoint_id"].as_i64().unwrap();
    // Откат удаления восстанавливает персонажа!
    invoke_ok::<Value>(
        &webview,
        "retr_rollback_checkpoint",
        json!({ "checkpoint_id": cp_del_char }),
    );
    let bible_after_rb: Value = invoke_ok(&webview, "retr_get_bible", Value::Null);
    assert_eq!(bible_after_rb["characters"].as_array().unwrap().len(), 1);

    // 5. Экспорт в tl/ и tripwire внешней модификации.
    let exp: Value = invoke_ok(
        &webview,
        "retr_export_tl",
        json!({ "force_overwrite_external": false }),
    );
    assert_eq!(exp["report"]["files_exported"], 1);
    assert_eq!(exp["overview"]["dirty_files_count"], 0);
    let disk = std::fs::read_to_string(&tl_file).unwrap();
    assert!(disk.contains("s \"Доброе утро, [player]!\""));
    assert!(disk.contains("\"Добро пожаловать в Литературный клуб.\""));

    // Откат мерджа e1/e2.
    let rb: Value = invoke_ok(
        &webview,
        "retr_rollback_checkpoint",
        json!({ "checkpoint_id": cp_merge }),
    );
    assert_eq!(rb["restored_count"], 2);

    // TM lookup на e0.
    let tm: Value = invoke_ok(
        &webview,
        "retr_find_tm_exact",
        json!({ "original_text": "Good morning, [player]!" }),
    );
    assert_eq!(tm["translated_text"], "Доброе утро, [player]!");

    // Tripwire: правим файл снаружи → экспорт возвращает E_CONFLICT без force.
    std::fs::write(&tl_file, format!("{disk}\n# external edit\n")).unwrap();
    let err = invoke_err(
        &webview,
        "retr_export_tl",
        json!({ "force_overwrite_external": false }),
    );
    assert_eq!(err["code"], "E_CONFLICT");

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn retr_stage3_endpoints_qa_rules_and_multi_sessions_ipc() {
    let dir = temp_dir("retr-stage3-ipc");
    let game_root = dir.join("vn_s3");
    let tl_dir = game_root.join("game/tl/russian");
    std::fs::create_dir_all(&tl_dir).unwrap();
    std::fs::write(
        tl_dir.join("script.rpy"),
        r#"translate russian strings:

    old "Save"
    new "Сохранить текущую игру сейчас немедленно"
"#,
    )
    .unwrap();

    let (_app, webview) = build_app_memory_keys(Some(dir.join("cfg")));

    // 1. API Endpoints CRUD + keyring
    let eps: Value = invoke_ok(
        &webview,
        "retr_endpoint_upsert",
        json!({
            "endpoint": {
                "id": "or",
                "name": "OpenRouter",
                "protocol": "open_ai_compat",
                "base_url": "https://openrouter.ai/api/v1",
                "default_model": "anthropic/claude-sonnet-4",
                "reasoning": "auto",
                "max_concurrency": 2,
                "request_delay_ms": 100
            },
            "api_key": "sk-or-secret-9999"
        }),
    );
    assert_eq!(eps["active_endpoint_id"], "or");
    assert_eq!(eps["endpoints"][0]["key_present"], true);
    assert_eq!(eps["endpoints"][0]["masked_tail"], "...9999");

    // 2. Открываем проект -> строка Save имеет QA Warning QA_LENGTH_OVERFLOW.
    let opened: Value = invoke_ok(
        &webview,
        "retr_open_project",
        json!({ "game_root": game_root.to_string_lossy(), "target_lang": "russian" }),
    );
    assert_eq!(opened["overview"]["qa_warning_count"], 1);

    // Создаём правило подавления length_ratio=12.0 -> QA warning исчезает!
    let rule_res: Value = invoke_ok(
        &webview,
        "retr_upsert_qa_rule",
        json!({
            "rule": {
                "qa_code": "QA_LENGTH_OVERFLOW",
                "scope": "project",
                "scope_value": null,
                "pattern_type": "length_ratio",
                "pattern_value": "12.0",
                "reason": "Широкие кнопки",
                "enabled": true
            }
        }),
    );
    assert_eq!(rule_res["overview"]["qa_warning_count"], 0);
    assert_eq!(rule_res["rules"].as_array().unwrap().len(), 1);

    // 3. Мульти-сессии чата внутри проекта
    let s1: Value = invoke_ok(
        &webview,
        "retr_create_session",
        json!({ "title": "Акт 1", "driver_kind": "builtin_api", "profile_id": "or", "model": null }),
    );
    let s2: Value = invoke_ok(
        &webview,
        "retr_create_session",
        json!({ "title": "Сборка Библии", "driver_kind": "builtin_api", "profile_id": "or", "model": null }),
    );
    let list: Value = invoke_ok(&webview, "retr_list_sessions", Value::Null);
    assert_eq!(list.as_array().unwrap().len(), 2);

    let renamed: Value = invoke_ok(
        &webview,
        "retr_rename_session",
        json!({ "session_id": s1["id"], "title": "Акт 1 — Финал" }),
    );
    assert_eq!(renamed["title"], "Акт 1 — Финал");

    // 4. Предпросмотр/редактирование/удаление сообщений чата (без отправки к внешнему API)
    let sid = s1["id"].as_i64().unwrap();
    let msg_id = {
        let st = _app.state::<retr_app_lib::AppState>();
        let guard = st.retr.lock().unwrap();
        let proj = guard.as_ref().unwrap();
        let m1 = proj
            .db
            .append_chat_message(sid, None, "user", "Первое сообщение", None, None)
            .unwrap();
        proj.db
            .append_chat_message(sid, None, "assistant", "Ответ агента", None, None)
            .unwrap();
        m1.id
    };
    let preview: Value = invoke_ok(
        &webview,
        "retr_preview_message_rewind",
        json!({ "session_id": sid, "message_id": msg_id, "mode": "edit" }),
    );
    assert_eq!(preview["deleted_messages_count"], 1);
    assert_eq!(preview["pending_staged_count"], 0);

    let edited: Value = invoke_ok(
        &webview,
        "retr_edit_chat_message",
        json!({
            "session_id": sid,
            "message_id": msg_id,
            "new_content": "Исправленное сообщение",
            "discard_staged": false,
            "resend": false,
            "endpoint_id": null,
            "model": null
        }),
    );
    assert_eq!(edited["deleted_messages"], 1);
    assert_eq!(edited["messages"].as_array().unwrap().len(), 1);
    assert_eq!(edited["messages"][0]["content"], "Исправленное сообщение");

    let del_msg: Value = invoke_ok(
        &webview,
        "retr_delete_chat_message",
        json!({ "session_id": sid, "message_id": msg_id, "discard_staged": true }),
    );
    assert_eq!(del_msg["deleted_messages"], 1);
    assert_eq!(del_msg["messages"].as_array().unwrap().len(), 0);

    let deleted: Value = invoke_ok(
        &webview,
        "retr_delete_session",
        json!({ "session_id": s2["id"] }),
    );
    assert_eq!(deleted, true);

    std::fs::remove_dir_all(&dir).ok();
}
