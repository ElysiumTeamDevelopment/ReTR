//! Команды приложения: информация об окружении и контролируемый выход.

use std::sync::atomic::Ordering;

use serde::Serialize;
use tauri::{Manager, State};

use crate::error::AppError;
use crate::{lock, sidecar, AppState};

use super::EmptyOk;

#[derive(Debug, Serialize)]
pub struct AboutOk {
    pub name: String,
    pub version: String,
    pub log_dir: Option<String>,
    pub config_dir: Option<String>,
    pub unrpyc_available: bool,
}

#[tauri::command(rename_all = "snake_case")]
pub async fn app_about<R: tauri::Runtime>(app: tauri::AppHandle<R>) -> Result<AboutOk, AppError> {
    let name = app.package_info().name.clone();
    let version = app.package_info().version.to_string();
    Ok(AboutOk {
        name,
        version,
        log_dir: app
            .path()
            .app_log_dir()
            .ok()
            .map(|p| p.to_string_lossy().into_owned()),
        config_dir: app
            .path()
            .app_config_dir()
            .ok()
            .map(|p| p.to_string_lossy().into_owned()),
        unrpyc_available: sidecar::unrpyc_available(),
    })
}

/// Подтверждённый пользователем выход из приложения: отменяет активные задачи и закрывает окно.
#[tauri::command(rename_all = "snake_case")]
pub async fn app_exit<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    state: State<'_, AppState>,
) -> Result<EmptyOk, AppError> {
    state.exiting.store(true, Ordering::SeqCst);
    for (_, token) in lock(&state.chat_cancels).drain() {
        token.cancel();
    }
    for (_, token) in lock(&state.batch_cancels).drain() {
        token.cancel();
    }
    for (_, token) in lock(&state.harness_auth_cancels).drain() {
        token.cancel();
    }
    app.exit(0);
    Ok(EmptyOk {})
}

/// Синхронизирует счётчики несохранённых черновиков и активных записей редактора для защиты выхода (R6).
#[tauri::command(rename_all = "snake_case")]
pub async fn app_set_unsaved_state(
    state: State<'_, AppState>,
    unsaved_drafts: usize,
    pending_saves: usize,
) -> Result<EmptyOk, AppError> {
    state.unsaved_drafts.store(unsaved_drafts, Ordering::SeqCst);
    state.pending_saves.store(pending_saves, Ordering::SeqCst);
    Ok(EmptyOk {})
}

/// Устанавливает значок главного окна Tauri (`carbon` / `index` / `obsidian` / `elysium`).
#[tauri::command(rename_all = "snake_case")]
pub async fn app_set_window_icon<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    variant: String,
) -> Result<EmptyOk, AppError> {
    let parsed = crate::icon::parse_explicit_variant(&variant)
        .ok_or_else(|| AppError::Validation(format!("unknown icon variant: {variant}")))?;
    if let Some(window) = app.get_webview_window("main") {
        crate::icon::apply_window_icon_variant(&window, parsed);
    }
    Ok(EmptyOk {})
}
