//! Команды настроек (JSON в app config dir, pull-модель).

use serde::Serialize;
use tauri::State;

use crate::error::AppError;
use crate::settings::Settings;
use crate::{lock, AppState};

#[derive(Debug, Serialize)]
pub struct SettingsOk {
    pub settings: Settings,
}

#[tauri::command(rename_all = "snake_case")]
pub async fn settings_get(state: State<'_, AppState>) -> Result<SettingsOk, AppError> {
    let store = lock(&state.settings);
    Ok(SettingsOk {
        settings: store.get().clone(),
    })
}

#[tauri::command(rename_all = "snake_case")]
pub async fn settings_set<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    state: State<'_, AppState>,
    patch: serde_json::Value,
) -> Result<SettingsOk, AppError> {
    let settings = {
        let mut store = lock(&state.settings);
        store.patch(patch)?.clone()
    };
    crate::icon::apply_window_icon_from_settings(&app, &settings);
    Ok(SettingsOk { settings })
}
