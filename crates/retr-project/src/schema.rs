//! Схема `.retr/project.db` (SQLite WAL + FTS5, RETR_ARCH §4).

use rusqlite::Connection;

use crate::error::Result;

pub const SCHEMA_VERSION: &str = "1";

const SCHEMA_SQL: &str = r#"
CREATE TABLE IF NOT EXISTS project_meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS files (
    id              INTEGER PRIMARY KEY,
    rel_tl_path     TEXT NOT NULL UNIQUE,
    source_rpy_path TEXT,
    disk_sha256     TEXT NOT NULL,
    dirty_export    INTEGER NOT NULL DEFAULT 0,
    updated_at      INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS entries (
    id              INTEGER PRIMARY KEY,
    file_id         INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    order_index     INTEGER NOT NULL,
    tl_id           TEXT,
    block_kind      TEXT NOT NULL,
    scene_label     TEXT,
    speaker_tag     TEXT,
    original_text   TEXT NOT NULL,
    current_text    TEXT NOT NULL,
    rev             INTEGER NOT NULL DEFAULT 1,
    context_json    TEXT,
    review_status   TEXT NOT NULL DEFAULT 'untranslated',
    qa_status       TEXT NOT NULL DEFAULT 'ok',
    qa_json         TEXT NOT NULL DEFAULT '[]',
    bookmarked      INTEGER NOT NULL DEFAULT 0,
    updated_at      INTEGER NOT NULL,
    UNIQUE(file_id, tl_id, order_index)
);

CREATE INDEX IF NOT EXISTS idx_entries_file_order ON entries(file_id, order_index);
CREATE INDEX IF NOT EXISTS idx_entries_scene ON entries(file_id, scene_label);
CREATE INDEX IF NOT EXISTS idx_entries_tl_id ON entries(file_id, tl_id);
CREATE INDEX IF NOT EXISTS idx_entries_review_qa ON entries(review_status, qa_status);

CREATE VIRTUAL TABLE IF NOT EXISTS entries_fts USING fts5(
    original_text,
    current_text,
    content='entries',
    content_rowid='id',
    tokenize='unicode61'
);

CREATE TRIGGER IF NOT EXISTS entries_ai AFTER INSERT ON entries BEGIN
    INSERT INTO entries_fts(rowid, original_text, current_text)
    VALUES (new.id, new.original_text, new.current_text);
END;

CREATE TRIGGER IF NOT EXISTS entries_ad AFTER DELETE ON entries BEGIN
    INSERT INTO entries_fts(entries_fts, rowid, original_text, current_text)
    VALUES ('delete', old.id, old.original_text, old.current_text);
END;

CREATE TRIGGER IF NOT EXISTS entries_au AFTER UPDATE OF original_text, current_text ON entries BEGIN
    INSERT INTO entries_fts(entries_fts, rowid, original_text, current_text)
    VALUES ('delete', old.id, old.original_text, old.current_text);
    INSERT INTO entries_fts(rowid, original_text, current_text)
    VALUES (new.id, new.original_text, new.current_text);
END;

CREATE TABLE IF NOT EXISTS agent_runs (
    id              INTEGER PRIMARY KEY,
    driver_kind     TEXT NOT NULL,
    model           TEXT,
    summary         TEXT,
    status          TEXT NOT NULL,
    tokens_in       INTEGER DEFAULT 0,
    tokens_out      INTEGER DEFAULT 0,
    started_at      INTEGER NOT NULL,
    finished_at     INTEGER
);

CREATE TABLE IF NOT EXISTS staged_edits (
    id              INTEGER PRIMARY KEY,
    entry_id        INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    run_id          INTEGER REFERENCES agent_runs(id) ON DELETE SET NULL,
    base_rev        INTEGER NOT NULL,
    proposed_text   TEXT NOT NULL,
    reason          TEXT,
    qa_status       TEXT NOT NULL DEFAULT 'ok',
    qa_json         TEXT NOT NULL DEFAULT '[]',
    state           TEXT NOT NULL DEFAULT 'pending',
    created_at      INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_staged_entry_pending ON staged_edits(entry_id, state);
CREATE INDEX IF NOT EXISTS idx_staged_run_entry ON staged_edits(run_id, entry_id, state);

CREATE TABLE IF NOT EXISTS batch_jobs (
    id              INTEGER PRIMARY KEY,
    driver_kind     TEXT NOT NULL,
    profile_id      TEXT,
    model           TEXT,
    status          TEXT NOT NULL,
    config_json     TEXT NOT NULL,
    created_at      INTEGER NOT NULL,
    updated_at      INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS batch_chunks (
    id              INTEGER PRIMARY KEY,
    job_id          INTEGER NOT NULL REFERENCES batch_jobs(id) ON DELETE CASCADE,
    file_id         INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    scene_label     TEXT,
    entry_ids_json  TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'pending',
    attempts        INTEGER NOT NULL DEFAULT 0,
    last_error      TEXT,
    updated_at      INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS characters (
    tag             TEXT PRIMARY KEY,
    original_name   TEXT NOT NULL,
    translated_name TEXT NOT NULL,
    gender          TEXT,
    speech_style    TEXT,
    addressing_json TEXT NOT NULL DEFAULT '{}',
    notes           TEXT
);

CREATE TABLE IF NOT EXISTS glossary (
    id                 INTEGER PRIMARY KEY,
    source_term        TEXT NOT NULL UNIQUE,
    target_term        TEXT NOT NULL,
    case_sensitive     INTEGER NOT NULL DEFAULT 0,
    forbidden_json     TEXT NOT NULL DEFAULT '[]',
    notes              TEXT
);

CREATE TABLE IF NOT EXISTS checkpoints (
    id              INTEGER PRIMARY KEY,
    kind            TEXT NOT NULL DEFAULT 'entries',
    label           TEXT NOT NULL,
    run_id          INTEGER REFERENCES agent_runs(id) ON DELETE SET NULL,
    created_at      INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS checkpoint_deltas (
    checkpoint_id   INTEGER NOT NULL REFERENCES checkpoints(id) ON DELETE CASCADE,
    entry_id        INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    before_text     TEXT NOT NULL,
    after_text      TEXT NOT NULL,
    before_status   TEXT NOT NULL,
    after_status    TEXT NOT NULL,
    PRIMARY KEY (checkpoint_id, entry_id)
);

CREATE TABLE IF NOT EXISTS bible_revisions (
    id              INTEGER PRIMARY KEY,
    checkpoint_id   INTEGER NOT NULL REFERENCES checkpoints(id) ON DELETE CASCADE,
    section         TEXT NOT NULL,
    item_key        TEXT NOT NULL,
    before_json     TEXT,
    after_json      TEXT,
    created_at      INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tm_entries (
    normalized_orig TEXT PRIMARY KEY,
    original_text   TEXT NOT NULL,
    translated_text TEXT NOT NULL,
    hits            INTEGER NOT NULL DEFAULT 1,
    updated_at      INTEGER NOT NULL
);
"#;

pub fn configure_and_migrate(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA foreign_keys = ON;
         PRAGMA synchronous = NORMAL;
         PRAGMA busy_timeout = 5000;",
    )?;
    conn.execute_batch(SCHEMA_SQL)?;
    conn.execute(
        "INSERT OR IGNORE INTO project_meta (key, value) VALUES ('schema_version', ?1)",
        [SCHEMA_VERSION],
    )?;
    conn.execute(
        "INSERT OR IGNORE INTO project_meta (key, value) VALUES ('bible_write_policy', 'checkpoint')",
        [],
    )?;
    conn.execute(
        "INSERT OR IGNORE INTO project_meta (key, value) VALUES ('style_rules_md', '')",
        [],
    )?;
    Ok(())
}
