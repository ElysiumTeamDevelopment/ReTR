//! Команды приложения: информация для About-диалога (Фаза 5).

use serde::Serialize;
use tauri::Manager;

use crate::error::AppError;
use crate::sidecar;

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
