//! Запуск sidecar-декомпилятора unrpyc (ARCH §6.5, урок legacy №11).
//!
//! Бинарник собирается PyInstaller'ом из `sidecar/unrpyc/rpyedit_unrpyc.py`
//! и подключается через `bundle.externalBin` (`src-tauri/sidecar/rpyedit-unrpyc`).
//! Запуск — из Rust-бэкенда через `tokio::process` (webview процесса не видит,
//! поэтому отдельные capability не требуются).
//!
//! Протокол: `rpyedit-unrpyc --json <file.rpyc> --clobber`; stdout — по одной
//! JSON-строке на файл: `{"file", "status": "ok"|"skipped"|"error"|"bad_header",
//! "error"?, "out"?}`. stderr логируется через tracing.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::io::AsyncReadExt;
use tokio::process::Command;

use crate::error::AppError;

/// Таймаут на один файл (ARCH §6.5).
pub const FILE_TIMEOUT: Duration = Duration::from_secs(60);

/// Базовое имя бинарника (externalBin в tauri.conf.json).
pub const SIDECAR_BASE: &str = "rpyedit-unrpyc";

/// Переменная окружения для переопределения пути (тесты/dev).
pub const ENV_OVERRIDE: &str = "RPYEDIT_UNRPYC_BIN";

/// Маркер заглушки, которую создаёт `build.rs`, когда реальный бинарник ещё не
/// собран (dev/CI без PyInstaller). Такая «бинарь» считается недоступной.
pub const STUB_MARKER: &str = "rpyedit sidecar stub";

/// Одна строка протокола sidecar.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct SidecarLine {
    pub file: String,
    /// ok | skipped | error | bad_header
    pub status: String,
    pub error: Option<String>,
    pub out: Option<String>,
}

impl SidecarLine {
    pub fn is_ok(&self) -> bool {
        self.status == "ok"
    }

    pub fn is_skipped(&self) -> bool {
        self.status == "skipped"
    }
}

fn target_triple() -> &'static str {
    // Устанавливается tauri-build (cargo:rustc-env=TAURI_ENV_TARGET_TRIPLE).
    env!("TAURI_ENV_TARGET_TRIPLE")
}

fn binary_names() -> Vec<String> {
    let triple = target_triple();
    let ext = if cfg!(windows) { ".exe" } else { "" };
    vec![
        format!("{SIDECAR_BASE}-{triple}{ext}"), // бандл/дистрибутив
        format!("{SIDECAR_BASE}{ext}"),          // tauri-build копирует без тройки в target/
    ]
}

fn is_stub(path: &Path) -> bool {
    match std::fs::File::open(path) {
        Ok(mut f) => {
            let mut head = [0u8; 64];
            let n = std::io::Read::read(&mut f, &mut head).unwrap_or(0);
            String::from_utf8_lossy(&head[..n]).contains(STUB_MARKER)
        }
        Err(_) => false,
    }
}

fn usable(path: PathBuf) -> Option<PathBuf> {
    if path.is_file() && !is_stub(&path) {
        Some(path)
    } else {
        None
    }
}

/// Ищет бинарник unrpyc: override из окружения → рядом с exe → resource dir →
/// `src-tauri/sidecar/` (dev-сборка из исходников).
pub fn resolve_unrpyc_bin() -> Option<PathBuf> {
    if let Ok(p) = std::env::var(ENV_OVERRIDE) {
        let path = PathBuf::from(p);
        if let Some(found) = usable(path) {
            return Some(found);
        }
        return None;
    }

    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            dirs.push(dir.to_path_buf());
        }
    }
    if let Some(dir) = option_env!("CARGO_MANIFEST_DIR") {
        dirs.push(PathBuf::from(dir).join("sidecar"));
    }
    // Доп. кандидат: рядом с manifests (полезно в `cargo test`, где exe в deps/).
    if let Some(dir) = option_env!("CARGO_MANIFEST_DIR") {
        let p = PathBuf::from(dir);
        if let Some(parent) = p.parent() {
            dirs.push(parent.join("target").join("debug"));
            dirs.push(parent.join("target").join("release"));
        }
    }

    for dir in dirs {
        for name in binary_names() {
            if let Some(found) = usable(dir.join(&name)) {
                return Some(found);
            }
        }
    }
    None
}

pub fn unrpyc_available() -> bool {
    resolve_unrpyc_bin().is_some()
}

/// Разбирает stdout sidecar: ищет JSON-строку со статусом для `rpyc`.
pub fn parse_sidecar_stdout(stdout: &str, rpyc: &Path) -> Result<SidecarLine, AppError> {
    let mut last: Option<SidecarLine> = None;
    for line in stdout.lines() {
        let line = line.trim();
        if !line.starts_with('{') {
            continue;
        }
        let Ok(parsed) = serde_json::from_str::<SidecarLine>(line) else {
            continue;
        };
        if Path::new(&parsed.file) == rpyc {
            return Ok(parsed);
        }
        last = Some(parsed);
    }
    match last {
        Some(line) => Ok(line),
        None => Err(AppError::Sidecar(format!(
            "sidecar не вернул статус для {}",
            rpyc.display()
        ))),
    }
}

/// Декомпилирует один `.rpyc` через sidecar. Таймаут — [`FILE_TIMEOUT`];
/// при отмене/таймауте процесс убивается (kill_on_drop).
pub async fn decompile_file(
    bin: &Path,
    rpyc: &Path,
    timeout: Duration,
) -> Result<SidecarLine, AppError> {
    let mut child = Command::new(bin)
        .arg("--json")
        .arg(rpyc)
        .arg("--clobber")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| {
            AppError::Sidecar(format!(
                "не удалось запустить sidecar {}: {e}",
                bin.display()
            ))
        })?;

    let mut stdout_buf = Vec::new();
    let mut stderr_buf = Vec::new();
    let mut stdout = child.stdout.take().expect("stdout piped");
    let mut stderr = child.stderr.take().expect("stderr piped");

    let result = tokio::time::timeout(timeout, async {
        let (r1, r2, status) = tokio::join!(
            stdout.read_to_end(&mut stdout_buf),
            stderr.read_to_end(&mut stderr_buf),
            child.wait()
        );
        r1.and(r2).and(status)
    })
    .await;

    let status = match result {
        Err(_) => {
            return Err(AppError::Sidecar(format!(
                "таймаут sidecar ({} с) для {}",
                timeout.as_secs(),
                rpyc.display()
            )));
        }
        Ok(Err(e)) => {
            return Err(AppError::Sidecar(format!(
                "ошибка sidecar для {}: {e}",
                rpyc.display()
            )));
        }
        Ok(Ok(status)) => status,
    };

    let stderr_text = String::from_utf8_lossy(&stderr_buf);
    if !stderr_text.trim().is_empty() {
        tracing::debug!(file = %rpyc.display(), "unrpyc stderr: {}", stderr_text.trim());
    }
    if !status.success() {
        let stdout_text = String::from_utf8_lossy(&stdout_buf);
        // Даже при ненулевом коде sidecar мог напечатать статус-строку.
        if let Ok(line) = parse_sidecar_stdout(&stdout_text, rpyc) {
            return Ok(line);
        }
        return Err(AppError::Sidecar(format!(
            "sidecar завершился с кодом {:?} для {}",
            status.code(),
            rpyc.display()
        )));
    }

    let stdout_text = String::from_utf8_lossy(&stdout_buf);
    parse_sidecar_stdout(&stdout_text, rpyc)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_finds_matching_line() {
        let stdout = r#"
            some noise
            {"file": "a.rpyc", "status": "ok", "error": null, "out": null}
            {"file": "b.rpyc", "status": "error", "error": "boom", "out": null}
        "#;
        let line = parse_sidecar_stdout(stdout, Path::new("b.rpyc")).unwrap();
        assert_eq!(line.status, "error");
        assert_eq!(line.error.as_deref(), Some("boom"));
    }

    #[test]
    fn parse_falls_back_to_last_line() {
        let stdout = r#"{"file": "x.rpyc", "status": "ok", "error": null, "out": null}"#;
        let line = parse_sidecar_stdout(stdout, Path::new("other.rpyc")).unwrap();
        assert!(line.is_ok());
    }

    #[test]
    fn parse_no_lines_is_error() {
        let err = parse_sidecar_stdout("no json here", Path::new("a.rpyc")).unwrap_err();
        assert!(matches!(err, AppError::Sidecar(_)));
    }
}
