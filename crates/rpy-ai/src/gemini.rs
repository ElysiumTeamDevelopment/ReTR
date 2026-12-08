//! Gemini REST v1beta: list models (generateContent-фильтр) + generateContent,
//! safety BLOCK_NONE, ретраи×3 с backoff (порт legacy `configure_gemini` /
//! `refine_text_with_gemini`).

use std::future::Future;
use std::pin::Pin;
use std::time::Duration;

use serde::Deserialize;

use crate::http::shared_client;
use crate::prompt::{build_refine_prompt, RefinePrompt};
use crate::provider::{
    classify_body_error, classify_response_error, classify_transport_error, with_retries, AiError,
    AiProvider, Reasoning, RefineRequest,
};

pub const DEFAULT_BASE_URL: &str = "https://generativelanguage.googleapis.com/v1beta";
pub const DEFAULT_MODEL: &str = "gemini-2.0-flash";

pub struct GeminiProvider {
    client: reqwest::Client,
    base_url: String,
    api_key: String,
    model: String,
    request_delay: Duration,
}

#[derive(Deserialize)]
struct ModelsPage {
    #[serde(default)]
    models: Vec<ModelInfo>,
    #[serde(rename = "nextPageToken")]
    next_page_token: Option<String>,
}

#[derive(Deserialize)]
struct ModelInfo {
    name: String,
    #[serde(default, rename = "supportedGenerationMethods")]
    supported_generation_methods: Vec<String>,
}

#[derive(Deserialize)]
struct GenerateResponse {
    #[serde(default)]
    candidates: Vec<Candidate>,
    #[serde(rename = "promptFeedback")]
    prompt_feedback: Option<PromptFeedback>,
}

#[derive(Deserialize)]
struct Candidate {
    #[serde(default)]
    content: Option<Content>,
    #[serde(rename = "finishReason")]
    finish_reason: Option<String>,
}

#[derive(Deserialize)]
struct Content {
    #[serde(default)]
    parts: Vec<Part>,
}

#[derive(Deserialize)]
struct Part {
    #[serde(default)]
    text: String,
    #[serde(default)]
    thought: bool,
}

#[derive(Deserialize)]
struct PromptFeedback {
    #[serde(rename = "blockReason")]
    block_reason: Option<String>,
}

impl GeminiProvider {
    pub fn new(
        api_key: impl Into<String>,
        model: impl Into<String>,
        request_delay: Duration,
    ) -> Self {
        Self {
            client: shared_client().clone(),
            base_url: DEFAULT_BASE_URL.to_string(),
            api_key: api_key.into(),
            model: model.into(),
            request_delay,
        }
    }

    /// Переопределение base_url (тесты/прокси).
    pub fn with_base_url(mut self, base_url: impl Into<String>) -> Self {
        self.base_url = base_url.into();
        self
    }

    pub fn model(&self) -> &str {
        &self.model
    }

    async fn list_models_once(&self) -> Result<Vec<String>, AiError> {
        let mut models = Vec::new();
        let mut page_token: Option<String> = None;
        loop {
            let mut url = format!("{}/models?pageSize=1000", self.base_url);
            if let Some(token) = &page_token {
                url.push_str(&format!("&pageToken={token}"));
            }
            let resp = self
                .client
                .get(&url)
                .header("x-goog-api-key", &self.api_key)
                .send()
                .await
                .map_err(classify_transport_error)?;
            let status = resp.status();
            let headers = resp.headers().clone();
            let body = resp.text().await.map_err(classify_body_error)?;
            if !status.is_success() {
                return Err(classify_response_error(
                    Some(status.as_u16()),
                    &headers,
                    &body,
                ));
            }
            let page: ModelsPage = serde_json::from_str(&body)
                .map_err(|e| AiError::Other(format!("invalid models response: {e}")))?;
            for m in page.models {
                let generate = m
                    .supported_generation_methods
                    .iter()
                    .any(|s| s == "generateContent");
                if generate && !m.name.to_lowercase().contains("embed") {
                    // legacy показывал имена без префикса "models/".
                    models.push(m.name.trim_start_matches("models/").to_string());
                }
            }
            match page.next_page_token {
                Some(token) => page_token = Some(token),
                None => break,
            }
        }
        models.sort();
        Ok(models)
    }

    async fn generate_once(
        &self,
        prompt: &RefinePrompt,
        reasoning: Reasoning,
    ) -> Result<String, AiError> {
        let url = format!("{}/models/{}:generateContent", self.base_url, self.model);
        let mut body = serde_json::json!({
            "contents": [{ "parts": [{ "text": prompt.user }] }],
            "systemInstruction": { "parts": [{ "text": prompt.system }] },
            "safetySettings": [
                { "category": "HARM_CATEGORY_HARASSMENT", "threshold": "BLOCK_NONE" },
                { "category": "HARM_CATEGORY_HATE_SPEECH", "threshold": "BLOCK_NONE" },
                { "category": "HARM_CATEGORY_SEXUALLY_EXPLICIT", "threshold": "BLOCK_NONE" },
                { "category": "HARM_CATEGORY_DANGEROUS_CONTENT", "threshold": "BLOCK_NONE" }
            ]
        });
        // thinkingBudget: 0 — выключить, -1 — динамический (модель решает сама).
        // Для Auto ничего не шлём — поведение модели по умолчанию.
        if let Some(budget) = thinking_budget(reasoning) {
            body["generationConfig"] = serde_json::json!({
                "thinkingConfig": { "thinkingBudget": budget }
            });
        }
        let resp = self
            .client
            .post(&url)
            .header("x-goog-api-key", &self.api_key)
            .json(&body)
            .send()
            .await
            .map_err(classify_transport_error)?;
        let status = resp.status();
        let headers = resp.headers().clone();
        let text = resp.text().await.map_err(classify_body_error)?;
        if !status.is_success() {
            return Err(classify_response_error(
                Some(status.as_u16()),
                &headers,
                &text,
            ));
        }
        let parsed: GenerateResponse = serde_json::from_str(&text)
            .map_err(|e| AiError::Other(format!("invalid generateContent response: {e}")))?;
        let out = extract_output_text(&parsed);
        if out.trim().is_empty() {
            let reason = parsed
                .prompt_feedback
                .as_ref()
                .and_then(|f| f.block_reason.clone())
                .or_else(|| {
                    parsed
                        .candidates
                        .first()
                        .and_then(|c| c.finish_reason.clone())
                })
                .unwrap_or_else(|| "unknown".to_string());
            return Err(AiError::Blocked(format!(
                "empty or blocked response from Gemini ({reason})"
            )));
        }
        Ok(out)
    }
}

fn extract_output_text(parsed: &GenerateResponse) -> String {
    let mut out = String::new();
    if let Some(candidate) = parsed.candidates.first() {
        if let Some(content) = &candidate.content {
            for part in &content.parts {
                if !part.thought {
                    out.push_str(&part.text);
                }
            }
        }
    }
    out
}

fn thinking_budget(reasoning: Reasoning) -> Option<i64> {
    match reasoning {
        Reasoning::Auto => None,
        Reasoning::Off => Some(0),
        Reasoning::Minimal => Some(1024),
        Reasoning::Low => Some(2048),
        Reasoning::Medium => Some(8192),
        Reasoning::High | Reasoning::Xhigh | Reasoning::Max | Reasoning::Ultra => Some(-1),
    }
}

impl AiProvider for GeminiProvider {
    fn id(&self) -> &'static str {
        "gemini"
    }

    fn list_models(
        &self,
    ) -> Pin<Box<dyn Future<Output = Result<Vec<String>, AiError>> + Send + '_>> {
        Box::pin(with_retries(self.request_delay, || self.list_models_once()))
    }

    fn refine<'a>(
        &'a self,
        req: &'a RefineRequest,
    ) -> Pin<Box<dyn Future<Output = Result<String, AiError>> + Send + 'a>> {
        let prompt = build_refine_prompt(&req.into());
        let reasoning = req.reasoning;
        Box::pin(async move {
            with_retries(self.request_delay, || {
                self.generate_once(&prompt, reasoning)
            })
            .await
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::prompt::PromptMode;

    #[test]
    fn parses_models_page_json() {
        let body = r#"{
            "models": [
                {"name": "models/gemini-2.0-flash", "supportedGenerationMethods": ["generateContent"]},
                {"name": "models/text-embedding-004", "supportedGenerationMethods": ["embedContent"]},
                {"name": "models/gemini-1.5-pro", "supportedGenerationMethods": ["generateContent", "countTextTokens"]}
            ],
            "nextPageToken": "abc"
        }"#;
        let page: ModelsPage = serde_json::from_str(body).unwrap();
        assert_eq!(page.models.len(), 3);
        assert_eq!(page.next_page_token.as_deref(), Some("abc"));
    }

    #[test]
    fn parses_generate_response() {
        let body = r#"{
            "candidates": [{
                "content": {"parts": [{"text": "Привет"}, {"text": ", мир"}]},
                "finishReason": "STOP"
            }]
        }"#;
        let r: GenerateResponse = serde_json::from_str(body).unwrap();
        let parts = &r.candidates[0].content.as_ref().unwrap().parts;
        let joined: String = parts.iter().map(|p| p.text.as_str()).collect();
        assert_eq!(joined, "Привет, мир");
    }

    #[test]
    fn blocked_response_detected() {
        let body = r#"{"promptFeedback": {"blockReason": "SAFETY"}}"#;
        let r: GenerateResponse = serde_json::from_str(body).unwrap();
        assert!(r.candidates.is_empty());
        assert_eq!(
            r.prompt_feedback.unwrap().block_reason.as_deref(),
            Some("SAFETY")
        );
    }

    #[test]
    fn refine_request_converts_to_prompt_input() {
        let req = RefineRequest {
            mode: PromptMode::Direct,
            original_text: None,
            current_text: "Текст".into(),
            instruction: "покороче".into(),
            source_lang: None,
            target_lang: "ru".into(),
            character_tag: None,
            context: vec![],
            reasoning: Reasoning::Auto,
        };
        let input: crate::prompt::RefineInput<'_> = (&req).into();
        let p = build_refine_prompt(&input);
        assert!(p.user.contains("Current Text:\n\"\"\"\nТекст\n\"\"\""));
    }

    #[test]
    fn thinking_budget_mapping() {
        assert_eq!(thinking_budget(Reasoning::Auto), None);
        assert_eq!(thinking_budget(Reasoning::Off), Some(0));
        assert_eq!(thinking_budget(Reasoning::Low), Some(2048));
        assert_eq!(thinking_budget(Reasoning::Medium), Some(8192));
        assert_eq!(thinking_budget(Reasoning::High), Some(-1));
    }

    #[test]
    fn thought_parts_are_excluded_from_output() {
        let body = r#"{
            "candidates": [{
                "content": {"parts": [
                    {"text": "Internal chain of thought...", "thought": true},
                    {"text": "Привет, мир!"}
                ]},
                "finishReason": "STOP"
            }]
        }"#;
        let parsed: GenerateResponse = serde_json::from_str(body).unwrap();
        assert_eq!(extract_output_text(&parsed), "Привет, мир!");
    }

    #[tokio::test]
    async fn transport_error_never_leaks_api_key() {
        // Недоступный локальный порт: проверяем, что ключ передаётся в заголовке,
        // а не в URL, и не попадает в текст ошибки reqwest.
        let secret = "AIzaSySUPER_SECRET_KEY_12345";
        let provider = GeminiProvider::new(secret, DEFAULT_MODEL, Duration::from_millis(1))
            .with_base_url("http://127.0.0.1:1");
        let err = provider.list_models_once().await.unwrap_err();
        assert!(
            !err.to_string().contains(secret),
            "API key leaked in error: {err}"
        );
    }
}
