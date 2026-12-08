//! Встроенный стриминговый агент `BuiltinApiDriver` поверх единого `API Endpoint` и `retr-mcp`
//! (RETR_ARCH §7.2) + компактный inline `Ctrl+K` редактор.

use std::path::Path;
use std::sync::Arc;

use retr_mcp::{tool_definitions, McpService};
use retr_project::{EntryRow, ProjectDb, StageEditInput, StageEditsReport};
use rpy_ai::{ApiEndpoint, EndpointClient, LlmMessage};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;

use crate::prompts::{build_inline_edit_prompt, extract_json_array, SYSTEM_PROMPT_TRANSLATOR};
use crate::{AgentError, AgentEvent, EntryAttachment};

const MAX_TOOL_TURNS: usize = 16;
const MAX_HISTORY_MESSAGES: usize = 40;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct InlineEditRequest {
    pub entry_ids: Vec<i64>,
    pub instruction: String,
    pub model_override: Option<String>,
}

pub struct BuiltinApiDriver;

impl BuiltinApiDriver {
    /// Запускает один ход интерактивного агента в указанной `chat_session` с tool calling,
    /// стримингом дельт в `events_tx` и сохранением полной истории в `chat_messages`.
    #[allow(clippy::too_many_arguments)]
    pub async fn run_chat_turn(
        db_path: &Path,
        mcp: Arc<McpService>,
        endpoint: ApiEndpoint,
        api_key: Option<String>,
        model_override: Option<String>,
        session_id: i64,
        user_prompt: String,
        attachments: Vec<EntryAttachment>,
        events_tx: mpsc::Sender<AgentEvent>,
        cancel: CancellationToken,
    ) -> Result<String, AgentError> {
        Self::run_chat_turn_inner(
            db_path,
            mcp,
            endpoint,
            api_key,
            model_override,
            session_id,
            user_prompt,
            attachments,
            None,
            events_tx,
            cancel,
        )
        .await
    }

    /// Повторяет (или перезапускает после редактирования) ход агента по существующему
    /// `user`-сообщению без дублирования его в `chat_messages`.
    #[allow(clippy::too_many_arguments)]
    pub async fn run_chat_turn_for_existing_message(
        db_path: &Path,
        mcp: Arc<McpService>,
        endpoint: ApiEndpoint,
        api_key: Option<String>,
        model_override: Option<String>,
        session_id: i64,
        existing_user_message_id: i64,
        events_tx: mpsc::Sender<AgentEvent>,
        cancel: CancellationToken,
    ) -> Result<String, AgentError> {
        let (prompt, attachments) = {
            let db = ProjectDb::open(db_path)?;
            let msg = db.get_chat_message(existing_user_message_id)?;
            if msg.session_id != session_id || msg.role != "user" {
                return Err(AgentError::Other(
                    "невозможно повторить: указанное сообщение не принадлежит пользователю в этой сессии".into(),
                ));
            }
            let atts: Vec<EntryAttachment> = msg
                .attachments_json
                .as_deref()
                .and_then(|raw| serde_json::from_str(raw).ok())
                .unwrap_or_default();
            (msg.content, atts)
        };
        Self::run_chat_turn_inner(
            db_path,
            mcp,
            endpoint,
            api_key,
            model_override,
            session_id,
            prompt,
            attachments,
            Some(existing_user_message_id),
            events_tx,
            cancel,
        )
        .await
    }

    #[allow(clippy::too_many_arguments)]
    async fn run_chat_turn_inner(
        db_path: &Path,
        mcp: Arc<McpService>,
        endpoint: ApiEndpoint,
        api_key: Option<String>,
        model_override: Option<String>,
        session_id: i64,
        user_prompt: String,
        attachments: Vec<EntryAttachment>,
        reuse_user_message_id: Option<i64>,
        events_tx: mpsc::Sender<AgentEvent>,
        cancel: CancellationToken,
    ) -> Result<String, AgentError> {
        let model_name = model_override
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&endpoint.default_model)
            .to_string();

        // 1. Фиксируем user-сообщение (или переиспользуем существующее при retry/edit) и старт `agent_run` в SQLite.
        let (run_id, mut llm_messages) = {
            let db = ProjectDb::open(db_path)?;
            let run_id = db.start_agent_run(
                "builtin_api",
                Some(&model_name),
                Some(&truncate_chars(&user_prompt, 80)),
            )?;
            if let Some(msg_id) = reuse_user_message_id {
                db.update_chat_message_run_id(msg_id, run_id)?;
            } else {
                let attach_json = if attachments.is_empty() {
                    None
                } else {
                    Some(serde_json::to_string(&attachments).unwrap_or_default())
                };
                db.append_chat_message(
                    session_id,
                    Some(run_id),
                    "user",
                    &user_prompt,
                    None,
                    attach_json.as_deref(),
                )?;
            }
            db.update_chat_session_telemetry(session_id, "running", 0, 0, None, Some(200_000))?;

            let mut msgs = vec![LlmMessage::System {
                content: SYSTEM_PROMPT_TRANSLATOR.to_string(),
            }];

            let history = db.list_chat_messages(session_id)?;
            let start_idx = history.len().saturating_sub(MAX_HISTORY_MESSAGES);
            for m in &history[start_idx..] {
                match m.role.as_str() {
                    "user" => msgs.push(LlmMessage::User {
                        content: m.content.clone(),
                    }),
                    "assistant" if !m.content.trim().is_empty() => {
                        msgs.push(LlmMessage::Assistant {
                            content: m.content.clone(),
                            tool_calls: Vec::new(),
                        });
                    }
                    _ => {}
                }
            }

            // Если прикреплены конкретные строки (`@file #row` из Workbench), добавляем их компактно в последнее user-сообщение.
            if !attachments.is_empty() {
                let mut ctx_lines = Vec::new();
                for att in &attachments {
                    if let Ok(row) = db.get_entry(att.entry_id) {
                        ctx_lines.push(format!(
                            "- entry_id={} (rev={}, file_id={}, scene={:?}, speaker={:?}): orig={:?} | cur={:?}",
                            row.id,
                            row.rev,
                            row.file_id,
                            row.scene_label,
                            row.speaker_tag,
                            row.original_text,
                            row.current_text
                        ));
                    }
                }
                if !ctx_lines.is_empty() {
                    if let Some(LlmMessage::User { content }) = msgs.last_mut() {
                        content.push_str("\n\n[Прикреплённый контекст из Workbench]\n");
                        content.push_str(&ctx_lines.join("\n"));
                    }
                }
            }

            (run_id, msgs)
        };

        let client = EndpointClient::new(endpoint, api_key);
        let tools = tool_definitions();
        let session_key = format!("chat_session:{session_id}");
        let mut total_in = 0i64;
        let mut total_out = 0i64;
        let mut last_context_used = 0i64;
        let mut final_text = String::new();
        let mut collected_tools: Vec<Value> = Vec::new();

        let loop_res: Result<(), AgentError> = async {
            for _step in 0..MAX_TOOL_TURNS {
                if cancel.is_cancelled() {
                    return Err(AgentError::Cancelled);
                }

                let tx_delta = events_tx.clone();
                let resp = tokio::select! {
                    _ = cancel.cancelled() => return Err(AgentError::Cancelled),
                    r = client.chat_stream(
                        Some(&model_name),
                        &llm_messages,
                        &tools,
                        |delta| {
                            let _ = tx_delta.try_send(AgentEvent::TextDelta {
                                session_id,
                                delta: delta.to_string(),
                            });
                        },
                    ) => r?,
                };

                total_in += resp.usage.input_tokens;
                total_out += resp.usage.output_tokens;
                if resp.usage.input_tokens > 0 {
                    last_context_used = resp.usage.input_tokens + resp.usage.output_tokens;
                }
                let _ = events_tx
                    .send(AgentEvent::UsageUpdate {
                        session_id,
                        tokens_in: total_in,
                        tokens_out: total_out,
                        context_used: last_context_used,
                    })
                    .await;

                if !resp.text.is_empty() {
                    if !final_text.is_empty() && !final_text.ends_with('\n') {
                        final_text.push('\n');
                    }
                    final_text.push_str(&resp.text);
                }

                if resp.tool_calls.is_empty() {
                    break;
                }

                llm_messages.push(LlmMessage::Assistant {
                    content: resp.text,
                    tool_calls: resp.tool_calls.clone(),
                });

                for tc in resp.tool_calls {
                    if cancel.is_cancelled() {
                        return Err(AgentError::Cancelled);
                    }
                    let _ = events_tx
                        .send(AgentEvent::ToolCallStart {
                            session_id,
                            call_id: tc.id.clone(),
                            name: tc.name.clone(),
                            arguments: tc.arguments.clone(),
                        })
                        .await;

                    let mcp_clone = mcp.clone();
                    let sk = session_key.clone();
                    let name_c = tc.name.clone();
                    let args_c = tc.arguments.clone();
                    let tool_res = tokio::task::spawn_blocking(move || {
                        mcp_clone.call_tool(&sk, Some(run_id), &name_c, args_c)
                    })
                    .await
                    .map_err(|e| AgentError::Other(format!("spawn_blocking: {e}")))?;

                    let (ok, content_str, summary) = match tool_res {
                        Ok(val) => {
                            let s = val.to_string();
                            let sum = summarize_tool_result(&tc.name, &val);
                            (true, s, sum)
                        }
                        Err(err) => (false, json!({ "error": err }).to_string(), err),
                    };

                    collected_tools.push(json!({
                        "id": tc.id,
                        "name": tc.name,
                        "ok": ok,
                        "summary": summary,
                    }));

                    let _ = events_tx
                        .send(AgentEvent::ToolCallResult {
                            session_id,
                            call_id: tc.id.clone(),
                            name: tc.name.clone(),
                            ok,
                            summary,
                        })
                        .await;

                    llm_messages.push(LlmMessage::ToolResult {
                        tool_call_id: tc.id,
                        name: tc.name,
                        content: content_str,
                    });
                }
            }
            Ok(())
        }
        .await;

        let db = ProjectDb::open(db_path)?;
        match loop_res {
            Ok(()) => {
                let tools_json = if collected_tools.is_empty() {
                    None
                } else {
                    Some(serde_json::to_string(&collected_tools).unwrap_or_default())
                };
                db.append_chat_message(
                    session_id,
                    Some(run_id),
                    "assistant",
                    &final_text,
                    tools_json.as_deref(),
                    None,
                )?;
                db.finish_agent_run(run_id, "completed", total_in, total_out)?;
                db.update_chat_session_telemetry(
                    session_id,
                    "idle",
                    total_in,
                    total_out,
                    if last_context_used > 0 {
                        Some(last_context_used)
                    } else {
                        None
                    },
                    None,
                )?;
                let _ = events_tx
                    .send(AgentEvent::Done {
                        session_id,
                        run_id,
                        final_text: final_text.clone(),
                    })
                    .await;
                Ok(final_text)
            }
            Err(AgentError::Cancelled) => {
                if !final_text.is_empty() {
                    let _ = db.append_chat_message(
                        session_id,
                        Some(run_id),
                        "assistant",
                        &format!("{final_text}\n\n[Остановлено пользователем]"),
                        None,
                        None,
                    );
                }
                let _ = db.finish_agent_run(run_id, "cancelled", total_in, total_out);
                let _ = db.update_chat_session_telemetry(
                    session_id, "idle", total_in, total_out, None, None,
                );
                Err(AgentError::Cancelled)
            }
            Err(err) => {
                let code = match &err {
                    AgentError::Ai(a) => a.code().to_string(),
                    _ => "E_INTERNAL".to_string(),
                };
                let _ = db.finish_agent_run(run_id, "failed", total_in, total_out);
                let _ = db.update_chat_session_telemetry(
                    session_id, "failed", total_in, total_out, None, None,
                );
                let _ = events_tx
                    .send(AgentEvent::Error {
                        session_id,
                        code,
                        message: err.to_string(),
                    })
                    .await;
                Err(err)
            }
        }
    }

    /// Быстрая inline-правка `Ctrl+K` для 1..N выделенных строк — пишет результат сразу в `staged_edits`!
    pub async fn run_inline_edit(
        db_path: &Path,
        endpoint: ApiEndpoint,
        api_key: Option<String>,
        req: InlineEditRequest,
    ) -> Result<StageEditsReport, AgentError> {
        if req.entry_ids.is_empty() {
            return Err(AgentError::Other("no entries selected".into()));
        }
        let model_name = req
            .model_override
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&endpoint.default_model)
            .to_string();

        let (entries, bible, run_id) = {
            let db = ProjectDb::open(db_path)?;
            let mut rows: Vec<EntryRow> = Vec::with_capacity(req.entry_ids.len());
            for &eid in &req.entry_ids {
                rows.push(db.get_entry(eid)?);
            }
            let bible = db.get_bible()?;
            let run_id = db.start_agent_run(
                "builtin_api",
                Some(&model_name),
                Some(&format!("Ctrl+K: {}", truncate_chars(&req.instruction, 60))),
            )?;
            (rows, bible, run_id)
        };

        let prompt = build_inline_edit_prompt(&entries, &req.instruction, &bible);
        let client = EndpointClient::new(endpoint, api_key);
        let resp = client
            .chat_stream(
                Some(&model_name),
                &[
                    LlmMessage::System {
                        content:
                            "Ты — редактор переводов Ren'Py. Отвечай строго валидным JSON-массивом."
                                .into(),
                    },
                    LlmMessage::User { content: prompt },
                ],
                &[],
                |_| {},
            )
            .await?;

        let items = extract_json_array(&resp.text).map_err(AgentError::Other)?;
        let rev_by_id: std::collections::HashMap<i64, i64> =
            entries.iter().map(|e| (e.id, e.rev)).collect();

        let mut edits = Vec::new();
        for item in items {
            let Some(eid) = item.get("id").and_then(|v| v.as_i64()) else {
                continue;
            };
            let Some(text) = item.get("text").and_then(|v| v.as_str()) else {
                continue;
            };
            if !rev_by_id.contains_key(&eid) {
                continue;
            }
            let reason = item
                .get("reason")
                .and_then(|v| v.as_str())
                .map(ToString::to_string)
                .or_else(|| Some(format!("Ctrl+K: {}", truncate_chars(&req.instruction, 48))));
            edits.push(StageEditInput {
                entry_id: eid,
                proposed_text: text.to_string(),
                expected_rev: rev_by_id.get(&eid).copied(),
                reason,
            });
        }

        let mut db = ProjectDb::open(db_path)?;
        let report = db.stage_edits(Some(run_id), &edits)?;
        let _ = db.finish_agent_run(
            run_id,
            "completed",
            resp.usage.input_tokens,
            resp.usage.output_tokens,
        );
        Ok(report)
    }
}

fn summarize_tool_result(name: &str, val: &Value) -> String {
    match name {
        "project_overview" => {
            let total = val["overview"]["total_entries"].as_u64().unwrap_or(0);
            let files = val["overview"]["files_count"].as_u64().unwrap_or(0);
            format!("{files} файлов, {total} строк")
        }
        "read_scene" => {
            let count = val["count"].as_u64().unwrap_or(0);
            format!("прочитано {count} строк")
        }
        "stage_edits" => {
            let n = val["outcomes"].as_array().map_or(0, Vec::len);
            let errs = val["error_count"].as_u64().unwrap_or(0);
            format!("+{n} staged (QA err: {errs})")
        }
        "run_qa" => {
            let n = val["count"].as_u64().unwrap_or(0);
            format!("находок QA: {n}")
        }
        _ => "ok".to_string(),
    }
}

fn truncate_chars(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_string()
    } else {
        format!("{}…", s.chars().take(max).collect::<String>())
    }
}
