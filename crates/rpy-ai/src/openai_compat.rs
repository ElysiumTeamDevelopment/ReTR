//! OpenAI-совместимый провайдер: `{base_url}/v1/chat/completions`,
//! список моделей `{base_url}/v1/models` (OpenAI, OpenRouter, LM Studio и т.п.).

use std::future::Future;
use std::pin::Pin;
use std::time::Duration;

use serde::Deserialize;

use crate::prompt::build_refine_prompt;
use crate::provider::{
    classify_body_error, classify_http_error, classify_transport_error, with_retries, AiError,
    AiProvider, RefineRequest,
};

pub struct OpenAiCompatProvider {
    client: reqwest::Client,
    base_url: String,
    api_key: String,
    model: String,
    request_delay: Duration,
}

#[derive(Deserialize)]
struct ModelsResponse {
    #[serde(default)]
    data: Vec<ModelEntry>,
}

#[derive(Deserialize)]
struct ModelEntry {
    id: String,
}

#[derive(Deserialize)]
struct ChatResponse {
    #[serde(default)]
    choices: Vec<Choice>,
}

#[derive(Deserialize)]
struct Choice {
    message: Option<Message>,
}

#[derive(Deserialize)]
struct Message {
    #[serde(default)]
    content: Option<String>,
}

impl OpenAiCompatProvider {
    /// `base_url` нормализуется: хвостовой `/` и суффикс `/v1` убираются
    /// (эндпоинты добавляются сами).
    pub fn new(
        base_url: impl Into<String>,
        api_key: impl Into<String>,
        model: impl Into<String>,
        request_delay: Duration,
    ) -> Self {
        let base = normalize_base_url(&base_url.into());
        Self {
            client: reqwest::Client::new(),
            base_url: base,
            api_key: api_key.into(),
            model: model.into(),
            request_delay,
        }
    }

    pub fn model(&self) -> &str {
        &self.model
    }

    async fn list_models_once(&self) -> Result<Vec<String>, AiError> {
        let url = format!("{}/v1/models", self.base_url);
        let resp = self
            .client
            .get(&url)
            .bearer_auth(&self.api_key)
            .send()
            .await
            .map_err(classify_transport_error)?;
        let status = resp.status();
        let body = resp.text().await.map_err(classify_body_error)?;
        if !status.is_success() {
            return Err(classify_http_error(Some(status.as_u16()), &body));
        }
        let parsed: ModelsResponse = serde_json::from_str(&body)
            .map_err(|e| AiError::Other(format!("invalid models response: {e}")))?;
        let mut models: Vec<String> = parsed.data.into_iter().map(|m| m.id).collect();
        models.sort();
        Ok(models)
    }

    async fn chat_once(&self, prompt: &str) -> Result<String, AiError> {
        let url = format!("{}/v1/chat/completions", self.base_url);
        let body = serde_json::json!({
            "model": self.model,
            "stream": false,
            "messages": [{ "role": "user", "content": prompt }]
        });
        let resp = self
            .client
            .post(&url)
            .bearer_auth(&self.api_key)
            .json(&body)
            .send()
            .await
            .map_err(classify_transport_error)?;
        let status = resp.status();
        let text = resp.text().await.map_err(classify_body_error)?;
        if !status.is_success() {
            return Err(classify_http_error(Some(status.as_u16()), &text));
        }
        let parsed: ChatResponse = serde_json::from_str(&text)
            .map_err(|e| AiError::Other(format!("invalid chat response: {e}")))?;
        let content = parsed
            .choices
            .first()
            .and_then(|c| c.message.as_ref())
            .and_then(|m| m.content.clone())
            .filter(|c| !c.trim().is_empty())
            .ok_or_else(|| AiError::Blocked("empty response from model".to_string()))?;
        Ok(content)
    }
}

fn normalize_base_url(url: &str) -> String {
    let trimmed = url.trim().trim_end_matches('/');
    trimmed
        .strip_suffix("/v1")
        .unwrap_or(trimmed)
        .trim_end_matches('/')
        .to_string()
}

impl AiProvider for OpenAiCompatProvider {
    fn id(&self) -> &'static str {
        "openai_compat"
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
        Box::pin(async move { with_retries(self.request_delay, || self.chat_once(&prompt)).await })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base_url_normalized() {
        assert_eq!(
            normalize_base_url("https://api.openai.com/v1"),
            "https://api.openai.com"
        );
        assert_eq!(
            normalize_base_url("https://api.openai.com/v1/"),
            "https://api.openai.com"
        );
        assert_eq!(
            normalize_base_url("http://localhost:1234/"),
            "http://localhost:1234"
        );
        assert_eq!(
            normalize_base_url("http://localhost:1234"),
            "http://localhost:1234"
        );
    }

    #[test]
    fn parses_models_response() {
        let body = r#"{"data": [{"id": "gpt-4o-mini"}, {"id": "gpt-4o"}]}"#;
        let parsed: ModelsResponse = serde_json::from_str(body).unwrap();
        let mut ids: Vec<_> = parsed.data.into_iter().map(|m| m.id).collect();
        ids.sort();
        assert_eq!(ids, vec!["gpt-4o", "gpt-4o-mini"]);
    }

    #[test]
    fn parses_chat_response_and_detects_empty() {
        let body = r#"{"choices": [{"message": {"role": "assistant", "content": "Ответ"}}]}"#;
        let parsed: ChatResponse = serde_json::from_str(body).unwrap();
        assert_eq!(
            parsed.choices[0]
                .message
                .as_ref()
                .and_then(|m| m.content.as_deref()),
            Some("Ответ")
        );

        let empty: ChatResponse =
            serde_json::from_str(r#"{"choices": [{"message": {"content": "  "}}]}"#).unwrap();
        let content = empty
            .choices
            .first()
            .and_then(|c| c.message.as_ref())
            .and_then(|m| m.content.clone())
            .filter(|c| !c.trim().is_empty());
        assert!(content.is_none());
    }
}
