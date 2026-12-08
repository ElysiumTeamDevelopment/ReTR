//! Команды ИИ (ARCH §5.4, scope 0.99): провайдеры, список моделей (кэш 5 мин),
//! refine с контекстом ±N строк (порт legacy get_context_for_*_item).

use std::collections::HashMap;
use std::time::Duration;

use rpy_ai::prompt::{ContextLine, PromptMode};
use rpy_ai::provider::{AiProvider, Reasoning, RefineRequest};
use rpy_ai::{gemini, openai_compat};
use rpy_core::{DocId, Document, Item, ItemId, Mode};
use serde::Serialize;
use tauri::State;

use crate::error::AppError;
use crate::keystore;
use crate::settings::Settings;
use crate::{lock, AppState};

/// Кэш списков моделей: 5 минут (ARCH §5.4).
const MODELS_CACHE_TTL: Duration = Duration::from_secs(300);

#[derive(Debug, Serialize)]
pub struct ProviderInfo {
    pub id: String,
    pub configured: bool,
    pub models_cached: Option<Vec<String>>,
}

#[derive(Debug, Serialize)]
pub struct ProvidersOk {
    pub providers: Vec<ProviderInfo>,
}

#[derive(Debug, Serialize)]
pub struct LanguagesOk {
    pub languages: Vec<rpy_ai::Language>,
}

#[derive(Debug, Serialize)]
pub struct ModelsOk {
    pub models: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct RefineOk {
    pub suggestion: String,
    pub warnings: Vec<String>,
}

fn validate_provider(provider: &str) -> Result<(), AppError> {
    if keystore::is_known_provider(provider) {
        Ok(())
    } else {
        Err(AppError::Validation(format!(
            "unknown provider: {provider}"
        )))
    }
}

fn request_delay(settings: &Settings) -> Duration {
    Duration::from_millis(settings.request_delay_ms.max(1) as u64)
}

/// Сборка провайдера из настроек + keyring.
fn build_provider(
    provider: &str,
    model: &str,
    settings: &Settings,
    keys: &dyn keystore::KeyStore,
) -> Result<Box<dyn AiProvider>, AppError> {
    let delay = request_delay(settings);
    match provider {
        "gemini" => {
            let key = keys
                .get("gemini")?
                .ok_or_else(|| AppError::Auth("API key for Gemini is not configured".into()))?;
            let model = if model.is_empty() {
                settings.default_model.clone()
            } else {
                model.to_string()
            };
            Ok(Box::new(gemini::GeminiProvider::new(key, model, delay)))
        }
        "openai_compat" => {
            let key = keys.get("openai_compat")?.ok_or_else(|| {
                AppError::Auth("API key for OpenAI-compatible provider is not configured".into())
            })?;
            let base_url = settings
                .openai_base_url
                .clone()
                .ok_or_else(|| AppError::Validation("openai_base_url is not configured".into()))?;
            let model = if model.is_empty() {
                settings.default_model.clone()
            } else {
                model.to_string()
            };
            Ok(Box::new(openai_compat::OpenAiCompatProvider::new(
                base_url, key, model, delay,
            )))
        }
        other => Err(AppError::Validation(format!("unknown provider: {other}"))),
    }
}

/// Целевой язык: детект документа (если включено) → иначе настройка.
fn effective_target_lang(doc: &Document, settings: &Settings) -> String {
    if settings.use_detected_target_lang {
        if let Some(lang) = &doc.target_lang {
            return lang.clone();
        }
    }
    settings.default_target_language.clone()
}

fn effective_source_lang(doc: &Document, settings: &Settings) -> String {
    doc.source_lang
        .clone()
        .unwrap_or_else(|| settings.default_source_language.clone())
}

/// Контекст ±context_lines вокруг целевой строки (порт legacy
/// `get_context_for_translate_item` / `get_context_for_direct_item`).
pub fn build_context(doc: &Document, target: &Item, context_lines: u32) -> Vec<ContextLine> {
    let n = context_lines as usize;
    let target_line = target.line_idx;
    let start = target_line.saturating_sub(n);
    let end = (target_line + n + 1).min(doc.lines.len());
    let mut by_line: HashMap<usize, &Item> = HashMap::new();
    let mut orig_by_line: HashMap<usize, &Item> = HashMap::new();
    for it in &doc.items {
        by_line.entry(it.line_idx).or_insert(it);
        if let Some(o) = &it.original {
            orig_by_line.entry(o.line_idx).or_insert(it);
        }
    }
    let mut lines = Vec::with_capacity(end.saturating_sub(start));
    for i in start..end {
        let content = doc.lines[i].clone();
        let mut cl = ContextLine {
            line_index: i,
            is_target: i == target_line,
            content,
            ..Default::default()
        };
        if doc.mode == Mode::Translate {
            if let Some(it) = by_line.get(&i) {
                cl.is_translation_line = true;
                cl.original = it.original.as_ref().map(|o| o.text.clone());
                cl.translated = Some(it.text.clone());
                cl.char_tag = it.char_tag.clone();
            } else if let Some(it) = orig_by_line.get(&i) {
                cl.is_original_comment = true;
                cl.original = it.original.as_ref().map(|o| o.text.clone());
                cl.char_tag = it.char_tag.clone();
            } else if !cl.content.trim_start().starts_with('#') {
                cl.char_tag = rpy_ai::prompt::char_tag_of_raw_line(&cl.content);
            }
        } else if let Some(it) = by_line.get(&i) {
            cl.is_editable = true;
            cl.current_text = Some(it.text.clone());
            cl.char_tag = it.char_tag.clone();
        }
        lines.push(cl);
    }
    lines
}

#[tauri::command(rename_all = "snake_case")]
pub async fn ai_providers(state: State<'_, AppState>) -> Result<ProvidersOk, AppError> {
    let (gemini_key, openai_key, cache) = {
        let cache = lock(&state.model_cache);
        (
            state.keys.get("gemini")?.is_some(),
            state.keys.get("openai_compat")?.is_some(),
            cache
                .iter()
                .map(|(k, (_, models))| (k.clone(), models.clone()))
                .collect::<HashMap<_, _>>(),
        )
    };
    let openai_base_url_set = {
        let store = lock(&state.settings);
        store.get().openai_base_url.is_some()
    };
    let providers = vec![
        ProviderInfo {
            id: "gemini".into(),
            configured: gemini_key,
            models_cached: cache.get("gemini").cloned(),
        },
        ProviderInfo {
            id: "openai_compat".into(),
            configured: openai_key && openai_base_url_set,
            models_cached: cache.get("openai_compat").cloned(),
        },
    ];
    Ok(ProvidersOk { providers })
}

#[tauri::command(rename_all = "snake_case")]
pub async fn ai_languages() -> Result<LanguagesOk, AppError> {
    Ok(LanguagesOk {
        languages: rpy_ai::languages::languages(),
    })
}

#[tauri::command(rename_all = "snake_case")]
pub async fn ai_list_models(
    state: State<'_, AppState>,
    provider: String,
    force_refresh: Option<bool>,
) -> Result<ModelsOk, AppError> {
    validate_provider(&provider)?;
    // Кэш 5 минут (если не запрошен принудительный refresh).
    if !force_refresh.unwrap_or(false) {
        let cache = lock(&state.model_cache);
        if let Some((ts, models)) = cache.get(&provider) {
            if ts.elapsed() < MODELS_CACHE_TTL {
                return Ok(ModelsOk {
                    models: models.clone(),
                });
            }
        }
    }
    let settings = lock(&state.settings).get().clone();
    let provider_impl = build_provider(&provider, "", &settings, state.keys.as_ref())?;
    let models = provider_impl.list_models().await?;
    lock(&state.model_cache).insert(
        provider.clone(),
        (std::time::Instant::now(), models.clone()),
    );
    Ok(ModelsOk { models })
}

#[tauri::command(rename_all = "snake_case")]
pub async fn ai_refine(
    state: State<'_, AppState>,
    doc_id: DocId,
    item_id: ItemId,
    instruction: String,
    provider: String,
    model: String,
    reasoning: Option<String>,
) -> Result<RefineOk, AppError> {
    validate_provider(&provider)?;
    if instruction.trim().is_empty() {
        return Err(AppError::Validation("empty instruction".into()));
    }
    let reasoning = match reasoning {
        Some(r) if !r.trim().is_empty() => Reasoning::parse(&r),
        _ => {
            let store = lock(&state.settings);
            store.get().default_reasoning
        }
    };
    // Снапшот под замком (без удержания на время сетевых запросов).
    let snapshot = {
        let session = lock(&state.session);
        let entry = session
            .get(doc_id)
            .ok_or_else(|| AppError::NotFound(format!("document {doc_id} not found")))?;
        let doc = &entry.doc;
        let item = doc
            .item(item_id)
            .ok_or_else(|| AppError::NotFound(format!("item {item_id} not found")))?;
        let settings = lock(&state.settings).get().clone();
        let context = build_context(doc, item, settings.context_lines);
        (
            doc.mode,
            item.text.clone(),
            item.char_tag.clone(),
            item.original.as_ref().map(|o| o.text.clone()),
            effective_source_lang(doc, &settings),
            effective_target_lang(doc, &settings),
            context,
            settings,
        )
    };
    let (mode, current_text, char_tag, original, source_lang, target_lang, context, settings) =
        snapshot;
    let provider_impl = build_provider(&provider, &model, &settings, state.keys.as_ref())?;
    let vars_source = match mode {
        Mode::Translate => original.clone().unwrap_or_else(|| current_text.clone()),
        Mode::Direct => current_text.clone(),
    };
    let req = RefineRequest {
        mode: match mode {
            Mode::Translate => PromptMode::Translate,
            Mode::Direct => PromptMode::Direct,
        },
        original_text: original,
        current_text,
        instruction,
        source_lang: Some(source_lang),
        target_lang,
        character_tag: char_tag,
        context,
        reasoning,
    };
    let raw = provider_impl.refine(&req).await?;
    let suggestion = rpy_ai::sanitize::clean_response(&raw);
    let warnings = rpy_ai::sanitize::validate_vars(&vars_source, &suggestion)
        .into_iter()
        .collect();
    Ok(RefineOk {
        suggestion,
        warnings,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use rpy_core::ParseOptions;

    fn parsed_doc(text: &str, mode: Mode) -> Document {
        Document::from_text(text, mode, ParseOptions::default())
    }

    #[test]
    fn direct_context_marks_items_and_target() {
        let doc = parsed_doc(
            "label start:\n    e \"One\"\n    jump somewhere\n    \"Two\"\n",
            Mode::Direct,
        );
        let target = doc.items.iter().find(|i| i.text == "Two").unwrap();
        let ctx = build_context(&doc, target, 15);
        assert_eq!(ctx.len(), 4);
        let l1 = &ctx[1];
        assert!(l1.is_editable);
        assert_eq!(l1.current_text.as_deref(), Some("One"));
        assert_eq!(l1.char_tag.as_deref(), Some("e"));
        let l3 = ctx.iter().find(|c| c.line_index == 3).unwrap();
        assert!(l3.is_target);
        assert!(l3.is_editable);
        let l2 = ctx.iter().find(|c| c.line_index == 2).unwrap();
        assert!(!l2.is_editable);
    }

    #[test]
    fn translate_context_pairs_originals() {
        let text = "translate russian start_001:\n    # e \"Hello\"\n    e \"Привет\"\n";
        let doc = parsed_doc(text, Mode::Translate);
        let target = doc.items.first().expect("item parsed");
        assert_eq!(target.text, "Привет");
        let ctx = build_context(&doc, target, 15);
        let comment_line = ctx.iter().find(|c| c.line_index == 1).unwrap();
        assert!(comment_line.is_original_comment);
        assert_eq!(comment_line.original.as_deref(), Some("Hello"));
        let trans_line = ctx.iter().find(|c| c.line_index == 2).unwrap();
        assert!(trans_line.is_translation_line);
        assert!(trans_line.is_target);
        assert_eq!(trans_line.original.as_deref(), Some("Hello"));
        assert_eq!(trans_line.translated.as_deref(), Some("Привет"));
    }

    #[test]
    fn context_window_limits_lines() {
        let mut text = String::from("label start:\n");
        for i in 0..20 {
            text.push_str(&format!("    \"line {i}\"\n"));
        }
        let doc = parsed_doc(&text, Mode::Direct);
        let target = doc.items.iter().find(|i| i.text == "line 10").unwrap();
        let ctx = build_context(&doc, target, 2);
        let indices: Vec<usize> = ctx.iter().map(|c| c.line_index).collect();
        assert_eq!(indices, vec![9, 10, 11, 12, 13]);
    }

    #[test]
    fn effective_langs_respect_detected() {
        let mut doc = Document::new(Mode::Translate);
        doc.target_lang = Some("ru".into());
        doc.source_lang = Some("en".into());
        let mut settings = Settings {
            use_detected_target_lang: true,
            default_target_language: "es".into(),
            default_source_language: "fr".into(),
            ..Default::default()
        };
        assert_eq!(effective_target_lang(&doc, &settings), "ru");
        assert_eq!(effective_source_lang(&doc, &settings), "en");
        settings.use_detected_target_lang = false;
        assert_eq!(effective_target_lang(&doc, &settings), "es");
    }
}
