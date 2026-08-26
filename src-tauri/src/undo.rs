//! Undo/redo на документ (ARCH §6.2): глубина ≤ 200, группировка EditText
//! одного Item в течение 1 с (печать), redo очищается при новой операции.

use std::collections::BTreeSet;
use std::time::{Duration, Instant};

use rpy_core::{apply_edit, Document, Item, ItemId};

const MAX_DEPTH: usize = 200;
const GROUP_WINDOW: Duration = Duration::from_secs(1);

#[derive(Clone, Debug)]
pub enum UndoOp {
    EditText {
        item_id: ItemId,
        before: String,
        after: String,
    },
    InsertLine {
        idx: usize,
        line: String,
        item: Item,
    },
    DeleteLine {
        idx: usize,
        line: String,
        item: Item,
    },
    /// Пакетное удаление: `(idx, line, item)` в порядке удаления
    /// (восстановление — в обратном).
    DeleteLines {
        deletes: Vec<(usize, String, Item)>,
    },
    ToggleMarker {
        line: usize,
        set: bool,
    },
    /// Пакетная установка/снятие маркеров: `(line, set)` для изменённых строк.
    SetMarkers {
        changes: Vec<(usize, bool)>,
    },
    ClearMarkers {
        before: BTreeSet<usize>,
    },
    Replace {
        changes: Vec<(ItemId, String, String)>,
    },
}

impl UndoOp {
    pub fn name(&self) -> &'static str {
        match self {
            Self::EditText { .. } => "edit_text",
            Self::InsertLine { .. } => "insert_line",
            Self::DeleteLine { .. } => "delete_line",
            Self::DeleteLines { .. } => "delete_lines",
            Self::ToggleMarker { .. } => "toggle_marker",
            Self::SetMarkers { .. } => "set_markers",
            Self::ClearMarkers { .. } => "clear_markers",
            Self::Replace { .. } => "replace",
        }
    }
}

#[derive(Debug, Default)]
pub struct UndoStack {
    undo: Vec<UndoOp>,
    redo: Vec<UndoOp>,
    last_edit: Option<(ItemId, Instant)>,
}

impl UndoStack {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn can_undo(&self) -> bool {
        !self.undo.is_empty()
    }

    pub fn can_redo(&self) -> bool {
        !self.redo.is_empty()
    }

    /// EditText с группировкой: подряд идущие правки одного Item ≤ 1 с склеиваются.
    pub fn push_edit_text(&mut self, item_id: ItemId, before: String, after: String) {
        let merge = self
            .undo
            .last()
            .map(|op| matches!(op, UndoOp::EditText { item_id: id, .. } if *id == item_id))
            .unwrap_or(false)
            && self
                .last_edit
                .map(|(id, ts)| id == item_id && ts.elapsed() < GROUP_WINDOW)
                .unwrap_or(false);
        if merge {
            if let Some(UndoOp::EditText { after: slot, .. }) = self.undo.last_mut() {
                *slot = after;
            }
        } else {
            self.push_raw(UndoOp::EditText {
                item_id,
                before,
                after,
            });
        }
        self.last_edit = Some((item_id, Instant::now()));
        self.redo.clear();
    }

    pub fn push(&mut self, op: UndoOp) {
        self.push_raw(op);
        self.last_edit = None;
        self.redo.clear();
    }

    fn push_raw(&mut self, op: UndoOp) {
        self.undo.push(op);
        if self.undo.len() > MAX_DEPTH {
            let extra = self.undo.len() - MAX_DEPTH;
            self.undo.drain(0..extra);
        }
    }

    /// Отмена последней операции. Возвращает имя операции и затронутые ItemId.
    pub fn undo(&mut self, doc: &mut Document) -> Option<(String, Vec<ItemId>)> {
        let op = self.undo.pop()?;
        let items = apply_inverse(doc, &op);
        self.redo.push(op.clone());
        self.last_edit = None;
        doc.refresh_modified();
        Some((op.name().to_string(), items))
    }

    /// Повтор последней отменённой операции.
    pub fn redo(&mut self, doc: &mut Document) -> Option<(String, Vec<ItemId>)> {
        let op = self.redo.pop()?;
        let items = apply_forward(doc, &op);
        self.undo.push(op.clone());
        self.last_edit = None;
        doc.refresh_modified();
        if matches!(op, UndoOp::DeleteLine { .. } | UndoOp::DeleteLines { .. }) {
            // Удалённая строка не представлена Item'ом — modified флаг не ловится.
            doc.modified = true;
        }
        Some((op.name().to_string(), items))
    }
}

fn set_marker(doc: &mut Document, line: usize, set: bool) {
    if set {
        doc.markers.insert(line);
    } else {
        doc.markers.remove(&line);
    }
    for item in doc.items.iter_mut() {
        if item.line_idx == line {
            item.has_marker = set;
        }
    }
}

fn insert_line_raw(doc: &mut Document, idx: usize, line: &str, item: &Item) {
    doc.lines.insert(idx, line.to_string());
    for it in doc.items.iter_mut().filter(|it| it.line_idx >= idx) {
        it.line_idx += 1;
        it.span.line += 1;
    }
    doc.markers = doc
        .markers
        .iter()
        .map(|&m| if m >= idx { m + 1 } else { m })
        .collect();
    if item.has_marker {
        doc.markers.insert(idx);
    }
    let pos = doc
        .items
        .iter()
        .position(|it| it.line_idx > idx)
        .unwrap_or(doc.items.len());
    doc.items.insert(pos, item.clone());
}

fn delete_line_raw(doc: &mut Document, idx: usize, item_id: ItemId) {
    if idx < doc.lines.len() {
        doc.lines.remove(idx);
    }
    if let Some(i) = doc.item_index(item_id) {
        doc.items.remove(i);
    }
    for it in doc.items.iter_mut().filter(|it| it.line_idx > idx) {
        it.line_idx -= 1;
        it.span.line -= 1;
    }
    doc.markers = doc
        .markers
        .iter()
        .filter_map(|&m| match m.cmp(&idx) {
            std::cmp::Ordering::Equal => None,
            std::cmp::Ordering::Greater => Some(m - 1),
            std::cmp::Ordering::Less => Some(m),
        })
        .collect();
}

fn apply_text_changes(doc: &mut Document, changes: &[(ItemId, String, String)], use_after: bool) {
    for (id, before, after) in changes {
        let text = if use_after { after } else { before };
        let _ = apply_edit(doc, *id, text);
    }
}

/// Применение операции «назад» (undo). Возвращает затронутые ItemId.
fn apply_inverse(doc: &mut Document, op: &UndoOp) -> Vec<ItemId> {
    match op {
        UndoOp::EditText {
            item_id, before, ..
        } => {
            let _ = apply_edit(doc, *item_id, before);
            vec![*item_id]
        }
        UndoOp::Replace { changes } => {
            apply_text_changes(doc, changes, false);
            changes.iter().map(|(id, _, _)| *id).collect()
        }
        UndoOp::InsertLine { idx, item, .. } => {
            delete_line_raw(doc, *idx, item.id);
            vec![item.id]
        }
        UndoOp::DeleteLine { idx, line, item } => {
            insert_line_raw(doc, *idx, line, item);
            vec![item.id]
        }
        UndoOp::DeleteLines { deletes } => {
            // Восстановление в обратном порядке удаления.
            let mut ids = Vec::with_capacity(deletes.len());
            for (idx, line, item) in deletes.iter().rev() {
                insert_line_raw(doc, *idx, line, item);
                ids.push(item.id);
            }
            ids
        }
        UndoOp::ToggleMarker { line, set } => {
            set_marker(doc, *line, !*set);
            items_on_line(doc, *line)
        }
        UndoOp::SetMarkers { changes } => {
            let mut ids = Vec::new();
            for (line, set) in changes {
                set_marker(doc, *line, !*set);
                ids.extend(items_on_line(doc, *line));
            }
            ids
        }
        UndoOp::ClearMarkers { before } => {
            doc.markers = before.clone();
            for item in doc.items.iter_mut() {
                item.has_marker = before.contains(&item.line_idx);
            }
            doc.items.iter().map(|i| i.id).collect()
        }
    }
}

/// Применение операции «вперёд» (redo). Возвращает затронутые ItemId.
fn apply_forward(doc: &mut Document, op: &UndoOp) -> Vec<ItemId> {
    match op {
        UndoOp::EditText { item_id, after, .. } => {
            let _ = apply_edit(doc, *item_id, after);
            vec![*item_id]
        }
        UndoOp::Replace { changes } => {
            apply_text_changes(doc, changes, true);
            changes.iter().map(|(id, _, _)| *id).collect()
        }
        UndoOp::InsertLine { idx, line, item } => {
            insert_line_raw(doc, *idx, line, item);
            vec![item.id]
        }
        UndoOp::DeleteLine { idx, item, .. } => {
            delete_line_raw(doc, *idx, item.id);
            vec![item.id]
        }
        UndoOp::DeleteLines { deletes } => {
            let mut ids = Vec::with_capacity(deletes.len());
            for (idx, _, item) in deletes {
                delete_line_raw(doc, *idx, item.id);
                ids.push(item.id);
            }
            ids
        }
        UndoOp::ToggleMarker { line, set } => {
            set_marker(doc, *line, *set);
            items_on_line(doc, *line)
        }
        UndoOp::SetMarkers { changes } => {
            let mut ids = Vec::new();
            for (line, set) in changes {
                set_marker(doc, *line, *set);
                ids.extend(items_on_line(doc, *line));
            }
            ids
        }
        UndoOp::ClearMarkers { .. } => {
            doc.markers.clear();
            for item in doc.items.iter_mut() {
                item.has_marker = false;
            }
            doc.items.iter().map(|i| i.id).collect()
        }
    }
}

fn items_on_line(doc: &Document, line: usize) -> Vec<ItemId> {
    doc.items
        .iter()
        .filter(|i| i.line_idx == line)
        .map(|i| i.id)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use rpy_core::{delete_line, insert_line, Mode, ParseOptions};

    fn doc() -> Document {
        let text = "label start:\n    e \"One\"\n    e \"Two\"\n";
        Document::from_text(text, Mode::Direct, ParseOptions::default())
    }

    #[test]
    fn edit_text_undo_redo() {
        let mut d = doc();
        let id = d.items[0].id;
        let mut stack = UndoStack::new();
        let before = d.items[0].text.clone();
        apply_edit(&mut d, id, "Changed").unwrap();
        stack.push_edit_text(id, before, "Changed".to_string());

        let (name, items) = stack.undo(&mut d).unwrap();
        assert_eq!(name, "edit_text");
        assert_eq!(items, vec![id]);
        assert_eq!(d.items[0].text, "One");
        assert!(!d.items[0].modified);

        let (name, _) = stack.redo(&mut d).unwrap();
        assert_eq!(name, "edit_text");
        assert_eq!(d.items[0].text, "Changed");
    }

    #[test]
    fn consecutive_edits_within_window_are_grouped() {
        let mut d = doc();
        let id = d.items[0].id;
        let mut stack = UndoStack::new();
        let before = d.items[0].text.clone();
        apply_edit(&mut d, id, "A").unwrap();
        stack.push_edit_text(id, before, "A".to_string());
        let a = d.items[0].text.clone();
        apply_edit(&mut d, id, "AB").unwrap();
        stack.push_edit_text(id, a, "AB".to_string());

        assert_eq!(stack.undo.len(), 1);
        let (_, _) = stack.undo(&mut d).unwrap();
        assert_eq!(d.items[0].text, "One");
    }

    #[test]
    fn depth_limit_is_enforced() {
        let mut stack = UndoStack::new();
        for i in 0..250 {
            stack.push(UndoOp::ToggleMarker { line: i, set: true });
        }
        assert_eq!(stack.undo.len(), MAX_DEPTH);
    }

    #[test]
    fn new_op_clears_redo() {
        let mut d = doc();
        let id = d.items[0].id;
        let mut stack = UndoStack::new();
        let before = d.items[0].text.clone();
        apply_edit(&mut d, id, "X").unwrap();
        stack.push_edit_text(id, before, "X".to_string());
        stack.undo(&mut d).unwrap();
        assert!(stack.can_redo());
        stack.push(UndoOp::ToggleMarker { line: 1, set: true });
        assert!(!stack.can_redo());
    }

    #[test]
    fn insert_delete_undo_redo_restores_lines() {
        let mut d = doc();
        let mut stack = UndoStack::new();
        let first = d.items[0].id;
        let original = d.to_text();

        let new_id = insert_line(&mut d, Some(first), "    m \"Inserted\"").unwrap();
        let idx = d.item(new_id).unwrap().line_idx;
        stack.push(UndoOp::InsertLine {
            idx,
            line: d.lines[idx].clone(),
            item: d.item(new_id).unwrap().clone(),
        });

        stack.undo(&mut d).unwrap();
        assert_eq!(d.to_text(), original);

        stack.redo(&mut d).unwrap();
        assert_eq!(d.item(new_id).unwrap().text, "Inserted");

        // delete + undo
        let line_idx = d.item(new_id).unwrap().line_idx;
        let item = d.item(new_id).unwrap().clone();
        let line = d.lines[line_idx].clone();
        delete_line(&mut d, new_id).unwrap();
        stack.push(UndoOp::DeleteLine {
            idx: line_idx,
            line: line.clone(),
            item: item.clone(),
        });
        stack.undo(&mut d).unwrap();
        assert_eq!(d.lines[line_idx], line);
        assert_eq!(d.item(new_id).unwrap().text, "Inserted");
    }

    #[test]
    fn marker_ops_undo() {
        let mut d = doc();
        let mut stack = UndoStack::new();
        stack.push(UndoOp::ToggleMarker { line: 1, set: true });
        set_marker(&mut d, 1, true);
        assert!(d.markers.contains(&1));
        assert!(d.items[0].has_marker);

        stack.undo(&mut d).unwrap();
        assert!(d.markers.is_empty());
        assert!(!d.items[0].has_marker);

        // clear markers undo
        d.markers.insert(1);
        d.markers.insert(2);
        let before = d.markers.clone();
        stack.push(UndoOp::ClearMarkers {
            before: before.clone(),
        });
        d.markers.clear();
        stack.undo(&mut d).unwrap();
        assert_eq!(d.markers, before);
    }

    #[test]
    fn batch_delete_undo_redo_restores_lines() {
        let mut d = Document::from_text(
            "label start:\n    e \"One\" # rpyedit-breakpoint\n    e \"Two\"\n",
            Mode::Direct,
            ParseOptions::default(),
        );
        let mut stack = UndoStack::new();
        let original = d.to_text();

        let mut deletes = Vec::new();
        for _ in 0..2 {
            let id = d.items[0].id;
            let item = d.item(id).unwrap().clone();
            let idx = item.line_idx;
            let line = d.lines[idx].clone();
            delete_line(&mut d, id).unwrap();
            deletes.push((idx, line, item));
        }
        stack.push(UndoOp::DeleteLines { deletes });
        assert!(d.items.is_empty());
        assert!(d.modified);

        let (name, ids) = stack.undo(&mut d).unwrap();
        assert_eq!(name, "delete_lines");
        assert_eq!(ids.len(), 2);
        assert_eq!(d.to_text(), original);
        assert!(!d.modified);

        stack.redo(&mut d).unwrap();
        assert!(d.items.is_empty());
        assert!(d.modified);
    }

    #[test]
    fn set_markers_batch_undo_redo() {
        let mut d = doc();
        let mut stack = UndoStack::new();
        set_marker(&mut d, 1, true);
        stack.push(UndoOp::SetMarkers {
            changes: vec![(2, true), (1, false)],
        });
        set_marker(&mut d, 2, true);
        set_marker(&mut d, 1, false);
        assert!(d.markers.contains(&2));
        assert!(!d.markers.contains(&1));

        let (name, _) = stack.undo(&mut d).unwrap();
        assert_eq!(name, "set_markers");
        assert!(d.markers.contains(&1));
        assert!(!d.markers.contains(&2));

        stack.redo(&mut d).unwrap();
        assert!(d.markers.contains(&2));
        assert!(!d.markers.contains(&1));
    }

    #[test]
    fn replace_undo_restores_all() {
        let mut d = doc();
        let mut stack = UndoStack::new();
        let id0 = d.items[0].id;
        let id1 = d.items[1].id;
        let b0 = d.items[0].text.clone();
        let b1 = d.items[1].text.clone();
        apply_edit(&mut d, id0, "One-1").unwrap();
        apply_edit(&mut d, id1, "Two-2").unwrap();
        stack.push(UndoOp::Replace {
            changes: vec![
                (id0, b0.clone(), "One-1".to_string()),
                (id1, b1.clone(), "Two-2".to_string()),
            ],
        });

        let (_, items) = stack.undo(&mut d).unwrap();
        assert_eq!(items.len(), 2);
        assert_eq!(d.items[0].text, "One");
        assert_eq!(d.items[1].text, "Two");
    }
}
