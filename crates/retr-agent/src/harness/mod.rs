//! Подключение внешних CLI/ACP harness'ов (RETR_ARCH §6.2, §7.2–7.4):
//! автодетект в `PATH`, профили настроек, изолированный `sandbox` + integrity tripwire
//! и драйверы для Antigravity (`agy acp`), OpenCode (`opencode acp`), Claude Code, Codex и pi.

pub mod runner;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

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

/// Вариант уровня размышлений, поддерживаемый конкретной моделью внешнего harness'а.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct HarnessReasoningOption {
    pub value: Reasoning,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// Если уровень размышлений кодируется отдельным ID модели в CLI (например `agy`: `gemini-4-neon-high`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model_id_override: Option<String>,
}

/// Структурированные метаданные модели внешнего CLI/ACP harness'а (для 3-колоночного селектора и Настроек).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct HarnessModelInfo {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub context_limit: Option<i64>,
    #[serde(default)]
    pub disabled: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub badge: Option<String>,
    /// `Some(false)` — модель не поддерживает размышления; `Some(true)` — поддерживает (см. `reasoning_levels`);
    /// `None` — неизвестно (использовать дефолтные опции драйвера).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub supports_reasoning: Option<bool>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub reasoning_levels: Vec<HarnessReasoningOption>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_reasoning: Option<Reasoning>,
}

impl HarnessModelInfo {
    pub fn simple(id: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            display_name: None,
            context_limit: None,
            disabled: false,
            badge: None,
            supports_reasoning: None,
            reasoning_levels: Vec::new(),
            default_reasoning: None,
        }
    }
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
            default_model: String::new(),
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
    matches!(
        profile.id.as_str(),
        "opencode" | "pi" | "antigravity" | "claude_code" | "codex"
    )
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
    {
        let has_ext = Path::new(trimmed).extension().is_some();
        let exts = ["exe", "cmd", "bat"];
        for dir in dirs {
            if has_ext {
                let direct = dir.join(trimmed);
                if direct.is_file() {
                    return Some(direct);
                }
            }
            // На Windows ВСЕГДА предпочитаем `.exe` / `.cmd` / `.bat` файлу без расширения:
            // npm кладёт рядом POSIX bash-скрипт `bin/pi` (без расширения), который CreateProcessW
            // не может запустить (`os error 193`), и рядом `bin/pi.cmd`.
            for ext in exts {
                let with_ext = dir.join(format!("{trimmed}.{ext}"));
                if with_ext.is_file() {
                    return Some(with_ext);
                }
            }
        }
        None
    }

    #[cfg(not(windows))]
    {
        for dir in dirs {
            let direct = dir.join(trimmed);
            if direct.is_file() {
                return Some(direct);
            }
        }
        None
    }
}

/// Разворачивает стандартный npm `.cmd`-шим на Windows (например `pi.cmd`) напрямую в `(node.exe, cli.js)`,
/// чтобы запускать CLI напрямую через `CreateProcessW` без `cmd.exe /C` (который ломает многострочный
/// `--system-prompt` и спецсимволы `& | > < ^ %`).
#[cfg(windows)]
fn resolve_npm_cmd_shim(cmd_path: &Path) -> Option<(PathBuf, PathBuf)> {
    let content = std::fs::read_to_string(cmd_path).ok()?;
    let rel_js = extract_npm_shim_js_rel(&content)?;
    let dp0 = cmd_path.parent()?;
    let js_path = dp0.join(rel_js);
    if !js_path.is_file() {
        return None;
    }
    let candidates = [
        dp0.join("node.exe"),
        dp0.parent().map(|p| p.join("node.exe")).unwrap_or_default(),
    ];
    let node_bin = candidates
        .into_iter()
        .find(|p| p.is_file())
        .or_else(|| find_in_path("node"))?;
    Some((node_bin, js_path))
}

fn extract_npm_shim_js_rel(content: &str) -> Option<String> {
    for marker in ["%dp0%\\", "%~dp0\\", "%dp0%/", "%~dp0/"] {
        let mut rest = content;
        while let Some(pos) = rest.find(marker) {
            let after = &rest[pos + marker.len()..];
            let end = after
                .find(|c: char| c == '"' || c == '\'' || c.is_whitespace())
                .unwrap_or(after.len());
            let rel = &after[..end];
            let lower = rel.to_ascii_lowercase();
            if lower.ends_with(".js") || lower.ends_with(".mjs") || lower.ends_with(".cjs") {
                return Some(rel.replace('/', "\\"));
            }
            rest = &after[end..];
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
            if let Some((node_bin, js_path)) = resolve_npm_cmd_shim(binary) {
                let mut c = Command::new(node_bin);
                c.arg(js_path);
                c.args(args);
                c
            } else {
                let mut c = Command::new("cmd.exe");
                c.arg("/C").arg(binary);
                c.args(args);
                c
            }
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

fn strip_ansi(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\x1b' {
            if chars.peek() == Some(&'[') {
                chars.next();
                for ch in chars.by_ref() {
                    if ('@'..='~').contains(&ch) {
                        break;
                    }
                }
            }
            continue;
        }
        out.push(c);
    }
    out
}

/// Извлекает чистый номер версии (`2.3.2`, `0.174.0`, `1.8.0`) из вывода `<cli> --version`.
fn extract_version_token(raw: &str) -> Option<String> {
    let clean = strip_ansi(raw);
    for line in clean.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('[') {
            continue;
        }
        for tok in trimmed.split_whitespace() {
            let stripped = tok
                .trim_matches(|c: char| matches!(c, '(' | ')' | ',' | ';' | ':' | '[' | ']'))
                .trim_start_matches(['v', 'V']);
            if stripped.contains('.')
                && stripped.chars().next().is_some_and(|c| c.is_ascii_digit())
                && stripped
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '+'))
            {
                return Some(stripped.to_string());
            }
        }
    }
    None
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
    extract_version_token(&stdout)
        .or_else(|| extract_version_token(&stderr))
        .or_else(|| {
            let clean = strip_ansi(&stdout);
            clean
                .lines()
                .map(str::trim)
                .find(|l| !l.is_empty() && !l.starts_with('['))
                .map(|l| l.chars().take(48).collect())
        })
}

fn user_home_dir() -> Option<PathBuf> {
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
}

fn push_unique_model(out: &mut Vec<HarnessModelInfo>, item: HarnessModelInfo) {
    let trimmed = item.id.trim();
    if !trimmed.is_empty() && !out.iter().any(|x| x.id == trimmed) {
        out.push(item);
    }
}

fn parse_compact_token_count(raw: &str) -> Option<i64> {
    let s = raw.trim().to_ascii_uppercase();
    if s.is_empty() {
        return None;
    }
    if let Some(num) = s.strip_suffix('M') {
        let v: f64 = num.trim().parse().ok()?;
        return Some((v * 1_000_000.0).round() as i64);
    }
    if let Some(num) = s.strip_suffix('K') {
        let v: f64 = num.trim().parse().ok()?;
        return Some((v * 1_000.0).round() as i64);
    }
    s.parse::<i64>().ok()
}

fn is_claude_short_alias(id: &str) -> bool {
    matches!(
        id.trim().to_ascii_lowercase().as_str(),
        "opus" | "sonnet" | "haiku" | "fable" | "default" | "best"
    )
}

/// Читает актуальный каталог моделей Codex из `~/.codex/config.toml` и `~/.codex/models_cache.json`
/// (без чтения каких-либо секретов или `auth.json`).
fn read_codex_local_models() -> Vec<HarnessModelInfo> {
    let codex_dir = std::env::var_os("CODEX_HOME")
        .map(PathBuf::from)
        .or_else(|| user_home_dir().map(|h| h.join(".codex")));
    let Some(dir) = codex_dir else {
        return Vec::new();
    };
    read_codex_models_from_dir(&dir)
}

fn read_codex_models_from_dir(dir: &Path) -> Vec<HarnessModelInfo> {
    let mut preferred_model: Option<String> = None;

    if let Ok(toml_text) = std::fs::read_to_string(dir.join("config.toml")) {
        for line in toml_text.lines() {
            let trimmed = line.trim();
            if trimmed.starts_with('[') {
                break;
            }
            if let Some(rest) = trimmed.strip_prefix("model") {
                let rest = rest.trim_start();
                if let Some(val) = rest.strip_prefix('=') {
                    let val = val
                        .split('#')
                        .next()
                        .unwrap_or("")
                        .trim()
                        .trim_matches('"')
                        .trim_matches('\'');
                    if !val.is_empty() {
                        preferred_model = Some(val.to_string());
                    }
                }
            }
        }
    }

    let mut out: Vec<HarnessModelInfo> = Vec::new();
    if let Ok(raw) = std::fs::read_to_string(dir.join("models_cache.json")) {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
            if let Some(models) = v.get("models").and_then(|m| m.as_array()) {
                for m in models {
                    let visibility = m
                        .get("visibility")
                        .and_then(|s| s.as_str())
                        .unwrap_or("list");
                    if visibility == "hide" {
                        continue;
                    }
                    let Some(slug) = m
                        .get("slug")
                        .and_then(|s| s.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                    else {
                        continue;
                    };
                    let display_name = m
                        .get("display_name")
                        .and_then(|s| s.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(ToString::to_string);
                    let context_limit = m.get("context_window").and_then(|n| n.as_i64());
                    let default_reasoning = m
                        .get("default_reasoning_level")
                        .and_then(|s| s.as_str())
                        .and_then(Reasoning::parse_strict)
                        .filter(|r| *r != Reasoning::Auto);

                    let mut reasoning_levels = Vec::new();
                    if let Some(arr) = m
                        .get("supported_reasoning_levels")
                        .and_then(|a| a.as_array())
                    {
                        for lvl in arr {
                            let eff = lvl
                                .get("effort")
                                .and_then(|s| s.as_str())
                                .or_else(|| lvl.as_str());
                            if let Some(val) = eff
                                .and_then(Reasoning::parse_strict)
                                .filter(|r| *r != Reasoning::Auto)
                            {
                                let desc = lvl
                                    .get("description")
                                    .and_then(|s| s.as_str())
                                    .map(str::trim)
                                    .filter(|s| !s.is_empty())
                                    .map(ToString::to_string);
                                if !reasoning_levels
                                    .iter()
                                    .any(|o: &HarnessReasoningOption| o.value == val)
                                {
                                    reasoning_levels.push(HarnessReasoningOption {
                                        value: val,
                                        description: desc,
                                        model_id_override: None,
                                    });
                                }
                            }
                        }
                    }

                    let supports_reasoning = if reasoning_levels.is_empty() {
                        None
                    } else {
                        Some(true)
                    };

                    push_unique_model(
                        &mut out,
                        HarnessModelInfo {
                            id: slug.to_string(),
                            display_name,
                            context_limit,
                            disabled: false,
                            badge: None,
                            supports_reasoning,
                            reasoning_levels,
                            default_reasoning,
                        },
                    );
                }
            }
        }
    }

    if let Some(pref) = preferred_model {
        if let Some(pos) = out.iter().position(|m| m.id == pref) {
            if pos > 0 {
                let item = out.remove(pos);
                out.insert(0, item);
            }
        } else {
            out.insert(0, HarnessModelInfo::simple(pref));
        }
    }

    out
}

/// Читает актуальный каталог моделей Claude Code из `~/.claude/cache/model-catalog/*-cc.json`,
/// `~/.claude/settings.json` и `~/.claude/stats-cache.json` (без чтения `.credentials.json`).
fn read_claude_local_models() -> Vec<HarnessModelInfo> {
    let claude_dir = std::env::var_os("CLAUDE_CONFIG_DIR")
        .map(PathBuf::from)
        .or_else(|| user_home_dir().map(|h| h.join(".claude")));
    let Some(dir) = claude_dir else {
        return Vec::new();
    };
    read_claude_models_from_dir(&dir)
}

fn read_claude_models_from_dir(dir: &Path) -> Vec<HarnessModelInfo> {
    let mut preferred_model: Option<String> = None;
    let mut enabled_main: Vec<HarnessModelInfo> = Vec::new();
    let mut enabled_other: Vec<HarnessModelInfo> = Vec::new();
    let mut disabled_main: Vec<HarnessModelInfo> = Vec::new();
    let mut disabled_other: Vec<HarnessModelInfo> = Vec::new();
    let mut had_catalog = false;

    // 1. Официальный кэш каталога моделей Claude Code (`cache/model-catalog/*-cc.json`)
    let catalog_dir = dir.join("cache").join("model-catalog");
    if let Ok(entries) = std::fs::read_dir(&catalog_dir) {
        let mut files: Vec<(std::time::SystemTime, PathBuf)> = entries
            .flatten()
            .filter_map(|e| {
                let p = e.path();
                let name = p.file_name()?.to_str()?;
                if !name.ends_with(".json") || name.ends_with(".badges.json") {
                    return None;
                }
                let mtime = e
                    .metadata()
                    .and_then(|m| m.modified())
                    .unwrap_or(std::time::UNIX_EPOCH);
                Some((mtime, p))
            })
            .collect();
        files.sort_by_key(|a| std::cmp::Reverse(a.0));

        if let Some((_, newest)) = files.first() {
            if let Ok(raw) = std::fs::read_to_string(newest) {
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
                    if let Some(cur) = v
                        .pointer("/catalog/state/model")
                        .and_then(|s| s.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty() && !is_claude_short_alias(s))
                    {
                        preferred_model = Some(cur.to_string());
                    }
                    if let Some(models) = v
                        .pointer("/catalog/config/models")
                        .and_then(|m| m.as_array())
                    {
                        for m in models {
                            let Some(id) = m
                                .get("id")
                                .and_then(|s| s.as_str())
                                .map(str::trim)
                                .filter(|s| !s.is_empty())
                            else {
                                continue;
                            };
                            had_catalog = true;
                            let display_name = m
                                .get("name")
                                .and_then(|s| s.as_str())
                                .map(str::trim)
                                .filter(|s| !s.is_empty())
                                .map(ToString::to_string);
                            let section = m
                                .get("section")
                                .and_then(|s| s.as_str())
                                .unwrap_or("overflow");
                            let disabled =
                                m.get("disabled").and_then(|b| b.as_bool()).unwrap_or(false);
                            let badge = m
                                .pointer("/badge/message")
                                .and_then(|s| s.as_str())
                                .map(str::trim)
                                .filter(|s| !s.is_empty())
                                .map(ToString::to_string);
                            let context_limit = m
                                .pointer("/runtime/max_input_tokens")
                                .and_then(|n| n.as_i64());
                            let default_reasoning = m
                                .pointer("/runtime/default_effort")
                                .and_then(|s| s.as_str())
                                .and_then(Reasoning::parse_strict)
                                .filter(|r| *r != Reasoning::Auto);

                            let mut reasoning_levels = Vec::new();
                            if let Some(effs) = m
                                .pointer("/runtime/effort_levels")
                                .and_then(|a| a.as_array())
                            {
                                for e in effs {
                                    if let Some(val) = e
                                        .as_str()
                                        .and_then(Reasoning::parse_strict)
                                        .filter(|r| *r != Reasoning::Auto)
                                    {
                                        if !reasoning_levels
                                            .iter()
                                            .any(|o: &HarnessReasoningOption| o.value == val)
                                        {
                                            reasoning_levels.push(HarnessReasoningOption {
                                                value: val,
                                                description: None,
                                                model_id_override: None,
                                            });
                                        }
                                    }
                                }
                            }
                            let supports_reasoning = if m.get("runtime").is_some() {
                                Some(!reasoning_levels.is_empty())
                            } else {
                                None
                            };

                            let info = HarnessModelInfo {
                                id: id.to_string(),
                                display_name,
                                context_limit,
                                disabled,
                                badge,
                                supports_reasoning,
                                reasoning_levels,
                                default_reasoning,
                            };

                            match (disabled, section == "main") {
                                (false, true) => push_unique_model(&mut enabled_main, info),
                                (false, false) => push_unique_model(&mut enabled_other, info),
                                (true, true) => push_unique_model(&mut disabled_main, info),
                                (true, false) => push_unique_model(&mut disabled_other, info),
                            }
                        }
                    }
                }
            }
        }
    }

    let mut out: Vec<HarnessModelInfo> = Vec::new();
    for item in enabled_main
        .into_iter()
        .chain(enabled_other)
        .chain(disabled_main)
        .chain(disabled_other)
    {
        push_unique_model(&mut out, item);
    }

    // 2. Пользовательские настройки `~/.claude/settings.json` (`model` и ключи `modelSettings`)
    if let Ok(raw) = std::fs::read_to_string(dir.join("settings.json")) {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
            if let Some(m) = v.get("model").and_then(|s| s.as_str()).map(str::trim) {
                if !m.is_empty() && (!had_catalog || !is_claude_short_alias(m)) {
                    if preferred_model.is_none() {
                        preferred_model = Some(m.to_string());
                    }
                    if !had_catalog {
                        push_unique_model(&mut out, HarnessModelInfo::simple(m));
                    }
                }
            }
            if !had_catalog {
                if let Some(map) = v.get("modelSettings").and_then(|o| o.as_object()) {
                    for k in map.keys() {
                        if !is_claude_short_alias(k) {
                            push_unique_model(&mut out, HarnessModelInfo::simple(k));
                        }
                    }
                }
            }
        }
    }

    // 3. Недавно использованные модели из `~/.claude/stats-cache.json` (если каталога нет)
    if !had_catalog {
        if let Ok(raw) = std::fs::read_to_string(dir.join("stats-cache.json")) {
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
                if let Some(map) = v.get("modelUsage").and_then(|o| o.as_object()) {
                    for k in map.keys() {
                        if !is_claude_short_alias(k) {
                            push_unique_model(&mut out, HarnessModelInfo::simple(k));
                        }
                    }
                }
            }
        }
    }

    // Поднимаем текущую активную модель наверх (только если она не disabled)
    if let Some(pref) = preferred_model {
        if let Some(pos) = out.iter().position(|m| m.id == pref && !m.disabled) {
            if pos > 0 {
                let item = out.remove(pos);
                out.insert(0, item);
            }
        }
    }

    // 4. Fallback: короткие алиасы только если локального каталога совсем нет
    if out.is_empty() {
        for alias in ["sonnet", "opus", "haiku"] {
            push_unique_model(&mut out, HarnessModelInfo::simple(alias));
        }
    }

    out
}

fn read_opencode_default_model() -> Option<String> {
    let cfg_path = user_home_dir()?
        .join(".config")
        .join("opencode")
        .join("opencode.json");
    let raw = std::fs::read_to_string(cfg_path).ok()?;
    let v: serde_json::Value = serde_json::from_str(&raw).ok()?;
    v.get("model")
        .and_then(|s| s.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
}

fn pi_full_reasoning_levels() -> Vec<HarnessReasoningOption> {
    [
        Reasoning::Off,
        Reasoning::Minimal,
        Reasoning::Low,
        Reasoning::Medium,
        Reasoning::High,
        Reasoning::Xhigh,
        Reasoning::Max,
    ]
    .into_iter()
    .map(|value| HarnessReasoningOption {
        value,
        description: None,
        model_id_override: None,
    })
    .collect()
}

fn parse_pi_models_output(raw_stdout: &str) -> Vec<HarnessModelInfo> {
    let clean = strip_ansi(raw_stdout);
    let mut models = Vec::new();
    for line in clean.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('[') || trimmed.starts_with("---") {
            continue;
        }
        let cols: Vec<&str> = trimmed.split_whitespace().collect();
        if cols.len() >= 2 {
            // Заголовок таблицы `provider  model  context  max-out  thinking  images` (в любом регистре)
            if cols[0].eq_ignore_ascii_case("provider") && cols[1].eq_ignore_ascii_case("model") {
                continue;
            }
            if cols[0].starts_with('(') || cols[0].ends_with(':') {
                continue;
            }
            let cand = if cols[1].contains('/') {
                cols[1].to_string()
            } else {
                format!("{}/{}", cols[0], cols[1])
            };
            let context_limit = cols.get(2).and_then(|c| parse_compact_token_count(c));
            let thinking_col = cols.get(4).map(|s| s.to_ascii_lowercase());
            let (supports_reasoning, reasoning_levels) = match thinking_col.as_deref() {
                Some("yes" | "true") => (Some(true), pi_full_reasoning_levels()),
                Some("no" | "false") => (Some(false), Vec::new()),
                _ => (None, Vec::new()),
            };
            push_unique_model(
                &mut models,
                HarnessModelInfo {
                    id: cand,
                    display_name: None,
                    context_limit,
                    disabled: false,
                    badge: None,
                    supports_reasoning,
                    reasoning_levels,
                    default_reasoning: None,
                },
            );
        } else if cols.len() == 1 && cols[0].contains('/') {
            push_unique_model(&mut models, HarnessModelInfo::simple(cols[0]));
        }
    }
    models
}

fn split_agy_reasoning_suffix(raw_id: &str) -> Option<(&str, Reasoning)> {
    const SUFFIXES: &[(&str, Reasoning)] = &[
        ("-minimal", Reasoning::Minimal),
        ("-medium", Reasoning::Medium),
        ("-xhigh", Reasoning::Xhigh),
        ("-ultra", Reasoning::Ultra),
        ("-high", Reasoning::High),
        ("-low", Reasoning::Low),
        ("-max", Reasoning::Max),
        ("-off", Reasoning::Off),
    ];
    let lower = raw_id.to_ascii_lowercase();
    for (suf, level) in SUFFIXES {
        if lower.ends_with(suf) && raw_id.len() > suf.len() {
            return Some((&raw_id[..raw_id.len() - suf.len()], *level));
        }
    }
    None
}

fn strip_agy_display_reasoning_suffix(raw_display: &str) -> String {
    let trimmed = raw_display.trim();
    if let Some(open) = trimmed.rfind('(') {
        if trimmed.ends_with(')') {
            let inside = trimmed[open + 1..trimmed.len() - 1].trim();
            if Reasoning::parse_strict(inside).is_some() {
                return trimmed[..open].trim().to_string();
            }
        }
    }
    trimmed.to_string()
}

/// Парсит вывод `agy models` (формат `<id>   <Display Name (Level)>`),
/// схлопывая дубликаты одного семейства с суффиксами уровня размышлений (`-low`, `-medium`, `-high`, `-xhigh`)
/// в единую модель с `reasoning_levels[].model_id_override`.
fn parse_agy_models_output(raw_stdout: &str) -> Vec<HarnessModelInfo> {
    let clean = strip_ansi(raw_stdout);
    let mut models: Vec<HarnessModelInfo> = Vec::new();

    for line in clean.lines() {
        let l = line.trim();
        let lower = l.to_ascii_lowercase();
        if l.is_empty()
            || lower.starts_with("fetching")
            || lower.starts_with("available")
            || lower.starts_with("model")
            || lower.starts_with("error:")
            || l.starts_with("---")
        {
            continue;
        }
        let Some(first_ws) = l.find(char::is_whitespace) else {
            let tok = l.trim_start_matches(['-', '*', '•']).trim();
            if !tok.is_empty()
                && tok.chars().any(|c| c.is_ascii_alphanumeric())
                && tok.chars().all(|c| {
                    c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '/' | ':' | '@')
                })
            {
                insert_agy_model_row(&mut models, tok, None);
            }
            continue;
        };

        let raw_id = l[..first_ws].trim_start_matches(['-', '*', '•']).trim();
        let raw_display = l[first_ws..].trim();
        if raw_id.is_empty()
            || !raw_id.chars().any(|c| c.is_ascii_alphanumeric())
            || !raw_id.chars().all(|c| {
                c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '/' | ':' | '@')
            })
        {
            continue;
        }
        let disp = if raw_display.is_empty() {
            None
        } else {
            Some(raw_display)
        };
        insert_agy_model_row(&mut models, raw_id, disp);
    }

    for m in &mut models {
        if !m.reasoning_levels.is_empty() {
            m.reasoning_levels.sort_by_key(|o| o.value);
            m.supports_reasoning = Some(true);
        }
    }

    models
}

fn insert_agy_model_row(
    models: &mut Vec<HarnessModelInfo>,
    raw_id: &str,
    raw_display: Option<&str>,
) {
    if let Some((base_id, level)) = split_agy_reasoning_suffix(raw_id) {
        let clean_name = raw_display
            .map(strip_agy_display_reasoning_suffix)
            .filter(|s| !s.is_empty());
        if let Some(existing) = models.iter_mut().find(|m| m.id == base_id) {
            if existing.display_name.is_none() && clean_name.is_some() {
                existing.display_name = clean_name;
            }
            if !existing.reasoning_levels.iter().any(|o| o.value == level) {
                existing.reasoning_levels.push(HarnessReasoningOption {
                    value: level,
                    description: None,
                    model_id_override: Some(raw_id.to_string()),
                });
            }
        } else {
            models.push(HarnessModelInfo {
                id: base_id.to_string(),
                display_name: clean_name,
                context_limit: None,
                disabled: false,
                badge: None,
                supports_reasoning: Some(true),
                reasoning_levels: vec![HarnessReasoningOption {
                    value: level,
                    description: None,
                    model_id_override: Some(raw_id.to_string()),
                }],
                // `agy models` выводит приоритетный вариант первым (напр. `gemini-4-neon-high`).
                default_reasoning: Some(level),
            });
        }
    } else {
        push_unique_model(
            models,
            HarnessModelInfo {
                id: raw_id.to_string(),
                display_name: raw_display.map(ToString::to_string),
                context_limit: None,
                disabled: false,
                badge: None,
                supports_reasoning: Some(false),
                reasoning_levels: Vec::new(),
                default_reasoning: None,
            },
        );
    }
}

/// Загружает структурированный список доступных моделей для выбранного внешнего harness'а.
pub async fn list_harness_models(
    profile: &HarnessProfile,
) -> Result<Vec<HarnessModelInfo>, String> {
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
                let err = strip_ansi(&String::from_utf8_lossy(&out.stderr))
                    .trim()
                    .to_string();
                return Err(if err.is_empty() {
                    "opencode models вернул ошибку".into()
                } else {
                    err
                });
            }
            let text = strip_ansi(&String::from_utf8_lossy(&out.stdout));
            let mut primary = Vec::new();
            let mut openrouter = Vec::new();
            if let Some(def) = read_opencode_default_model() {
                push_unique_model(&mut primary, HarnessModelInfo::simple(def));
            }
            for line in text.lines() {
                let trimmed = line.trim();
                if trimmed.is_empty()
                    || !trimmed.contains('/')
                    || trimmed.starts_with('[')
                    || trimmed.contains(' ')
                {
                    continue;
                }
                if trimmed.starts_with("openrouter/") {
                    push_unique_model(&mut openrouter, HarnessModelInfo::simple(trimmed));
                } else {
                    push_unique_model(&mut primary, HarnessModelInfo::simple(trimmed));
                }
            }
            for m in openrouter {
                push_unique_model(&mut primary, m);
            }
            Ok(primary)
        }
        "pi" => {
            let mut cmd = build_cli_command(&bin, &["--list-models".to_string()]);
            cmd.stdin(Stdio::null());
            let out = tokio::time::timeout(Duration::from_secs(12), cmd.output())
                .await
                .map_err(|_| "таймаут `pi --list-models`".to_string())?
                .map_err(|e| format!("не удалось запустить pi: {e}"))?;
            let text = String::from_utf8_lossy(&out.stdout);
            let models = parse_pi_models_output(&text);
            if models.is_empty() && !out.status.success() {
                let err = strip_ansi(&String::from_utf8_lossy(&out.stderr))
                    .trim()
                    .to_string();
                if !err.is_empty() {
                    return Err(err);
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
            let stdout = strip_ansi(&String::from_utf8_lossy(&out.stdout));
            let stderr = strip_ansi(&String::from_utf8_lossy(&out.stderr));
            let combined = format!("{stdout}\n{stderr}");
            if combined.to_ascii_lowercase().contains("please sign in") {
                return Err(
                    "Antigravity CLI не авторизован — выполните `agy` в терминале для входа (или оставьте «По умолчанию CLI»)."
                        .into(),
                );
            }
            if !out.status.success() {
                let msg = stderr.trim();
                if !msg.is_empty() {
                    return Err(msg.to_string());
                }
            }
            Ok(parse_agy_models_output(&stdout))
        }
        "claude_code" => Ok(read_claude_local_models()),
        "codex" => Ok(read_codex_local_models()),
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

// ── Лимиты аккаунтов / Квоты и реальное контекстное окно внешних CLI ────────

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct QuotaWindow {
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub used_percent: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resets_at: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct HarnessQuotaInfo {
    pub harness_id: String,
    pub harness_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub plan: Option<String>,
    pub windows: Vec<QuotaWindow>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<i64>,
}

#[derive(Clone, Debug, Default)]
pub struct CodexRolloutTelemetry {
    pub last_context_tokens: Option<i64>,
    pub model_context_window: Option<i64>,
    pub quota: Option<HarnessQuotaInfo>,
}

fn live_quota_cache() -> &'static Mutex<HashMap<String, HarnessQuotaInfo>> {
    static CACHE: OnceLock<Mutex<HashMap<String, HarnessQuotaInfo>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn record_live_harness_quota(info: HarnessQuotaInfo) {
    if let Ok(mut map) = live_quota_cache().lock() {
        map.insert(info.harness_id.clone(), info);
    }
}

fn now_unix_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// Определяет реальный `context_limit` модели внешнего CLI (из локального каталога или безопасного фолбэка).
pub fn resolve_harness_model_context_limit(
    profile: &HarnessProfile,
    model_name: &str,
) -> Option<i64> {
    let trimmed = model_name.trim();
    match profile.id.as_str() {
        "codex" => {
            let models = read_codex_local_models();
            if !trimmed.is_empty() {
                if let Some(lim) = models
                    .iter()
                    .find(|m| m.id == trimmed)
                    .and_then(|m| m.context_limit)
                {
                    return Some(lim);
                }
            }
            if let Some(lim) = models.first().and_then(|m| m.context_limit) {
                return Some(lim);
            }
        }
        "claude_code" => {
            let models = read_claude_local_models();
            if !trimmed.is_empty() {
                if let Some(lim) = models
                    .iter()
                    .find(|m| m.id == trimmed)
                    .and_then(|m| m.context_limit)
                {
                    return Some(lim);
                }
            }
            if let Some(lim) = models
                .iter()
                .find(|m| !m.disabled)
                .and_then(|m| m.context_limit)
            {
                return Some(lim);
            }
        }
        _ => {}
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.contains("gemini-")
        || lower.contains("claude-sonnet-5")
        || lower.contains("claude-opus-5")
        || lower.contains("claude-haiku-5")
        || lower.contains("claude-fable-5")
        || lower.contains("claude-sonnet-4-6")
        || lower.contains("claude-opus-4-")
    {
        Some(1_000_000)
    } else if lower.contains("claude") {
        Some(200_000)
    } else if lower.contains("gpt-6.2-sol") || lower.contains("gpt-6.1-terra") {
        Some(500_000)
    } else if lower.contains("gpt-6") || lower.contains("gpt-5") {
        Some(272_000)
    } else {
        None
    }
}

fn format_window_label(window_minutes: i64) -> String {
    if window_minutes >= 1440 && window_minutes % 1440 == 0 {
        format!("{}д", window_minutes / 1440)
    } else if window_minutes >= 60 && window_minutes % 60 == 0 {
        format!("{}ч", window_minutes / 60)
    } else {
        format!("{window_minutes}м")
    }
}

fn title_case_plan(raw: &str) -> String {
    let mut chars = raw.trim().chars();
    match chars.next() {
        Some(first) => format!("{}{}", first.to_uppercase(), chars.as_str()),
        None => String::new(),
    }
}

fn parse_codex_token_count_line(line: &str, updated_at: i64) -> Option<CodexRolloutTelemetry> {
    if !line.contains("\"token_count\"") {
        return None;
    }
    let v: serde_json::Value = serde_json::from_str(line).ok()?;
    let payload = v.get("payload")?;
    if payload.get("type").and_then(|s| s.as_str()) != Some("token_count") {
        return None;
    }
    let last_context_tokens = payload
        .pointer("/info/last_token_usage/total_tokens")
        .and_then(|n| n.as_i64())
        .or_else(|| {
            let inp = payload
                .pointer("/info/last_token_usage/input_tokens")
                .and_then(|n| n.as_i64())?;
            let out = payload
                .pointer("/info/last_token_usage/output_tokens")
                .and_then(|n| n.as_i64())
                .unwrap_or(0);
            Some(inp + out)
        });
    let model_context_window = payload
        .pointer("/info/model_context_window")
        .and_then(|n| n.as_i64())
        .filter(|&n| n > 0);

    let quota = payload.get("rate_limits").and_then(|rl| {
        if rl.is_null() {
            return None;
        }
        let mut windows = Vec::new();
        for key in ["primary", "secondary"] {
            if let Some(w) = rl.get(key).filter(|x| x.is_object()) {
                let used = w.get("used_percent").and_then(|n| n.as_f64());
                let mins = w
                    .get("window_minutes")
                    .and_then(|n| n.as_i64())
                    .unwrap_or(if key == "primary" { 300 } else { 10080 });
                let resets_at = w.get("resets_at").and_then(|n| n.as_i64());
                if used.is_some() {
                    windows.push(QuotaWindow {
                        label: format!("{} лимит", format_window_label(mins)),
                        used_percent: used.map(|u| u.clamp(0.0, 100.0)),
                        resets_at,
                        detail: None,
                    });
                }
            }
        }
        if let Some(cred) = rl.get("credits").filter(|x| x.is_object()) {
            let unlimited = cred
                .get("unlimited")
                .and_then(|b| b.as_bool())
                .unwrap_or(false);
            let has_credits = cred
                .get("has_credits")
                .and_then(|b| b.as_bool())
                .unwrap_or(false);
            let balance = cred
                .get("balance")
                .and_then(|s| s.as_str())
                .unwrap_or("0")
                .trim();
            if unlimited {
                windows.push(QuotaWindow {
                    label: "Кредиты".into(),
                    used_percent: None,
                    resets_at: None,
                    detail: Some("безлимит".into()),
                });
            } else if has_credits && balance != "0" && !balance.is_empty() {
                windows.push(QuotaWindow {
                    label: "Кредиты".into(),
                    used_percent: None,
                    resets_at: None,
                    detail: Some(balance.to_string()),
                });
            }
        }
        let plan = rl
            .get("plan_type")
            .and_then(|s| s.as_str())
            .map(title_case_plan)
            .filter(|s| !s.is_empty());
        if windows.is_empty() && plan.is_none() {
            return None;
        }
        Some(HarnessQuotaInfo {
            harness_id: "codex".into(),
            harness_name: "OpenAI Codex".into(),
            plan,
            windows,
            note: None,
            updated_at: Some(updated_at),
        })
    });

    Some(CodexRolloutTelemetry {
        last_context_tokens,
        model_context_window,
        quota,
    })
}

fn find_codex_rollout_files(dir: &Path, thread_id: Option<&str>) -> Vec<(SystemTime, PathBuf)> {
    let mut stack = vec![dir.to_path_buf()];
    let mut files: Vec<(SystemTime, PathBuf)> = Vec::new();
    while let Some(cur) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&cur) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                stack.push(path);
                continue;
            }
            let Some(name) = path.file_name().and_then(|s| s.to_str()) else {
                continue;
            };
            if !name.ends_with(".jsonl") {
                continue;
            }
            if let Some(tid) = thread_id {
                if !name.contains(tid) {
                    continue;
                }
            }
            let mtime = entry
                .metadata()
                .and_then(|m| m.modified())
                .unwrap_or(UNIX_EPOCH);
            files.push((mtime, path));
        }
    }
    files.sort_by_key(|a| std::cmp::Reverse(a.0));
    files
}

/// Читает локальную телеметрию (последний `token_count` и `rate_limits`) из `~/.codex/sessions/**/rollout-*.jsonl`
/// без чтения секретов или `auth.json`.
pub fn read_codex_rollout_telemetry(thread_id: Option<&str>) -> Option<CodexRolloutTelemetry> {
    let codex_dir = std::env::var_os("CODEX_HOME")
        .map(PathBuf::from)
        .or_else(|| user_home_dir().map(|h| h.join(".codex")))?;
    let sessions_dir = codex_dir.join("sessions");
    if !sessions_dir.is_dir() {
        return None;
    }
    read_codex_rollout_telemetry_from_dir(&sessions_dir, thread_id)
}

fn read_codex_rollout_telemetry_from_dir(
    sessions_dir: &Path,
    thread_id: Option<&str>,
) -> Option<CodexRolloutTelemetry> {
    let files = find_codex_rollout_files(sessions_dir, thread_id);
    for (mtime, path) in files.into_iter().take(5) {
        let Ok(raw) = std::fs::read_to_string(&path) else {
            continue;
        };
        let ts = mtime
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or_else(|_| now_unix_secs());
        for line in raw.lines().rev() {
            if let Some(tel) = parse_codex_token_count_line(line, ts) {
                if tel.quota.is_some() || tel.last_context_tokens.is_some() {
                    return Some(tel);
                }
            }
        }
    }
    None
}

fn parse_rfc3339_utc_secs(raw: &str) -> Option<i64> {
    let s = raw.trim();
    let base = s.strip_suffix('Z').or_else(|| s.strip_suffix('z'))?;
    let (date_part, time_part) = base.split_once('T')?;
    let mut d = date_part.split('-');
    let year: i64 = d.next()?.parse().ok()?;
    let month: i64 = d.next()?.parse().ok()?;
    let day: i64 = d.next()?.parse().ok()?;
    let time_clean = time_part.split('.').next()?;
    let mut t = time_clean.split(':');
    let hour: i64 = t.next()?.parse().ok()?;
    let min: i64 = t.next()?.parse().ok()?;
    let sec: i64 = t.next()?.parse().ok()?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    // Алгоритм Ховарда Хиннанта: количество дней с 1970-01-01 UTC.
    let y = if month <= 2 { year - 1 } else { year };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let m = month;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    let ts = days * 86_400 + hour * 3_600 + min * 60 + sec;
    (ts > 0).then_some(ts)
}

fn short_agy_group_name(raw: &str) -> String {
    let lower = raw.trim().to_ascii_lowercase();
    if lower.starts_with("gemini") {
        "Gemini".to_string()
    } else if lower.contains("claude") && lower.contains("gpt") {
        "Claude/GPT".to_string()
    } else {
        raw.trim()
            .trim_end_matches(" models")
            .trim_end_matches(" Models")
            .to_string()
    }
}

fn parse_agy_usage_json(raw: &str) -> Option<HarnessQuotaInfo> {
    let clean = strip_ansi(raw);
    let trimmed = clean.trim();
    if trimmed.is_empty() {
        return None;
    }
    let v: serde_json::Value = serde_json::from_str(trimmed).ok()?;
    let mut windows = Vec::new();
    let plan = v
        .get("plan")
        .or_else(|| v.get("tier"))
        .or_else(|| v.get("planName"))
        .or_else(|| v.pointer("/command/data/plan"))
        .or_else(|| v.pointer("/command/data/tier"))
        .and_then(|s| s.as_str())
        .map(title_case_plan)
        .filter(|s| !s.is_empty());

    // 1. Официальный формат `agy usage --json`: `command.data.groups[].buckets[]`
    if let Some(groups) = v
        .pointer("/command/data/groups")
        .or_else(|| v.get("groups"))
        .and_then(|a| a.as_array())
    {
        for grp in groups {
            let grp_name = grp
                .get("name")
                .and_then(|s| s.as_str())
                .map(short_agy_group_name)
                .unwrap_or_else(|| "Antigravity".to_string());
            let Some(buckets) = grp.get("buckets").and_then(|b| b.as_array()) else {
                continue;
            };
            let mut group_windows: Vec<(u8, QuotaWindow)> = Vec::new();
            for b in buckets {
                let win_raw = b.get("window").and_then(|s| s.as_str()).unwrap_or("");
                let (sort_key, win_label) = match win_raw.to_ascii_lowercase().as_str() {
                    "5h" | "five_hour" => (0u8, "5ч".to_string()),
                    "weekly" | "7d" | "seven_day" => (1u8, "7д".to_string()),
                    "" => (
                        2u8,
                        b.get("name")
                            .and_then(|s| s.as_str())
                            .unwrap_or("лимит")
                            .to_string(),
                    ),
                    other => (2u8, other.to_string()),
                };
                let used_percent = b
                    .get("remaining_fraction")
                    .or_else(|| b.get("remainingFraction"))
                    .and_then(|n| n.as_f64())
                    .map(|rem| ((1.0 - rem) * 100.0).clamp(0.0, 100.0))
                    .or_else(|| {
                        b.get("used_percent")
                            .or_else(|| b.get("usedPercent"))
                            .and_then(|n| n.as_f64())
                            .map(|u| u.clamp(0.0, 100.0))
                    });
                let resets_at = b
                    .get("reset_time")
                    .or_else(|| b.get("resetTime"))
                    .and_then(|s| s.as_str())
                    .and_then(parse_rfc3339_utc_secs)
                    .or_else(|| {
                        b.get("resets_at")
                            .or_else(|| b.get("resetsAt"))
                            .and_then(|n| n.as_i64())
                            .filter(|&ts| ts > 0)
                    });
                if used_percent.is_some() {
                    group_windows.push((
                        sort_key,
                        QuotaWindow {
                            label: format!("{grp_name} · {win_label}"),
                            used_percent,
                            resets_at,
                            detail: None,
                        },
                    ));
                }
            }
            group_windows.sort_by_key(|(k, _)| *k);
            for (_, w) in group_windows {
                windows.push(w);
            }
        }
    }

    // 2. Fallback для плоских форматов (`quotas` / `models` / `buckets`)
    if windows.is_empty() {
        let extract_item = |obj: &serde_json::Map<String, serde_json::Value>,
                            fallback_label: Option<&str>|
         -> Option<QuotaWindow> {
            let label = obj
                .get("label")
                .or_else(|| obj.get("displayName"))
                .or_else(|| obj.get("model"))
                .or_else(|| obj.get("name"))
                .or_else(|| obj.get("id"))
                .and_then(|s| s.as_str())
                .or(fallback_label)?
                .trim()
                .to_string();
            let used_percent = obj
                .get("usedPercent")
                .or_else(|| obj.get("used_percent"))
                .and_then(|n| n.as_f64())
                .or_else(|| {
                    obj.get("remainingPercent")
                        .or_else(|| obj.get("remaining_percent"))
                        .and_then(|n| n.as_f64())
                        .map(|rem| (100.0 - rem).clamp(0.0, 100.0))
                })
                .or_else(|| {
                    obj.get("remainingFraction")
                        .or_else(|| obj.get("remaining_fraction"))
                        .and_then(|n| n.as_f64())
                        .map(|f| ((1.0 - f) * 100.0).clamp(0.0, 100.0))
                });
            let resets_at = obj
                .get("reset_time")
                .or_else(|| obj.get("resetTime"))
                .and_then(|s| s.as_str())
                .and_then(parse_rfc3339_utc_secs)
                .or_else(|| {
                    obj.get("resetsAt")
                        .or_else(|| obj.get("resets_at"))
                        .and_then(|n| n.as_i64())
                        .filter(|&ts| ts > 0)
                });
            used_percent.map(|u| QuotaWindow {
                label,
                used_percent: Some(u.clamp(0.0, 100.0)),
                resets_at,
                detail: None,
            })
        };

        if let Some(arr) = v
            .as_array()
            .or_else(|| v.get("quotas").and_then(|a| a.as_array()))
            .or_else(|| v.get("models").and_then(|a| a.as_array()))
            .or_else(|| v.get("buckets").and_then(|a| a.as_array()))
        {
            for item in arr {
                if let Some(obj) = item.as_object() {
                    if let Some(w) = extract_item(obj, None) {
                        windows.push(w);
                    }
                }
            }
        }
    }

    if windows.is_empty() && plan.is_none() {
        return None;
    }
    Some(HarnessQuotaInfo {
        harness_id: "antigravity".into(),
        harness_name: "Antigravity (agy)".into(),
        plan,
        windows,
        note: None,
        updated_at: Some(now_unix_secs()),
    })
}

fn read_claude_local_usage_summary() -> Option<HarnessQuotaInfo> {
    if let Ok(cache) = live_quota_cache().lock() {
        if let Some(live) = cache.get("claude_code") {
            return Some(live.clone());
        }
    }
    let claude_dir = std::env::var_os("CLAUDE_CONFIG_DIR")
        .map(PathBuf::from)
        .or_else(|| user_home_dir().map(|h| h.join(".claude")))?;
    let raw = std::fs::read_to_string(claude_dir.join("stats-cache.json")).ok()?;
    let v: serde_json::Value = serde_json::from_str(&raw).ok()?;
    let last_day = v
        .get("dailyModelTokens")
        .and_then(|a| a.as_array())
        .and_then(|a| a.last())?;
    let date = last_day
        .get("date")
        .and_then(|s| s.as_str())
        .unwrap_or("последний день");
    let total_tokens: i64 = last_day
        .get("tokensByModel")
        .and_then(|o| o.as_object())
        .map(|m| m.values().filter_map(|x| x.as_i64()).sum())
        .unwrap_or(0);
    let formatted_toks = if total_tokens >= 1_000_000 {
        format!("{:.1}M ток.", total_tokens as f64 / 1_000_000.0)
    } else if total_tokens >= 1_000 {
        format!("{:.1}k ток.", total_tokens as f64 / 1_000.0)
    } else {
        format!("{total_tokens} ток.")
    };
    Some(HarnessQuotaInfo {
        harness_id: "claude_code".into(),
        harness_name: "Claude Code".into(),
        plan: None,
        windows: vec![QuotaWindow {
            label: format!("Активность ({date})"),
            used_percent: None,
            resets_at: None,
            detail: Some(formatted_toks),
        }],
        note: Some("Живые % лимита обновятся после хода в Claude Code".into()),
        updated_at: Some(now_unix_secs()),
    })
}

/// Собирает актуальные лимиты аккаунтов / квоты по установленным внешним CLI (без чтения секретов).
pub async fn fetch_harness_quotas(saved: &[HarnessProfile]) -> Vec<HarnessQuotaInfo> {
    let profiles = merge_with_default_harnesses(saved);
    let mut out = Vec::new();

    // 1. Codex — мгновенно из локального rollout-лога (5ч + 7д лимиты + план)
    if let Some(codex_prof) = profiles.iter().find(|p| p.id == "codex") {
        if resolve_harness_binary(codex_prof).is_some() {
            if let Some(tel) = read_codex_rollout_telemetry(None) {
                if let Some(q) = tel.quota {
                    out.push(q);
                }
            }
        }
    }

    // 2. Claude Code — живой rate_limit_event (если был ход) или локальный stats-cache.json
    if let Some(cc_prof) = profiles.iter().find(|p| p.id == "claude_code") {
        if resolve_harness_binary(cc_prof).is_some() {
            if let Some(q) = read_claude_local_usage_summary() {
                out.push(q);
            }
        }
    }

    // 3. Antigravity — штатная команда `agy usage --json`
    if let Some(agy_prof) = profiles.iter().find(|p| p.id == "antigravity") {
        if let Some(bin) = resolve_harness_binary(agy_prof) {
            let mut cmd = build_cli_command(&bin, &["usage".into(), "--json".into()]);
            cmd.stdin(Stdio::null());
            if let Ok(Ok(res)) = tokio::time::timeout(Duration::from_secs(10), cmd.output()).await {
                let stdout = String::from_utf8_lossy(&res.stdout);
                let stderr = String::from_utf8_lossy(&res.stderr);
                let combined_lower = format!("{stdout}\n{stderr}").to_ascii_lowercase();
                if combined_lower.contains("please sign in") {
                    out.push(HarnessQuotaInfo {
                        harness_id: "antigravity".into(),
                        harness_name: "Antigravity (agy)".into(),
                        plan: None,
                        windows: Vec::new(),
                        note: Some("Требуется вход через `agy` в терминале".into()),
                        updated_at: Some(now_unix_secs()),
                    });
                } else if let Some(q) = parse_agy_usage_json(&stdout) {
                    out.push(q);
                }
            }
        }
    }

    out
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

    #[test]
    fn parses_versions_npm_shims_and_pi_codex_claude_model_catalogs() {
        assert_eq!(
            extract_version_token("opencode v2.3.2\n"),
            Some("2.3.2".into())
        );
        assert_eq!(
            extract_version_token("codex-cli 0.174.0"),
            Some("0.174.0".into())
        );
        assert_eq!(
            extract_version_token("2.1.339 (Claude Code)"),
            Some("2.1.339".into())
        );
        assert_eq!(
            extract_version_token("\x1b[32m1.8.0\x1b[0m"),
            Some("1.8.0".into())
        );

        let shim = r#"@ECHO off
"%_prog%"  "%dp0%\node_modules\@earendil-works\pi-coding-agent\dist\bundle\cli.js" %*"#;
        assert_eq!(
            extract_npm_shim_js_rel(shim).as_deref(),
            Some(r"node_modules\@earendil-works\pi-coding-agent\dist\bundle\cli.js")
        );

        let pi_out = "[llama-cpp] failed\nprovider  model                          context  max-out  thinking  images\nstrata    qwen4-35b-a3b-gsq-rco-q2_k_xl  262.1K   16.4K    yes       yes\nlocal     plain-model                    128K     4K       no        no\n";
        let pi_models = parse_pi_models_output(pi_out);
        assert_eq!(pi_models.len(), 2);
        assert_eq!(pi_models[0].id, "strata/qwen4-35b-a3b-gsq-rco-q2_k_xl");
        assert_eq!(pi_models[0].context_limit, Some(262_100));
        assert_eq!(pi_models[0].supports_reasoning, Some(true));
        assert_eq!(pi_models[0].reasoning_levels.len(), 7);
        assert_eq!(pi_models[1].id, "local/plain-model");
        assert_eq!(pi_models[1].supports_reasoning, Some(false));
        assert!(pi_models[1].reasoning_levels.is_empty());

        let agy_out = "\
gemini-4-neon-high               Gemini 4 Neon (High)
gemini-4-neon-xhigh              Gemini 4 Neon (XHigh)
gemini-4-neon-medium             Gemini 4 Neon (Medium)
gemini-4-neon-low                Gemini 4 Neon (Low)
gemini-pro-orchestrator-neon     Orchestrator (Neon)
gemini-pro-orchestrator          Orchestrator (Carbon)
claude-opus-5-5-low              Claude Opus 5.5 (Low)
claude-opus-5-5-high             Claude Opus 5.5 (High)
";
        let agy_models = parse_agy_models_output(agy_out);
        assert_eq!(agy_models.len(), 4);
        assert_eq!(agy_models[0].id, "gemini-4-neon");
        assert_eq!(agy_models[0].display_name.as_deref(), Some("Gemini 4 Neon"));
        assert_eq!(agy_models[0].default_reasoning, Some(Reasoning::High));
        let neon_levels: Vec<(Reasoning, Option<&str>)> = agy_models[0]
            .reasoning_levels
            .iter()
            .map(|o| (o.value, o.model_id_override.as_deref()))
            .collect();
        assert_eq!(
            neon_levels,
            vec![
                (Reasoning::Low, Some("gemini-4-neon-low")),
                (Reasoning::Medium, Some("gemini-4-neon-medium")),
                (Reasoning::High, Some("gemini-4-neon-high")),
                (Reasoning::Xhigh, Some("gemini-4-neon-xhigh")),
            ]
        );
        assert_eq!(agy_models[1].id, "gemini-pro-orchestrator-neon");
        assert_eq!(
            agy_models[1].display_name.as_deref(),
            Some("Orchestrator (Neon)")
        );
        assert_eq!(agy_models[1].supports_reasoning, Some(false));
        assert_eq!(agy_models[3].id, "claude-opus-5-5");
        assert_eq!(agy_models[3].reasoning_levels.len(), 2);

        let base = std::env::temp_dir().join(format!("retr_harness_test_{}", std::process::id()));
        let codex_tmp = base.join("codex");
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(&codex_tmp).unwrap();
        std::fs::write(
            codex_tmp.join("config.toml"),
            "model = \"gpt-6.1-sol\"\n[tui]\n",
        )
        .unwrap();
        std::fs::write(
            codex_tmp.join("models_cache.json"),
            r#"{"models":[{"slug":"gpt-6.2-sol","display_name":"GPT-6.2-Sol","context_window":500000,"default_reasoning_level":"low","supported_reasoning_levels":[{"effort":"low","description":"Fast"},{"effort":"ultra","description":"Deep"}],"visibility":"list"},{"slug":"gpt-hidden","visibility":"hide"},{"slug":"gpt-6.1-sol","display_name":"GPT-6.1-Sol","context_window":272000,"visibility":"list"}]}"#,
        )
        .unwrap();
        let codex_models = read_codex_models_from_dir(&codex_tmp);
        assert_eq!(codex_models.len(), 2);
        assert_eq!(codex_models[0].id, "gpt-6.1-sol");
        assert_eq!(codex_models[0].context_limit, Some(272_000));
        assert_eq!(codex_models[1].id, "gpt-6.2-sol");
        assert_eq!(codex_models[1].default_reasoning, Some(Reasoning::Low));
        assert_eq!(codex_models[1].reasoning_levels.len(), 2);
        assert_eq!(codex_models[1].reasoning_levels[1].value, Reasoning::Ultra);

        let claude_tmp = base.join("claude");
        let cat_dir = claude_tmp.join("cache").join("model-catalog");
        std::fs::create_dir_all(&cat_dir).unwrap();
        std::fs::write(
            cat_dir.join("abc-cc.json"),
            r#"{"catalog":{"state":{"model":"claude-sonnet-5-5"},"config":{"models":[{"id":"claude-opus-5-5","name":"Opus 5.5","section":"main","disabled":true,"badge":{"message":"Pro"},"runtime":{"max_input_tokens":1000000,"effort_levels":["low","high","max"],"default_effort":"high"}},{"id":"claude-sonnet-5-5","name":"Sonnet 5.5","section":"main","runtime":{"max_input_tokens":1000000,"effort_levels":["low","medium","high","xhigh","max"],"default_effort":"medium"}},{"id":"claude-haiku-4-5","name":"Haiku 4.5","section":"overflow","runtime":{"max_input_tokens":200000}}]}}}"#,
        )
        .unwrap();
        let claude_models = read_claude_models_from_dir(&claude_tmp);
        assert_eq!(claude_models.len(), 3);
        assert_eq!(claude_models[0].id, "claude-sonnet-5-5");
        assert_eq!(claude_models[0].display_name.as_deref(), Some("Sonnet 5.5"));
        assert!(!claude_models[0].disabled);
        assert_eq!(claude_models[0].reasoning_levels.len(), 5);
        assert_eq!(claude_models[1].id, "claude-haiku-4-5");
        assert_eq!(claude_models[1].supports_reasoning, Some(false));
        assert_eq!(claude_models[2].id, "claude-opus-5-5");
        assert!(claude_models[2].disabled);
        assert_eq!(claude_models[2].badge.as_deref(), Some("Pro"));
        assert!(!claude_models.iter().any(|m| m.id == "sonnet"));

        // Парсер локальной телеметрии и квот Codex (из rollout JSONL)
        let codex_line = r#"{"type":"event_msg","payload":{"type":"token_count","info":{"last_token_usage":{"total_tokens":48366},"model_context_window":828400},"rate_limits":{"plan_type":"plus","primary":{"used_percent":3.0,"window_minutes":300,"resets_at":1796777769},"secondary":{"used_percent":12.0,"window_minutes":10080,"resets_at":1796930336}}}}"#;
        let tel = parse_codex_token_count_line(codex_line, 1000).unwrap();
        assert_eq!(tel.last_context_tokens, Some(48_366));
        assert_eq!(tel.model_context_window, Some(828_400));
        let q = tel.quota.unwrap();
        assert_eq!(q.plan.as_deref(), Some("Plus"));
        assert_eq!(q.windows.len(), 2);
        assert_eq!(q.windows[0].label, "5ч лимит");
        assert_eq!(q.windows[0].used_percent, Some(3.0));
        assert_eq!(q.windows[1].label, "7д лимит");
        assert_eq!(q.windows[1].used_percent, Some(12.0));

        // Парсер реального JSON `agy usage --json` (`command.data.groups[].buckets[]`)
        let agy_q = parse_agy_usage_json(
            r#"{"status":"SUCCESS","command":{"name":"usage","data":{"groups":[{"name":"Gemini Models","buckets":[{"id":"gemini-weekly","window":"weekly","remaining_fraction":0.22,"reset_time":"2026-12-13T12:21:56Z"},{"id":"gemini-5h","window":"5h","remaining_fraction":0.38,"reset_time":"2026-12-08T23:24:00Z"}]},{"name":"Claude and GPT models","buckets":[{"id":"3p-weekly","window":"weekly","remaining_fraction":1,"reset_time":"1970-01-01T00:00:00Z"},{"id":"3p-5h","window":"5h","remaining_fraction":1,"reset_time":"1970-01-01T00:00:00Z"}]}]}}}"#,
        )
        .unwrap();
        assert_eq!(agy_q.windows.len(), 4);
        assert_eq!(agy_q.windows[0].label, "Gemini · 5ч");
        assert!((agy_q.windows[0].used_percent.unwrap() - 62.0).abs() < 0.01);
        assert!(agy_q.windows[0].resets_at.is_some());
        assert_eq!(agy_q.windows[1].label, "Gemini · 7д");
        assert!((agy_q.windows[1].used_percent.unwrap() - 78.0).abs() < 0.01);
        assert_eq!(agy_q.windows[2].label, "Claude/GPT · 5ч");
        assert_eq!(agy_q.windows[2].used_percent, Some(0.0));
        assert_eq!(agy_q.windows[2].resets_at, None);

        let _ = std::fs::remove_dir_all(&base);
    }

    #[tokio::test]
    #[ignore = "live local CLI smoke check"]
    async fn live_detect_and_list_models_smoke() {
        let detected = detect_harnesses(&[]).await;
        for h in &detected {
            println!(
                "HARNESS {} | installed={} | version={:?} | path={:?}",
                h.id, h.installed, h.version, h.binary_path
            );
            let prof = default_harness_profiles()
                .into_iter()
                .find(|p| p.id == h.id)
                .unwrap();
            match list_harness_models(&prof).await {
                Ok(models) => {
                    let preview: Vec<String> = models
                        .iter()
                        .take(10)
                        .map(|m| {
                            format!(
                                "{} (name={:?}, disabled={}, badge={:?}, levels={})",
                                m.id,
                                m.display_name,
                                m.disabled,
                                m.badge,
                                m.reasoning_levels.len()
                            )
                        })
                        .collect();
                    println!("  MODELS ({}): {:?}", models.len(), preview);
                }
                Err(e) => println!("  MODELS ERR: {e}"),
            }
        }
    }
}
