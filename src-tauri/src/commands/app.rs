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
