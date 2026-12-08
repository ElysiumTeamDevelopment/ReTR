//! Команды документов (ARCH §5.1).

use std::collections::HashMap;
use std::path::PathBuf;

use rpy_core::{
    apply_edit, delete_line, detect_mode_text, find_next, insert_line, replace_all, replace_one,
    DocId, Document, ItemId, Mode, ParseOptions, SearchOptions,
};
use serde::Serialize;
use tauri::{AppHandle, Runtime, State};

use crate::error::AppError;
use crate::session::DocEntry;
use crate::settings::ModeMethod;
use crate::undo::UndoOp;
use crate::{lock, AppState};

use super::{emit_doc_meta, meta_of, DocMeta, EmptyOk};

#[derive(Debug, Serialize)]
pub struct OpenOk {
    pub doc_id: DocId,
    pub mode: Mode,
    pub detected_mode: Mode,
    pub needs_mode_selection: bool,
    pub meta: DocMeta,
}

#[derive(Debug, Serialize)]
pub struct CloseOk {
    pub closed: bool,
    pub was_modified: bool,
}

#[derive(Debug, Serialize)]
pub struct SnapshotOk {
    pub meta: DocMeta,
    pub items: Vec<rpy_core::Item>,
}

#[derive(Debug, Serialize)]
pub struct SaveReport {
    pub changed_lines: usize,
}

#[derive(Debug, Serialize)]
pub struct SaveAllEntry {
    pub doc_id: DocId,
    pub ok: bool,
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct EditOk {
    pub warnings: Vec<String>,
    pub item: rpy_core::Item,
}

#[derive(Debug, Serialize)]
pub struct RevertOk {
    pub reverted: usize,
    pub items: Vec<rpy_core::Item>,
}

#[derive(Debug, Serialize)]
pub struct MarkerOk {
    pub has_marker: bool,
}

#[derive(Debug, Serialize)]
pub struct ClearMarkersOk {
    pub removed: usize,
}

#[derive(Debug, Serialize)]
pub struct NextItemOk {
    pub item_id: Option<ItemId>,
}

#[derive(Debug, Serialize)]
pub struct ReplaceOneOk {
    pub replaced: usize,
    pub next_item_id: Option<ItemId>,
    pub item: rpy_core::Item,
}

#[derive(Debug, Serialize)]
pub struct ReplaceAllOk {
    pub total: usize,
    pub items_changed: Vec<ItemId>,
}

#[derive(Debug, Serialize)]
pub struct InsertOk {
    pub item_id: ItemId,
    pub item: rpy_core::Item,
}

#[derive(Debug, Serialize)]
pub struct DeleteLinesOk {
    pub deleted: usize,
}

#[derive(Debug, Serialize)]
pub struct SetMarkersOk {
    pub changed: usize,
}

#[derive(Debug, Serialize)]
pub struct UndoOk {
    pub applied: Option<String>,
    pub items_changed: Vec<ItemId>,
}

fn not_found(doc_id: DocId) -> AppError {
    AppError::NotFound(format!("document {doc_id} not found"))
}

fn opts(regex: bool, case_sensitive: bool) -> SearchOptions {
    SearchOptions {
        regex,
        case_sensitive,
    }
}

/// Открытие файла (используется командой и CLI-аргументами при старте).
pub fn open_document<R: Runtime>(
    app: &AppHandle<R>,
    st: &AppState,
    path: PathBuf,
    mode_hint: Option<&str>,
) -> Result<OpenOk, AppError> {
    if !path.is_file() {
        return Err(AppError::NotFound(format!(
            "file not found: {}",
            path.display()
        )));
    }
    let bytes = std::fs::read(&path)?;
    let text = String::from_utf8(bytes)
        .map_err(|e| AppError::Parse(format!("{} is not valid UTF-8: {e}", path.display())))?;
    let detected = detect_mode_text(&text);
    let hinted = match mode_hint {
        None | Some("auto") => None,
        Some("direct") => Some(Mode::Direct),
        Some("translate") => Some(Mode::Translate),
        Some(other) => return Err(AppError::Validation(format!("invalid mode_hint: {other}"))),
    };

    let mut session = lock(&st.session);
    let settings = lock(&st.settings);

    // Дедупликация уже открытых (фронт шлёт повторный вызов с выбором режима).
    if let Some(existing) = session.find_by_path(&path) {
        let reparse_mode = hinted.filter(|m| session.get(existing).unwrap().doc.mode != *m);
        if let Some(mode) = reparse_mode {
            let allow_empty = settings.get().allow_empty_strings;
            let id = existing;
            let (prev_path, prev_output_path) = {
                let prev = session.get(existing).unwrap();
                (prev.doc.path.clone(), prev.doc.output_path.clone())
            };
            let mut doc = Document::from_text(
                &text,
                mode,
                ParseOptions {
                    allow_empty_strings: allow_empty,
                },
            );
            doc.path = prev_path;
            doc.output_path = prev_output_path;
            fill_languages(&mut doc, &settings);
            doc.id = id;
            let entry = session.get_mut(existing).unwrap();
            entry.doc = doc;
            entry.undo = crate::undo::UndoStack::new();
        }
        session.set_active(existing);
        let entry = session.get(existing).unwrap();
        let ok = OpenOk {
            doc_id: existing,
            mode: entry.doc.mode,
            detected_mode: detected,
            needs_mode_selection: false,
            meta: meta_of(entry),
        };
        emit_doc_meta(app, entry);
        return Ok(ok);
    }

    // method=manual + hint=auto: открыть в детектированном, фронт покажет диалог.
    let (mode, needs_mode_selection) = match hinted {
        Some(m) => (m, false),
        None => match settings.get().mode_selection_method {
            Some(ModeMethod::Manual) => (detected, true),
            _ => (detected, false),
        },
    };

    let mut doc = Document::from_text(
        &text,
        mode,
        ParseOptions {
            allow_empty_strings: settings.get().allow_empty_strings,
        },
    );
    doc.path = path.clone();
    doc.output_path = path;
    fill_languages(&mut doc, &settings);
    drop(settings);

    let id = session.insert(doc);
    let entry = session.get(id).unwrap();
    let ok = OpenOk {
        doc_id: id,
        mode: entry.doc.mode,
        detected_mode: detected,
        needs_mode_selection,
        meta: meta_of(entry),
    };
    emit_doc_meta(app, entry);
    Ok(ok)
}

fn fill_languages(doc: &mut Document, store: &crate::settings::SettingsStore) {
    let s = store.get();
    doc.target_lang = if s.use_detected_target_lang {
        doc.detected_lang
            .clone()
            .or_else(|| Some(s.default_target_language.clone()))
    } else {
        Some(s.default_target_language.clone())
    };
    doc.source_lang = Some(s.default_source_language.clone());
}

#[tauri::command(rename_all = "snake_case")]
pub async fn doc_open<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    path: String,
    mode_hint: Option<String>,
) -> Result<OpenOk, AppError> {
    open_document(&app, &state, PathBuf::from(path), mode_hint.as_deref())
}

#[tauri::command(rename_all = "snake_case")]
pub async fn doc_close(state: State<'_, AppState>, doc_id: DocId) -> Result<CloseOk, AppError> {
    let mut session = lock(&state.session);
    match session.close(doc_id) {
        Some(doc) => Ok(CloseOk {
            closed: true,
            was_modified: doc.modified,
        }),
        None => Ok(CloseOk {
            closed: false,
            was_modified: false,
        }),
    }
}

#[tauri::command(rename_all = "snake_case")]
pub async fn doc_get(
    state: State<'_, AppState>,
    doc_id: DocId,
    offset: Option<usize>,
    limit: Option<usize>,
) -> Result<SnapshotOk, AppError> {
    let session = lock(&state.session);
    let entry = session.get(doc_id).ok_or_else(|| not_found(doc_id))?;
    let items = &entry.doc.items;
    let start = offset.unwrap_or(0).min(items.len());
    let end = match limit {
        Some(l) => (start + l).min(items.len()),
        None => items.len(),
    };
    Ok(SnapshotOk {
        meta: meta_of(entry),
        items: items[start..end].to_vec(),
    })
}

fn count_changed_lines(old: &str, new: &str) -> usize {
    let a: Vec<&str> = old.lines().collect();
    let b: Vec<&str> = new.lines().collect();
    let common = a.len().min(b.len());
    let mut changed = a.len().abs_diff(b.len());
    for i in 0..common {
        if a[i] != b[i] {
            changed += 1;
        }
    }
    changed
}

fn atomic_write(path: &std::path::Path, text: &str) -> Result<(), AppError> {
    let tmp = path.with_extension("tmp");
    std::fs::write(&tmp, text)?;
    std::fs::rename(&tmp, path)?;
    Ok(())
}

/// Запись документа в `output_path`: атомарно, с обновлением initial_text.
fn save_entry(entry: &mut DocEntry) -> Result<SaveReport, AppError> {
    let new_text = entry.doc.to_text();
    let old = std::fs::read_to_string(&entry.doc.output_path).ok();
    let changed_lines = match &old {
        Some(old_text) => count_changed_lines(old_text, &new_text),
        None => new_text.lines().count(),
    };
    atomic_write(&entry.doc.output_path, &new_text)?;
    for item in entry.doc.items.iter_mut() {
        item.initial_text = item.text.clone();
        item.modified = false;
    }
    entry.doc.modified = false;
    Ok(SaveReport { changed_lines })
}

#[tauri::command(rename_all = "snake_case")]
pub async fn doc_save<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    doc_id: DocId,
) -> Result<SaveReport, AppError> {
    let mut session = lock(&state.session);
    let entry = session.get_mut(doc_id).ok_or_else(|| not_found(doc_id))?;
    let report = save_entry(entry)?;
    emit_doc_meta(&app, entry);
    Ok(report)
}

#[tauri::command(rename_all = "snake_case")]
pub async fn doc_save_as<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    doc_id: DocId,
    path: String,
) -> Result<SaveReport, AppError> {
    let new_path = PathBuf::from(path);
    if new_path.as_os_str().is_empty() {
        return Err(AppError::Validation("empty path".to_string()));
    }
    if let Some(parent) = new_path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }
    let mut session = lock(&state.session);
    let entry = session.get_mut(doc_id).ok_or_else(|| not_found(doc_id))?;
    entry.doc.output_path = new_path;
    let report = save_entry(entry)?;
    emit_doc_meta(&app, entry);
    Ok(report)
}

#[tauri::command(rename_all = "snake_case")]
pub async fn doc_save_all<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
) -> Result<Vec<SaveAllEntry>, AppError> {
    let mut session = lock(&state.session);
    let ids: Vec<DocId> = session.order().to_vec();
    let mut results = Vec::new();
    for id in ids {
        let entry = session.get_mut(id).expect("id from order exists");
        match save_entry(entry) {
            Ok(_) => {
                emit_doc_meta(&app, entry);
                results.push(SaveAllEntry {
                    doc_id: id,
                    ok: true,
                    error: None,
                });
            }
            Err(e) => results.push(SaveAllEntry {
                doc_id: id,
                ok: false,
                error: Some(format!("[{}] {e}", e.code())),
            }),
        }
    }
    Ok(results)
}

#[tauri::command(rename_all = "snake_case")]
pub async fn doc_edit_item<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    doc_id: DocId,
    item_id: ItemId,
    text: String,
) -> Result<EditOk, AppError> {
    let mut session = lock(&state.session);
    let entry = session.get_mut(doc_id).ok_or_else(|| not_found(doc_id))?;
    let before = entry
        .doc
        .item(item_id)
        .ok_or(AppError::NotFound(format!("item {item_id} not found")))?
        .text
        .clone();
    if before == text {
        let item = entry.doc.item(item_id).unwrap().clone();
        return Ok(EditOk {
            warnings: Vec::new(),
            item,
        });
    }
    if text.is_empty() && !entry.doc.allow_empty_strings {
        let is_variable = entry
            .doc
            .item(item_id)
            .map(|i| i.kind == rpy_core::ItemKind::Variable)
            .unwrap_or(false);
        if !is_variable {
            return Err(AppError::Validation(
                "empty text is disabled by allow_empty_strings setting".to_string(),
            ));
        }
    }
    let outcome = apply_edit(&mut entry.doc, item_id, &text)?;
    entry.undo.push_edit_text(item_id, before, text);
    let item = entry.doc.item(item_id).unwrap().clone();
    emit_doc_meta(&app, entry);
    Ok(EditOk {
        warnings: outcome.warnings,
        item,
    })
}

fn revert_ids<R: Runtime>(
    app: &AppHandle<R>,
    entry: &mut DocEntry,
    ids: &[ItemId],
) -> Result<RevertOk, AppError> {
    let mut changes = Vec::new();
    for &id in ids {
        let Some(item) = entry.doc.item(id) else {
            continue;
        };
        if !item.modified {
            continue;
        }
        let before = item.text.clone();
        let after = item.initial_text.clone();
        apply_edit(&mut entry.doc, id, &after)?;
        changes.push((id, before, after));
    }
    let reverted = changes.len();
    if !changes.is_empty() {
        entry.undo.push(UndoOp::Replace { changes });
    }
    let items: Vec<rpy_core::Item> = ids
        .iter()
        .filter_map(|&id| entry.doc.item(id).cloned())
        .collect();
    emit_doc_meta(app, entry);
    Ok(RevertOk { reverted, items })
}

#[tauri::command(rename_all = "snake_case")]
pub async fn doc_revert_items<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    doc_id: DocId,
    item_ids: Vec<ItemId>,
) -> Result<RevertOk, AppError> {
    let mut session = lock(&state.session);
    let entry = session.get_mut(doc_id).ok_or_else(|| not_found(doc_id))?;
    revert_ids(&app, entry, &item_ids)
}

#[tauri::command(rename_all = "snake_case")]
pub async fn doc_revert_all<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    doc_id: DocId,
) -> Result<RevertOk, AppError> {
    let mut session = lock(&state.session);
    let entry = session.get_mut(doc_id).ok_or_else(|| not_found(doc_id))?;
    let ids: Vec<ItemId> = entry
        .doc
        .items
        .iter()
        .filter(|i| i.modified)
        .map(|i| i.id)
        .collect();
    revert_ids(&app, entry, &ids)
}

#[tauri::command(rename_all = "snake_case")]
pub async fn doc_toggle_marker<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    doc_id: DocId,
    item_id: ItemId,
) -> Result<MarkerOk, AppError> {
    let mut session = lock(&state.session);
    let entry = session.get_mut(doc_id).ok_or_else(|| not_found(doc_id))?;
    let line = entry
        .doc
        .item(item_id)
        .ok_or(AppError::NotFound(format!("item {item_id} not found")))?
        .line_idx;
    let set = !entry.doc.markers.contains(&line);
    if set {
        entry.doc.markers.insert(line);
    } else {
        entry.doc.markers.remove(&line);
    }
    for item in entry.doc.items.iter_mut() {
        if item.line_idx == line {
            item.has_marker = set;
        }
    }
    entry.doc.modified = true;
    entry.undo.push(UndoOp::ToggleMarker { line, set });
    emit_doc_meta(&app, entry);
    Ok(MarkerOk { has_marker: set })
}

#[tauri::command(rename_all = "snake_case")]
pub async fn doc_clear_markers<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    doc_id: DocId,
) -> Result<ClearMarkersOk, AppError> {
    let mut session = lock(&state.session);
    let entry = session.get_mut(doc_id).ok_or_else(|| not_found(doc_id))?;
    let removed = entry.doc.markers.len();
    if removed > 0 {
        let before = entry.doc.markers.clone();
        entry.doc.markers.clear();
        for item in entry.doc.items.iter_mut() {
            item.has_marker = false;
        }
        entry.doc.modified = true;
        entry.undo.push(UndoOp::ClearMarkers { before });
    }
    emit_doc_meta(&app, entry);
    Ok(ClearMarkersOk { removed })
}

#[tauri::command(rename_all = "snake_case")]
pub async fn doc_next_marker(
    state: State<'_, AppState>,
    doc_id: DocId,
    from_item_id: Option<ItemId>,
) -> Result<NextItemOk, AppError> {
    let session = lock(&state.session);
    let entry = session.get(doc_id).ok_or_else(|| not_found(doc_id))?;
    let items = &entry.doc.items;
    if items.is_empty() {
        return Ok(NextItemOk { item_id: None });
    }
    let start = from_item_id
        .and_then(|id| entry.doc.item_index(id))
        .map(|i| i + 1)
        .unwrap_or(0);
    let n = items.len();
    for off in 0..n {
        let i = (start + off) % n;
        if items[i].has_marker {
            return Ok(NextItemOk {
                item_id: Some(items[i].id),
            });
        }
    }
    Ok(NextItemOk { item_id: None })
}

#[tauri::command(rename_all = "snake_case")]
pub async fn doc_search_next(
    state: State<'_, AppState>,
    doc_id: DocId,
    query: String,
    regex: bool,
    case_sensitive: bool,
    from_item_id: Option<ItemId>,
) -> Result<NextItemOk, AppError> {
    let session = lock(&state.session);
    let entry = session.get(doc_id).ok_or_else(|| not_found(doc_id))?;
    let found = find_next(
        &entry.doc,
        &query,
        &opts(regex, case_sensitive),
        from_item_id,
    )?;
    Ok(NextItemOk { item_id: found })
}

#[tauri::command(rename_all = "snake_case")]
#[allow(clippy::too_many_arguments)]
pub async fn doc_replace<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    doc_id: DocId,
    item_id: ItemId,
    query: String,
    replacement: String,
    regex: bool,
    case_sensitive: bool,
) -> Result<ReplaceOneOk, AppError> {
    let mut session = lock(&state.session);
    let entry = session.get_mut(doc_id).ok_or_else(|| not_found(doc_id))?;
    let before = entry
        .doc
        .item(item_id)
        .ok_or(AppError::NotFound(format!("item {item_id} not found")))?
        .text
        .clone();
    let replaced = replace_one(
        &mut entry.doc,
        item_id,
        &query,
        &replacement,
        &opts(regex, case_sensitive),
    )?;
    if replaced > 0 {
        let after = entry.doc.item(item_id).unwrap().text.clone();
        entry.undo.push(UndoOp::Replace {
            changes: vec![(item_id, before, after)],
        });
    }
    let next = find_next(
        &entry.doc,
        &query,
        &opts(regex, case_sensitive),
        Some(item_id),
    )?;
    let item = entry.doc.item(item_id).unwrap().clone();
    emit_doc_meta(&app, entry);
    Ok(ReplaceOneOk {
        replaced,
        next_item_id: next,
        item,
    })
}

#[tauri::command(rename_all = "snake_case")]
pub async fn doc_replace_all<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    doc_id: DocId,
    query: String,
    replacement: String,
    regex: bool,
    case_sensitive: bool,
) -> Result<ReplaceAllOk, AppError> {
    let mut session = lock(&state.session);
    let entry = session.get_mut(doc_id).ok_or_else(|| not_found(doc_id))?;
    let befores: HashMap<ItemId, String> = entry
        .doc
        .items
        .iter()
        .map(|i| (i.id, i.text.clone()))
        .collect();
    let (total, changed) = replace_all(
        &mut entry.doc,
        &query,
        &replacement,
        &opts(regex, case_sensitive),
    )?;
    if !changed.is_empty() {
        let changes: Vec<(ItemId, String, String)> = changed
            .iter()
            .map(|&id| {
                let after = entry.doc.item(id).unwrap().text.clone();
                (id, befores[&id].clone(), after)
            })
            .collect();
        entry.undo.push(UndoOp::Replace { changes });
    }
    emit_doc_meta(&app, entry);
    Ok(ReplaceAllOk {
        total,
        items_changed: changed,
    })
}

#[tauri::command(rename_all = "snake_case")]
pub async fn doc_insert_line<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    doc_id: DocId,
    after_item_id: Option<ItemId>,
    raw_line: String,
) -> Result<InsertOk, AppError> {
    let mut session = lock(&state.session);
    let entry = session.get_mut(doc_id).ok_or_else(|| not_found(doc_id))?;
    rpy_core::edit::ensure_direct_mode(&entry.doc)?;
    let new_id = insert_line(&mut entry.doc, after_item_id, &raw_line)?;
    let item = entry.doc.item(new_id).unwrap().clone();
    let idx = item.line_idx;
    entry.undo.push(UndoOp::InsertLine {
        idx,
        line: entry.doc.lines[idx].clone(),
        item: item.clone(),
    });
    emit_doc_meta(&app, entry);
    Ok(InsertOk {
        item_id: new_id,
        item,
    })
}

#[tauri::command(rename_all = "snake_case")]
pub async fn doc_delete_line<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    doc_id: DocId,
    item_id: ItemId,
) -> Result<EmptyOk, AppError> {
    let mut session = lock(&state.session);
    let entry = session.get_mut(doc_id).ok_or_else(|| not_found(doc_id))?;
    rpy_core::edit::ensure_direct_mode(&entry.doc)?;
    let item = entry
        .doc
        .item(item_id)
        .ok_or(AppError::NotFound(format!("item {item_id} not found")))?
        .clone();
    let idx = item.line_idx;
    let line = entry
        .doc
        .lines
        .get(idx)
        .cloned()
        .ok_or(AppError::Internal(format!("line {idx} missing")))?;
    delete_line(&mut entry.doc, item_id)?;
    entry.undo.push(UndoOp::DeleteLine { idx, line, item });
    emit_doc_meta(&app, entry);
    Ok(EmptyOk::default())
}

/// Пакетное удаление выделенных строк (одна undo-операция).
#[tauri::command(rename_all = "snake_case")]
pub async fn doc_delete_lines<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    doc_id: DocId,
    item_ids: Vec<ItemId>,
) -> Result<DeleteLinesOk, AppError> {
    let mut session = lock(&state.session);
    let entry = session.get_mut(doc_id).ok_or_else(|| not_found(doc_id))?;
    rpy_core::edit::ensure_direct_mode(&entry.doc)?;

    // Дедупликация с сохранением порядка + валидация до изменений.
    let mut ids: Vec<ItemId> = Vec::new();
    for id in item_ids {
        if ids.contains(&id) {
            continue;
        }
        let item = entry
            .doc
            .item(id)
            .ok_or(AppError::NotFound(format!("item {id} not found")))?;
        if item.line_idx >= entry.doc.lines.len() {
            return Err(AppError::Internal(format!(
                "line {} missing for item {id}",
                item.line_idx
            )));
        }
        ids.push(id);
    }

    let mut deletes = Vec::with_capacity(ids.len());
    for id in ids {
        let item = entry.doc.item(id).expect("validated above").clone();
        let idx = item.line_idx;
        let line = entry.doc.lines[idx].clone();
        delete_line(&mut entry.doc, id)?;
        deletes.push((idx, line, item));
    }
    let deleted = deletes.len();
    if !deletes.is_empty() {
        entry.undo.push(UndoOp::DeleteLines { deletes });
    }
    emit_doc_meta(&app, entry);
    Ok(DeleteLinesOk { deleted })
}

/// Пакетная установка/снятие маркеров на строках выделенных Item
/// (одна undo-операция; меняются только строки, где состояние отличается).
#[tauri::command(rename_all = "snake_case")]
pub async fn doc_set_markers<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    doc_id: DocId,
    item_ids: Vec<ItemId>,
    set: bool,
) -> Result<SetMarkersOk, AppError> {
    let mut session = lock(&state.session);
    let entry = session.get_mut(doc_id).ok_or_else(|| not_found(doc_id))?;

    let mut lines: Vec<usize> = Vec::new();
    for id in item_ids {
        let item = entry
            .doc
            .item(id)
            .ok_or(AppError::NotFound(format!("item {id} not found")))?;
        if !lines.contains(&item.line_idx) {
            lines.push(item.line_idx);
        }
    }

    let mut changes = Vec::new();
    for line in lines {
        if entry.doc.markers.contains(&line) == set {
            continue;
        }
        if set {
            entry.doc.markers.insert(line);
        } else {
            entry.doc.markers.remove(&line);
        }
        for item in entry.doc.items.iter_mut() {
            if item.line_idx == line {
                item.has_marker = set;
            }
        }
        changes.push((line, set));
    }
    let changed = changes.len();
    if !changes.is_empty() {
        entry.doc.modified = true;
        entry.undo.push(UndoOp::SetMarkers { changes });
    }
    emit_doc_meta(&app, entry);
    Ok(SetMarkersOk { changed })
}

#[tauri::command(rename_all = "snake_case")]
pub async fn doc_undo<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    doc_id: DocId,
) -> Result<UndoOk, AppError> {
    let mut session = lock(&state.session);
    let entry = session.get_mut(doc_id).ok_or_else(|| not_found(doc_id))?;
    match entry.undo.undo(&mut entry.doc) {
        Some((name, ids)) => {
            emit_doc_meta(&app, entry);
            Ok(UndoOk {
                applied: Some(name),
                items_changed: ids,
            })
        }
        None => Ok(UndoOk {
            applied: None,
            items_changed: Vec::new(),
        }),
    }
}

#[tauri::command(rename_all = "snake_case")]
pub async fn doc_redo<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    doc_id: DocId,
) -> Result<UndoOk, AppError> {
    let mut session = lock(&state.session);
    let entry = session.get_mut(doc_id).ok_or_else(|| not_found(doc_id))?;
    match entry.undo.redo(&mut entry.doc) {
        Some((name, ids)) => {
            emit_doc_meta(&app, entry);
            Ok(UndoOk {
                applied: Some(name),
                items_changed: ids,
            })
        }
        None => Ok(UndoOk {
            applied: None,
            items_changed: Vec::new(),
        }),
    }
}
