//! Возобновляемый `BatchEngine` (RETR_ARCH §7.3):
//! - Разбивает выбранные файлы/сцены на чанки строго в границах `scene_label` (25–50 строк).
//! - Для каждого чанка создаёт дочернюю `chat_session` (`kind = 'batch_worker'`) для живого просмотра транскрипта.
//! - Прогоняет `retr-qa` и делает до 2 таргетированных авто-ретраев только по строкам с `Error`.
//! - При `RateLimit` или `cancel` сохраняет прогресс в SQLite `batch_chunks` и возобновляется ровно с незавершённого чанка.

use std::collections::{BTreeSet, HashMap};
use std::path::Path;
use std::sync::Arc;

use retr_mcp::McpService;
use retr_project::{
    BatchJobSummary, BibleSnapshot, EntryFilter, EntryRow, ProjectDb, ReviewStatus, StageEditInput,
    TmMatch,
};
use retr_qa::QaStatus;
use rpy_ai::{AiError, ApiEndpoint, EndpointClient, LlmMessage, Reasoning};
use serde::{Deserialize, Serialize};
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;

use crate::harness::runner::classify_harness_error_code;
use crate::harness::{ExternalHarnessRunner, HarnessProfile};
use crate::prompts::{build_batch_chunk_prompt, extract_json_array};
use crate::{AgentError, AgentEvent};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct BatchConfig {
    #[serde(default)]
    pub file_ids: Vec<i64>,
    #[serde(default)]
    pub scene_labels: Vec<String>,
    #[serde(default = "default_true")]
    pub only_untranslated: bool,
    #[serde(default = "default_chunk_size")]
    pub chunk_size: usize,
    #[serde(default = "default_retries")]
    pub max_qa_retries: u8,
}

fn default_true() -> bool {
    true
}
fn default_chunk_size() -> usize {
    35
}
fn default_retries() -> u8 {
    2
}

impl Default for BatchConfig {
    fn default() -> Self {
        Self {
            file_ids: Vec::new(),
            scene_labels: Vec::new(),
            only_untranslated: true,
            chunk_size: 35,
            max_qa_retries: 2,
        }
    }
}

/// Запланированный чанк батча: `(file_id, scene_label, entry_ids)`.
pub type PlannedChunk = (i64, Option<String>, Vec<i64>);

/// Строит упорядоченный план чанков `(file_id, scene_label, entry_ids)` строго в границах `label`.
pub fn plan_batch_chunks(
    db: &ProjectDb,
    cfg: &BatchConfig,
) -> Result<Vec<PlannedChunk>, AgentError> {
    let chunk_size = cfg.chunk_size.clamp(5, 80);
    let mut all_entries = db.query_entries(&EntryFilter {
        review_status: if cfg.only_untranslated {
            Some(ReviewStatus::Untranslated)
        } else {
            None
        },
        ..Default::default()
    })?;

    if !cfg.file_ids.is_empty() {
        let allowed: BTreeSet<i64> = cfg.file_ids.iter().copied().collect();
        all_entries.retain(|e| allowed.contains(&e.file_id));
    }
    if !cfg.scene_labels.is_empty() {
        let allowed: BTreeSet<&str> = cfg.scene_labels.iter().map(String::as_str).collect();
        all_entries.retain(|e| {
            e.scene_label
                .as_deref()
                .is_some_and(|l| allowed.contains(l))
        });
    }

    let mut chunks: Vec<(i64, Option<String>, Vec<i64>)> = Vec::new();
    let mut cur_key: Option<(i64, Option<String>)> = None;
    let mut cur_ids: Vec<i64> = Vec::new();

    for e in all_entries {
        let key = (e.file_id, e.scene_label.clone());
        let same_group = cur_key.as_ref() == Some(&key);
        if (!same_group || cur_ids.len() >= chunk_size) && !cur_ids.is_empty() {
            let (fid, sc) = cur_key.take().unwrap();
            chunks.push((fid, sc, std::mem::take(&mut cur_ids)));
        }
        cur_key = Some(key);
        cur_ids.push(e.id);
    }
    if let Some((fid, sc)) = cur_key {
        if !cur_ids.is_empty() {
            chunks.push((fid, sc, cur_ids));
        }
    }

    Ok(chunks)
}

pub struct BatchEngine;

impl BatchEngine {
    /// Создаёт `batch_jobs` + `batch_chunks` в SQLite и возвращает сводку (готово к запуску `run_job`).
    pub fn create_job(
        db: &mut ProjectDb,
        driver_kind: &str,
        profile_id: Option<&str>,
        model: Option<&str>,
        cfg: &BatchConfig,
    ) -> Result<BatchJobSummary, AgentError> {
        let chunks = plan_batch_chunks(db, cfg)?;
        if chunks.is_empty() {
            return Err(AgentError::Other(
                "нет подходящих строк для батч-перевода".into(),
            ));
        }
        let cfg_json = serde_json::to_string(cfg).unwrap_or_else(|_| "{}".into());
        let summary = db.create_batch_job(driver_kind, profile_id, model, &cfg_json, &chunks)?;
        Ok(summary)
    }

    /// Выполняет или возобновляет задачу `job_id` чанк за чанком с авто-QA ретраями и дочерними чатами воркеров.
    #[allow(clippy::too_many_arguments)]
    pub async fn run_job(
        db_path: &Path,
        job_id: i64,
        parent_session_id: Option<i64>,
        endpoint: ApiEndpoint,
        api_key: Option<String>,
        model_override: Option<String>,
        events_tx: mpsc::Sender<AgentEvent>,
        cancel: CancellationToken,
    ) -> Result<BatchJobSummary, AgentError> {
        let model_name = model_override
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&endpoint.default_model)
            .to_string();

        let (cfg, target_lang, chunks) = {
            let db = ProjectDb::open(db_path)?;
            let job = db.get_batch_job(job_id)?;
            db.update_batch_job_status(job_id, "running")?;
            let cfg: BatchConfig = serde_json::from_str(&job.config_json).unwrap_or_default();
            let lang = db
                .get_meta("target_lang")?
                .unwrap_or_else(|| "russian".to_string());
            let chunks = db.list_batch_chunks(job_id)?;
            (cfg, lang, chunks)
        };

        let total_chunks = chunks.len();
        let client = EndpointClient::new(endpoint.clone(), api_key);
        let run_id = {
            let db = ProjectDb::open(db_path)?;
            db.start_agent_run(
                "batch",
                Some(&model_name),
                Some(&format!("Batch #{job_id} ({total_chunks} chunks)")),
            )?
        };

        let mut total_in = 0i64;
        let mut total_out = 0i64;
        let mut rate_limited = false;
        let mut cancelled = false;

        for (idx, chunk) in chunks.iter().enumerate() {
            if chunk.status == "done" {
                continue;
            }
            if cancel.is_cancelled() {
                cancelled = true;
                break;
            }

            let chunk_label = format!(
                "Чанк {}/{} · {}",
                idx + 1,
                total_chunks,
                chunk.scene_label.as_deref().unwrap_or("global")
            );

            // Создаём дочернюю сессию `batch_worker` для прозрачного просмотра чата воркера!
            let (child_session_id, entries, filtered_bible, prev_window, tm_hints) = {
                let db = ProjectDb::open(db_path)?;
                db.update_batch_chunk(chunk.id, "running", chunk.attempts + 1, None)?;
                let child = db.create_chat_session(
                    &chunk_label,
                    "batch_worker",
                    parent_session_id,
                    Some(job_id),
                    Some(chunk.id),
                    Some("builtin_api"),
                    Some(&endpoint.id),
                    Some(&model_name),
                )?;
                db.update_chat_session_telemetry(child.id, "running", 0, 0, None, Some(128_000))?;

                let mut rows = Vec::with_capacity(chunk.entry_ids.len());
                for &eid in &chunk.entry_ids {
                    if let Ok(r) = db.get_entry(eid) {
                        rows.push(r);
                    }
                }
                let bible = filter_bible_for_entries(&db.get_bible()?, &rows);
                let prev = load_sliding_window(&db, chunk.file_id, rows.first(), 8)?;
                let mut tms: Vec<(i64, TmMatch)> = Vec::new();
                for r in &rows {
                    if let Ok(Some(tm)) = db.find_tm_exact(&r.original_text) {
                        tms.push((r.id, tm));
                    }
                }
                (child.id, rows, bible, prev, tms)
            };

            let _ = events_tx
                .send(AgentEvent::SubagentCreated {
                    parent_session_id,
                    child_session_id,
                    title: chunk_label.clone(),
                })
                .await;

            // Выполняем перевод чанка + до `max_qa_retries` таргетированных QA-ретраев только по Error-строкам.
            let mut active_entries = entries.clone();
            let mut qa_feedback: Vec<(i64, String, String)> = Vec::new();
            let mut chunk_ok = false;
            let mut last_err_msg: Option<String> = None;

            for attempt in 0..=cfg.max_qa_retries {
                if cancel.is_cancelled() {
                    cancelled = true;
                    break;
                }
                let prompt = build_batch_chunk_prompt(
                    &target_lang,
                    &active_entries,
                    &prev_window,
                    &filtered_bible,
                    &tm_hints,
                    &qa_feedback,
                );
                {
                    let db = ProjectDb::open(db_path)?;
                    db.append_chat_message(
                        child_session_id,
                        Some(run_id),
                        "user",
                        &prompt,
                        None,
                        None,
                    )?;
                }

                let req_msgs = [
                    LlmMessage::System {
                        content: "Ты — переводчик визуальных новелл Ren'Py. Отвечай строго валидным JSON-массивом.".into(),
                    },
                    LlmMessage::User { content: prompt },
                ];
                let resp_res = tokio::select! {
                    _ = cancel.cancelled() => {
                        cancelled = true;
                        break;
                    }
                    r = client.chat_stream(
                        Some(&model_name),
                        &req_msgs,
                        &[],
                        |_| {},
                    ) => r,
                };

                let resp = match resp_res {
                    Ok(r) => r,
                    Err(AiError::RateLimit(msg, _)) => {
                        rate_limited = true;
                        last_err_msg = Some(msg);
                        break;
                    }
                    Err(e) => {
                        last_err_msg = Some(e.to_string());
                        break;
                    }
                };

                total_in += resp.usage.input_tokens;
                total_out += resp.usage.output_tokens;
                {
                    let db = ProjectDb::open(db_path)?;
                    db.append_chat_message(
                        child_session_id,
                        Some(run_id),
                        "assistant",
                        &resp.text,
                        None,
                        None,
                    )?;
                    db.update_chat_session_telemetry(
                        child_session_id,
                        "running",
                        resp.usage.input_tokens,
                        resp.usage.output_tokens,
                        Some(resp.usage.input_tokens + resp.usage.output_tokens),
                        None,
                    )?;
                }

                let parsed = match extract_json_array(&resp.text) {
                    Ok(v) => v,
                    Err(e) => {
                        last_err_msg = Some(e);
                        continue;
                    }
                };

                let rev_map: HashMap<i64, i64> =
                    active_entries.iter().map(|e| (e.id, e.rev)).collect();
                let mut edits = Vec::new();
                for item in parsed {
                    let Some(eid) = item.get("id").and_then(|v| v.as_i64()) else {
                        continue;
                    };
                    let Some(text) = item.get("text").and_then(|v| v.as_str()) else {
                        continue;
                    };
                    if let Some(&rev) = rev_map.get(&eid) {
                        edits.push(StageEditInput {
                            entry_id: eid,
                            proposed_text: text.to_string(),
                            expected_rev: Some(rev),
                            reason: Some(format!("batch #{job_id}")),
                        });
                    }
                }

                let staged_report = {
                    let mut db = ProjectDb::open(db_path)?;
                    db.stage_edits(Some(run_id), &edits)?
                };

                // Собираем строки с QA Error для таргетированного ретрая.
                let mut bad_ids = BTreeSet::new();
                qa_feedback.clear();
                for outcome in &staged_report.outcomes {
                    if outcome.qa_status == QaStatus::Error {
                        bad_ids.insert(outcome.entry_id);
                        let bad_text = edits
                            .iter()
                            .find(|e| e.entry_id == outcome.entry_id)
                            .map(|e| e.proposed_text.clone())
                            .unwrap_or_default();
                        let msgs: Vec<String> = outcome
                            .qa_issues
                            .iter()
                            .map(|i| format!("{}: {}", i.code.as_str(), i.message))
                            .collect();
                        qa_feedback.push((outcome.entry_id, bad_text, msgs.join("; ")));
                    }
                }

                if bad_ids.is_empty() {
                    chunk_ok = true;
                    break;
                }

                if attempt < cfg.max_qa_retries {
                    let db = ProjectDb::open(db_path)?;
                    db.update_batch_chunk(
                        chunk.id,
                        "qa_retry",
                        chunk.attempts + 1 + i64::from(attempt),
                        Some(&format!("QA errors: {}", bad_ids.len())),
                    )?;
                    active_entries.retain(|e| bad_ids.contains(&e.id));
                } else {
                    // Чанк записан в staged_edits (пользователю видны QA-ошибки), отмечаем done с заметкой.
                    chunk_ok = true;
                }
            }

            // Обновляем статус чанка и дочерней сессии.
            let summary = {
                let db = ProjectDb::open(db_path)?;
                if cancelled || rate_limited {
                    db.update_batch_chunk(
                        chunk.id,
                        "pending",
                        chunk.attempts + 1,
                        last_err_msg.as_deref(),
                    )?;
                    db.update_chat_session_telemetry(
                        child_session_id,
                        "cancelled",
                        0,
                        0,
                        None,
                        None,
                    )?;
                } else if chunk_ok {
                    db.update_batch_chunk(chunk.id, "done", chunk.attempts + 1, None)?;
                    db.update_chat_session_telemetry(
                        child_session_id,
                        "completed",
                        0,
                        0,
                        None,
                        None,
                    )?;
                } else {
                    db.update_batch_chunk(
                        chunk.id,
                        "failed",
                        chunk.attempts + 1,
                        last_err_msg.as_deref(),
                    )?;
                    db.update_chat_session_telemetry(child_session_id, "failed", 0, 0, None, None)?;
                }
                db.get_batch_job(job_id)?
            };

            let _ = events_tx
                .send(AgentEvent::BatchProgress {
                    job_id,
                    status: summary.status.clone(),
                    done_chunks: summary.done_chunks,
                    total_chunks: summary.total_chunks,
                    failed_chunks: summary.failed_chunks,
                    current_label: Some(chunk_label),
                })
                .await;

            if rate_limited || cancelled {
                break;
            }
        }

        let final_status = if rate_limited {
            "rate_limited"
        } else if cancelled {
            "paused"
        } else {
            "completed"
        };

        let final_summary = {
            let db = ProjectDb::open(db_path)?;
            db.update_batch_job_status(job_id, final_status)?;
            db.finish_agent_run(run_id, final_status, total_in, total_out)?;
            db.get_batch_job(job_id)?
        };

        let _ = events_tx
            .send(AgentEvent::BatchProgress {
                job_id,
                status: final_summary.status.clone(),
                done_chunks: final_summary.done_chunks,
                total_chunks: final_summary.total_chunks,
                failed_chunks: final_summary.failed_chunks,
                current_label: None,
            })
            .await;

        Ok(final_summary)
    }

    /// `HarnessBatchWorker` (RETR_ARCH §7.3): возобновляемый батч-перевод через внешний CLI/ACP harness
    /// с переиспользованием сессии на `chunks_per_session` чанков (prompt cache) и авто-паузой при rate-limit.
    #[allow(clippy::too_many_arguments)]
    pub async fn run_job_with_harness(
        db_path: &Path,
        job_id: i64,
        parent_session_id: Option<i64>,
        profile: HarnessProfile,
        model_override: Option<String>,
        reasoning: Reasoning,
        events_tx: mpsc::Sender<AgentEvent>,
        cancel: CancellationToken,
    ) -> Result<BatchJobSummary, AgentError> {
        const CHUNKS_PER_SESSION: usize = 4;

        let model_name = model_override
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(profile.default_model.trim())
            .to_string();

        let (cfg, target_lang, chunks) = {
            let db = ProjectDb::open(db_path)?;
            let job = db.get_batch_job(job_id)?;
            db.update_batch_job_status(job_id, "running")?;
            let cfg: BatchConfig = serde_json::from_str(&job.config_json).unwrap_or_default();
            let lang = db
                .get_meta("target_lang")?
                .unwrap_or_else(|| "russian".to_string());
            let chunks = db.list_batch_chunks(job_id)?;
            (cfg, lang, chunks)
        };

        let total_chunks = chunks.len();
        let display_model = if model_name.is_empty() {
            profile.name.clone()
        } else {
            format!("{}:{}", profile.id, model_name)
        };
        let run_id = {
            let db = ProjectDb::open(db_path)?;
            db.start_agent_run(
                profile.driver_kind.as_str(),
                Some(&display_model),
                Some(&format!("Batch #{job_id} ({total_chunks} chunks)")),
            )?
        };

        let mcp = Arc::new(McpService::from_db_path(db_path.to_path_buf()));
        let mut total_in = 0i64;
        let mut total_out = 0i64;
        let mut rate_limited = false;
        let mut cancelled = false;
        let mut active_ext_sid: Option<String> = None;
        let mut ext_sid_chunks: usize = 0;
        let mut last_scene: Option<String> = None;

        for (idx, chunk) in chunks.iter().enumerate() {
            if chunk.status == "done" {
                continue;
            }
            if cancel.is_cancelled() {
                cancelled = true;
                break;
            }

            if last_scene != chunk.scene_label || ext_sid_chunks >= CHUNKS_PER_SESSION {
                active_ext_sid = None;
                ext_sid_chunks = 0;
                last_scene = chunk.scene_label.clone();
            }

            let chunk_label = format!(
                "Чанк {}/{} · {}",
                idx + 1,
                total_chunks,
                chunk.scene_label.as_deref().unwrap_or("global")
            );

            let (child_session_id, entries, filtered_bible, prev_window, tm_hints) = {
                let db = ProjectDb::open(db_path)?;
                db.update_batch_chunk(chunk.id, "running", chunk.attempts + 1, None)?;
                let child = db.create_chat_session(
                    &chunk_label,
                    "batch_worker",
                    parent_session_id,
                    Some(job_id),
                    Some(chunk.id),
                    Some(profile.driver_kind.as_str()),
                    Some(&profile.id),
                    Some(&display_model),
                )?;
                db.update_chat_session_telemetry(child.id, "running", 0, 0, None, Some(200_000))?;

                let mut rows = Vec::with_capacity(chunk.entry_ids.len());
                for &eid in &chunk.entry_ids {
                    if let Ok(r) = db.get_entry(eid) {
                        rows.push(r);
                    }
                }
                let bible = filter_bible_for_entries(&db.get_bible()?, &rows);
                let prev = load_sliding_window(&db, chunk.file_id, rows.first(), 8)?;
                let mut tms: Vec<(i64, TmMatch)> = Vec::new();
                for r in &rows {
                    if let Ok(Some(tm)) = db.find_tm_exact(&r.original_text) {
                        tms.push((r.id, tm));
                    }
                }
                (child.id, rows, bible, prev, tms)
            };

            let _ = events_tx
                .send(AgentEvent::SubagentCreated {
                    parent_session_id,
                    child_session_id,
                    title: chunk_label.clone(),
                })
                .await;

            let mut active_entries = entries.clone();
            let mut qa_feedback: Vec<(i64, String, String)> = Vec::new();
            let mut chunk_ok = false;
            let mut last_err_msg: Option<String> = None;

            for attempt in 0..=cfg.max_qa_retries {
                if cancel.is_cancelled() {
                    cancelled = true;
                    break;
                }
                let prompt = build_batch_chunk_prompt(
                    &target_lang,
                    &active_entries,
                    &prev_window,
                    &filtered_bible,
                    &tm_hints,
                    &qa_feedback,
                );
                {
                    let db = ProjectDb::open(db_path)?;
                    db.append_chat_message(
                        child_session_id,
                        Some(run_id),
                        "user",
                        &prompt,
                        None,
                        None,
                    )?;
                }

                let out = match ExternalHarnessRunner::run_single_prompt(
                    db_path,
                    mcp.clone(),
                    &profile,
                    if model_name.is_empty() {
                        None
                    } else {
                        Some(model_name.as_str())
                    },
                    reasoning,
                    child_session_id,
                    Some(run_id),
                    active_ext_sid.as_deref(),
                    &prompt,
                    &events_tx,
                    cancel.clone(),
                )
                .await
                {
                    Ok(o) => o,
                    Err(AgentError::Cancelled) => {
                        cancelled = true;
                        break;
                    }
                    Err(e) => {
                        let msg = e.to_string();
                        if classify_harness_error_code(&msg) == "E_RATE_LIMIT" {
                            rate_limited = true;
                        }
                        last_err_msg = Some(msg);
                        break;
                    }
                };

                if out.external_session_id.is_some() {
                    active_ext_sid = out.external_session_id.clone();
                }
                ext_sid_chunks += 1;
                total_in += out.tokens_in;
                total_out += out.tokens_out;

                {
                    let db = ProjectDb::open(db_path)?;
                    db.append_chat_message(
                        child_session_id,
                        Some(run_id),
                        "assistant",
                        &out.final_text,
                        None,
                        None,
                    )?;
                    db.update_chat_session_telemetry(
                        child_session_id,
                        "running",
                        out.tokens_in,
                        out.tokens_out,
                        if out.tokens_in > 0 {
                            Some(out.tokens_in + out.tokens_out)
                        } else {
                            None
                        },
                        None,
                    )?;
                }

                if let Ok(parsed) = extract_json_array(&out.final_text) {
                    let rev_map: HashMap<i64, i64> =
                        active_entries.iter().map(|e| (e.id, e.rev)).collect();
                    let mut edits = Vec::new();
                    for item in parsed {
                        let Some(eid) = item.get("id").and_then(|v| v.as_i64()) else {
                            continue;
                        };
                        let Some(text) = item.get("text").and_then(|v| v.as_str()) else {
                            continue;
                        };
                        if let Some(&rev) = rev_map.get(&eid) {
                            edits.push(StageEditInput {
                                entry_id: eid,
                                proposed_text: text.to_string(),
                                expected_rev: Some(rev),
                                reason: Some(format!("batch #{job_id} ({})", profile.id)),
                            });
                        }
                    }

                    let staged_report = {
                        let mut db = ProjectDb::open(db_path)?;
                        db.stage_edits(Some(run_id), &edits)?
                    };

                    let mut bad_ids = BTreeSet::new();
                    qa_feedback.clear();
                    for outcome in &staged_report.outcomes {
                        if outcome.qa_status == QaStatus::Error {
                            bad_ids.insert(outcome.entry_id);
                            let bad_text = edits
                                .iter()
                                .find(|e| e.entry_id == outcome.entry_id)
                                .map(|e| e.proposed_text.clone())
                                .unwrap_or_default();
                            let msgs: Vec<String> = outcome
                                .qa_issues
                                .iter()
                                .map(|i| format!("{}: {}", i.code.as_str(), i.message))
                                .collect();
                            qa_feedback.push((outcome.entry_id, bad_text, msgs.join("; ")));
                        }
                    }

                    if bad_ids.is_empty() {
                        chunk_ok = true;
                        break;
                    }

                    if attempt < cfg.max_qa_retries {
                        let db = ProjectDb::open(db_path)?;
                        db.update_batch_chunk(
                            chunk.id,
                            "qa_retry",
                            chunk.attempts + 1 + i64::from(attempt),
                            Some(&format!("QA errors: {}", bad_ids.len())),
                        )?;
                        active_entries.retain(|e| bad_ids.contains(&e.id));
                    } else {
                        chunk_ok = true;
                    }
                } else {
                    let staged_via_mcp = {
                        let db = ProjectDb::open(db_path)?;
                        active_entries.iter().any(|e| {
                            db.get_entry(e.id)
                                .map(|r| r.pending_staged.iter().any(|s| s.run_id == Some(run_id)))
                                .unwrap_or(false)
                        })
                    };
                    if staged_via_mcp {
                        chunk_ok = true;
                        break;
                    }
                    last_err_msg = Some(
                        "harness response did not return JSON array or call stage_edits".into(),
                    );
                }
            }

            let summary = {
                let db = ProjectDb::open(db_path)?;
                if cancelled || rate_limited {
                    db.update_batch_chunk(
                        chunk.id,
                        "pending",
                        chunk.attempts + 1,
                        last_err_msg.as_deref(),
                    )?;
                    db.update_chat_session_telemetry(
                        child_session_id,
                        "cancelled",
                        0,
                        0,
                        None,
                        None,
                    )?;
                } else if chunk_ok {
                    db.update_batch_chunk(chunk.id, "done", chunk.attempts + 1, None)?;
                    db.update_chat_session_telemetry(
                        child_session_id,
                        "completed",
                        0,
                        0,
                        None,
                        None,
                    )?;
                } else {
                    db.update_batch_chunk(
                        chunk.id,
                        "failed",
                        chunk.attempts + 1,
                        last_err_msg.as_deref(),
                    )?;
                    db.update_chat_session_telemetry(child_session_id, "failed", 0, 0, None, None)?;
                }
                db.get_batch_job(job_id)?
            };

            let _ = events_tx
                .send(AgentEvent::BatchProgress {
                    job_id,
                    status: summary.status.clone(),
                    done_chunks: summary.done_chunks,
                    total_chunks: summary.total_chunks,
                    failed_chunks: summary.failed_chunks,
                    current_label: Some(chunk_label),
                })
                .await;

            if cancelled || rate_limited {
                break;
            }
        }

        let final_status = if cancelled {
            "paused"
        } else if rate_limited {
            "rate_limited"
        } else {
            "completed"
        };

        let final_summary = {
            let db = ProjectDb::open(db_path)?;
            db.update_batch_job_status(job_id, final_status)?;
            db.finish_agent_run(run_id, final_status, total_in, total_out)?;
            db.get_batch_job(job_id)?
        };

        let _ = events_tx
            .send(AgentEvent::BatchProgress {
                job_id,
                status: final_summary.status.clone(),
                done_chunks: final_summary.done_chunks,
                total_chunks: final_summary.total_chunks,
                failed_chunks: final_summary.failed_chunks,
                current_label: None,
            })
            .await;

        Ok(final_summary)
    }
}

fn filter_bible_for_entries(bible: &BibleSnapshot, entries: &[EntryRow]) -> BibleSnapshot {
    let speakers: BTreeSet<&str> = entries
        .iter()
        .filter_map(|e| e.speaker_tag.as_deref())
        .collect();
    let combined_lower = entries
        .iter()
        .map(|e| e.original_text.to_lowercase())
        .collect::<Vec<_>>()
        .join("\n");

    BibleSnapshot {
        style_rules_md: bible.style_rules_md.clone(),
        write_policy: bible.write_policy.clone(),
        characters: bible
            .characters
            .iter()
            .filter(|c| speakers.contains(c.tag.as_str()))
            .cloned()
            .collect(),
        glossary: bible
            .glossary
            .iter()
            .filter(|g| combined_lower.contains(&g.source_term.to_lowercase()))
            .cloned()
            .collect(),
    }
}

fn load_sliding_window(
    db: &ProjectDb,
    file_id: i64,
    first_entry: Option<&EntryRow>,
    count: usize,
) -> Result<Vec<(Option<String>, String, String)>, AgentError> {
    let Some(first) = first_entry else {
        return Ok(Vec::new());
    };
    let file_entries = db.query_entries(&EntryFilter {
        file_id: Some(file_id),
        ..Default::default()
    })?;
    let prev: Vec<(Option<String>, String, String)> = file_entries
        .into_iter()
        .filter(|e| e.order_index < first.order_index && !e.current_text.trim().is_empty())
        .rev()
        .take(count)
        .map(|e| (e.speaker_tag, e.original_text, e.current_text))
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    Ok(prev)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::builtin_driver::BuiltinApiDriver;
    use retr_mcp::McpService;
    use rpy_ai::{ApiProtocol, Reasoning};
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    async fn spawn_scripted_openai_server(responses: Vec<String>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let idx = Arc::new(AtomicUsize::new(0));
        let resps = Arc::new(responses);
        tokio::spawn(async move {
            while let Ok((mut sock, _)) = listener.accept().await {
                let mut req = vec![0u8; 16384];
                let _ = sock.read(&mut req).await;
                let i = idx.fetch_add(1, Ordering::SeqCst);
                let body = resps.get(i).cloned().unwrap_or_else(|| {
                    "data: {\"choices\":[{\"delta\":{\"content\":\"done\"}}]}\n\ndata: [DONE]\n\n"
                        .to_string()
                });
                let http = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
                let _ = sock.write_all(http.as_bytes()).await;
            }
        });
        format!("http://127.0.0.1:{}", addr.port())
    }

    #[tokio::test]
    async fn batch_engine_auto_retries_qa_error_and_logs_worker_transcript() {
        let dir = std::env::temp_dir().join(format!("retr-batch-e2e-{}", std::process::id()));
        let tl_dir = dir.join("game/tl/russian");
        std::fs::create_dir_all(&tl_dir).unwrap();
        std::fs::write(
            tl_dir.join("script.rpy"),
            r#"translate russian start_1:
    # s "Good morning, [player]!"
    s ""
"#,
        )
        .unwrap();
        let db_path = dir.join(".retr/project.db");
        let (entry_id, job_id, parent_id) = {
            let mut db = ProjectDb::open(&db_path).unwrap();
            db.import_tl_dir(&tl_dir, None).unwrap();
            let entries = db.query_entries(&EntryFilter::default()).unwrap();
            let parent = db
                .create_chat_session(
                    "Main",
                    "main",
                    None,
                    None,
                    None,
                    Some("builtin_api"),
                    None,
                    None,
                )
                .unwrap();
            let job = BatchEngine::create_job(
                &mut db,
                "builtin_api",
                Some("mock"),
                Some("test-m"),
                &BatchConfig::default(),
            )
            .unwrap();
            (entries[0].id, job.id, parent.id)
        };

        // Попытка 1: модель забыла [player] -> QA Error. Попытка 2 (авто-ретрай): модель исправила!
        let attempt1 = format!(
            "data: {{\"choices\":[{{\"delta\":{{\"content\":\"[{{\\\"id\\\":{entry_id},\\\"text\\\":\\\"Доброе утро!\\\"}}]\"}}}}]}}\n\ndata: [DONE]\n\n"
        );
        let attempt2 = format!(
            "data: {{\"choices\":[{{\"delta\":{{\"content\":\"[{{\\\"id\\\":{entry_id},\\\"text\\\":\\\"Доброе утро, [player]!\\\"}}]\"}}}}]}}\n\ndata: [DONE]\n\n"
        );
        let url = spawn_scripted_openai_server(vec![attempt1, attempt2]).await;

        let ep = ApiEndpoint {
            id: "mock".into(),
            name: "Mock".into(),
            protocol: ApiProtocol::OpenAiCompat,
            base_url: url,
            default_model: "test-m".into(),
            reasoning: Reasoning::Auto,
            max_concurrency: 1,
            request_delay_ms: 0,
            context_limit: None,
        };
        let (tx, _rx) = mpsc::channel(32);
        let summary = BatchEngine::run_job(
            &db_path,
            job_id,
            Some(parent_id),
            ep,
            None,
            None,
            tx,
            CancellationToken::new(),
        )
        .await
        .unwrap();

        assert_eq!(summary.status, "completed");
        assert_eq!(summary.done_chunks, 1);

        let db = ProjectDb::open(&db_path).unwrap();
        let row = db.get_entry(entry_id).unwrap();
        // Инвариант §4.1: в рамках одного run_id ретрай заменил неудачную попытку (superseded), остался 1 чистый pending!
        assert_eq!(row.pending_staged.len(), 1);
        assert_eq!(
            row.pending_staged[0].proposed_text,
            "Доброе утро, [player]!"
        );
        assert_eq!(row.pending_staged[0].qa_status, QaStatus::Ok);

        // Дочерний чат воркера сохранён в chat_sessions с 4 сообщениями (2 попытки user+assistant).
        let sessions = db.list_chat_sessions().unwrap();
        let worker = sessions.iter().find(|s| s.kind == "batch_worker").unwrap();
        assert_eq!(worker.parent_session_id, Some(parent_id));
        assert_eq!(db.list_chat_messages(worker.id).unwrap().len(), 4);

        std::fs::remove_dir_all(&dir).ok();
    }

    #[tokio::test]
    async fn builtin_driver_runs_mcp_tool_loop_and_persists_chat() {
        let dir = std::env::temp_dir().join(format!("retr-agent-chat-{}", std::process::id()));
        let tl_dir = dir.join("game/tl/russian");
        std::fs::create_dir_all(&tl_dir).unwrap();
        std::fs::write(
            tl_dir.join("script.rpy"),
            "translate russian start_1:\n    # s \"Hello\"\n    s \"\"\n",
        )
        .unwrap();
        let db_path = dir.join(".retr/project.db");
        let session_id = {
            let mut db = ProjectDb::open(&db_path).unwrap();
            db.import_tl_dir(&tl_dir, None).unwrap();
            db.create_chat_session(
                "Chat",
                "main",
                None,
                None,
                None,
                Some("builtin_api"),
                None,
                None,
            )
            .unwrap()
            .id
        };

        // Шаг 1: LLM вызывает `project_overview`. Шаг 2: LLM отвечает текстом.
        let step1 = "data: {\"choices\":[{\"delta\":{\"tool_calls\":[{\"index\":0,\"id\":\"c1\",\"function\":{\"name\":\"project_overview\",\"arguments\":\"{}\"}}]}}]}\n\ndata: [DONE]\n\n".to_string();
        let step2 = "data: {\"choices\":[{\"delta\":{\"content\":\"В проекте 1 строка.\"}}],\"usage\":{\"prompt_tokens\":40,\"completion_tokens\":10}}\n\ndata: [DONE]\n\n".to_string();
        let url = spawn_scripted_openai_server(vec![step1, step2]).await;

        let ep = ApiEndpoint {
            id: "mock".into(),
            name: "Mock".into(),
            protocol: ApiProtocol::OpenAiCompat,
            base_url: url,
            default_model: "test-m".into(),
            reasoning: Reasoning::Auto,
            max_concurrency: 1,
            request_delay_ms: 0,
            context_limit: None,
        };
        let mcp = Arc::new(McpService::from_db_path(db_path.clone()));
        let (tx, _rx) = mpsc::channel(32);

        let reply = BuiltinApiDriver::run_chat_turn(
            &db_path,
            mcp,
            ep,
            None,
            None,
            session_id,
            "Сколько строк в проекте?".into(),
            Vec::new(),
            tx,
            CancellationToken::new(),
        )
        .await
        .unwrap();

        assert_eq!(reply, "В проекте 1 строка.");
        let db = ProjectDb::open(&db_path).unwrap();
        let msgs = db.list_chat_messages(session_id).unwrap();
        assert_eq!(msgs.len(), 2);
        assert_eq!(msgs[1].content, "В проекте 1 строка.");
        assert!(msgs[1]
            .tool_calls_json
            .as_deref()
            .unwrap()
            .contains("project_overview"));

        std::fs::remove_dir_all(&dir).ok();
    }
}
