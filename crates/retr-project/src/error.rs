use thiserror::Error;

#[derive(Debug, Error)]
pub enum ProjectError {
    #[error("ошибка SQLite: {0}")]
    Sqlite(#[from] rusqlite::Error),

    #[error("ошибка ввода-вывода: {0}")]
    Io(#[from] std::io::Error),

    #[error("ошибка JSON: {0}")]
    Json(#[from] serde_json::Error),

    #[error("ошибка rpy-core: {0}")]
    Core(#[from] rpy_core::Error),

    #[error("объект не найден: {0}")]
    NotFound(String),

    #[error("Библия перевода защищена от изменений агентом (bible_write_policy = read_only)")]
    BibleReadOnly,

    #[error("файл `{rel_tl_path}` был изменён вне ReTR (ожидался sha256 {expected_sha256}, на диске {actual_sha256})")]
    ExternalFileModified {
        rel_tl_path: String,
        expected_sha256: String,
        actual_sha256: String,
    },

    #[error("некорректный аргумент: {0}")]
    InvalidArgument(String),
}

pub type Result<T> = std::result::Result<T, ProjectError>;
