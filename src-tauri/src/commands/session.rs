//! Команды сессии (ARCH §5.2) и выход.

use rpy_core::DocId;
use serde::Serialize;
use tauri::{AppHandle, Runtime, State};

use crate::error::AppError;
use crate::{lock, AppState};

use super::EmptyOk;

#[derive(Debug, Serialize)]
pub struct SessionStateOk {
    pub tabs: Vec<crate::session::TabInfo>,
    pub active: Option<DocId>,
}

#[tauri::command(rename_all = "snake_case")]
pub async fn session_state(state: State<'_, AppState>) -> Result<SessionStateOk, AppError> {
    let session = lock(&state.session);
    Ok(SessionStateOk {
        tabs: session.tabs(),
        active: session.active(),
    })
}

#[tauri::command(rename_all = "snake_case")]
pub async fn session_set_active(
    state: State<'_, AppState>,
    doc_id: DocId,
) -> Result<EmptyOk, AppError> {
    let mut session = lock(&state.session);
    if !session.set_active(doc_id) {
        return Err(AppError::NotFound(format!("document {doc_id} not found")));
    }
    Ok(EmptyOk::default())
}

#[tauri::command(rename_all = "snake_case")]
pub async fn session_reorder(
    state: State<'_, AppState>,
    doc_ids: Vec<DocId>,
) -> Result<EmptyOk, AppError> {
    let mut session = lock(&state.session);
    session.reorder(&doc_ids);
    Ok(EmptyOk::default())
}

/// Выход из приложения (после подтверждений на фронте).
#[tauri::command(rename_all = "snake_case")]
pub async fn app_exit<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
) -> Result<(), AppError> {
    state
        .exiting
        .store(true, std::sync::atomic::Ordering::SeqCst);
    app.exit(0);
    Ok(())
}
