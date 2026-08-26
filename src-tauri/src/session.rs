//! Сессия: документы по DocId, порядок вкладок, активный документ (ARCH §6.1).
//! Идентификатор — DocId, никогда не индекс вкладки (урок legacy №13).

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use rpy_core::{DocId, Document};

use crate::undo::UndoStack;

pub struct DocEntry {
    pub doc: Document,
    pub undo: UndoStack,
}

#[derive(Default)]
pub struct Session {
    docs: HashMap<DocId, DocEntry>,
    order: Vec<DocId>,
    active: Option<DocId>,
    next_doc_id: DocId,
}

impl Session {
    pub fn new() -> Self {
        Self::default()
    }

    /// Добавляет документ, назначает DocId, делает его активным.
    pub fn insert(&mut self, mut doc: Document) -> DocId {
        let id = self.next_doc_id;
        self.next_doc_id += 1;
        doc.id = id;
        self.docs.insert(
            id,
            DocEntry {
                doc,
                undo: UndoStack::new(),
            },
        );
        self.order.push(id);
        self.active = Some(id);
        id
    }

    pub fn get(&self, id: DocId) -> Option<&DocEntry> {
        self.docs.get(&id)
    }

    pub fn get_mut(&mut self, id: DocId) -> Option<&mut DocEntry> {
        self.docs.get_mut(&id)
    }

    /// Закрывает документ; возвращает его, если он существовал.
    pub fn close(&mut self, id: DocId) -> Option<Document> {
        let entry = self.docs.remove(&id)?;
        self.order.retain(|&d| d != id);
        if self.active == Some(id) {
            self.active = self.order.last().copied();
        }
        Some(entry.doc)
    }

    /// Ищет открытый документ по исходному пути или пути сохранения.
    pub fn find_by_path(&self, path: &Path) -> Option<DocId> {
        self.docs
            .iter()
            .find(|(_, e)| e.doc.path == path || e.doc.output_path == path)
            .map(|(&id, _)| id)
    }

    pub fn order(&self) -> &[DocId] {
        &self.order
    }

    pub fn active(&self) -> Option<DocId> {
        self.active
    }

    pub fn set_active(&mut self, id: DocId) -> bool {
        if self.docs.contains_key(&id) {
            self.active = Some(id);
            true
        } else {
            false
        }
    }

    /// Переупорядочивает вкладки; неизвестные DocId игнорируются.
    pub fn reorder(&mut self, ids: &[DocId]) {
        let known: Vec<DocId> = ids
            .iter()
            .copied()
            .filter(|id| self.docs.contains_key(id))
            .collect();
        // DocId, отсутствующие в переданном списке, сохраняем в конце.
        let tail: Vec<DocId> = self
            .order
            .iter()
            .copied()
            .filter(|id| !known.contains(id))
            .collect();
        self.order = [known, tail].concat();
    }

    pub fn iter(&self) -> impl Iterator<Item = (DocId, &Document)> {
        self.order
            .iter()
            .filter_map(|&id| self.docs.get(&id).map(|e| (id, &e.doc)))
    }

    pub fn has_unsaved(&self) -> bool {
        self.docs.values().any(|e| e.doc.modified)
    }
}

/// Заголовок вкладки для фронтенда.
#[derive(Debug, serde::Serialize)]
pub struct TabInfo {
    pub doc_id: DocId,
    pub title: String,
    pub path: PathBuf,
    pub modified: bool,
}

impl Session {
    pub fn tabs(&self) -> Vec<TabInfo> {
        self.iter()
            .map(|(id, doc)| TabInfo {
                doc_id: id,
                title: doc
                    .output_path
                    .file_name()
                    .map(|s| s.to_string_lossy().into_owned())
                    .unwrap_or_else(|| "<untitled>".to_string()),
                path: doc.output_path.clone(),
                modified: doc.modified,
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rpy_core::Mode;

    fn doc_with_path(p: &str) -> Document {
        let mut d = Document::new(Mode::Direct);
        d.path = PathBuf::from(p);
        d.output_path = PathBuf::from(p);
        d
    }

    #[test]
    fn insert_assigns_monotonic_ids_and_activates() {
        let mut s = Session::new();
        let a = s.insert(doc_with_path("a.rpy"));
        let b = s.insert(doc_with_path("b.rpy"));
        assert_eq!(a, 0);
        assert_eq!(b, 1);
        assert_eq!(s.active(), Some(b));
        assert_eq!(s.order(), &[a, b]);
    }

    #[test]
    fn close_switches_active_to_last_tab() {
        let mut s = Session::new();
        let a = s.insert(doc_with_path("a.rpy"));
        let b = s.insert(doc_with_path("b.rpy"));
        s.close(b);
        assert_eq!(s.active(), Some(a));
        s.close(a);
        assert_eq!(s.active(), None);
    }

    #[test]
    fn find_by_path_matches_path_and_output_path() {
        let mut s = Session::new();
        let a = s.insert(doc_with_path("a.rpy"));
        assert_eq!(s.find_by_path(Path::new("a.rpy")), Some(a));
        assert_eq!(s.find_by_path(Path::new("missing.rpy")), None);
        s.get_mut(a).unwrap().doc.output_path = PathBuf::from("out.rpy");
        assert_eq!(s.find_by_path(Path::new("out.rpy")), Some(a));
    }

    #[test]
    fn reorder_keeps_unknown_ids_at_end() {
        let mut s = Session::new();
        let a = s.insert(doc_with_path("a.rpy"));
        let b = s.insert(doc_with_path("b.rpy"));
        let c = s.insert(doc_with_path("c.rpy"));
        s.reorder(&[c, a, 999]);
        assert_eq!(s.order(), &[c, a, b]);
    }
}
