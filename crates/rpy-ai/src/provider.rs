//! Trait'ы провайдеров и классификация ошибок (PLAN Фаза 4.1, legacy rpyedit_ai.py:
//! ключевые слова network/auth/rate-limit перенесены в типизированные коды).

use std::future::Future;
use std::pin::Pin;
use std::time::Duration;

use thiserror::Error;

use crate::prompt::{ContextLine, PromptMode};

/// Классифицированная ошибка ИИ/перевода (ARCH §5 коды: E_AUTH, E_NETWORK,
/// E_RATE_LIMIT, E_MODEL_NOT_FOUND, E_BLOCKED).
#[derive(Debug, Error, PartialEq, Eq, Clone)]
pub enum AiError {
    #[error("authentication/permission error: {0}")]
    Auth(String),
    #[error("network error: {0}")]
    Network(String),
    #[error("rate limit exceeded: {0}")]
    RateLimit(String),
    #[error("model not found: {0}")]
    ModelNotFound(String),
    #[error("response blocked or empty: {0}")]
    Blocked(String),
    #[error("{0}")]
    Other(String),
}

impl AiError {
    /// Стабильный код для фронтенда (зеркало AppError, ARCH §5).
    pub fn code(&self) -> &'static str {
        match self {
            Self::Auth(_) => "E_AUTH",
            Self::Network(_) => "E_NETWORK",
            Self::RateLimit(_) => "E_RATE_LIMIT",
            Self::ModelNotFound(_) => "E_MODEL_NOT_FOUND",
            Self::Blocked(_) => "E_BLOCKED",
            Self::Other(_) => "E_INTERNAL",
        }
    }
}

/// Запрос уточнения текста (промпт собирается в [`crate::prompt`]).
#[derive(Clone, Debug)]
pub struct RefineRequest {
    pub mode: PromptMode,
    /// Оригинал (для translate-режима; в direct совпадает с current).
    pub original_text: Option<String>,
    pub current_text: String,
    pub instruction: String,
    pub source_lang: Option<String>,
    pub target_lang: String,
    pub character_tag: Option<String>,
    pub context: Vec<ContextLine>,
}

impl<'a> From<&'a RefineRequest> for crate::prompt::RefineInput<'a> {
    fn from(r: &'a RefineRequest) -> Self {
        Self {
            mode: r.mode,
            original_text: r.original_text.as_deref(),
            current_text: &r.current_text,
            instruction: &r.instruction,
            source_lang: r.source_lang.as_deref(),
            target_lang: &r.target_lang,
            character_tag: r.character_tag.as_deref(),
            context: &r.context,
        }
    }
}

/// LLM-провайдер: список моделей + уточнение текста.
///
/// Объектно-безопасен (boxed futures) — диспетчеризация через `Box<dyn AiProvider>`.
pub trait AiProvider: Send + Sync {
    fn id(&self) -> &'static str;
    fn list_models(
        &self,
    ) -> Pin<Box<dyn Future<Output = Result<Vec<String>, AiError>> + Send + '_>>;
    fn refine<'a>(
        &'a self,
        req: &'a RefineRequest,
    ) -> Pin<Box<dyn Future<Output = Result<String, AiError>> + Send + 'a>>;
}

/// Провайдер машинного перевода (Google Translate).
pub trait TranslateProvider: Send + Sync {
    fn translate<'a>(
        &'a self,
        text: &'a str,
        source: &'a str,
        target: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, AiError>> + Send + 'a>>;
}

const AUTH_KEYWORDS: &[&str] = &[
    "api key",
    "api_key",
    "permission denied",
    "authentication",
    "unauthorized",
    "invalid",
    "403",
    "401",
];
const RATE_LIMIT_KEYWORDS: &[&str] = &[
    "rate limit",
    "rate_limit",
    "too many requests",
    "resource exhausted",
    "429",
];
const NETWORK_KEYWORDS: &[&str] = &[
    "deadline exceeded",
    "timeout",
    "timed out",
    "connection refused",
    "connection reset",
    "connection closed",
    "network is unreachable",
    "network unreachable",
    "dns lookup",
    "dns error",
    "error trying to connect",
    "tcp connect error",
    "unavailable",
    "service unavailable",
    "503",
    "502",
];

/// Сообщение из JSON-тела ошибки `{"error": {"message": ...}}`, если есть.
fn extract_error_message(body: &str) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(body).ok()?;
    v.get("error")
        .and_then(|e| e.get("message"))
        .and_then(|m| m.as_str())
        .map(|s| s.to_string())
}

/// Классификация HTTP-ошибки: статус-код первичен, затем ключевые слова legacy.
pub fn classify_http_error(status: Option<u16>, body: &str) -> AiError {
    let message = extract_error_message(body).unwrap_or_else(|| body.to_string());
    let trimmed: String = if message.chars().count() > 300 {
        format!("{}…", message.chars().take(300).collect::<String>())
    } else {
        message.clone()
    };
    let lower = message.to_lowercase();
    let has = |kws: &[&str]| kws.iter().any(|k| lower.contains(k));
    match status {
        Some(401 | 403) => AiError::Auth(trimmed),
        Some(429) => AiError::RateLimit(trimmed),
        Some(404) => AiError::ModelNotFound(trimmed),
        Some(500..=599) => AiError::Network(trimmed),
        _ => {
            if has(RATE_LIMIT_KEYWORDS) {
                AiError::RateLimit(trimmed)
            } else if has(AUTH_KEYWORDS) {
                AiError::Auth(trimmed)
            } else if has(NETWORK_KEYWORDS) {
                AiError::Network(trimmed)
            } else {
                AiError::Other(trimmed)
            }
        }
    }
}

/// Классификация транспортной ошибки reqwest (нет статус-кода).
pub fn classify_transport_error(err: reqwest::Error) -> AiError {
    classify_http_error(err.status().map(|s| s.as_u16()), &err.to_string())
}

/// Классификация reqwest-ошибки получения тела ответа.
pub fn classify_body_error(err: reqwest::Error) -> AiError {
    classify_http_error(err.status().map(|s| s.as_u16()), &err.to_string())
}

const RETRIES: u32 = 3;

/// Три попытки с backoff'ом (порт legacy `refine_text_with_gemini`):
/// Auth/ModelNotFound — без повторов; остальные — sleep `delay × (attempt + 2)`.
pub async fn with_retries<F, Fut, T>(request_delay: Duration, mut attempt: F) -> Result<T, AiError>
where
    F: FnMut() -> Fut,
    Fut: Future<Output = Result<T, AiError>>,
{
    let mut last_err = None;
    for n in 0..RETRIES {
        match attempt().await {
            Ok(v) => return Ok(v),
            Err(e @ (AiError::Auth(_) | AiError::ModelNotFound(_))) => return Err(e),
            Err(e) => {
                last_err = Some(e);
                if n + 1 < RETRIES {
                    tokio::time::sleep(request_delay * (n + 2)).await;
                }
            }
        }
    }
    Err(last_err.expect("at least one attempt failed"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn status_codes_take_precedence() {
        assert!(matches!(
            classify_http_error(Some(401), "{}"),
            AiError::Auth(_)
        ));
        assert!(matches!(
            classify_http_error(Some(403), "{}"),
            AiError::Auth(_)
        ));
        assert!(matches!(
            classify_http_error(Some(429), "{}"),
            AiError::RateLimit(_)
        ));
        assert!(matches!(
            classify_http_error(Some(404), "{}"),
            AiError::ModelNotFound(_)
        ));
        assert!(matches!(
            classify_http_error(Some(503), "{}"),
            AiError::Network(_)
        ));
        assert!(matches!(
            classify_http_error(Some(500), "{}"),
            AiError::Network(_)
        ));
    }

    #[test]
    fn keywords_classify_body_without_status() {
        assert!(matches!(
            classify_http_error(None, "connection refused (os error 10061)"),
            AiError::Network(_)
        ));
        assert!(matches!(
            classify_http_error(None, "API key not valid. Please pass a valid API key."),
            AiError::Auth(_)
        ));
        assert!(matches!(
            classify_http_error(None, "Resource exhausted. Please try again later. 429"),
            AiError::RateLimit(_)
        ));
        assert!(matches!(
            classify_http_error(None, "something completely unexpected"),
            AiError::Other(_)
        ));
    }

    #[test]
    fn error_message_extracted_from_json_body() {
        let body = r#"{"error": {"code": 400, "message": "API key not valid"}}"#;
        let err = classify_http_error(Some(400), body);
        assert_eq!(
            err.to_string(),
            "authentication/permission error: API key not valid"
        );
    }

    #[test]
    fn long_message_is_truncated() {
        let long = "x".repeat(1000);
        let err = classify_http_error(None, &long);
        assert!(err.to_string().len() < 400);
    }

    #[tokio::test]
    async fn retries_on_rate_limit_then_succeeds() {
        let calls = std::sync::atomic::AtomicU32::new(0);
        let res = with_retries(Duration::from_millis(1), || {
            let n = calls.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            async move {
                if n < 2 {
                    Err(AiError::RateLimit("429".into()))
                } else {
                    Ok(7)
                }
            }
        })
        .await;
        assert_eq!(res, Ok(7));
        assert_eq!(calls.load(std::sync::atomic::Ordering::SeqCst), 3);
    }

    #[tokio::test]
    async fn no_retry_on_auth() {
        let calls = std::sync::atomic::AtomicU32::new(0);
        let res: Result<(), AiError> = with_retries(Duration::from_millis(1), || {
            calls.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            async { Err(AiError::Auth("bad key".into())) }
        })
        .await;
        assert!(matches!(res, Err(AiError::Auth(_))));
        assert_eq!(calls.load(std::sync::atomic::Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn gives_up_after_three_attempts() {
        let calls = std::sync::atomic::AtomicU32::new(0);
        let res: Result<(), AiError> = with_retries(Duration::from_millis(1), || {
            calls.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            async { Err(AiError::Other("boom".into())) }
        })
        .await;
        assert!(matches!(res, Err(AiError::Other(_))));
        assert_eq!(calls.load(std::sync::atomic::Ordering::SeqCst), 3);
    }

    #[test]
    fn error_codes_match_arch() {
        assert_eq!(AiError::Auth("x".into()).code(), "E_AUTH");
        assert_eq!(AiError::Network("x".into()).code(), "E_NETWORK");
        assert_eq!(AiError::RateLimit("x".into()).code(), "E_RATE_LIMIT");
        assert_eq!(
            AiError::ModelNotFound("x".into()).code(),
            "E_MODEL_NOT_FOUND"
        );
        assert_eq!(AiError::Blocked("x".into()).code(), "E_BLOCKED");
        assert_eq!(AiError::Other("x".into()).code(), "E_INTERNAL");
    }
}
