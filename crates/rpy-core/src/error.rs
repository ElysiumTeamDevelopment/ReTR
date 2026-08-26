use thiserror::Error;

#[derive(Debug, Error)]
pub enum Error {
    #[error("item with id {0} not found")]
    ItemNotFound(u64),
    #[error("line is not recognized as an editable type: {0}")]
    NotEditable(String),
    #[error("invalid regular expression: {0}")]
    InvalidRegex(String),
    #[error("carriage return is not allowed in single-line text")]
    CarriageReturnInText,
    #[error("line index {0} out of range")]
    LineOutOfRange(usize),
}

pub type Result<T> = std::result::Result<T, Error>;
