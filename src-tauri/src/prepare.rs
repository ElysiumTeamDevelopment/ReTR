//! Подготовка проекта: распаковка `.rpa` (нативно, rpy-rpa) и декомпиляция
//! `.rpyc` (sidecar unrpyc). Отчёт совместим по смыслу с legacy
//! `project_utils.prepare_project_files` (Фаза 3, ARCH §5.3/§6.5).

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde::Serialize;
use tokio::sync::Semaphore;
use tokio::task::JoinSet;
use tokio_util::sync::CancellationToken;

use crate::error::AppError;
use crate::sidecar;

/// Таймаут на весь проект (ARCH §6.5).
pub const PROJECT_TIMEOUT: Duration = Duration::from_secs(15 * 60);

/// Отчёт подготовки (ARCH §5.3 PrepReport).
#[derive(Clone, Debug, Default, Serialize)]
pub struct PrepReport {
    pub rpa_processed: usize,
    pub rpa_skipped: usize,
    pub rpa_errors: usize,
    pub rpa_error_details: Vec<String>,
    pub rpyc_processed: usize,
    pub rpyc_skipped: usize,
    pub rpyc_errors: usize,
    pub rpyc_error_details: Vec<String>,
    /// Нативная распаковка RPA всегда доступна.
    pub unrpa_available: bool,
    pub unrpyc_available: bool,
    pub duration_ms: u64,
}

/// Параметры подготовки.
#[derive(Clone, Debug)]
pub struct PrepareConfig {
    /// Переизвлекать/передекомпилировать независимо от маркеров и `.rpy`.
    pub force: bool,
    /// Путь к бинарнику unrpyc; None — декомпиляция недоступна.
    pub unrpyc_bin: Option<PathBuf>,
    /// Параллельность декомпиляции (ARCH: min(cpus, 4)).
    pub parallelism: usize,
    pub file_timeout: Duration,
    pub total_timeout: Duration,
}

impl PrepareConfig {
    pub fn resolve(force: bool) -> Self {
        let cpus = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(1);
        Self {
            force,
            unrpyc_bin: sidecar::resolve_unrpyc_bin(),
            parallelism: cpus.clamp(1, 4),
            file_timeout: sidecar::FILE_TIMEOUT,
            total_timeout: PROJECT_TIMEOUT,
        }
    }
}

/// Колбэк прогресса: (done, total, message).
pub type ProgressSink = Arc<dyn Fn(usize, usize, Option<String>) + Send + Sync>;

/// Рекурсивный сбор файлов по расширению. Пропускает скрытые папки и `skip_dirs`.
fn collect_files(root: &Path, ext: &str, skip_dirs: &[&str]) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
            if is_dir {
                let name = entry.file_name();
                let name = name.to_string_lossy();
                if name.starts_with('.') || skip_dirs.contains(&name.as_ref()) {
                    continue;
                }
                stack.push(path);
            } else if path
                .extension()
                .is_some_and(|e| e.eq_ignore_ascii_case(ext))
            {
                out.push(path);
            }
        }
    }
    out.sort();
    out
}

fn file_label(path: &Path) -> String {
    path.file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.display().to_string())
}

fn push_detail(details: &mut Vec<String>, detail: String) {
    // Деталей в отчёте держим разумный лимит (фронт показывает ≤10, ARCH §5.3).
    if details.len() < 100 {
        details.push(detail);
    }
}

/// Основная логика подготовки. Не требует Tauri-рантайма — события шлёт
/// вызывающий через `on_progress`, а `job://finished` эмитит команда.
pub async fn prepare_project(
    root: &Path,
    cfg: &PrepareConfig,
    cancel: CancellationToken,
    on_progress: ProgressSink,
) -> PrepReport {
    let started = Instant::now();
    let mut report = PrepReport {
        unrpa_available: true,
        unrpyc_available: cfg.unrpyc_bin.is_some(),
        ..Default::default()
    };

    let rpa_files = collect_files(root, "rpa", &[]);
    let rpyc_files = collect_files(root, "rpyc", &["__pycache__"]);
    let rpyc_skipped_existing: Vec<&PathBuf> = rpyc_files
        .iter()
        .filter(|p| !cfg.force && p.with_extension("rpy").exists())
        .collect();
    let rpyc_to_do: Vec<PathBuf> = rpyc_files
        .iter()
        .filter(|p| cfg.force || !p.with_extension("rpy").exists())
        .cloned()
        .collect();
    report.rpyc_skipped += rpyc_skipped_existing.len();

    let total = rpa_files.len() + rpyc_to_do.len();
    let mut done = 0usize;

    // --- RPA: последовательно (архивов мало, они большие; как в legacy). ---
    for rpa in &rpa_files {
        if cancel.is_cancelled() {
            break;
        }
        let label = file_label(rpa);
        let force = cfg.force;
        let path = rpa.clone();
        let result = tokio::task::spawn_blocking(move || rpy_rpa::extract_archive(&path, force))
            .await
            .map_err(|e| AppError::Internal(format!("spawn_blocking: {e}")));
        match result {
            Ok(Ok(rep)) if rep.already_extracted => report.rpa_skipped += 1,
            Ok(Ok(rep)) if rep.is_ok() => report.rpa_processed += 1,
            Ok(Ok(rep)) => {
                report.rpa_errors += 1;
                push_detail(
                    &mut report.rpa_error_details,
                    format!("{label}: {}", rep.errors.join("; ")),
                );
            }
            Ok(Err(e)) => {
                report.rpa_errors += 1;
                push_detail(&mut report.rpa_error_details, format!("{label}: {e}"));
            }
            Err(e) => {
                report.rpa_errors += 1;
                push_detail(&mut report.rpa_error_details, format!("{label}: {e}"));
            }
        }
        done += 1;
        on_progress(done, total, Some(label));
    }

    // --- RPYC: параллельно min(cpus, 4) (ARCH §6.5). ---
    if !rpyc_to_do.is_empty() {
        let Some(bin) = cfg.unrpyc_bin.clone() else {
            report.rpyc_errors += rpyc_to_do.len();
            push_detail(
                &mut report.rpyc_error_details,
                "unrpyc sidecar недоступен: файлы .rpyc не декомпилированы".to_string(),
            );
            report.duration_ms = started.elapsed().as_millis() as u64;
            return report;
        };

        let semaphore = Arc::new(Semaphore::new(cfg.parallelism));
        let mut set: JoinSet<(PathBuf, Result<sidecar::SidecarLine, AppError>)> = JoinSet::new();
        for path in rpyc_to_do {
            let sem = semaphore.clone();
            let token = cancel.clone();
            let bin = bin.clone();
            let timeout = cfg.file_timeout;
            set.spawn(async move {
                let permit = sem.acquire_owned().await;
                let _permit = match permit {
                    Ok(p) => p,
                    Err(_) => {
                        return (path, Err(AppError::Internal("seaphore closed".to_string())))
                    }
                };
                if token.is_cancelled() {
                    return (path, Err(AppError::Cancelled("cancelled".to_string())));
                }
                let res = sidecar::decompile_file(&bin, &path, timeout).await;
                (path, res)
            });
        }

        let mut timed_out = false;
        let collect = async {
            while let Some(joined) = set.join_next().await {
                if cancel.is_cancelled() {
                    set.abort_all();
                    break;
                }
                match joined {
                    Ok((_, Ok(line))) if line.is_ok() => {
                        report.rpyc_processed += 1;
                    }
                    Ok((_, Ok(line))) if line.is_skipped() => {
                        report.rpyc_skipped += 1;
                    }
                    Ok((path, Ok(line))) => {
                        report.rpyc_errors += 1;
                        let err = line.error.unwrap_or_else(|| line.status.clone());
                        push_detail(
                            &mut report.rpyc_error_details,
                            format!("{}: {err}", file_label(&path)),
                        );
                    }
                    Ok((_, Err(AppError::Cancelled(_)))) => {
                        // отмена — не ошибка
                    }
                    Ok((path, Err(e))) => {
                        report.rpyc_errors += 1;
                        push_detail(
                            &mut report.rpyc_error_details,
                            format!("{}: {e}", file_label(&path)),
                        );
                    }
                    Err(e) => {
                        report.rpyc_errors += 1;
                        push_detail(&mut report.rpyc_error_details, format!("join error: {e}"));
                    }
                }
                done += 1;
                on_progress(done, total, None);
            }
        };
        if tokio::time::timeout(cfg.total_timeout, collect)
            .await
            .is_err()
        {
            timed_out = true;
            set.abort_all();
        }
        if timed_out {
            let remaining = set.len();
            report.rpyc_errors += remaining;
            push_detail(
                &mut report.rpyc_error_details,
                format!(
                    "таймаут подготовки проекта ({} мин): осталось файлов — {remaining}",
                    cfg.total_timeout.as_secs() / 60
                ),
            );
        }
    }

    report.duration_ms = started.elapsed().as_millis() as u64;
    report
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "rpyedit-prepare-{name}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn noop_progress() -> ProgressSink {
        Arc::new(|_, _, _| {})
    }

    fn write_file(path: &Path, content: &[u8]) {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).unwrap();
        }
        std::fs::write(path, content).unwrap();
    }

    #[tokio::test]
    async fn collects_files_skipping_pycache_and_hidden() {
        let dir = temp_dir("collect");
        write_file(&dir.join("game/script.rpyc"), b"x");
        write_file(&dir.join("game/__pycache__/cached.rpyc"), b"x");
        write_file(&dir.join(".hidden/a.rpyc"), b"x");
        write_file(&dir.join("game/tl/deep/b.rpyc"), b"x");
        let files = collect_files(&dir, "rpyc", &["__pycache__"]);
        let names: Vec<String> = files
            .iter()
            .map(|p| p.file_name().unwrap().to_string_lossy().into_owned())
            .collect();
        assert_eq!(names, vec!["script.rpyc", "b.rpyc"]);
        std::fs::remove_dir_all(&dir).ok();
    }

    #[tokio::test]
    async fn rpa_extracted_rpyc_without_sidecar_errors() {
        let dir = temp_dir("mixed");
        // Синтетический RPA2 в game/.
        let content = b"label start:\n    \"hi\"\n".to_vec();
        let files = vec![rpy_rpa::testutil::SynthFile {
            path: "script.rpy",
            content: &content,
            prefix_len: 0,
            split_at: 0,
        }];
        let archive_bytes = rpy_rpa::testutil::build_archive(&files, rpy_rpa::RpaVersion::Rpa2, 0);
        let game = dir.join("game");
        write_file(&game.join("archive.rpa"), &archive_bytes);
        // Два .rpyc-файла (заглушки, sidecar недоступен).
        write_file(&game.join("a.rpyc"), b"fake");
        write_file(&game.join("tl/b.rpyc"), b"fake");

        let cfg = PrepareConfig {
            force: false,
            unrpyc_bin: None,
            parallelism: 2,
            file_timeout: Duration::from_secs(5),
            total_timeout: Duration::from_secs(30),
        };
        let report = prepare_project(&dir, &cfg, CancellationToken::new(), noop_progress()).await;

        assert_eq!(
            report.rpa_processed, 1,
            "rpa ошибки: {:?}",
            report.rpa_error_details
        );
        assert!(report.unrpa_available);
        assert!(!report.unrpyc_available);
        assert_eq!(report.rpyc_errors, 2);
        assert_eq!(report.rpyc_processed, 0);
        // RPA извлечён рядом с архивом.
        assert!(game.join("script.rpy").exists());
        assert!(rpy_rpa::is_extracted(&game.join("archive.rpa")));
        std::fs::remove_dir_all(&dir).ok();
    }

    #[tokio::test]
    async fn second_run_skips_by_marker_and_existing_rpy() {
        let dir = temp_dir("second-run");
        let content = b"\"x\"\n".to_vec();
        let files = vec![rpy_rpa::testutil::SynthFile {
            path: "s.rpy",
            content: &content,
            prefix_len: 0,
            split_at: 0,
        }];
        let archive_bytes = rpy_rpa::testutil::build_archive(&files, rpy_rpa::RpaVersion::Rpa2, 0);
        let game = dir.join("game");
        write_file(&game.join("a.rpa"), &archive_bytes);
        write_file(&game.join("c.rpyc"), b"fake");

        let cfg = PrepareConfig {
            force: false,
            unrpyc_bin: None,
            parallelism: 1,
            file_timeout: Duration::from_secs(5),
            total_timeout: Duration::from_secs(30),
        };
        let r1 = prepare_project(&dir, &cfg, CancellationToken::new(), noop_progress()).await;
        assert_eq!(r1.rpa_processed, 1);
        assert_eq!(r1.rpyc_errors, 1); // sidecar недоступен

        // Имитация: декомпиляция когда-то создала c.rpy.
        write_file(&game.join("c.rpy"), b"done");
        let r2 = prepare_project(&dir, &cfg, CancellationToken::new(), noop_progress()).await;
        assert_eq!(r2.rpa_skipped, 1); // маркер
        assert_eq!(r2.rpa_processed, 0);
        assert_eq!(r2.rpyc_skipped, 1); // .rpy существует
        assert_eq!(r2.rpyc_errors, 0);
        std::fs::remove_dir_all(&dir).ok();
    }

    /// Валидный `.rpyc` (синтезирован `sidecar/build/make_sample_rpyc.py`).
    const SAMPLE_RPYC: &[u8] = include_bytes!("../tests/fixtures/sample.rpyc");

    /// End-to-end декомпиляция настоящего `.rpyc` реальным sidecar-бинарником.
    /// Пропускается, если бинарник не собран (заглушка/CI без PyInstaller).
    #[tokio::test]
    async fn real_rpyc_decompiled_when_sidecar_available() {
        let Some(bin) = crate::sidecar::resolve_unrpyc_bin() else {
            eprintln!("sidecar не собран — тест пропущен");
            return;
        };
        let dir = temp_dir("real-rpyc");
        let game = dir.join("game");
        write_file(&game.join("sample.rpyc"), SAMPLE_RPYC);

        let cfg = PrepareConfig {
            force: false,
            unrpyc_bin: Some(bin),
            parallelism: 1,
            file_timeout: Duration::from_secs(60),
            total_timeout: Duration::from_secs(120),
        };
        let report = prepare_project(&dir, &cfg, CancellationToken::new(), noop_progress()).await;

        assert!(report.unrpyc_available);
        assert_eq!(
            report.rpyc_processed, 1,
            "ошибки: {:?}",
            report.rpyc_error_details
        );
        let rpy = game.join("sample.rpy");
        assert!(rpy.exists(), "декомпилированный .rpy не появился");
        let text = std::fs::read_to_string(&rpy).unwrap();
        assert!(text.contains("label start:"));
        assert!(text.contains("\"Hello, world!\""));

        // Повторный пропуск: .rpy уже существует → skipped.
        let r2 = prepare_project(&dir, &cfg, CancellationToken::new(), noop_progress()).await;
        assert_eq!(r2.rpyc_skipped, 1);
        assert_eq!(r2.rpyc_processed, 0);
        std::fs::remove_dir_all(&dir).ok();
    }

    #[tokio::test]
    async fn broken_rpa_reported_as_error() {
        let dir = temp_dir("broken-rpa");
        let game = dir.join("game");
        write_file(&game.join("bad.rpa"), b"RPA-2.0 0000000000000019\nzzz");
        let cfg = PrepareConfig {
            force: false,
            unrpyc_bin: None,
            parallelism: 1,
            file_timeout: Duration::from_secs(5),
            total_timeout: Duration::from_secs(30),
        };
        let report = prepare_project(&dir, &cfg, CancellationToken::new(), noop_progress()).await;
        assert_eq!(report.rpa_errors, 1);
        assert!(!report.rpa_error_details.is_empty());
        std::fs::remove_dir_all(&dir).ok();
    }
}
