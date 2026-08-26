//! Команды перевода (ARCH §5.4): статическая таблица языков, одиночный
//! Google Translate, batch-перевод job'ом с отменой и точечными событиями
//! `job://item_updated` (batch AI через LLM — Фаза 6).

use std::time::Duration;

use rpy_ai::batch::{self, BatchItem, BatchOptions};
use rpy_ai::gtranslate::{self, GoogleTranslate};
use rpy_ai::provider::TranslateProvider;
use rpy_core::{apply_edit, DocId, ItemId};
use serde::Serialize;
use tauri::{AppHandle, Manager, Runtime, State};

use crate::error::AppError;
use crate::jobs::{self, JobId};
use crate::undo::UndoOp;
use crate::{lock, AppState};

use super::EmptyOk;

#[derive(Debug, Serialize)]
pub struct LanguagesOk {
    pub languages: Vec<gtranslate::Language>,
}

#[tauri::command(rename_all = "snake_case")]
pub async fn translate_languages() -> Result<LanguagesOk, AppError> {
    Ok(LanguagesOk {
        languages: gtranslate::languages(),
    })
}

#[derive(Debug, Serialize)]
pub struct TranslateTextOk {
    pub translation: String,
}

#[tauri::command(rename_all = "snake_case")]
pub async fn translate_text(
    state: State<'_, AppState>,
    text: String,
    source: String,
    target: String,
) -> Result<TranslateTextOk, AppError> {
    if text.trim().is_empty() {
        return Err(AppError::Validation("empty text".to_string()));
    }
    if target.trim().is_empty() {
        return Err(AppError::Validation("empty target language".to_string()));
    }
    let delay_ms = lock(&state.settings).get().batch_delay_ms.max(1) as u64;
    let gt = GoogleTranslate::new().with_request_delay(Duration::from_millis(delay_ms));
    let translation = gt.translate(&text, &source, &target).await?;
    Ok(TranslateTextOk { translation })
}

#[derive(Debug, Serialize)]
pub struct BatchOk {
    pub job_id: JobId,
}

/// Batch-перевод выбранных строк через Google Translate (scope 0.99).
/// Возвращает `job_id`; прогресс — `job://progress`, каждая переведённая
/// строка — `job://item_updated`, итог — `job://finished` с отчётом.
#[tauri::command(rename_all = "snake_case")]
pub async fn translate_batch<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    doc_id: DocId,
    item_ids: Vec<ItemId>,
    source: String,
    target: String,
) -> Result<BatchOk, AppError> {
    if item_ids.is_empty() {
        return Err(AppError::Validation("empty item_ids".to_string()));
    }
    if target.trim().is_empty() {
        return Err(AppError::Validation("empty target language".to_string()));
    }
    // Снапшот строк под замком (без удержания на время сетевых запросов).
    let (items, delay_ms) = {
        let session = lock(&state.session);
        let entry = session
            .get(doc_id)
            .ok_or_else(|| AppError::NotFound(format!("document {doc_id} not found")))?;
        let doc = &entry.doc;
        let mut seen = std::collections::HashSet::new();
        let mut items = Vec::with_capacity(item_ids.len());
        for id in item_ids {
            if !seen.insert(id) {
                continue;
            }
            let item = doc
                .item(id)
                .ok_or_else(|| AppError::NotFound(format!("item {id} not found")))?;
            items.push(BatchItem {
                id,
                text: item.text.clone(),
                // translate-режим: переменные сверяются с оригиналом.
                vars_source: item.original.as_ref().map(|o| o.text.clone()),
            });
        }
        let delay = lock(&state.settings).get().batch_delay_ms.max(1) as u64;
        (items, delay)
    };
    let (job_id, token) = lock(&state.jobs).start();
    let app2 = app.clone();
    tauri::async_runtime::spawn(async move {
        let gt = GoogleTranslate::new().with_request_delay(Duration::from_millis(delay_ms));
        let changes: std::sync::Arc<std::sync::Mutex<Vec<(ItemId, String, String)>>> =
            std::sync::Arc::default();
        let app3 = app2.clone();
        let changes_cb = changes.clone();
        let report = batch::run_batch(
            items,
            &BatchOptions { delay_ms },
            token.clone(),
            {
                let source = source.clone();
                let target = target.clone();
                move |text: String| {
                    let gt = gt.clone();
                    let source = source.clone();
                    let target = target.clone();
                    async move { gt.translate(&text, &source, &target).await }
                }
            },
            |done, total| jobs::emit_progress(&app3, job_id, done, total, None),
            |item_id, new_text| {
                let state = app3.state::<AppState>();
                let mut session = lock(&state.session);
                let Some(entry) = session.get_mut(doc_id) else {
                    tracing::warn!(doc_id, "batch: document closed during translation");
                    return;
                };
                let Some(before) = entry.doc.item(item_id).map(|i| i.text.clone()) else {
                    return;
                };
                match apply_edit(&mut entry.doc, item_id, &new_text) {
                    Ok(_) => {
                        lock(&changes_cb).push((item_id, before, new_text.clone()));
                        jobs::emit_item_updated(&app3, job_id, doc_id, item_id, new_text);
                    }
                    Err(e) => tracing::warn!(item_id, "batch: apply_edit failed: {e}"),
                }
            },
        )
        .await;
        // Undo всего batch'а — одна операция Replace.
        let undo_changes = std::sync::Arc::try_unwrap(changes)
            .map(|m| m.into_inner().unwrap_or_else(|e| e.into_inner()))
            .unwrap_or_default();
        if !undo_changes.is_empty() {
            let state = app2.state::<AppState>();
            let mut session = lock(&state.session);
            if let Some(entry) = session.get_mut(doc_id) {
                entry.doc.modified = true;
                entry.undo.push(UndoOp::Replace {
                    changes: undo_changes,
                });
                super::emit_doc_meta(&app2, entry);
            }
        }
        let cancelled = report.cancelled;
        let value = serde_json::to_value(&report).ok();
        jobs::emit_finished(&app2, job_id, cancelled, value);
        lock(&app2.state::<AppState>().jobs).finish(job_id);
        tracing::info!(
            job_id,
            success = report.success,
            errors = report.errors,
            warnings = report.warnings,
            "translate batch finished"
        );
    });
    Ok(BatchOk { job_id })
}

#[tauri::command(rename_all = "snake_case")]
pub async fn translate_batch_cancel(
    state: State<'_, AppState>,
    job_id: JobId,
) -> Result<EmptyOk, AppError> {
    lock(&state.jobs).cancel(job_id);
    Ok(EmptyOk {})
}
