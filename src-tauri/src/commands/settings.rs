//! Команды настроек (ARCH §5.5, pull-модель) и API-ключей (keyring, ARCH §6.6).

use serde::Serialize;
use tauri::State;

use crate::error::AppError;
use crate::keystore;
use crate::settings::Settings;
use crate::{lock, AppState};

use super::EmptyOk;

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
pub async fn settings_set(
    state: State<'_, AppState>,
    patch: serde_json::Value,
) -> Result<SettingsOk, AppError> {
    let base_url_changed = patch.get("openai_base_url").is_some();
    let settings = {
        let mut store = lock(&state.settings);
        store.patch(patch)?.clone()
    };
    if base_url_changed {
        invalidate_models_cache(&state, "openai_compat");
    }
    Ok(SettingsOk { settings })
}

fn validate_key_provider(provider: &str) -> Result<(), AppError> {
    if !keystore::is_known_provider(provider) {
        return Err(AppError::Validation(format!(
            "unknown provider: {provider}"
        )));
    }
    Ok(())
}

fn invalidate_models_cache(state: &AppState, provider: &str) {
    lock(&state.model_cache).remove(provider);
}

/// Сохранение ключа — только в keyring (никогда в JSON/лог).
#[tauri::command(rename_all = "snake_case")]
pub async fn apikey_set(
    state: State<'_, AppState>,
    provider: String,
    key: String,
) -> Result<EmptyOk, AppError> {
    validate_key_provider(&provider)?;
    let key = key.trim();
    if key.is_empty() {
        return Err(AppError::Validation("empty API key".to_string()));
    }
    state.keys.set(&provider, key)?;
    invalidate_models_cache(&state, &provider);
    tracing::info!(provider, "API key stored in keychain");
    Ok(EmptyOk {})
}

#[derive(Debug, Serialize)]
pub struct ApiKeyStatusOk {
    pub present: bool,
    pub masked_tail: Option<String>,
}

#[tauri::command(rename_all = "snake_case")]
pub async fn apikey_status(
    state: State<'_, AppState>,
    provider: String,
) -> Result<ApiKeyStatusOk, AppError> {
    if !keystore::is_known_provider(&provider) {
        return Err(AppError::Validation(format!(
            "unknown provider: {provider}"
        )));
    }
    match state.keys.get(&provider)? {
        Some(key) => Ok(ApiKeyStatusOk {
            present: true,
            masked_tail: Some(keystore::mask_key_tail(&key)),
        }),
        None => Ok(ApiKeyStatusOk {
            present: false,
            masked_tail: None,
        }),
    }
}

#[tauri::command(rename_all = "snake_case")]
pub async fn apikey_delete(
    state: State<'_, AppState>,
    provider: String,
) -> Result<EmptyOk, AppError> {
    validate_key_provider(&provider)?;
    state.keys.delete(&provider)?;
    invalidate_models_cache(&state, &provider);
    tracing::info!(provider, "API key deleted from keychain");
    Ok(EmptyOk {})
}
