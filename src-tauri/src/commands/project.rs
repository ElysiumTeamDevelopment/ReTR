//! Команды проекта (ARCH §5.3): открытие папки игры, подготовка, дерево файлов.

use std::path::PathBuf;

use serde::Serialize;
use tauri::{AppHandle, Manager, Runtime, State};

use crate::error::AppError;
use crate::jobs::{self, JobId};
use crate::prepare::{self, PrepareConfig};
use crate::{lock, AppState};

#[derive(Debug, Serialize)]
pub struct ProjectOpenOk {
    pub tree_root: PathBuf,
    /// Существует ли папка `game/` (если нет — фронт спрашивает подтверждение).
    pub has_game_dir: bool,
    /// Job подготовки (если запущен); фронт слушает `job://progress|finished`.
    pub job_id: Option<JobId>,
}

#[derive(Debug, Serialize)]
pub struct ProjectPrepareOk {
    pub job_id: JobId,
}

#[derive(Debug, Serialize)]
pub struct TreeEntry {
    pub name: String,
    pub path: PathBuf,
    pub is_dir: bool,
}

fn validate_dir(path: &str) -> Result<PathBuf, AppError> {
    if path.trim().is_empty() {
        return Err(AppError::Validation("empty path".to_string()));
    }
    let p = PathBuf::from(path);
    if !p.is_dir() {
        return Err(AppError::NotFound(format!(
            "directory not found: {}",
            p.display()
        )));
    }
    Ok(p)
}

/// Регистрирует job и запускает подготовку проекта в фоне.
fn spawn_prepare<R: Runtime>(app: &AppHandle<R>, root: PathBuf, force: bool) -> JobId {
    let (job_id, token) = {
        let state = app.state::<AppState>();
        let started = lock(&state.jobs).start();
        started
    };
    let cfg = PrepareConfig::resolve(force);
    let app2 = app.clone();
    tauri::async_runtime::spawn(async move {
        let sink: prepare::ProgressSink = {
            let app3 = app2.clone();
            std::sync::Arc::new(move |done, total, message| {
                jobs::emit_progress(&app3, job_id, done, total, message);
            })
        };
        let report = prepare::prepare_project(&root, &cfg, token.clone(), sink).await;
        let cancelled = token.is_cancelled();
        let value = serde_json::to_value(&report).ok();
        jobs::emit_finished(&app2, job_id, cancelled, value);
        let state = app2.state::<AppState>();
        lock(&state.jobs).finish(job_id);
        tracing::info!(
            job_id,
            rpa = report.rpa_processed,
            rpyc = report.rpyc_processed,
            errors = report.rpa_errors + report.rpyc_errors,
            "project prepare finished"
        );
    });
    job_id
}

/// Открытие папки проекта. `auto_prepare` по умолчанию берётся из настроек
/// (`auto_prepare_project`); подготовка идёт фоновым job'ом.
#[tauri::command(rename_all = "snake_case")]
pub async fn project_open<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    path: String,
    auto_prepare: Option<bool>,
) -> Result<ProjectOpenOk, AppError> {
    let root = validate_dir(&path)?;
    let has_game_dir = root.join("game").is_dir();
    let effective =
        auto_prepare.unwrap_or_else(|| lock(&state.settings).get().auto_prepare_project);
    let job_id = if effective {
        Some(spawn_prepare(&app, root.clone(), false))
    } else {
        None
    };
    Ok(ProjectOpenOk {
        tree_root: root,
        has_game_dir,
        job_id,
    })
}

/// Ручной запуск подготовки (force — переизвлечь/передекомпилировать).
#[tauri::command(rename_all = "snake_case")]
pub async fn project_prepare<R: Runtime>(
    app: AppHandle<R>,
    path: String,
    force: bool,
) -> Result<ProjectPrepareOk, AppError> {
    let root = validate_dir(&path)?;
    let job_id = spawn_prepare(&app, root, force);
    Ok(ProjectPrepareOk { job_id })
}

/// Один уровень дерева: папки + файлы `.rpy` (ленивое раскрытие, ARCH §5.3).
#[tauri::command(rename_all = "snake_case")]
pub async fn project_tree(path: String) -> Result<Vec<TreeEntry>, AppError> {
    let dir = validate_dir(&path)?;
    let mut entries = Vec::new();
    for entry in std::fs::read_dir(&dir)? {
        let entry = entry?;
        let is_dir = entry.file_type()?.is_dir();
        let name = entry.file_name().to_string_lossy().into_owned();
        if is_dir {
            if name.starts_with('.') || name == "__pycache__" {
                continue;
            }
            entries.push(TreeEntry {
                name,
                path: entry.path(),
                is_dir: true,
            });
        } else if entry
            .path()
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("rpy"))
        {
            entries.push(TreeEntry {
                name,
                path: entry.path(),
                is_dir: false,
            });
        }
    }
    // Папки первыми, затем по имени без учёта регистра.
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(entries)
}
