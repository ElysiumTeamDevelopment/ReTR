//! rpy-app: Tauri-бэкенд rpyEdit (ARCH §1, §5, §6).

pub mod commands;
pub mod error;
pub mod jobs;
pub mod keystore;
pub mod prepare;
pub mod session;
pub mod settings;
pub mod sidecar;
pub mod undo;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard};
use std::time::Instant;

use tauri::{Emitter, Manager};
use tracing_subscriber::fmt;
use tracing_subscriber::layer::SubscriberExt;
use tracing_subscriber::util::SubscriberInitExt;
use tracing_subscriber::EnvFilter;

pub struct AppState {
    pub session: Mutex<session::Session>,
    pub settings: Mutex<settings::SettingsStore>,
    pub jobs: Mutex<jobs::JobRegistry>,
    /// API-ключи: keyring в проде, память в тестах (ARCH §6.6).
    pub keys: Box<dyn keystore::KeyStore>,
    /// Кэш списков моделей: provider -> (момент, модели).
    pub model_cache: Mutex<HashMap<String, (Instant, Vec<String>)>>,
    /// Кэш статуса сети (TTL 30 c, ARCH §5.6 app://net_status).
    pub netmon: rpy_ai::netmon::NetMonitor,
    /// true после подтверждения выхода — не препятствовать закрытию окон.
    pub exiting: AtomicBool,
}

impl AppState {
    pub fn new(config_dir: Option<PathBuf>) -> Self {
        Self::with_key_store(config_dir, Box::new(keystore::SystemKeyStore))
    }

    pub fn with_key_store(config_dir: Option<PathBuf>, keys: Box<dyn keystore::KeyStore>) -> Self {
        Self {
            session: Mutex::new(session::Session::new()),
            settings: Mutex::new(settings::SettingsStore::load(config_dir)),
            jobs: Mutex::new(jobs::JobRegistry::new()),
            keys,
            model_cache: Mutex::new(HashMap::new()),
            netmon: rpy_ai::netmon::NetMonitor::default(),
            exiting: AtomicBool::new(false),
        }
    }
}

/// Lock с восстановлением после poisoning (состояние не теряется).
pub fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

#[tauri::command]
fn ping() -> &'static str {
    "pong"
}

/// Opt-in локальный crash-лог: при панике пишет `crash-<ts>.log` в log dir.
/// Включается настройкой `crash_reports` (Фаза 5, без сети).
fn install_crash_hook(log_dir: PathBuf) {
    std::panic::set_hook(Box::new(move |info| {
        let ts = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let backtrace = std::backtrace::Backtrace::force_capture();
        let content = format!(
            "rpyEdit crash report\nversion: {}\nunix_time: {ts}\n\npanic: {info}\n\nbacktrace:\n{backtrace}\n",
            env!("CARGO_PKG_VERSION")
        );
        let path = log_dir.join(format!("crash-{ts}.log"));
        if let Err(e) = std::fs::write(&path, &content) {
            eprintln!("rpyEdit panic (crash log failed: {e}): {info}");
        } else {
            eprintln!("rpyEdit panic; crash log written to {}", path.display());
        }
    }));
}

fn init_tracing(log_dir: Option<&Path>) {
    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"));
    let registry = tracing_subscriber::registry()
        .with(filter)
        .with(fmt::layer());
    let file = log_dir.and_then(|d| std::fs::File::create(d.join("rpyedit.log")).ok());
    match file {
        Some(f) => registry
            .with(fmt::layer().with_writer(Mutex::new(f)).with_ansi(false))
            .init(),
        None => registry.init(),
    }
}

/// Файлы `.rpy` из аргументов командной строки (deep-link/args).
fn cli_rpy_args() -> Vec<PathBuf> {
    std::env::args()
        .skip(1)
        .map(PathBuf::from)
        .filter(|p| p.extension().is_some_and(|e| e == "rpy") && p.is_file())
        .collect()
}

fn apply_window_settings<R: tauri::Runtime>(app: &tauri::App<R>) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let w = lock(&app.state::<AppState>().settings).get().window.clone();
    let size = tauri::LogicalSize::new(w.w, w.h);
    let _ = window.set_size(size);
    if w.maximized {
        let _ = window.maximize();
    }
}

fn save_window_geometry<R: tauri::Runtime>(window: &tauri::Window<R>) {
    let Some(state) = window.try_state::<AppState>() else {
        return;
    };
    let (size, maximized) = match (window.outer_size(), window.is_maximized()) {
        (Ok(physical), Ok(maximized)) => {
            let scale = window.scale_factor().unwrap_or(1.0).max(1.0);
            let logical = physical.to_logical::<u32>(scale);
            (logical, maximized)
        }
        _ => return,
    };
    let mut store = lock(&state.settings);
    let patch = serde_json::json!({
        "window": { "w": size.width, "h": size.height, "maximized": maximized }
    });
    if let Err(e) = store.patch(patch) {
        tracing::warn!("failed to save window geometry: {e}");
    }
}

/// Фоновый монитор сети (ARCH §5.6 `app://net_status`): опрос раз в TTL,
/// событие только при изменении статуса (урок legacy №10).
fn spawn_netmon<R: tauri::Runtime>(handle: tauri::AppHandle<R>) {
    tauri::async_runtime::spawn(async move {
        let mut last: Option<bool> = None;
        loop {
            let online = handle.state::<AppState>().netmon.is_online().await;
            if last != Some(online) {
                if let Err(e) =
                    handle.emit("app://net_status", serde_json::json!({ "online": online }))
                {
                    tracing::warn!("failed to emit app://net_status: {e}");
                }
                last = Some(online);
            }
            tokio::time::sleep(rpy_ai::netmon::DEFAULT_TTL).await;
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let config_dir = app.path().app_config_dir().ok();
            let log_dir = app.path().app_log_dir().ok();
            if let Some(dir) = &log_dir {
                let _ = std::fs::create_dir_all(dir);
            }
            init_tracing(log_dir.as_deref());
            tracing::info!(
                config_dir = ?config_dir,
                "rpyEdit started"
            );
            app.manage(AppState::new(config_dir));
            if lock(&app.state::<AppState>().settings).get().crash_reports {
                if let Some(dir) = &log_dir {
                    install_crash_hook(dir.clone());
                }
            }
            apply_window_settings(app);

            let handle = app.handle().clone();
            spawn_netmon(handle.clone());
            for path in cli_rpy_args() {
                let st = app.state::<AppState>();
                match commands::doc::open_document(&handle, &st, path.clone(), None) {
                    Ok(opened) => tracing::info!(doc_id = opened.doc_id, "opened {path:?}"),
                    Err(e) => tracing::error!("failed to open {path:?}: {e}"),
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                save_window_geometry(window);
                let Some(state) = window.try_state::<AppState>() else {
                    return;
                };
                let unsaved = lock(&state.session).has_unsaved();
                if unsaved && !state.exiting.load(Ordering::SeqCst) {
                    api.prevent_close();
                    if let Err(e) = window.emit("app://exit_requested", ()) {
                        tracing::warn!("failed to emit app://exit_requested: {e}");
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            ping,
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
            commands::session::app_exit,
            commands::settings::settings_get,
            commands::settings::settings_set,
            commands::settings::apikey_set,
            commands::settings::apikey_status,
            commands::settings::apikey_delete,
            commands::ai::ai_providers,
            commands::ai::ai_list_models,
            commands::ai::ai_refine,
            commands::translate::translate_languages,
            commands::translate::translate_text,
            commands::translate::translate_batch,
            commands::translate::translate_batch_cancel,
            commands::project::project_open,
            commands::project::project_prepare,
            commands::project::project_tree,
            commands::app::app_about,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
