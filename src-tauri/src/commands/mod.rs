pub mod agent;
pub mod app;
pub mod retr;
pub mod settings;

use serde::Serialize;

/// Пустой успешный ответ (`{}`).
#[derive(Debug, Default, Serialize)]
pub struct EmptyOk {}
