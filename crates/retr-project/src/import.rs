//! Импорт `game/tl/<lang>/**/*.rpy` + `.retr/cache/context.json` в SQLite (RETR_ARCH §3.1, §4).

use std::path::{Path, PathBuf};

use retr_qa::{lint_entry, BlockKind, GlossaryTerm, QaInput, QaStatus};
use rpy_core::{Document, ItemKind, Mode, ParseOptions};
use rusqlite::{params, OptionalExtension};

use crate::error::Result;
use crate::model::{ContextFile, ImportReport, ReviewStatus};
use crate::{normalize_tm_key, now_ts, sha256_bytes, ProjectDb};

fn collect_tl_rpy_files(dir: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut stack = vec![dir.to_path_buf()];
    while let Some(cur) = stack.pop() {
        let Ok(rd) = std::fs::read_dir(&cur) else {
            continue;
        };
        for entry in rd.flatten() {
            let path = entry.path();
            let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
            if is_dir {
                let name = entry.file_name();
                if !name.to_string_lossy().starts_with('.') {
                    stack.push(path);
                }
            } else if path
                .extension()
                .is_some_and(|e| e.eq_ignore_ascii_case("rpy"))
            {
                let fname = path
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_default();
                if fname == "zz_retr_bootstrap.rpy" || fname == "zz_retr_dev.rpy" {
                    continue;
                }
                out.push(path);
            }
        }
    }
    out.sort();
    out
}

fn to_rel_posix(base: &Path, file: &Path) -> String {
    file.strip_prefix(base)
        .unwrap_or(file)
        .to_string_lossy()
        .replace('\\', "/")
}

fn infer_scene_label_from_tl_id(tl_id: &str) -> Option<String> {
    // Типичный формат Ren'Py: `<label>_<8hex>` или `<label>_<8hex>_<N>`.
    let parts: Vec<&str> = tl_id.split('_').collect();
    if parts.len() < 2 {
        return None;
    }
    let last = *parts.last()?;
    let hash_pos = if last.chars().all(|c| c.is_ascii_digit()) && parts.len() >= 3 {
        parts.len() - 2
    } else {
        parts.len() - 1
    };
    let candidate = parts[hash_pos];
    if candidate.len() == 8 && candidate.chars().all(|c| c.is_ascii_hexdigit()) && hash_pos > 0 {
        Some(parts[..hash_pos].join("_"))
    } else {
        None
    }
}

impl ProjectDb {
    /// Импортирует все `.rpy` из `tl_dir` и (если передан) связывает их с `context.json`.
    /// Безопасно идемпотентен: не затирает существующие `approved`/`bookmarked`/`staged_edits`,
    /// и пропускает файлы с неизменившимся `disk_sha256` (если не изменился контекст).
    pub fn import_tl_dir(
        &mut self,
        tl_dir: &Path,
        context_path: Option<&Path>,
    ) -> Result<ImportReport> {
        let mut report = ImportReport::default();
        let now = now_ts();

        let context: ContextFile = if let Some(cp) = context_path {
            if cp.is_file() {
                let raw = std::fs::read_to_string(cp)?;
                serde_json::from_str(&raw)?
            } else {
                ContextFile::default()
            }
        } else {
            ContextFile::default()
        };

        // Засеваем найденных персонажей из AST (`INSERT OR IGNORE`, не трогаем ручные правки).
        if !context.characters.is_empty() {
            let tx = self.conn.transaction()?;
            {
                let mut stmt = tx.prepare(
                    "INSERT OR IGNORE INTO characters (tag, original_name, translated_name)
                     VALUES (?1, ?2, '')",
                )?;
                for ch in &context.characters {
                    let changed = stmt.execute(params![ch.tag, ch.original_name])?;
                    if changed > 0 {
                        report.characters_seeded += 1;
                    }
                }
            }
            tx.commit()?;
        }

        let glossary: Vec<GlossaryTerm> = self
            .load_glossary_entries()?
            .iter()
            .map(GlossaryTerm::from)
            .collect();

        let rpy_files = collect_tl_rpy_files(tl_dir);
        report.files_scanned = rpy_files.len();

        let parse_opts = ParseOptions {
            allow_empty_strings: true,
        };

        for rpy_path in rpy_files {
            let bytes = std::fs::read(&rpy_path)?;
            let disk_sha = sha256_bytes(&bytes);
            let rel_tl = to_rel_posix(tl_dir, &rpy_path);

            let raw_text = String::from_utf8_lossy(&bytes);
            let doc = Document::from_text(&raw_text, Mode::Translate, parse_opts.clone());

            let tx = self.conn.transaction()?;

            let existing_file: Option<(i64, String)> = tx
                .query_row(
                    "SELECT id, disk_sha256 FROM files WHERE rel_tl_path = ?1",
                    [&rel_tl],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()?;

            let file_id = match existing_file {
                Some((id, old_sha)) => {
                    if old_sha != disk_sha {
                        tx.execute(
                            "UPDATE files SET disk_sha256 = ?1, dirty_export = 0, updated_at = ?2 WHERE id = ?3",
                            params![disk_sha, now, id],
                        )?;
                        report.files_updated += 1;
                    }
                    id
                }
                None => {
                    tx.execute(
                        "INSERT INTO files (rel_tl_path, source_rpy_path, disk_sha256, dirty_export, updated_at)
                         VALUES (?1, ?2, ?3, 0, ?4)",
                        params![rel_tl, rel_tl, disk_sha, now],
                    )?;
                    report.files_updated += 1;
                    tx.last_insert_rowid()
                }
            };

            let mut updated_source_rpy: Option<String> = None;

            for (order_idx, item) in doc.items.iter().enumerate() {
                let order_index = order_idx as i64;
                let tl_id = match item.context.translate_id.as_deref() {
                    Some("strings") | None => None,
                    Some(id) => Some(id.to_string()),
                };
                let original_text = item
                    .original
                    .as_ref()
                    .map(|o| o.text.clone())
                    .unwrap_or_default();
                let current_text = item.text.clone();

                // Связываем с context.json (сначала по tl_id, для strings — по original_text).
                let ctx_match = tl_id
                    .as_deref()
                    .and_then(|id| context.entries.get(id))
                    .or_else(|| {
                        if tl_id.is_none() {
                            context.strings.get(&original_text)
                        } else {
                            None
                        }
                    });

                if updated_source_rpy.is_none() {
                    if let Some(sf) = ctx_match.and_then(|c| c.source_file.as_ref()) {
                        updated_source_rpy = Some(sf.clone());
                    }
                }

                let block_kind = match ctx_match.and_then(|c| c.block_kind.as_deref()) {
                    Some(k) => BlockKind::parse(k),
                    None => match item.kind {
                        ItemKind::Dialogue => BlockKind::Dialogue,
                        ItemKind::Narration => BlockKind::Narration,
                        ItemKind::Choice => BlockKind::Choice,
                        _ => BlockKind::String,
                    },
                };

                let scene_label = ctx_match
                    .and_then(|c| c.scene_label.clone())
                    .or_else(|| tl_id.as_deref().and_then(infer_scene_label_from_tl_id));

                let speaker_tag = item
                    .char_tag
                    .clone()
                    .or_else(|| ctx_match.and_then(|c| c.speaker_tag.clone()));

                let context_json = ctx_match.map(serde_json::to_string).transpose()?;

                // Проверяем, есть ли уже эта строка в БД.
                let existing_entry: Option<(i64, String, String, i64)> =
                    if let Some(ref tid) = tl_id {
                        tx.query_row(
                            "SELECT id, current_text, review_status, rev FROM entries
                         WHERE file_id = ?1 AND tl_id = ?2 AND order_index = ?3",
                            params![file_id, tid, order_index],
                            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
                        )
                        .optional()?
                    } else {
                        tx.query_row(
                            "SELECT id, current_text, review_status, rev FROM entries
                         WHERE file_id = ?1 AND tl_id IS NULL AND order_index = ?2",
                            params![file_id, order_index],
                            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
                        )
                        .optional()?
                    };

                let review_status = match &existing_entry {
                    Some((_, old_text, old_status, _)) if old_text == &current_text => {
                        ReviewStatus::parse(old_status)
                    }
                    _ => {
                        if current_text.trim().is_empty() {
                            ReviewStatus::Untranslated
                        } else {
                            ReviewStatus::Draft
                        }
                    }
                };

                let qa = lint_entry(&QaInput {
                    original_text: &original_text,
                    translated_text: &current_text,
                    block_kind,
                    glossary: &glossary,
                    allow_empty: review_status == ReviewStatus::Untranslated,
                });
                let qa_json = serde_json::to_string(&qa.issues)?;

                match existing_entry {
                    Some((entry_id, old_text, _, old_rev)) => {
                        let new_rev = if old_text != current_text {
                            old_rev + 1
                        } else {
                            old_rev
                        };
                        tx.execute(
                            "UPDATE entries
                             SET block_kind = ?1,
                                 scene_label = COALESCE(?2, scene_label),
                                 speaker_tag = COALESCE(?3, speaker_tag),
                                 original_text = ?4,
                                 current_text = ?5,
                                 rev = ?6,
                                 context_json = COALESCE(?7, context_json),
                                 review_status = ?8,
                                 qa_status = ?9,
                                 qa_json = ?10,
                                 updated_at = ?11
                             WHERE id = ?12",
                            params![
                                block_kind.as_str(),
                                scene_label,
                                speaker_tag,
                                original_text,
                                current_text,
                                new_rev,
                                context_json,
                                review_status.as_str(),
                                qa.status.as_str(),
                                qa_json,
                                now,
                                entry_id
                            ],
                        )?;
                        report.entries_updated += 1;
                    }
                    None => {
                        tx.execute(
                            "INSERT INTO entries (
                                file_id, order_index, tl_id, block_kind, scene_label, speaker_tag,
                                original_text, current_text, rev, context_json, review_status,
                                qa_status, qa_json, bookmarked, updated_at
                             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1, ?9, ?10, ?11, ?12, 0, ?13)",
                            params![
                                file_id,
                                order_index,
                                tl_id,
                                block_kind.as_str(),
                                scene_label,
                                speaker_tag,
                                original_text,
                                current_text,
                                context_json,
                                review_status.as_str(),
                                qa.status.as_str(),
                                qa_json,
                                now
                            ],
                        )?;
                        report.entries_inserted += 1;
                    }
                }

                // Подпитываем Translation Memory для уже переведённых и технически чистых строк.
                if !original_text.trim().is_empty()
                    && !current_text.trim().is_empty()
                    && qa.status != QaStatus::Error
                {
                    let norm = normalize_tm_key(&original_text);
                    if !norm.is_empty() {
                        tx.execute(
                            "INSERT INTO tm_entries (normalized_orig, original_text, translated_text, hits, updated_at)
                             VALUES (?1, ?2, ?3, 1, ?4)
                             ON CONFLICT(normalized_orig) DO UPDATE SET
                                 translated_text = excluded.translated_text,
                                 hits = tm_entries.hits + 1,
                                 updated_at = excluded.updated_at",
                            params![norm, original_text, current_text, now],
                        )?;
                    }
                }
            }

            if let Some(sf) = updated_source_rpy {
                tx.execute(
                    "UPDATE files SET source_rpy_path = ?1 WHERE id = ?2",
                    params![sf, file_id],
                )?;
            }

            tx.commit()?;
        }

        Ok(report)
    }
}
