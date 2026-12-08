//! Библия перевода (правила стиля, персонажи, глоссарий) с версионированием и откатом
//! (`bible_revisions` + `checkpoints`, RETR_ARCH §4, §4.1).

use std::collections::BTreeMap;

use retr_qa::{lint_entry, BlockKind, GlossaryTerm, QaInput};
use rusqlite::{params, OptionalExtension};

use crate::error::{ProjectError, Result};
use crate::model::{
    BibleSnapshot, BibleWritePolicy, CharacterCard, GlossaryEntry, GlossaryTermInput, ReviewStatus,
};
use crate::{now_ts, ProjectDb};

impl ProjectDb {
    pub fn bible_write_policy(&self) -> Result<BibleWritePolicy> {
        let val: Option<String> = self
            .conn
            .query_row(
                "SELECT value FROM project_meta WHERE key = 'bible_write_policy'",
                [],
                |r| r.get(0),
            )
            .optional()?;
        Ok(BibleWritePolicy::parse(
            val.as_deref().unwrap_or("checkpoint"),
        ))
    }

    pub fn set_bible_write_policy(&self, policy: BibleWritePolicy) -> Result<()> {
        self.conn.execute(
            "INSERT INTO project_meta (key, value) VALUES ('bible_write_policy', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            [policy.as_str()],
        )?;
        Ok(())
    }

    fn ensure_bible_writable(&self, by_agent: bool) -> Result<()> {
        if by_agent && self.bible_write_policy()? == BibleWritePolicy::ReadOnly {
            return Err(ProjectError::BibleReadOnly);
        }
        Ok(())
    }

    pub fn load_glossary_entries(&self) -> Result<Vec<GlossaryEntry>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, source_term, target_term, case_sensitive, forbidden_json, notes
             FROM glossary ORDER BY source_term COLLATE NOCASE ASC",
        )?;
        let rows = stmt.query_map([], |r| {
            let forbidden_json: String = r.get(4)?;
            let forbidden: Vec<String> = serde_json::from_str(&forbidden_json).unwrap_or_default();
            Ok(GlossaryEntry {
                id: r.get(0)?,
                source_term: r.get(1)?,
                target_term: r.get(2)?,
                case_sensitive: r.get::<_, i64>(3)? != 0,
                forbidden,
                notes: r.get(5)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn load_characters(&self) -> Result<Vec<CharacterCard>> {
        let mut stmt = self.conn.prepare(
            "SELECT tag, original_name, translated_name, gender, speech_style, addressing_json, notes
             FROM characters ORDER BY tag COLLATE NOCASE ASC",
        )?;
        let rows = stmt.query_map([], |r| {
            let addr_json: String = r.get(5)?;
            let addressing: BTreeMap<String, String> =
                serde_json::from_str(&addr_json).unwrap_or_default();
            Ok(CharacterCard {
                tag: r.get(0)?,
                original_name: r.get(1)?,
                translated_name: r.get(2)?,
                gender: r.get(3)?,
                speech_style: r.get(4)?,
                addressing,
                notes: r.get(6)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn get_bible(&self) -> Result<BibleSnapshot> {
        let style_rules_md: String = self
            .conn
            .query_row(
                "SELECT value FROM project_meta WHERE key = 'style_rules_md'",
                [],
                |r| r.get(0),
            )
            .optional()?
            .unwrap_or_default();
        let policy = self.bible_write_policy()?;
        Ok(BibleSnapshot {
            style_rules_md,
            write_policy: policy.as_str().to_string(),
            characters: self.load_characters()?,
            glossary: self.load_glossary_entries()?,
        })
    }

    /// Обновляет правила стиля с записью ревизии в `bible_revisions` + `checkpoints`.
    pub fn update_style_rules(
        &mut self,
        rules_md: &str,
        by_agent: bool,
        run_id: Option<i64>,
    ) -> Result<i64> {
        self.ensure_bible_writable(by_agent)?;
        let now = now_ts();
        let tx = self.conn.transaction()?;
        let before: Option<String> = tx
            .query_row(
                "SELECT value FROM project_meta WHERE key = 'style_rules_md'",
                [],
                |r| r.get(0),
            )
            .optional()?;

        tx.execute(
            "INSERT INTO project_meta (key, value) VALUES ('style_rules_md', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            [rules_md],
        )?;

        let label = if by_agent {
            "Agent: обновлены правила стиля".to_string()
        } else {
            "Обновлены правила стиля".to_string()
        };
        tx.execute(
            "INSERT INTO checkpoints (kind, label, run_id, created_at) VALUES ('bible', ?1, ?2, ?3)",
            params![label, run_id, now],
        )?;
        let cp_id = tx.last_insert_rowid();
        let before_json = before.map(|b| serde_json::to_string(&b)).transpose()?;
        let after_json = Some(serde_json::to_string(&rules_md)?);
        tx.execute(
            "INSERT INTO bible_revisions (checkpoint_id, section, item_key, before_json, after_json, created_at)
             VALUES (?1, 'rules', 'style_rules_md', ?2, ?3, ?4)",
            params![cp_id, before_json, after_json, now],
        )?;
        tx.commit()?;
        Ok(cp_id)
    }

    /// Создаёт или обновляет карточку персонажа с записью чекпоинта.
    pub fn upsert_character(
        &mut self,
        card: &CharacterCard,
        by_agent: bool,
        run_id: Option<i64>,
    ) -> Result<i64> {
        self.ensure_bible_writable(by_agent)?;
        if card.tag.trim().is_empty() {
            return Err(ProjectError::InvalidArgument(
                "tag персонажа не может быть пустым".to_string(),
            ));
        }
        let now = now_ts();
        let tx = self.conn.transaction()?;

        let before: Option<CharacterCard> = tx
            .query_row(
                "SELECT tag, original_name, translated_name, gender, speech_style, addressing_json, notes
                 FROM characters WHERE tag = ?1",
                [&card.tag],
                |r| {
                    let addr_json: String = r.get(5)?;
                    let addressing = serde_json::from_str(&addr_json).unwrap_or_default();
                    Ok(CharacterCard {
                        tag: r.get(0)?,
                        original_name: r.get(1)?,
                        translated_name: r.get(2)?,
                        gender: r.get(3)?,
                        speech_style: r.get(4)?,
                        addressing,
                        notes: r.get(6)?,
                    })
                },
            )
            .optional()?;

        let addr_json = serde_json::to_string(&card.addressing)?;
        tx.execute(
            "INSERT INTO characters (tag, original_name, translated_name, gender, speech_style, addressing_json, notes)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(tag) DO UPDATE SET
                original_name = excluded.original_name,
                translated_name = excluded.translated_name,
                gender = excluded.gender,
                speech_style = excluded.speech_style,
                addressing_json = excluded.addressing_json,
                notes = excluded.notes",
            params![
                card.tag,
                card.original_name,
                card.translated_name,
                card.gender,
                card.speech_style,
                addr_json,
                card.notes
            ],
        )?;

        let label = format!(
            "{}персонаж `{}`",
            if by_agent { "Agent: " } else { "" },
            card.tag
        );
        tx.execute(
            "INSERT INTO checkpoints (kind, label, run_id, created_at) VALUES ('bible', ?1, ?2, ?3)",
            params![label, run_id, now],
        )?;
        let cp_id = tx.last_insert_rowid();
        let before_json = before.as_ref().map(serde_json::to_string).transpose()?;
        let after_json = Some(serde_json::to_string(card)?);
        tx.execute(
            "INSERT INTO bible_revisions (checkpoint_id, section, item_key, before_json, after_json, created_at)
             VALUES (?1, 'character', ?2, ?3, ?4, ?5)",
            params![cp_id, card.tag, before_json, after_json, now],
        )?;
        tx.commit()?;
        Ok(cp_id)
    }

    /// Создаёт или обновляет термин глоссария с записью чекпоинта.
    pub fn upsert_glossary_term(
        &mut self,
        term: &GlossaryTermInput,
        by_agent: bool,
        run_id: Option<i64>,
    ) -> Result<i64> {
        self.ensure_bible_writable(by_agent)?;
        if term.source_term.trim().is_empty() {
            return Err(ProjectError::InvalidArgument(
                "source_term не может быть пустым".to_string(),
            ));
        }
        let now = now_ts();
        let tx = self.conn.transaction()?;

        let before: Option<GlossaryEntry> = tx
            .query_row(
                "SELECT id, source_term, target_term, case_sensitive, forbidden_json, notes
                 FROM glossary WHERE source_term = ?1",
                [&term.source_term],
                |r| {
                    let fjson: String = r.get(4)?;
                    Ok(GlossaryEntry {
                        id: r.get(0)?,
                        source_term: r.get(1)?,
                        target_term: r.get(2)?,
                        case_sensitive: r.get::<_, i64>(3)? != 0,
                        forbidden: serde_json::from_str(&fjson).unwrap_or_default(),
                        notes: r.get(5)?,
                    })
                },
            )
            .optional()?;

        let forbidden_json = serde_json::to_string(&term.forbidden)?;
        tx.execute(
            "INSERT INTO glossary (source_term, target_term, case_sensitive, forbidden_json, notes)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(source_term) DO UPDATE SET
                target_term = excluded.target_term,
                case_sensitive = excluded.case_sensitive,
                forbidden_json = excluded.forbidden_json,
                notes = excluded.notes",
            params![
                term.source_term,
                term.target_term,
                i64::from(term.case_sensitive),
                forbidden_json,
                term.notes
            ],
        )?;

        let after = GlossaryEntry {
            id: before.as_ref().map_or(0, |b| b.id),
            source_term: term.source_term.clone(),
            target_term: term.target_term.clone(),
            case_sensitive: term.case_sensitive,
            forbidden: term.forbidden.clone(),
            notes: term.notes.clone(),
        };

        let label = format!(
            "{}глоссарий `{}`",
            if by_agent { "Agent: " } else { "" },
            term.source_term
        );
        tx.execute(
            "INSERT INTO checkpoints (kind, label, run_id, created_at) VALUES ('bible', ?1, ?2, ?3)",
            params![label, run_id, now],
        )?;
        let cp_id = tx.last_insert_rowid();
        let before_json = before.as_ref().map(serde_json::to_string).transpose()?;
        let after_json = Some(serde_json::to_string(&after)?);
        tx.execute(
            "INSERT INTO bible_revisions (checkpoint_id, section, item_key, before_json, after_json, created_at)
             VALUES (?1, 'glossary', ?2, ?3, ?4, ?5)",
            params![cp_id, term.source_term, before_json, after_json, now],
        )?;
        tx.commit()?;
        Ok(cp_id)
    }

    /// Удаляет карточку персонажа с записью чекпоинта для отката.
    pub fn delete_character(
        &mut self,
        tag: &str,
        by_agent: bool,
        run_id: Option<i64>,
    ) -> Result<i64> {
        self.ensure_bible_writable(by_agent)?;
        let now = now_ts();
        let tx = self.conn.transaction()?;
        let before: CharacterCard = tx
            .query_row(
                "SELECT tag, original_name, translated_name, gender, speech_style, addressing_json, notes
                 FROM characters WHERE tag = ?1",
                [tag],
                |r| {
                    let addr_json: String = r.get(5)?;
                    let addressing = serde_json::from_str(&addr_json).unwrap_or_default();
                    Ok(CharacterCard {
                        tag: r.get(0)?,
                        original_name: r.get(1)?,
                        translated_name: r.get(2)?,
                        gender: r.get(3)?,
                        speech_style: r.get(4)?,
                        addressing,
                        notes: r.get(6)?,
                    })
                },
            )
            .optional()?
            .ok_or_else(|| ProjectError::NotFound(format!("character `{tag}`")))?;

        tx.execute("DELETE FROM characters WHERE tag = ?1", [tag])?;
        let label = format!(
            "{}удалён персонаж `{tag}`",
            if by_agent { "Agent: " } else { "" }
        );
        tx.execute(
            "INSERT INTO checkpoints (kind, label, run_id, created_at) VALUES ('bible', ?1, ?2, ?3)",
            params![label, run_id, now],
        )?;
        let cp_id = tx.last_insert_rowid();
        let before_json = Some(serde_json::to_string(&before)?);
        tx.execute(
            "INSERT INTO bible_revisions (checkpoint_id, section, item_key, before_json, after_json, created_at)
             VALUES (?1, 'character', ?2, ?3, NULL, ?4)",
            params![cp_id, tag, before_json, now],
        )?;
        tx.commit()?;
        Ok(cp_id)
    }

    /// Удаляет термин глоссария с записью чекпоинта для отката.
    pub fn delete_glossary_term(
        &mut self,
        source_term: &str,
        by_agent: bool,
        run_id: Option<i64>,
    ) -> Result<i64> {
        self.ensure_bible_writable(by_agent)?;
        let now = now_ts();
        let tx = self.conn.transaction()?;
        let before: GlossaryEntry = tx
            .query_row(
                "SELECT id, source_term, target_term, case_sensitive, forbidden_json, notes
                 FROM glossary WHERE source_term = ?1",
                [source_term],
                |r| {
                    let fjson: String = r.get(4)?;
                    Ok(GlossaryEntry {
                        id: r.get(0)?,
                        source_term: r.get(1)?,
                        target_term: r.get(2)?,
                        case_sensitive: r.get::<_, i64>(3)? != 0,
                        forbidden: serde_json::from_str(&fjson).unwrap_or_default(),
                        notes: r.get(5)?,
                    })
                },
            )
            .optional()?
            .ok_or_else(|| ProjectError::NotFound(format!("glossary `{source_term}`")))?;

        tx.execute("DELETE FROM glossary WHERE source_term = ?1", [source_term])?;
        let label = format!(
            "{}удалён термин `{source_term}`",
            if by_agent { "Agent: " } else { "" }
        );
        tx.execute(
            "INSERT INTO checkpoints (kind, label, run_id, created_at) VALUES ('bible', ?1, ?2, ?3)",
            params![label, run_id, now],
        )?;
        let cp_id = tx.last_insert_rowid();
        let before_json = Some(serde_json::to_string(&before)?);
        tx.execute(
            "INSERT INTO bible_revisions (checkpoint_id, section, item_key, before_json, after_json, created_at)
             VALUES (?1, 'glossary', ?2, ?3, NULL, ?4)",
            params![cp_id, source_term, before_json, now],
        )?;
        tx.commit()?;
        Ok(cp_id)
    }

    /// Пересчитывает QA по всем `entries` и всем `pending` `staged_edits` (например, после правки глоссария).
    pub fn recompute_all_qa(&mut self) -> Result<usize> {
        let glossary: Vec<GlossaryTerm> = self
            .load_glossary_entries()?
            .iter()
            .map(GlossaryTerm::from)
            .collect();

        let tx = self.conn.transaction()?;
        let mut count = 0usize;

        {
            let mut select = tx.prepare(
                "SELECT id, original_text, current_text, block_kind, review_status FROM entries",
            )?;
            let rows: Vec<(i64, String, String, String, String)> = select
                .query_map([], |r| {
                    Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
                })?
                .collect::<std::result::Result<_, _>>()?;
            drop(select);

            let mut upd =
                tx.prepare("UPDATE entries SET qa_status = ?1, qa_json = ?2 WHERE id = ?3")?;
            for (id, orig, cur, kind_s, status_s) in rows {
                let qa = lint_entry(&QaInput {
                    original_text: &orig,
                    translated_text: &cur,
                    block_kind: BlockKind::parse(&kind_s),
                    glossary: &glossary,
                    allow_empty: ReviewStatus::parse(&status_s) == ReviewStatus::Untranslated,
                });
                let qa_json = serde_json::to_string(&qa.issues)?;
                upd.execute(params![qa.status.as_str(), qa_json, id])?;
                count += 1;
            }
        }

        {
            let mut select = tx.prepare(
                "SELECT s.id, e.original_text, s.proposed_text, e.block_kind
                 FROM staged_edits s
                 JOIN entries e ON e.id = s.entry_id
                 WHERE s.state = 'pending'",
            )?;
            let rows: Vec<(i64, String, String, String)> = select
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
                .collect::<std::result::Result<_, _>>()?;
            drop(select);

            let mut upd =
                tx.prepare("UPDATE staged_edits SET qa_status = ?1, qa_json = ?2 WHERE id = ?3")?;
            for (sid, orig, prop, kind_s) in rows {
                let qa = lint_entry(&QaInput {
                    original_text: &orig,
                    translated_text: &prop,
                    block_kind: BlockKind::parse(&kind_s),
                    glossary: &glossary,
                    allow_empty: false,
                });
                let qa_json = serde_json::to_string(&qa.issues)?;
                upd.execute(params![qa.status.as_str(), qa_json, sid])?;
                count += 1;
            }
        }

        tx.commit()?;
        Ok(count)
    }
}
