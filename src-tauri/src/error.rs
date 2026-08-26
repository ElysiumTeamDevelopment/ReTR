//! Единый тип ошибки на границе IPC (ARCH §5): `{ code, message }`.

use serde::ser::SerializeMap;
use serde::{Serialize, Serializer};

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("{0}")]
    Parse(String),
    #[error("{0}")]
    NotFound(String),
    #[error("{0}")]
    Validation(String),
    #[error("{0}")]
    Network(String),
    #[error("{0}")]
    Auth(String),
    #[error("{0}")]
    RateLimit(String),
    #[error("{0}")]
    ModelNotFound(String),
    #[error("{0}")]
    Blocked(String),
    #[error("{0}")]
    Sidecar(String),
    #[error("{0}")]
    Cancelled(String),
    #[error("{0}")]
    Internal(String),
}

impl AppError {
    /// Стабильный строковый код для фронтенда (ARCH §5).
    pub fn code(&self) -> &'static str {
        match self {
            Self::Io(_) => "E_IO",
            Self::Parse(_) => "E_PARSE",
            Self::NotFound(_) => "E_NOT_FOUND",
            Self::Validation(_) => "E_VALIDATION",
            Self::Network(_) => "E_NETWORK",
            Self::Auth(_) => "E_AUTH",
            Self::RateLimit(_) => "E_RATE_LIMIT",
            Self::ModelNotFound(_) => "E_MODEL_NOT_FOUND",
            Self::Blocked(_) => "E_BLOCKED",
            Self::Sidecar(_) => "E_SIDECAR",
            Self::Cancelled(_) => "E_CANCELLED",
            Self::Internal(_) => "E_INTERNAL",
        }
    }
}

impl From<rpy_rpa::RpaError> for AppError {
    fn from(e: rpy_rpa::RpaError) -> Self {
        match e {
            rpy_rpa::RpaError::Io(io) => Self::Io(io),
            other => Self::Parse(other.to_string()),
        }
    }
}

impl From<rpy_ai::AiError> for AppError {
    fn from(e: rpy_ai::AiError) -> Self {
        match e {
            rpy_ai::AiError::Auth(s) => Self::Auth(s),
            rpy_ai::AiError::Network(s) => Self::Network(s),
            rpy_ai::AiError::RateLimit(s, _) => Self::RateLimit(s),
            rpy_ai::AiError::ModelNotFound(s) => Self::ModelNotFound(s),
            rpy_ai::AiError::Blocked(s) => Self::Blocked(s),
            rpy_ai::AiError::Other(s) => Self::Internal(s),
        }
    }
}

impl From<rpy_core::Error> for AppError {
    fn from(e: rpy_core::Error) -> Self {
        match e {
            rpy_core::Error::ItemNotFound(id) => Self::NotFound(format!("item {id} not found")),
            rpy_core::Error::NotEditable(s) => Self::Validation(s),
            rpy_core::Error::InvalidRegex(s) => Self::Validation(s),
            rpy_core::Error::CarriageReturnInText => Self::Validation(e.to_string()),
            rpy_core::Error::LineOutOfRange(_) => Self::Validation(e.to_string()),
        }
    }
}

impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut map = serializer.serialize_map(Some(2))?;
        map.serialize_entry("code", self.code())?;
        map.serialize_entry("message", &self.to_string())?;
        map.end()
    }
}

// Конвертация в `InvokeError` обеспечивается blanket-реализацией Tauri
// (`impl<T: Serialize> From<T> for InvokeError`) — на фронт уходит `{ code, message }`.
