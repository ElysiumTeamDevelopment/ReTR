use std::sync::OnceLock;
use std::time::Duration;

pub const USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) \
    AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/// UA для сторонних LLM-API (OpenAI-совместимые серверы). «Браузерный» UA
/// без исполнения JS Cloudflare-защита таких серверов считает headless-ботом
/// и отвечает JS-challenge'ом («Just a moment…», HTTP 403 + HTML); нейтральный
/// UA приложения проходит (проверено на api.voidai.app). Для Google-эндпоинтов
/// остаётся браузерный UA — `reqwest/…` там блокируют (см. shared_client).
pub const API_USER_AGENT: &str = "rpyEdit/0.99";

/// Общий таймаут запроса (ответ LLM с reasoning может быть долгим). Без него
/// «зависший» сервер держит запрос бесконечно и диалог ждёт без ошибки;
/// по таймауту запрос классифицируется как Network и повторяется.
pub const REQUEST_TIMEOUT: Duration = Duration::from_secs(120);

/// Клиент для Google-эндпоинтов (gtranslate/gemini): браузерный User-Agent —
/// без него Google gtx отвечает страницами блокировки.
pub fn shared_client() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(|| build_client(USER_AGENT))
}

/// Клиент для OpenAI-совместимых серверов (см. [`API_USER_AGENT`]).
pub fn api_client() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(|| build_client(API_USER_AGENT))
}

fn build_client(user_agent: &str) -> reqwest::Client {
    reqwest::Client::builder()
        .user_agent(user_agent)
        .connect_timeout(Duration::from_secs(15))
        .timeout(REQUEST_TIMEOUT)
        .build()
        .expect("failed to build HTTP client")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shared_client_is_reused() {
        let a = shared_client();
        let b = shared_client();
        assert!(std::ptr::eq(a, b));
    }

    #[test]
    fn api_client_is_reused_and_distinct() {
        let a = api_client();
        let b = api_client();
        assert!(std::ptr::eq(a, b));
        assert!(!std::ptr::eq(api_client(), shared_client()));
    }

    #[tokio::test]
    async fn hung_server_hits_request_timeout_and_classifies_as_network() {
        // Сервер принимает соединение, но не отвечает — запрос должен
        // завершиться по таймауту, а не висеть бесконечно.
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let client = reqwest::Client::builder()
            .timeout(Duration::from_millis(200))
            .build()
            .unwrap();
        let err = client
            .get(format!("http://{addr}/"))
            .send()
            .await
            .expect_err("request must time out");
        assert!(err.is_timeout());
        assert!(matches!(
            crate::provider::classify_transport_error(err),
            crate::provider::AiError::Network(_)
        ));
    }
}
