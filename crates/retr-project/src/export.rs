//! Lossless-синхронизация `entries` обратно в `game/tl/<lang>/*.rpy` через `rpy-core`
//! с проверкой `disk_sha256` (RETR_ARCH §4.1, §6.2).

use std::path::Path;

use rpy_core::{apply_edit, Document, Mode, ParseOptions};
use rusqlite::{params, OptionalExtension};

use crate::error::{ProjectError, Result};
use crate::model::ExportReport;
use crate::{now_ts, sha256_bytes, ProjectDb};

fn atomic_write(path: &Path, content: &[u8]) -> Result<()> {
    static TMP_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

    if let Ok(meta) = std::fs::symlink_metadata(path) {
        if meta.file_type().is_symlink() {
            return Err(std::io::Error::new(
                std::io::ErrorKind::PermissionDenied,
                format!("отказ записи в symlink: {}", path.display()),
            )
            .into());
        }
    }
    let parent = path.parent().unwrap_or_else(|| Path::new("."));
    let fname = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("export.rpy");
    let seq = TMP_SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let tmp = parent.join(format!(".{fname}.retr_tmp_{}_{seq}", std::process::id()));

    {
        use std::io::Write;
        let mut f = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp)?;
        f.write_all(content)?;
        f.flush()?;
    }

    if let Err(err) = std::fs::rename(&tmp, path) {
        // На Windows rename поверх существующего файла иногда требует копирования/замены.
        if path.exists() {
            std::fs::write(path, content)?;
            let _ = std::fs::remove_file(&tmp);
        } else {
            let _ = std::fs::remove_file(&tmp);
            return Err(err.into());
        }
    }
    Ok(())
}

impl ProjectDb {
    /// Проверяет целостность файлов на диске (`disk_sha256` tripwire, RETR_ARCH §6.2).
    /// Возвращает список относительных путей, изменённых вне ReTR.
    pub fn check_external_modifications(&self, tl_dir: &Path) -> Result<Vec<String>> {
        let mut stmt = self
            .conn
            .prepare("SELECT rel_tl_path, disk_sha256 FROM files ORDER BY rel_tl_path")?;
        let rows: Vec<(String, String)> = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<std::result::Result<_, _>>()?;
        let mut modified = Vec::new();
        for (rel, expected) in rows {
            let full = tl_dir.join(&rel);
            match std::fs::read(&full) {
                Ok(bytes) => {
                    if sha256_bytes(&bytes) != expected {
                        modified.push(rel);
                    }
                }
                Err(_) => modified.push(rel),
            }
        }
        Ok(modified)
    }

    /// Синхронизирует один файл из БД обратно на диск (`tl_dir/<rel_tl_path>`)
    /// строго через lossless-движок `rpy-core` (нетронутые строки, комментарии, BOM, EOL сохраняются 1:1).
    pub fn export_file(
        &mut self,
        tl_dir: &Path,
        file_id: i64,
        force_overwrite_external: bool,
    ) -> Result<usize> {
        let (rel_tl_path, expected_sha): (String, String) = self
            .conn
            .query_row(
                "SELECT rel_tl_path, disk_sha256 FROM files WHERE id = ?1",
                [file_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?
            .ok_or_else(|| ProjectError::NotFound(format!("file {file_id}")))?;

        let full_path = tl_dir.join(&rel_tl_path);
        let disk_bytes = std::fs::read(&full_path)?;
        let actual_sha = sha256_bytes(&disk_bytes);
        if actual_sha != expected_sha && !force_overwrite_external {
            return Err(ProjectError::ExternalFileModified {
                rel_tl_path,
                expected_sha256: expected_sha,
                actual_sha256: actual_sha,
            });
        }

        let raw_text = String::from_utf8_lossy(&disk_bytes);
        let mut doc = Document::from_text(
            &raw_text,
            Mode::Translate,
            ParseOptions {
                allow_empty_strings: true,
            },
        );

        let entries: Vec<(i64, Option<String>, String, String)> = {
            let mut stmt = self.conn.prepare(
                "SELECT order_index, tl_id, original_text, current_text
                 FROM entries WHERE file_id = ?1 ORDER BY order_index ASC",
            )?;
            let rows = stmt
                .query_map([file_id], |r| {
                    Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
                })?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            rows
        };

        // Строим индекс item'ов по (tl_id, nth-вхождение) для устойчивого матчинга даже при сдвиге строк
        // (например, при `force_overwrite_external = true`).
        let mut by_tl_id: std::collections::HashMap<String, Vec<usize>> =
            std::collections::HashMap::new();
        let mut by_string_orig: std::collections::HashMap<String, Vec<usize>> =
            std::collections::HashMap::new();
        for (idx, item) in doc.items.iter().enumerate() {
            match item.context.translate_id.as_deref() {
                Some("strings") | None => {
                    if let Some(orig) = item.original.as_ref().map(|o| o.text.as_str()) {
                        by_string_orig
                            .entry(orig.to_string())
                            .or_default()
                            .push(idx);
                    }
                }
                Some(tid) => {
                    by_tl_id.entry(tid.to_string()).or_default().push(idx);
                }
            }
        }
        let mut tl_cursor: std::collections::HashMap<String, usize> =
            std::collections::HashMap::new();
        let mut str_cursor: std::collections::HashMap<String, usize> =
            std::collections::HashMap::new();

        let mut written = 0usize;
        for (order_index, tl_id, original_text, current_text) in entries {
            let target_idx = if let Some(ref tid) = tl_id {
                let c = tl_cursor.entry(tid.clone()).or_insert(0);
                let found = by_tl_id.get(tid).and_then(|list| list.get(*c)).copied();
                if found.is_some() {
                    *c += 1;
                }
                found.or_else(|| {
                    let idx = order_index as usize;
                    (idx < doc.items.len()
                        && doc.items[idx].context.translate_id.as_deref() == Some(tid.as_str()))
                    .then_some(idx)
                })
            } else {
                let idx = order_index as usize;
                let exact_pos = doc.items.get(idx).and_then(|it| {
                    let is_str =
                        matches!(it.context.translate_id.as_deref(), Some("strings") | None);
                    let orig_ok = it.original.as_ref().map(|o| o.text.as_str())
                        == Some(original_text.as_str());
                    (is_str && orig_ok).then_some(idx)
                });
                exact_pos.or_else(|| {
                    let c = str_cursor.entry(original_text.clone()).or_insert(0);
                    let found = by_string_orig
                        .get(&original_text)
                        .and_then(|list| list.get(*c))
                        .copied();
                    if found.is_some() {
                        *c += 1;
                    }
                    found.or_else(|| {
                        (idx < doc.items.len() && !force_overwrite_external).then_some(idx)
                    })
                })
            };

            if let Some(idx) = target_idx {
                if let Some(item) = doc.items.get(idx) {
                    let item_id = item.id;
                    if item.text != current_text {
                        apply_edit(&mut doc, item_id, &current_text)?;
                        written += 1;
                    }
                }
            }
        }

        let out_text = doc.to_text();
        let out_bytes = out_text.as_bytes();
        let new_sha = sha256_bytes(out_bytes);
        if out_bytes != disk_bytes.as_slice() {
            atomic_write(&full_path, out_bytes)?;
        }

        let now = now_ts();
        self.conn.execute(
            "UPDATE files SET disk_sha256 = ?1, dirty_export = 0, updated_at = ?2 WHERE id = ?3",
            params![new_sha, now, file_id],
        )?;
        Ok(written)
    }

    /// Экспортирует все dirty-файлы проекта в `tl_dir`.
    pub fn export_dirty_files(
        &mut self,
        tl_dir: &Path,
        force_overwrite_external: bool,
    ) -> Result<ExportReport> {
        let file_ids: Vec<i64> = {
            let mut stmt = self
                .conn
                .prepare("SELECT id FROM files WHERE dirty_export != 0 ORDER BY id ASC")?;
            let rows = stmt
                .query_map([], |r| r.get(0))?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            rows
        };

        let mut report = ExportReport::default();
        for fid in file_ids {
            let written = self.export_file(tl_dir, fid, force_overwrite_external)?;
            report.files_exported += 1;
            report.entries_written += written;
        }
        Ok(report)
    }
}
