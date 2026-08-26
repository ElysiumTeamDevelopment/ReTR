//! ИИ-провайдеры и перевод: Gemini, OpenAI-совместимые API, Ollama,
//! Google Translate, batch-движок. Спецификация: `ARCH.md` §5.4, PLAN.md Фаза 4.

pub mod batch;
pub mod gemini;
pub mod gtranslate;
pub mod netmon;
pub mod ollama;
pub mod openai_compat;
pub mod prompt;
pub mod provider;
pub mod sanitize;

pub use gtranslate::{GoogleTranslate, Language};
pub use provider::{AiError, AiProvider, RefineRequest, TranslateProvider};
