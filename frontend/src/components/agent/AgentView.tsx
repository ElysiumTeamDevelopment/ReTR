import { useEffect, useMemo, useRef, useState } from "react";
import { pickProjectFolder } from "../../api/dialogs";
import { useRetrStore } from "../../store/retr";
import { useSettingsStore } from "../../store/settings";
import { buildModelOptions } from "../../utils/endpointModels";
import { DEFAULT_LOGO_VARIANT, RetrLogo } from "../brand/RetrLogo";
import { IconBook, IconCheck, IconFolder, IconSync } from "../common/Icons";
import {
  AgentTimeline,
  groupStreamBlocks,
  parseMessageSegments,
} from "./AgentTimelineBlocks";
import { MarkdownMessage } from "./MarkdownMessage";
import { type PendingRewindAction, RewindStagedDialog } from "./RewindStagedDialog";
import {
  filterSlashCommands,
  type SlashCommandDef,
  SlashCommandMenu,
} from "./SlashCommandMenu";

export function AgentView() {
  const project = useRetrStore((s) => s.project);
  const preparing = useRetrStore((s) => s.preparing);
  const preparePrompt = useRetrStore((s) => s.preparePrompt);
  const sessions = useRetrStore((s) => s.sessions);
  const activeSessionId = useRetrStore((s) => s.activeSessionId);
  const messages = useRetrStore((s) => s.messages);
  const streamingBySession = useRetrStore((s) => s.streamingBySession);
  const lastErrorBySession = useRetrStore((s) => s.lastErrorBySession);
  const compactingSessionId = useRetrStore((s) => s.compactingSessionId);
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
  const [slashIdx, setSlashIdx] = useState(0);
  const [editingMessageId, setEditingMessageId] = useState<number | null>(null);
  const [editingMessageText, setEditingMessageText] = useState("");
  const [pendingRewind, setPendingRewind] = useState<PendingRewindAction | null>(null);
  const feedEndRef = useRef<HTMLDivElement>(null);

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
  const isCompacting = activeSessionId !== null && compactingSessionId === activeSessionId;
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

  const slashItems = useMemo(() => filterSlashCommands(composerText), [composerText]);
  const safeSlashIdx = slashItems.length > 0 ? Math.min(slashIdx, slashItems.length - 1) : 0;

  useEffect(() => {
    feedEndRef.current?.scrollIntoView?.({ block: "end" });
  }, [messages.length, liveStream?.text, liveStream?.blocks.length]);

  const handlePickFolder = async () => {
    const folder = await pickProjectFolder();
    if (folder) await inspectFolderForOpen(folder);
  };

  const applySlashCommand = async (cmd: SlashCommandDef) => {
    if (cmd.needsArg) {
      setComposerText(cmd.command);
      setSlashIdx(0);
      return;
    }
    setComposerText("");
    setSlashIdx(0);
    await runQuickCommand(cmd.command);
  };

  const handleSend = async () => {
    const text = composerText.trim();
    if (!text) {
      if (canRetryLast) {
        await retryLastPrompt(activeSessionId);
      }
      return;
    }
    setComposerText("");
    setSlashIdx(0);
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

  const totalEntries = ov?.total_entries ?? 0;
  const translatedCount = totalEntries - (ov?.untranslated_count ?? 0);
  const progressPct = totalEntries > 0 ? Math.round((translatedCount / totalEntries) * 100) : 0;

  return (
    <main className="agent-main">
      {/* Slim sticky project & staged status bar — replaces cluttered top cards */}
      {project && ov && (
        <div className="agent-top-strip">
          <div className="agent-top-left">
            {activeSession && activeSession.kind !== "main" ? (
              <div className="agent-breadcrumb">
                {parentSession && (
                  <button
                    type="button"
                    className="m3-btn ghost sm"
                    onClick={() => void selectSession(parentSession.id)}
                  >
                    ← {parentSession.title}
                  </button>
                )}
                <span className="badge staged">
                  {activeSession.kind === "batch_worker" ? "Воркер" : "Субагент"}
                </span>
                <strong className="agent-top-title">{activeSession.title}</strong>
              </div>
            ) : (
              <>
                <strong className="agent-top-title">
                  {activeSession?.title ?? project.name}
                </strong>
                <span className="badge ok">
                  {progressPct}% ({translatedCount}/{totalEntries})
                </span>
                {(ov.qa_error_count > 0 || ov.qa_warning_count > 0) && (
                  <button
                    type="button"
                    className={`badge ${ov.qa_error_count > 0 ? "err" : "warn"}`}
                    onClick={() => {
                      setUiMode("workbench");
                      void setFilterPreset("qa");
                    }}
                    title="Открыть строки с QA-замечаниями в Workbench"
                  >
                    QA {ov.qa_error_count}/{ov.qa_warning_count}
                  </button>
                )}
              </>
            )}
          </div>

          <div className="agent-top-actions">
            {ov.pending_staged_count > 0 && (
              <div className="agent-staged-pill" data-testid="agent-staged-card">
                <span className="badge staged">+{ov.pending_staged_count} staged</span>
                <button
                  type="button"
                  className="m3-btn success sm"
                  onClick={() => void acceptScope({ kind: "all" }, true)}
                  title="Принять чистые правки без QA-ошибок в Draft"
                >
                  <IconCheck size={12} /> Accept Clean
                </button>
                <button
                  type="button"
                  className="m3-btn ghost sm"
                  onClick={() => {
                    setUiMode("workbench");
                    void setFilterPreset("staged");
                  }}
                >
                  Review
                </button>
                <button
                  type="button"
                  className="m3-btn ghost sm"
                  onClick={() => void rejectScope({ kind: "all" })}
                  title="Отклонить все непринятые правки"
                >
                  ✕
                </button>
              </div>
            )}

            <button
              type="button"
              className="m3-btn ghost sm"
              onClick={() => setBibleDrawerOpen(true)}
            >
              <IconBook size={13} /> Библия
            </button>
            <button
              type="button"
              className="m3-btn ghost sm"
              disabled={isStreaming}
              onClick={() => void buildBibleWithAgent()}
            >
              Собрать Библию
            </button>
            <button
              type="button"
              className="m3-btn ghost sm"
              disabled={Boolean(activeBatch)}
              onClick={() => void startBatch()}
            >
              Батч
            </button>
            <button
              type="button"
              className={`m3-btn ${ov.dirty_files_count > 0 ? "tonal" : "ghost"} sm`}
              onClick={() => void exportTl(false)}
            >
              <IconSync size={13} /> Sync{ov.dirty_files_count > 0 ? ` (${ov.dirty_files_count})` : ""}
            </button>
          </div>
        </div>
      )}

      {/* Slim inline batch bar when a background batch job is active */}
      {project && activeBatch && (
        <div className="agent-batch-strip">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="badge staged">Batch #{activeBatch.id}</span>
            <span>
              Чанки: {activeBatch.done_chunks}/{activeBatch.total_chunks}
              {activeBatch.failed_chunks > 0 ? ` · ошибок ${activeBatch.failed_chunks}` : ""}
            </span>
          </div>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <div className="mini-bar" style={{ width: 90 }}>
              <span
                style={{
                  width: `${activeBatch.total_chunks > 0 ? Math.round((activeBatch.done_chunks / activeBatch.total_chunks) * 100) : 0}%`,
                }}
              />
            </div>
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
      )}

      {/* Clean Chat Feed */}
      <div className="agent-feed">
        {preparing && (
          <div className="agent-card">
            <div className="agent-card-head">
              <div className="agent-card-title">
                <span className="status-dot busy" />
                <span>Подготовка проекта ({preparing.targetLang})…</span>
              </div>
              <span className="hud-mono">{prepPct}%</span>
            </div>
            <div className="mini-bar">
              <span style={{ width: `${prepPct}%` }} />
            </div>
            {preparing.message && <div className="hud-muted">{preparing.message}</div>}
          </div>
        )}

        {preparePrompt && (
          <div className="agent-card">
            <div className="agent-card-head">
              <div className="agent-card-title">
                <IconFolder size={15} />
                <span>В проекте пока нет папки game/tl/</span>
              </div>
              <button
                type="button"
                className="m3-btn ghost sm"
                onClick={dismissPreparePrompt}
              >
                Отмена
              </button>
            </div>
            <div className="hud-muted">
              Папка: <span className="hud-mono">{preparePrompt.game_root}</span>. ReTR безопасно
              распакует <code>.rpa</code> в изолированный кэш <code>.retr/cache/</code>,
              декомпилирует <code>.rpyc</code> и сгенерирует чистый <code>game/tl/</code>.
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <input
                className="m3-input"
                style={{ width: 150 }}
                value={promptLang}
                onChange={(e) => setPromptLang(e.target.value)}
                placeholder="russian"
                aria-label="Целевой язык tl"
              />
              <button
                type="button"
                className="m3-btn primary sm"
                onClick={() =>
                  void prepareProject(preparePrompt.game_root, promptLang.trim() || "russian")
                }
              >
                Подготовить и сгенерировать tl/{promptLang.trim() || "russian"}
              </button>
            </div>
          </div>
        )}

        {!project && !preparing && !preparePrompt && (
          <div className="agent-empty">
            <RetrLogo variant={logoVariant} size={46} />
            <h2>Добро пожаловать в ReTR</h2>
            <p>
              Откройте папку с игрой или модом Ren&apos;Py — ReTR сам подготовит <code>game/tl/</code>,
              соберёт Библию перевода, прогонит QA и даст удобный inline-review без единой модалки.
            </p>
            <button type="button" className="m3-btn primary" onClick={() => void handlePickFolder()}>
              <IconFolder size={15} /> Открыть проект Ren&apos;Py
            </button>
          </div>
        )}

        {/* Clean empty-session starter prompts */}
        {project && messages.length === 0 && !liveStream && isMainSession && (
          <div className="chat-welcome">
            <div className="chat-welcome-title">
              Чем займёмся в «{project.name}»?
            </div>
            <div className="chat-welcome-sub">
              Агент работает через 13 MCP-инструментов поверх проектной БД и всегда предлагает правки
              в буфер <code>staged_edits</code> для безопасного ревью.
            </div>
            <div className="chat-starter-grid">
              <button
                type="button"
                className="chat-starter-btn"
                onClick={() => void buildBibleWithAgent()}
              >
                <strong>Собрать Библию перевода</strong>
                <span>Прочитать первые сцены, персонажей, обращения и термины</span>
              </button>
              <button
                type="button"
                className="chat-starter-btn"
                onClick={() =>
                  setComposerText("Переведи интерфейс мода (строки меню, кнопок и настроек)")
                }
              >
                <strong>Перевести интерфейс мода</strong>
                <span>Найти и перевести UI-строки с учётом ограничений длины</span>
              </button>
              <button
                type="button"
                className="chat-starter-btn"
                onClick={() =>
                  setComposerText("Покажи список сцен и переведи первую непереведённую сцену")
                }
              >
                <strong>Перевести первую сцену</strong>
                <span>С ремарками Ren&apos;Py, Библией и автопроверкой QA</span>
              </button>
              <button
                type="button"
                className="chat-starter-btn"
                onClick={() => void runQuickCommand("/qa")}
              >
                <strong>Проверить QA проекта</strong>
                <span>Переменные [var], теги &#123;tag&#125;, глоссарий и переносы</span>
              </button>
            </div>
          </div>
        )}

        {/* Persistent Session Messages (Markdown + Safe HTML + Interleaved Tool Steps) */}
        {messages.map((msg) => {
          if (msg.role === "compaction") {
            return (
              <div key={msg.id} className="compaction-divider" data-testid="compaction-divider">
                <details>
                  <summary>Контекст сжат · показать сводку</summary>
                  <div className="compaction-summary-body">
                    <MarkdownMessage content={msg.content} compact />
                  </div>
                </details>
              </div>
            );
          }

          if (msg.role === "user") {
            const isEditing = editingMessageId === msg.id;
            return (
              <div key={msg.id} className="msg-user-wrap">
                {isEditing ? (
                  <div className="msg-edit-box" data-testid={`msg-edit-box-${msg.id}`}>
                    <textarea
                      className="composer-input"
                      rows={3}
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

          const segments = parseMessageSegments(msg.content, msg.tool_calls_json);
          return (
            <div key={msg.id} className="msg-agent">
              <AgentTimeline segments={segments} />
            </div>
          );
        })}

        {liveStream && (
          <div className="msg-agent" data-testid="agent-live-stream">
            <AgentTimeline
              segments={groupStreamBlocks(liveStream.blocks)}
              streamingFallback="Агент работает…"
            />
          </div>
        )}

        {isCompacting && (
          <div className="compaction-divider">
            <span>Сжимаю контекст сессии…</span>
          </div>
        )}

        <div ref={feedEndRef} />
      </div>

      {/* Bottom M3 Composer with Slash-Command Popup & Non-Blocking Retry */}
      <div className="composer-wrap">
        <div className="composer-inner">
          {lastError && activeSessionId !== null && (
            <div className="chat-error-bar" data-testid="agent-error-bar">
              <span className="chat-error-text" title={lastError}>
                Ошибка: {lastError}
              </span>
              <div style={{ display: "flex", gap: 6, alignItems: "center", flexShrink: 0 }}>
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

          <div className="composer" style={{ position: "relative" }}>
            <SlashCommandMenu
              items={slashItems}
              selectedIndex={safeSlashIdx}
              onHover={setSlashIdx}
              onSelect={(cmd) => void applySlashCommand(cmd)}
            />

            <textarea
              className="composer-input"
              rows={2}
              placeholder={
                !project
                  ? "Откройте проект, чтобы начать работу с агентом…"
                  : canRetryLast
                    ? "Нажмите «Повторить ↻» (или Enter), чтобы отправить последнее сообщение ещё раз, либо введите новое…"
                    : "Напишите задачу агенту или введите / для списка команд…"
              }
              value={composerText}
              disabled={!project || !isMainSession}
              onChange={(e) => {
                setComposerText(e.target.value);
                setSlashIdx(0);
              }}
              onKeyDown={(e) => {
                if (slashItems.length > 0) {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setSlashIdx((i) => (i + 1) % slashItems.length);
                    return;
                  }
                  if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setSlashIdx((i) => (i - 1 + slashItems.length) % slashItems.length);
                    return;
                  }
                  if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
                    e.preventDefault();
                    void applySlashCommand(slashItems[safeSlashIdx]);
                    return;
                  }
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setComposerText("");
                    return;
                  }
                }
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              data-testid="agent-composer-input"
            />
            <div className="composer-bar">
              <div className="driver-pills">
                {endpoints.length > 0 && activeEp ? (
                  <>
                    <select
                      className="m3-select"
                      style={{ padding: "4px 8px", fontSize: 12 }}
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
                      style={{ padding: "4px 8px", fontSize: 12, maxWidth: 240 }}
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
      </div>

      <RewindStagedDialog
        pending={pendingRewind}
        onConfirm={(discard) => void confirmPendingRewind(discard)}
        onCancel={() => setPendingRewind(null)}
      />
    </main>
  );
}
