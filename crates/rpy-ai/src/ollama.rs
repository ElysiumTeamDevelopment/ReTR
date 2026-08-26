//! Ollama (локальные модели): `/api/tags` (список) + `/api/chat` (refine),
//! обработка «не запущен» — connection refused → Network с понятным текстом.

use std::future::Future;
use std::pin::Pin;
use std::time::Duration;

use serde::Deserialize;

use crate::prompt::build_refine_prompt;
use crate::provider::{
    classify_body_error, classify_http_error, classify_transport_error, with_retries, AiError,
    AiProvider, RefineRequest,
};

pub const DEFAULT_URL: &str = "http://localhost:11434";

pub struct OllamaProvider {
    client: reqwest::Client,
    base_url: String,
    model: String,
    request_delay: Duration,
}

#[derive(Deserialize)]
struct TagsResponse {
    #[serde(default)]
    models: Vec<TagModel>,
}

#[derive(Deserialize)]
struct TagModel {
    name: String,
}

#[derive(Deserialize)]
struct ChatResponse {
    message: Option<ChatMessage>,
}

#[derive(Deserialize)]
struct ChatMessage {
    #[serde(default)]
    content: Option<String>,
}

impl OllamaProvider {
    pub fn new(
        base_url: impl Into<String>,
        model: impl Into<String>,
        request_delay: Duration,
    ) -> Self {
        Self {
            client: reqwest::Client::new(),
            base_url: base_url.into().trim_end_matches('/').to_string(),
            model: model.into(),
            request_delay,
        }
    }

    pub fn model(&self) -> &str {
        &self.model
    }

    /// Транспортная ошибка Ollama: connection refused → «не запущен».
    fn transport_error(&self, err: reqwest::Error) -> AiError {
        let classified = classify_transport_error(err);
        if matches!(classified, AiError::Network(_)) {
            AiError::Network(format!(
                "Ollama is not reachable at {} (is it running?)",
                self.base_url
            ))
        } else {
            classified
        }
    }

    async fn list_models_once(&self) -> Result<Vec<String>, AiError> {
        let url = format!("{}/api/tags", self.base_url);
        let resp = self
            .client
            .get(&url)
            .send()
            .await
            .map_err(|e| self.transport_error(e))?;
        let status = resp.status();
        let body = resp.text().await.map_err(classify_body_error)?;
        if !status.is_success() {
            return Err(classify_http_error(Some(status.as_u16()), &body));
        }
        let parsed: TagsResponse = serde_json::from_str(&body)
            .map_err(|e| AiError::Other(format!("invalid tags response: {e}")))?;
        let mut models: Vec<String> = parsed.models.into_iter().map(|m| m.name).collect();
        models.sort();
        Ok(models)
    }

    async fn chat_once(&self, prompt: &str) -> Result<String, AiError> {
        let url = format!("{}/api/chat", self.base_url);
        let body = serde_json::json!({
            "model": self.model,
            "stream": false,
            "messages": [{ "role": "user", "content": prompt }]
        });
        let resp = self
            .client
            .post(&url)
            .json(&body)
            .send()
            .await
            .map_err(|e| self.transport_error(e))?;
        let status = resp.status();
        let text = resp.text().await.map_err(classify_body_error)?;
        if !status.is_success() {
            return Err(classify_http_error(Some(status.as_u16()), &text));
        }
        let parsed: ChatResponse = serde_json::from_str(&text)
            .map_err(|e| AiError::Other(format!("invalid chat response: {e}")))?;
        let content = parsed
            .message
            .and_then(|m| m.content)
            .filter(|c| !c.trim().is_empty())
            .ok_or_else(|| AiError::Blocked("empty response from Ollama".to_string()))?;
        Ok(content)
    }
}

impl AiProvider for OllamaProvider {
    fn id(&self) -> &'static str {
        "ollama"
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
    fn parses_tags_response() {
        let body = r#"{"models": [{"name": "llama3.1:latest"}, {"name": "gemma2:2b"}]}"#;
        let parsed: TagsResponse = serde_json::from_str(body).unwrap();
        let mut names: Vec<_> = parsed.models.into_iter().map(|m| m.name).collect();
        names.sort();
        assert_eq!(names, vec!["gemma2:2b", "llama3.1:latest"]);
    }

    #[test]
    fn parses_chat_response() {
        let body = r#"{"model": "llama3.1", "message": {"role": "assistant", "content": "Ответ"}}"#;
        let parsed: ChatResponse = serde_json::from_str(body).unwrap();
        assert_eq!(parsed.message.unwrap().content.as_deref(), Some("Ответ"));
    }

    #[test]
    fn empty_chat_response_is_none() {
        let body = r#"{"message": {"content": ""}}"#;
        let parsed: ChatResponse = serde_json::from_str(body).unwrap();
        let content = parsed
            .message
            .and_then(|m| m.content)
            .filter(|c| !c.trim().is_empty());
        assert!(content.is_none());
    }

    #[test]
    fn trailing_slash_stripped() {
        let p = OllamaProvider::new("http://localhost:11434/", "m", Duration::from_millis(1));
        assert_eq!(p.base_url, "http://localhost:11434");
    }
}
