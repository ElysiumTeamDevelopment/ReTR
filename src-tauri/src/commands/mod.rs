pub mod agent;
pub mod ai;
pub mod app;
pub mod doc;
pub mod project;
pub mod retr;
pub mod session;
pub mod settings;

use serde::Serialize;

/// Пустой успешный ответ (`{}`).
#[derive(Debug, Default, Serialize)]
pub struct EmptyOk {}

/// Метаданные документа (ARCH §5.1 DocMeta + undo-состояние для меню).
#[derive(Clone, Debug, Serialize)]
pub struct DocMeta {
    pub path: std::path::PathBuf,
    pub output_path: std::path::PathBuf,
    pub mode: rpy_core::Mode,
    pub modified: bool,
    pub item_count: usize,
    pub markers_count: usize,
    pub detected_lang: Option<String>,
    pub target_lang: Option<String>,
    pub source_lang: Option<String>,
    pub can_undo: bool,
    pub can_redo: bool,
}

/// Payload события `app://doc_meta`.
#[derive(Clone, Debug, Serialize)]
pub struct DocMetaPayload {
    pub doc_id: rpy_core::DocId,
    pub meta: DocMeta,
}

pub fn meta_of(entry: &crate::session::DocEntry) -> DocMeta {
    let doc = &entry.doc;
    DocMeta {
        path: doc.path.clone(),
        output_path: doc.output_path.clone(),
        mode: doc.mode,
        modified: doc.modified,
        item_count: doc.items.len(),
        markers_count: doc.markers.len(),
        detected_lang: doc.detected_lang.clone(),
        target_lang: doc.target_lang.clone(),
        source_lang: doc.source_lang.clone(),
        can_undo: entry.undo.can_undo(),
        can_redo: entry.undo.can_redo(),
    }
}

/// Эмит `app://doc_meta` (изменение modified/title/lang/undo).
pub fn emit_doc_meta<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    entry: &crate::session::DocEntry,
) {
    use tauri::Emitter;
    let payload = DocMetaPayload {
        doc_id: entry.doc.id,
        meta: meta_of(entry),
    };
    if let Err(e) = app.emit("app://doc_meta", payload) {
        tracing::warn!("failed to emit app://doc_meta: {e}");
    }
}
