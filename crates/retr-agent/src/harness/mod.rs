//! Подключение внешних CLI/ACP harness'ов (RETR_ARCH §6.2, §7.2–7.4):
//! автодетект в `PATH`, профили настроек, изолированный `sandbox` + integrity tripwire
//! и драйверы для Antigravity (`agy acp`), OpenCode (`opencode acp`), Claude Code, Codex и pi.

pub mod runner;

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use retr_project::ProjectDb;
use rpy_ai::Reasoning;
use serde::{Deserialize, Serialize};
use tokio::process::Command;

use crate::DriverKind;

pub use runner::{ExternalHarnessRunner, HarnessTurnOutput};

fn default_true() -> bool {
    true
}

/// Сохранённый профиль внешнего CLI/ACP harness'а (`Settings.external_harnesses`).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct HarnessProfile {
    pub id: String,
    pub name: String,
    pub driver_kind: DriverKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub binary_override: Option<String>,
    #[serde(default)]
    pub default_model: String,
    #[serde(default)]
    pub reasoning: Reasoning,
    #[serde(default)]
    pub extra_args: Vec<String>,
    #[serde(default = "default_true")]
    pub strict_isolation: bool,
}

/// Результат автодетекта harness'а для фронтенда (Настройки → Внешние Harness'ы и 3-колоночный селектор).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct HarnessDetectedInfo {
    pub id: String,
    pub name: String,
    pub driver_kind: DriverKind,
    pub installed: bool,
    pub binary_path: Option<String>,
    pub version: Option<String>,
    pub default_model: String,
    pub reasoning: Reasoning,
    pub extra_args: Vec<String>,
    pub strict_isolation: bool,
    pub binary_override: Option<String>,
    pub supports_model_listing: bool,
}

/// Стартовая пятёрка поддерживаемых внешних harness'ов (RETR_ARCH §7.2).
pub fn default_harness_profiles() -> Vec<HarnessProfile> {
    vec![
        HarnessProfile {
            id: "antigravity".into(),
            name: "Antigravity (agy)".into(),
            driver_kind: DriverKind::Acp,
            binary_override: None,
            default_model: String::new(),
            reasoning: Reasoning::Auto,
            extra_args: Vec::new(),
            strict_isolation: true,
        },
        HarnessProfile {
            id: "opencode".into(),
            name: "OpenCode (ACP)".into(),
            driver_kind: DriverKind::Acp,
            binary_override: None,
            default_model: String::new(),
            reasoning: Reasoning::Auto,
            extra_args: Vec::new(),
            strict_isolation: true,
        },
        HarnessProfile {
            id: "claude_code".into(),
            name: "Claude Code".into(),
            driver_kind: DriverKind::ClaudeCode,
            binary_override: None,
            default_model: "sonnet".into(),
            reasoning: Reasoning::Auto,
            extra_args: Vec::new(),
            strict_isolation: true,
        },
        HarnessProfile {
            id: "codex".into(),
            name: "OpenAI Codex".into(),
            driver_kind: DriverKind::Codex,
            binary_override: None,
            default_model: String::new(),
            reasoning: Reasoning::Auto,
            extra_args: Vec::new(),
            strict_isolation: true,
        },
        HarnessProfile {
            id: "pi".into(),
            name: "pi (Coding Agent)".into(),
            driver_kind: DriverKind::PiRpc,
            binary_override: None,
            default_model: String::new(),
            reasoning: Reasoning::Auto,
            extra_args: Vec::new(),
            strict_isolation: true,
        },
    ]
}

/// Объединяет сохранённые профили пользователя со стартовой пятёркой (чтобы новые harness'ы не терялись).
pub fn merge_with_default_harnesses(saved: &[HarnessProfile]) -> Vec<HarnessProfile> {
    let mut out = Vec::new();
    for def in default_harness_profiles() {
        if let Some(existing) = saved.iter().find(|p| p.id == def.id) {
            out.push(existing.clone());
        } else {
            out.push(def);
        }
    }
    for custom in saved {
        if !out.iter().any(|p| p.id == custom.id) {
            out.push(custom.clone());
        }
    }
    out
}

pub fn default_binary_name(profile: &HarnessProfile) -> &str {
    match profile.id.as_str() {
        "antigravity" => "agy",
        "opencode" => "opencode",
        "claude_code" => "claude",
        "codex" => "codex",
        "pi" => "pi",
        _ => match profile.driver_kind {
            DriverKind::Acp => "opencode",
            DriverKind::ClaudeCode => "claude",
            DriverKind::Codex => "codex",
            DriverKind::PiRpc => "pi",
            DriverKind::BuiltinApi => "",
        },
    }
}

pub fn supports_live_model_listing(profile: &HarnessProfile) -> bool {
    matches!(profile.id.as_str(), "opencode" | "pi" | "antigravity")
}

/// Ищет исполняемый файл harness'а (учитывая `binary_override` и Windows `.exe` / `.cmd` / `.bat`).
pub fn resolve_harness_binary(profile: &HarnessProfile) -> Option<PathBuf> {
    if let Some(ref custom) = profile.binary_override {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            let p = PathBuf::from(trimmed);
            if p.is_file() {
                return Some(p);
            }
            if let Some(found) = find_in_path(trimmed) {
                return Some(found);
            }
        }
    }
    find_in_path(default_binary_name(profile))
}

fn find_in_path(name: &str) -> Option<PathBuf> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return None;
    }
    let path_var = std::env::var_os("PATH")?;
    let mut dirs: Vec<PathBuf> = std::env::split_paths(&path_var).collect();

    // На Windows часто ставят `claude.exe` в `%USERPROFILE%\.local\bin`, который может отсутствовать в PATH GUI-процесса.
    #[cfg(windows)]
    if let Some(home) = std::env::var_os("USERPROFILE") {
        let local_bin = PathBuf::from(home).join(".local").join("bin");
        if local_bin.is_dir() && !dirs.iter().any(|d| d == &local_bin) {
            dirs.push(local_bin);
        }
    }

    #[cfg(windows)]
    let exts = ["exe", "cmd", "bat"];
    #[cfg(not(windows))]
    let exts: [&str; 0] = [];

    for dir in dirs {
        let direct = dir.join(trimmed);
        if direct.is_file() {
            return Some(direct);
        }
        for ext in exts {
            let with_ext = dir.join(format!("{trimmed}.{ext}"));
            if with_ext.is_file() {
                return Some(with_ext);
            }
        }
    }
    None
}

/// Создаёт `tokio::process::Command` с корректным запуском `.cmd`/`.bat` на Windows и без всплывающего окна консоли.
pub fn build_cli_command(binary: &Path, args: &[String]) -> Command {
    #[cfg(windows)]
    let mut cmd = {
        let ext = binary
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if ext == "cmd" || ext == "bat" {
            let mut c = Command::new("cmd.exe");
            c.arg("/C").arg(binary);
            c.args(args);
            c
        } else {
            let mut c = Command::new(binary);
            c.args(args);
            c
        }
    };

    #[cfg(not(windows))]
    let mut cmd = {
        let mut c = Command::new(binary);
        c.args(args);
        c
    };

    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    cmd
}

/// Автодетект всех настроенных harness'ов (параллельно, таймаут 4с на каждый `--version`).
pub async fn detect_harnesses(saved: &[HarnessProfile]) -> Vec<HarnessDetectedInfo> {
    let profiles = merge_with_default_harnesses(saved);
    let mut set = tokio::task::JoinSet::new();

    for (idx, profile) in profiles.into_iter().enumerate() {
        set.spawn(async move {
            let bin = resolve_harness_binary(&profile);
            let version = match &bin {
                Some(path) => probe_cli_version(path).await,
                None => None,
            };
            let info = HarnessDetectedInfo {
                id: profile.id.clone(),
                name: profile.name.clone(),
                driver_kind: profile.driver_kind,
                installed: bin.is_some(),
                binary_path: bin.map(|p| p.to_string_lossy().to_string()),
                version,
                default_model: profile.default_model.clone(),
                reasoning: profile.reasoning,
                extra_args: profile.extra_args.clone(),
                strict_isolation: profile.strict_isolation,
                binary_override: profile.binary_override.clone(),
                supports_model_listing: supports_live_model_listing(&profile),
            };
            (idx, info)
        });
    }

    let mut collected = Vec::new();
    while let Some(Ok(item)) = set.join_next().await {
        collected.push(item);
    }
    collected.sort_by_key(|(idx, _)| *idx);
    collected.into_iter().map(|(_, info)| info).collect()
}

async fn probe_cli_version(binary: &Path) -> Option<String> {
    let mut cmd = build_cli_command(binary, &["--version".to_string()]);
    cmd.stdin(Stdio::null());
    let output = tokio::time::timeout(Duration::from_secs(4), cmd.output())
        .await
        .ok()?
        .ok()?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    let pick_line = |s: &str| {
        s.lines()
            .map(str::trim)
            .find(|l| !l.is_empty() && !l.starts_with('['))
            .map(|l| l.chars().take(80).collect::<String>())
    };
    pick_line(&stdout).or_else(|| pick_line(&stderr))
}

/// Загружает список доступных моделей для выбранного внешнего harness'а.
pub async fn list_harness_models(profile: &HarnessProfile) -> Result<Vec<String>, String> {
    let bin = resolve_harness_binary(profile).ok_or_else(|| {
        format!(
            "CLI-бинарник для «{}» не найден в PATH. Укажите путь в Настройках → Внешние Harness'ы.",
            profile.name
        )
    })?;

    match profile.id.as_str() {
        "opencode" => {
            let mut cmd = build_cli_command(&bin, &["models".to_string()]);
            cmd.stdin(Stdio::null());
            let out = tokio::time::timeout(Duration::from_secs(12), cmd.output())
                .await
                .map_err(|_| "таймаут `opencode models`".to_string())?
                .map_err(|e| format!("не удалось запустить opencode: {e}"))?;
            if !out.status.success() {
                let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
                return Err(if err.is_empty() {
                    "opencode models вернул ошибку".into()
                } else {
                    err
                });
            }
            let text = String::from_utf8_lossy(&out.stdout);
            let models: Vec<String> = text
                .lines()
                .map(str::trim)
                .filter(|l| !l.is_empty() && l.contains('/') && !l.starts_with('['))
                .map(ToString::to_string)
                .collect();
            Ok(models)
        }
        "pi" => {
            let mut cmd = build_cli_command(&bin, &["--list-models".to_string()]);
            cmd.stdin(Stdio::null());
            let out = tokio::time::timeout(Duration::from_secs(12), cmd.output())
                .await
                .map_err(|_| "таймаут `pi --list-models`".to_string())?
                .map_err(|e| format!("не удалось запустить pi: {e}"))?;
            let text = String::from_utf8_lossy(&out.stdout);
            let mut models = Vec::new();
            for line in text.lines() {
                let trimmed = line.trim();
                if trimmed.is_empty()
                    || trimmed.starts_with('[')
                    || trimmed.starts_with("Provider")
                    || trimmed.starts_with("---")
                {
                    continue;
                }
                let cols: Vec<&str> = trimmed.split_whitespace().collect();
                if cols.len() >= 2 && !cols[0].starts_with('(') {
                    let cand = if cols[1].contains('/') {
                        cols[1].to_string()
                    } else {
                        format!("{}/{}", cols[0], cols[1])
                    };
                    if !models.contains(&cand) {
                        models.push(cand);
                    }
                } else if cols.len() == 1 && cols[0].contains('/') {
                    let cand = cols[0].to_string();
                    if !models.contains(&cand) {
                        models.push(cand);
                    }
                }
            }
            Ok(models)
        }
        "antigravity" => {
            let mut cmd = build_cli_command(&bin, &["models".to_string()]);
            cmd.stdin(Stdio::null());
            let out = tokio::time::timeout(Duration::from_secs(12), cmd.output())
                .await
                .map_err(|_| "таймаут `agy models`".to_string())?
                .map_err(|e| format!("не удалось запустить agy: {e}"))?;
            let stdout = String::from_utf8_lossy(&out.stdout);
            let stderr = String::from_utf8_lossy(&out.stderr);
            if !out.status.success() {
                let msg = stderr.trim();
                if !msg.is_empty() {
                    return Err(msg.to_string());
                }
            }
            let models: Vec<String> = stdout
                .lines()
                .map(str::trim)
                .filter(|l| {
                    !l.is_empty()
                        && !l.starts_with("Fetching")
                        && !l.starts_with("Available")
                        && !l.starts_with("---")
                        && !l.starts_with("Error:")
                })
                .filter_map(|l| {
                    l.split_whitespace()
                        .next()
                        .map(|s| s.trim_start_matches('-').trim().to_string())
                })
                .filter(|s| !s.is_empty() && s.chars().any(|c| c.is_ascii_alphanumeric()))
                .collect();
            Ok(models)
        }
        "claude_code" => Ok(vec![
            "sonnet".into(),
            "opus".into(),
            "haiku".into(),
            "claude-sonnet-4-6".into(),
            "claude-opus-4-6".into(),
            "claude-haiku-4-5".into(),
        ]),
        "codex" => Ok(vec![
            "gpt-5.4".into(),
            "gpt-5.3-codex".into(),
            "gpt-5.2-codex".into(),
            "o4-mini".into(),
            "o3".into(),
        ]),
        _ => Ok(Vec::new()),
    }
}

/// Готовит пустой изолированный каталог `.retr/sandbox/<session_id>/` для запуска внешнего CLI.
pub fn prepare_sandbox_dir(db_path: &Path, session_id: i64) -> Result<PathBuf, std::io::Error> {
    let retr_dir = db_path
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(std::env::temp_dir);
    let dir = retr_dir
        .join("sandbox")
        .join(format!("session-{session_id}"));
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

/// Слой 4 изоляции (integrity tripwire, RETR_ARCH §6.2):
/// проверяет, не модифицировал ли внешний агент файлы `game/tl/<lang>/*.rpy` на диске напрямую
/// в обход ReTR MCP `stage_edits`.
pub fn detect_unauthorized_disk_edits(db_path: &Path, tl_dir: &Path) -> Vec<String> {
    let Ok(db) = ProjectDb::open(db_path) else {
        return Vec::new();
    };
    db.check_external_modifications(tl_dir).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_harnesses_cover_all_five_and_merge_preserves_custom() {
        let defs = default_harness_profiles();
        assert_eq!(defs.len(), 5);
        assert!(defs.iter().all(|p| p.strict_isolation));

        let mut custom = defs[2].clone();
        custom.default_model = "opus".into();
        custom.strict_isolation = false;
        let merged = merge_with_default_harnesses(&[custom]);
        assert_eq!(merged.len(), 5);
        let cc = merged.iter().find(|p| p.id == "claude_code").unwrap();
        assert_eq!(cc.default_model, "opus");
        assert!(!cc.strict_isolation);
    }
}
