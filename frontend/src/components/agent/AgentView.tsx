import { useState } from "react";
import { pickProjectFolder } from "../../api/dialogs";
import { useRetrStore } from "../../store/retr";
import { useSettingsStore } from "../../store/settings";
import { buildModelOptions } from "../../utils/endpointModels";
import { DEFAULT_LOGO_VARIANT, RetrLogo } from "../brand/RetrLogo";
import { IconBook, IconCheck, IconFolder, IconHistory, IconSync } from "../common/Icons";
import { type PendingRewindAction, RewindStagedDialog } from "./RewindStagedDialog";

interface ParsedToolCall {
  id?: string;
  name: string;
  ok?: boolean;
  summary?: string;
}

function parseTools(json: string | null): ParsedToolCall[] {
  if (!json) return [];
  try {
    const arr = JSON.parse(json);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function AgentView() {
  const project = useRetrStore((s) => s.project);
  const preparing = useRetrStore((s) => s.preparing);
  const preparePrompt = useRetrStore((s) => s.preparePrompt);
  const stagedPreview = useRetrStore((s) => s.stagedPreview);
  const sessions = useRetrStore((s) => s.sessions);
  const activeSessionId = useRetrStore((s) => s.activeSessionId);
  const messages = useRetrStore((s) => s.messages);
  const streamingBySession = useRetrStore((s) => s.streamingBySession);
  const lastErrorBySession = useRetrStore((s) => s.lastErrorBySession);
  const endpoints = useRetrStore((s) => s.endpoints);
  const activeEndpointId = useRetrStore((s) => s.activeEndpointId);
  const endpointModels = useRetrStore((s) => s.endpointModels);
  const endpointModelsLoading = useRetrStore((s) => s.endpointModelsLoading);
  const selectedModel = useRetrStore((s) => s.selectedModel);
  const batchJobs = useRetrStore((s) => s.batchJobs);

  const inspectFolderForOpen = useRetrStore((s) => s.inspectFolderForOpen);
  const dismissPreparePrompt = useRetrStore((s) => s.dismissPreparePrompt);
  const prepareProject = useRetrStore((s) => s.prepareProject);
  const setUiMode = useRetrStore((s) => s.setUiMode);
  const setFilterPreset = useRetrStore((s) => s.setFilterPreset);
  const setBibleDrawerOpen = useRetrStore((s) => s.setBibleDrawerOpen);
  const setSettingsOpen = useRetrStore((s) => s.setSettingsOpen);
  const setActiveEndpoint = useRetrStore((s) => s.setActiveEndpoint);
  const setSelectedModel = useRetrStore((s) => s.setSelectedModel);
  const fetchEndpointModels = useRetrStore((s) => s.fetchEndpointModels);
  const selectSession = useRetrStore((s) => s.selectSession);
  const acceptScope = useRetrStore((s) => s.acceptScope);
  const rejectScope = useRetrStore((s) => s.rejectScope);
  const rollbackCheckpoint = useRetrStore((s) => s.rollbackCheckpoint);
  const exportTl = useRetrStore((s) => s.exportTl);
  const runQuickCommand = useRetrStore((s) => s.runQuickCommand);
  const retryLastPrompt = useRetrStore((s) => s.retryLastPrompt);
  const clearSessionError = useRetrStore((s) => s.clearSessionError);
  const previewMessageRewind = useRetrStore((s) => s.previewMessageRewind);
  const deleteChatMessage = useRetrStore((s) => s.deleteChatMessage);
  const editChatMessage = useRetrStore((s) => s.editChatMessage);
  const cancelAgentTurn = useRetrStore((s) => s.cancelAgentTurn);
  const buildBibleWithAgent = useRetrStore((s) => s.buildBibleWithAgent);
  const startBatch = useRetrStore((s) => s.startBatch);
  const pauseBatch = useRetrStore((s) => s.pauseBatch);
  const resumeBatch = useRetrStore((s) => s.resumeBatch);
  const cancelBatch = useRetrStore((s) => s.cancelBatch);

  const logoVariant = useSettingsStore((s) => s.settings?.logo_variant ?? DEFAULT_LOGO_VARIANT);

  const [promptLang, setPromptLang] = useState("russian");
  const [composerText, setComposerText] = useState("");
  const [editingMessageId, setEditingMessageId] = useState<number | null>(null);
  const [editingMessageText, setEditingMessageText] = useState("");
  const [pendingRewind, setPendingRewind] = useState<PendingRewindAction | null>(null);

  const handlePickFolder = async () => {
    const folder = await pickProjectFolder();
    if (folder) await inspectFolderForOpen(folder);
  };

  const ov = project?.overview;
  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? null;
  const isMainSession = activeSession === null || activeSession.kind === "main";
  const parentSession =
    activeSession?.parent_session_id !== null && activeSession?.parent_session_id !== undefined
      ? sessions.find((s) => s.id === activeSession.parent_session_id) ?? null
      : null;
  const liveStream =
    activeSessionId !== null ? streamingBySession[activeSessionId] ?? null : null;
  const isStreaming = Boolean(liveStream);
  const lastError =
    activeSessionId !== null ? lastErrorBySession[activeSessionId] ?? null : null;
  const lastMsg = messages[messages.length - 1] ?? null;
  const hasUserMessage = messages.some((m) => m.role === "user" && m.id > 0);
  const canRetryLast = Boolean(
    project &&
      isMainSession &&
      activeSessionId !== null &&
      !isStreaming &&
      hasUserMessage &&
      (Boolean(lastError) || lastMsg?.role === "user"),
  );

  const handleSend = async () => {
    const text = composerText.trim();
    if (!text) {
      if (canRetryLast) {
        await retryLastPrompt(activeSessionId);
      }
      return;
    }
    setComposerText("");
    await runQuickCommand(text);
  };

  const requestDeleteMessage = async (messageId: number) => {
    if (activeSessionId === null || messageId <= 0) return;
    const preview = await previewMessageRewind(activeSessionId, messageId, "delete");
    if (!preview) return;
    if (preview.pending_staged_count > 0) {
      setPendingRewind({
        mode: "delete",
        sessionId: activeSessionId,
        messageId,
        preview,
      });
      return;
    }
    await deleteChatMessage(activeSessionId, messageId, false);
  };

  const requestCommitEdit = async (messageId: number) => {
    if (activeSessionId === null || messageId <= 0) return;
    const trimmed = editingMessageText.trim();
    if (!trimmed) return;
    const preview = await previewMessageRewind(activeSessionId, messageId, "edit");
    if (!preview) return;
    if (preview.pending_staged_count > 0) {
      setPendingRewind({
        mode: "edit",
        sessionId: activeSessionId,
        messageId,
        newContent: trimmed,
        preview,
      });
      return;
    }
    setEditingMessageId(null);
    await editChatMessage(activeSessionId, messageId, trimmed, false);
  };

  const confirmPendingRewind = async (discardStaged: boolean) => {
    const act = pendingRewind;
    setPendingRewind(null);
    if (!act) return;
    if (act.mode === "delete") {
      await deleteChatMessage(act.sessionId, act.messageId, discardStaged);
    } else if (act.newContent) {
      setEditingMessageId(null);
      await editChatMessage(act.sessionId, act.messageId, act.newContent, discardStaged);
    }
  };

  const activeBatch = batchJobs.find((j) =>
    ["running", "paused", "rate_limited"].includes(j.status),
  );
  const activeEp = endpoints.find((e) => e.id === activeEndpointId) ?? endpoints[0] ?? null;

  const prepPct =
    preparing && preparing.total > 0
      ? Math.min(100, Math.round((preparing.done / preparing.total) * 100))
      : 0;

  return (
    <main className="agent-main">
      {/* Subagent / batch worker transcript breadcrumb */}
      {activeSession && activeSession.kind !== "main" && (
        <div className="external-banner" style={{ background: "var(--tertiary-cont)", color: "var(--on-tertiary-cont)" }}>
          <span>
            Просмотр транскрипта субагента: <strong>{activeSession.title}</strong> ({activeSession.status})
          </span>
          {parentSession && (
            <button
              type="button"
              className="m3-btn tonal sm"
              onClick={() => void selectSession(parentSession.id)}
            >
              ← К сессии «{parentSession.title}»
            </button>
          )}
        </div>
      )}

      <div className="agent-scroll">
        {/* Inline language confirmation when opening a brand new game folder */}
        {preparePrompt && (
          <div className="prep-prompt-bar">
            <div className="agent-card-head">
              <strong>Подготовка проекта «{preparePrompt.name}»</strong>
              <span className="hud-muted">{preparePrompt.game_root}</span>
            </div>
            <div className="hud-muted">
              Готовых файлов в <code>game/tl/</code> не найдено. ReTR распакует скрипты из{" "}
              <code>.rpa</code> в изолированный кэш <code>.retr/cache/</code>, сгенерирует{" "}
              <code>game/tl/&lt;lang&gt;/*.rpy</code> из AST и создаст проектную БД.
            </div>
            <div className="prep-prompt-row">
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12 }}>
                <span>Целевой язык tl:</span>
                <input
                  className="m3-input"
                  style={{ width: 130 }}
                  value={promptLang}
                  onChange={(e) => setPromptLang(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="m3-btn primary"
                onClick={() =>
                  void prepareProject(
                    preparePrompt.game_root,
                    promptLang.trim() || preparePrompt.recommended_lang,
                    false,
                  )
                }
              >
                Сгенерировать tl и открыть
              </button>
              <button type="button" className="m3-btn ghost" onClick={dismissPreparePrompt}>
                Отмена
              </button>
            </div>
          </div>
        )}

        {/* Active background preparation progress */}
        {preparing && (
          <div className="agent-card">
            <div className="agent-card-head">
              <div className="agent-card-title">
                <span className="badge staged">Подготовка</span>
                <span>tl/{preparing.targetLang}</span>
              </div>
              <span className="hud-mono">
                {preparing.done}/{Math.max(preparing.total, 1)} ({prepPct}%)
              </span>
            </div>
            <div className="mini-bar">
              <span style={{ width: `${prepPct}%` }} />
            </div>
            {preparing.message && <div className="hud-muted">{preparing.message}</div>}
          </div>
        )}

        {/* Empty welcome hero when no project is open */}
        {!project && !preparing && !preparePrompt && (
          <div className="empty-hero">
            <div className="empty-hero-head">
              <RetrLogo variant={logoVariant} size={34} />
              <div>
                <h2>ReTR — ITE для Ren&apos;Py</h2>
                <div className="hud-muted">tl-конвейер из AST · SQLite WAL · MCP Агент · BatchEngine</div>
              </div>
            </div>
            <p>
              Откройте папку визуальной новеллы или мода (<code>game/</code>). ReTR аккуратно
              соберёт переводы в <code>game/tl/&lt;lang&gt;/</code>, сохраняя папку игры чистой,
              извлечёт ремарки и персонажей в Библию и откроет рабочее пространство.
            </p>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className="m3-btn primary"
                onClick={() => void handlePickFolder()}
              >
                <IconFolder size={13} /> Открыть папку игры / мода
              </button>
            </div>
          </div>
        )}

        {/* Active project overview card */}
        {project && ov && (
          <div className="agent-card">
            <div className="agent-card-head">
              <div className="agent-card-title">
                <span>{project.name}</span>
                <span className="badge primary">tl/{project.target_lang}</span>
                {ov.dirty_files_count > 0 && (
                  <span className="badge warn">не синхронизировано: {ov.dirty_files_count}</span>
                )}
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="m3-btn primary sm"
                  onClick={() => setUiMode("workbench")}
                >
                  Открыть Workbench
                </button>
                <button
                  type="button"
                  className="m3-btn tonal sm"
                  onClick={() => void buildBibleWithAgent()}
                  title="Агент прочитает первые сцены и заполнит Библию (с чекпоинтом)"
                >
                  ✦ Собрать Библию
                </button>
                <button
                  type="button"
                  className="m3-btn tonal sm"
                  onClick={() => void startBatch({ file_ids: [], only_untranslated: true })}
                  title="Запустить возобновляемый батч-перевод непереведённых строк"
                >
                  ▶ Батч-перевод
                </button>
                <button
                  type="button"
                  className="m3-btn tonal sm"
                  onClick={() => setBibleDrawerOpen(true)}
                >
                  <IconBook size={12} /> Библия
                </button>
                <button
                  type="button"
                  className="m3-btn ghost sm"
                  onClick={() => void exportTl(false)}
                >
                  <IconSync size={12} /> Sync tl/
                </button>
              </div>
            </div>

            <div className="stats-grid">
              <div className="stat-tile">
                <span className="stat-label">Всего строк</span>
                <span className="stat-val">{ov.total_entries}</span>
              </div>
              <div className="stat-tile">
                <span className="stat-label">Draft / Approved</span>
                <span className="stat-val">
                  {ov.draft_count} / {ov.approved_count}
                </span>
              </div>
              <div className="stat-tile">
                <span className="stat-label">В буфере (Staged)</span>
                <span className="stat-val" style={{ color: ov.pending_staged_count > 0 ? "var(--tertiary)" : undefined }}>
                  +{ov.pending_staged_count}
                </span>
              </div>
              <div className="stat-tile">
                <span className="stat-label">QA Err / Warn</span>
                <span
                  className="stat-val"
                  style={{ color: ov.qa_error_count > 0 ? "var(--error)" : ov.qa_warning_count > 0 ? "var(--warning)" : "var(--success)" }}
                >
                  {ov.qa_error_count} / {ov.qa_warning_count}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Active BatchEngine Job Progress Card */}
        {project && activeBatch && (
          <div className="agent-card">
            <div className="agent-card-head">
              <div className="agent-card-title">
                <span className="badge staged">Batch #{activeBatch.id}</span>
                <span>
                  Чанки: {activeBatch.done_chunks}/{activeBatch.total_chunks}
                  {activeBatch.failed_chunks > 0 ? ` · ошибок ${activeBatch.failed_chunks}` : ""}
                </span>
              </div>
              <div style={{ display: "flex", gap: 5 }}>
                {activeBatch.status === "running" ? (
                  <button
                    type="button"
                    className="m3-btn tonal sm"
                    onClick={() => void pauseBatch(activeBatch.id)}
                  >
                    Пауза
                  </button>
                ) : (
                  <button
                    type="button"
                    className="m3-btn success sm"
                    onClick={() => void resumeBatch(activeBatch.id)}
                  >
                    Продолжить
                  </button>
                )}
                <button
                  type="button"
                  className="m3-btn ghost sm"
                  onClick={() => void cancelBatch(activeBatch.id)}
                >
                  Отмена
                </button>
              </div>
            </div>
            <div className="mini-bar">
              <span
                style={{
                  width: `${activeBatch.total_chunks > 0 ? Math.round((activeBatch.done_chunks / activeBatch.total_chunks) * 100) : 0}%`,
                }}
              />
            </div>
          </div>
        )}

        {/* Interactive Staged Edits Card */}
        {project && ov && ov.pending_staged_count > 0 && (
          <div className="agent-card" data-testid="agent-staged-card">
            <div className="agent-card-head">
              <div className="agent-card-title">
                <span className="badge staged">+{ov.pending_staged_count} staged</span>
                <span>Предложенные правки ожидают Review</span>
              </div>
              {ov.conflict_staged_count > 0 && (
                <span className="badge warn">конфликтов: {ov.conflict_staged_count}</span>
              )}
            </div>

            {stagedPreview.length > 0 && (
              <div className="stage-preview">
                {stagedPreview.slice(0, 4).map((row) => (
                  <div key={row.id} className="sp-row">
                    <span className="sp-spk">{row.speaker_tag ?? "—"}</span>
                    <span className="sp-orig" title={row.original_text}>
                      {row.original_text}
                    </span>
                    <span className="sp-new" title={row.pending_staged[0]?.proposed_text}>
                      {row.pending_staged[0]?.proposed_text}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button
                type="button"
                className="m3-btn success sm"
                onClick={() => void acceptScope({ kind: "all" }, true)}
              >
                <IconCheck size={12} /> Accept Clean → Draft
              </button>
              <button
                type="button"
                className="m3-btn tonal sm"
                onClick={() => {
                  setUiMode("workbench");
                  void setFilterPreset("staged");
                }}
              >
                Открыть в редакторе
              </button>
              <button
                type="button"
                className="m3-btn ghost sm"
                onClick={() => void rejectScope({ kind: "all" })}
              >
                Отклонить все
              </button>
            </div>
          </div>
        )}

        {/* Recent Checkpoints quick rollback card */}
        {project && project.checkpoints.length > 0 && (
          <div className="agent-card">
            <div className="agent-card-head">
              <div className="agent-card-title">
                <IconHistory size={13} />
                <span>Последние чекпоинты ({project.checkpoints.length})</span>
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              {project.checkpoints.slice(0, 3).map((cp) => (
                <div key={cp.id} className="cp-item">
                  <div className="cp-meta">
                    <span className="cp-label">{cp.label}</span>
                    <span className="hud-muted">
                      {cp.kind === "bible" ? "Библия" : "Реплики"} · {cp.items_count} изм.
                    </span>
                  </div>
                  <button
                    type="button"
                    className="m3-btn tonal sm"
                    onClick={() => void rollbackCheckpoint(cp.id)}
                  >
                    ↺ Откатить
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Persistent Session Messages + Streaming Live Output */}
        {messages.map((msg) => {
          const tools = parseTools(msg.tool_calls_json);
          if (msg.role === "user") {
            const isEditing = editingMessageId === msg.id;
            return (
              <div key={msg.id} className="msg-user-wrap">
                {isEditing ? (
                  <div className="msg-edit-box" data-testid={`msg-edit-box-${msg.id}`}>
                    <textarea
                      className="composer-input"
                      rows={2}
                      value={editingMessageText}
                      autoFocus
                      onChange={(e) => setEditingMessageText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          void requestCommitEdit(msg.id);
                        } else if (e.key === "Escape") {
                          setEditingMessageId(null);
                        }
                      }}
                    />
                    <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                      <button
                        type="button"
                        className="m3-btn ghost sm"
                        onClick={() => setEditingMessageId(null)}
                      >
                        Отмена
                      </button>
                      <button
                        type="button"
                        className="m3-btn primary sm"
                        disabled={!editingMessageText.trim()}
                        onClick={() => void requestCommitEdit(msg.id)}
                        data-testid={`msg-edit-save-${msg.id}`}
                      >
                        Сохранить и отправить ↵
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="msg-user" style={{ whiteSpace: "pre-wrap" }}>
                      {msg.content}
                    </div>
                    {isMainSession && !isStreaming && msg.id > 0 && (
                      <div className="msg-user-actions">
                        <button
                          type="button"
                          className="msg-action-btn"
                          title="Редактировать сообщение (будущий чат будет стёрт)"
                          onClick={() => {
                            setEditingMessageId(msg.id);
                            setEditingMessageText(msg.content);
                          }}
                          data-testid={`msg-edit-btn-${msg.id}`}
                        >
                          ✎ Изменить
                        </button>
                        <button
                          type="button"
                          className="msg-action-btn danger"
                          title="Удалить сообщение и последующий чат"
                          onClick={() => void requestDeleteMessage(msg.id)}
                          data-testid={`msg-delete-btn-${msg.id}`}
                        >
                          Удалить
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          }

          return (
            <div key={msg.id} className="msg-agent">
              {tools.length > 0 && (
                <div className="tool-strip">
                  {tools.map((t, i) => (
                    <span key={t.id ?? i} className="tool-chip">
                      <span className="ok-mark">{t.ok === false ? "✕" : "✓"}</span> {t.name}
                      {t.summary ? ` · ${t.summary}` : ""}
                    </span>
                  ))}
                </div>
              )}
              {msg.content && (
                <div className="agent-text" style={{ whiteSpace: "pre-wrap" }}>
                  {msg.content}
                </div>
              )}
            </div>
          );
        })}

        {liveStream && (
          <div className="msg-agent" data-testid="agent-live-stream">
            {liveStream.tools.length > 0 && (
              <div className="tool-strip">
                {liveStream.tools.map((t) => (
                  <span key={t.id} className="tool-chip">
                    <span className="ok-mark">{t.ok === undefined ? "…" : t.ok ? "✓" : "✕"}</span>{" "}
                    {t.name}
                    {t.summary ? ` · ${t.summary}` : ""}
                  </span>
                ))}
              </div>
            )}
            <div className="agent-text" style={{ whiteSpace: "pre-wrap" }}>
              {liveStream.text || "Агент работает…"}
            </div>
          </div>
        )}
      </div>

      {/* Bottom M3 Composer */}
      <div className="composer-wrap">
        {lastError && activeSessionId !== null && (
          <div className="chat-error-bar" data-testid="agent-error-bar">
            <span className="chat-error-text" title={lastError}>
              Ошибка: {lastError}
            </span>
            <div style={{ display: "flex", gap: 4, alignItems: "center", flexShrink: 0 }}>
              {canRetryLast && (
                <button
                  type="button"
                  className="m3-btn tonal sm"
                  onClick={() => void retryLastPrompt(activeSessionId)}
                >
                  Повторить ↻
                </button>
              )}
              <button
                type="button"
                className="ctx-chip-x"
                title="Скрыть ошибку"
                onClick={() => clearSessionError(activeSessionId)}
              >
                ×
              </button>
            </div>
          </div>
        )}
        <div className="composer">
          <textarea
            className="composer-input"
            rows={1}
            placeholder={
              !project
                ? "Откройте проект, чтобы начать работу с агентом…"
                : canRetryLast
                  ? "Нажмите «Повторить ↻» (или Enter), чтобы отправить последнее сообщение ещё раз, либо введите новое…"
                  : "Попросите перевести сцену, собрать Библию, разобрать QA — или команды /qa, /sync, /bible…"
            }
            value={composerText}
            disabled={!project || !isMainSession}
            onChange={(e) => setComposerText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
          />
          <div className="composer-bar">
            <div className="driver-pills">
              {endpoints.length > 0 && activeEp ? (
                <>
                  <select
                    className="m3-select"
                    style={{ padding: "2px 6px", fontSize: 11 }}
                    value={activeEndpointId ?? endpoints[0].id}
                    onChange={(e) => void setActiveEndpoint(e.target.value)}
                    aria-label="Активный API Endpoint"
                  >
                    {endpoints.map((ep) => (
                      <option key={ep.id} value={ep.id}>
                        {ep.name}
                      </option>
                    ))}
                  </select>
                  <select
                    className="m3-select"
                    style={{ padding: "2px 6px", fontSize: 11, maxWidth: 210 }}
                    value={selectedModel || activeEp.default_model}
                    onChange={(e) => setSelectedModel(e.target.value)}
                    aria-label="Модель"
                    data-testid="agent-model-select"
                  >
                    {buildModelOptions(
                      activeEp.protocol,
                      endpointModels[activeEp.id],
                      selectedModel,
                      activeEp.default_model,
                    ).map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="drv-chip"
                    disabled={Boolean(endpointModelsLoading[activeEp.id])}
                    onClick={() => void fetchEndpointModels(activeEp.id)}
                    title="Обновить список моделей с API"
                  >
                    {endpointModelsLoading[activeEp.id] ? "…" : "↻"}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="drv-chip"
                  onClick={() => setSettingsOpen(true)}
                >
                  + Настроить API Endpoint
                </button>
              )}
            </div>

            {isStreaming ? (
              <button
                type="button"
                className="m3-btn danger sm"
                onClick={() => void cancelAgentTurn(activeSessionId)}
              >
                Остановить
              </button>
            ) : !composerText.trim() && canRetryLast ? (
              <button
                type="button"
                className="m3-btn primary sm"
                onClick={() => void retryLastPrompt(activeSessionId)}
                data-testid="retry-last-btn"
              >
                Повторить ↻
              </button>
            ) : (
              <button
                type="button"
                className="m3-btn primary sm"
                disabled={!project || !composerText.trim()}
                onClick={() => void handleSend()}
                data-testid="send-prompt-btn"
              >
                Отправить ↵
              </button>
            )}
          </div>
        </div>
      </div>

      <RewindStagedDialog
        pending={pendingRewind}
        onConfirm={(discard) => void confirmPendingRewind(discard)}
        onCancel={() => setPendingRewind(null)}
      />
    </main>
  );
}
