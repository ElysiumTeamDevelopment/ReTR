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

fn push_unique(out: &mut Vec<String>, candidate: &str) {
    let trimmed = candidate.trim();
    if !trimmed.is_empty() && !out.iter().any(|x| x == trimmed) {
        out.push(trimmed.to_string());
    }
}

/// Читает актуальный каталог моделей Codex из `~/.codex/config.toml` и `~/.codex/models_cache.json`
/// (без чтения каких-либо секретов или `auth.json`).
fn read_codex_local_models() -> Vec<String> {
    let codex_dir = std::env::var_os("CODEX_HOME")
        .map(PathBuf::from)
        .or_else(|| user_home_dir().map(|h| h.join(".codex")));
    let Some(dir) = codex_dir else {
        return Vec::new();
    };
    read_codex_models_from_dir(&dir)
}

fn read_codex_models_from_dir(dir: &Path) -> Vec<String> {
    let mut out = Vec::new();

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
                    push_unique(&mut out, val);
                }
            }
        }
    }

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
                    if let Some(slug) = m.get("slug").and_then(|s| s.as_str()) {
                        push_unique(&mut out, slug);
                    }
                }
            }
        }
    }

    out
}

/// Читает актуальный каталог моделей Claude Code из `~/.claude/cache/model-catalog/*-cc.json`,
/// `~/.claude/settings.json` и `~/.claude/stats-cache.json` (без чтения `.credentials.json`).
fn read_claude_local_models() -> Vec<String> {
    let claude_dir = std::env::var_os("CLAUDE_CONFIG_DIR")
        .map(PathBuf::from)
        .or_else(|| user_home_dir().map(|h| h.join(".claude")));
    let Some(dir) = claude_dir else {
        return Vec::new();
    };
    read_claude_models_from_dir(&dir)
}

fn read_claude_models_from_dir(dir: &Path) -> Vec<String> {
    let mut out = Vec::new();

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
                    if let Some(cur) = v.pointer("/catalog/state/model").and_then(|s| s.as_str()) {
                        push_unique(&mut out, cur);
                    }
                    if let Some(models) = v
                        .pointer("/catalog/config/models")
                        .and_then(|m| m.as_array())
                    {
                        for section in ["main", "overflow"] {
                            for m in models {
                                let sec = m
                                    .get("section")
                                    .and_then(|s| s.as_str())
                                    .unwrap_or("overflow");
                                if sec != section {
                                    continue;
                                }
                                if let Some(id) = m.get("id").and_then(|s| s.as_str()) {
                                    push_unique(&mut out, id);
                                }
                            }
                        }
                        for m in models {
                            if let Some(id) = m.get("id").and_then(|s| s.as_str()) {
                                push_unique(&mut out, id);
                            }
                        }
                    }
                }
            }
        }
    }

    // 2. Пользовательские настройки `~/.claude/settings.json` (`model` и ключи `modelSettings`)
    if let Ok(raw) = std::fs::read_to_string(dir.join("settings.json")) {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
            if let Some(m) = v.get("model").and_then(|s| s.as_str()) {
                push_unique(&mut out, m);
            }
            if let Some(map) = v.get("modelSettings").and_then(|o| o.as_object()) {
                for k in map.keys() {
                    push_unique(&mut out, k);
                }
            }
        }
    }

    // 3. Недавно использованные модели из `~/.claude/stats-cache.json`
    if let Ok(raw) = std::fs::read_to_string(dir.join("stats-cache.json")) {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
            if let Some(map) = v.get("modelUsage").and_then(|o| o.as_object()) {
                for k in map.keys() {
                    push_unique(&mut out, k);
                }
            }
        }
    }

    // 4. Короткие алиасы Claude Code (в конце списка, чтобы реальные ID были на первом плане)
    for alias in ["opus", "sonnet", "haiku", "fable"] {
        push_unique(&mut out, alias);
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

fn parse_pi_models_output(raw_stdout: &str) -> Vec<String> {
    let clean = strip_ansi(raw_stdout);
    let mut models = Vec::new();
    for line in clean.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('[') || trimmed.starts_with("---") {
            continue;
        }
        let cols: Vec<&str> = trimmed.split_whitespace().collect();
        if cols.len() >= 2 {
            // Заголовок таблицы `provider  model  context  max-out ...` (в любом регистре)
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
            push_unique(&mut models, &cand);
        } else if cols.len() == 1 && cols[0].contains('/') {
            push_unique(&mut models, cols[0]);
        }
    }
    models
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
                push_unique(&mut primary, &def);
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
                    push_unique(&mut openrouter, trimmed);
                } else {
                    push_unique(&mut primary, trimmed);
                }
            }
            for m in openrouter {
                push_unique(&mut primary, &m);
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
            let mut models = Vec::new();
            for line in stdout.lines() {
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
                if let Some(tok) = l
                    .split_whitespace()
                    .next()
                    .map(|s| s.trim_start_matches(['-', '*', '•']).trim())
                {
                    if !tok.is_empty()
                        && tok.chars().any(|c| c.is_ascii_alphanumeric())
                        && tok.chars().all(|c| {
                            c.is_ascii_alphanumeric()
                                || matches!(c, '-' | '_' | '.' | '/' | ':' | '@')
                        })
                    {
                        push_unique(&mut models, tok);
                    }
                }
            }
            Ok(models)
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

        let pi_out = "[llama-cpp] failed\nprovider  model                          context\nstrata    qwen4-35b-a3b-gsq-rco-q2_k_xl  262.1K\n";
        assert_eq!(
            parse_pi_models_output(pi_out),
            vec!["strata/qwen4-35b-a3b-gsq-rco-q2_k_xl"]
        );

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
            r#"{"models":[{"slug":"gpt-6.2-sol","visibility":"list"},{"slug":"gpt-hidden","visibility":"hide"},{"slug":"gpt-6.1-sol","visibility":"list"}]}"#,
        )
        .unwrap();
        assert_eq!(
            read_codex_models_from_dir(&codex_tmp),
            vec!["gpt-6.1-sol", "gpt-6.2-sol"]
        );

        let claude_tmp = base.join("claude");
        let cat_dir = claude_tmp.join("cache").join("model-catalog");
        std::fs::create_dir_all(&cat_dir).unwrap();
        std::fs::write(
            cat_dir.join("abc-cc.json"),
            r#"{"catalog":{"state":{"model":"claude-opus-5-5"},"config":{"models":[{"id":"claude-sonnet-5-5","section":"main"},{"id":"claude-haiku-5-5","section":"overflow"}]}}}"#,
        )
        .unwrap();
        let claude_models = read_claude_models_from_dir(&claude_tmp);
        assert_eq!(claude_models[0], "claude-opus-5-5");
        assert_eq!(claude_models[1], "claude-sonnet-5-5");
        assert_eq!(claude_models[2], "claude-haiku-5-5");
        assert!(claude_models.contains(&"sonnet".to_string()));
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
                    let preview: Vec<&str> = models.iter().take(10).map(String::as_str).collect();
                    println!("  MODELS ({}): {:?}", models.len(), preview);
                }
                Err(e) => println!("  MODELS ERR: {e}"),
            }
        }
    }
}
