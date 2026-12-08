import { useEffect, useMemo, useRef, useState } from "react";
import type { EntryAttachment, EntryRow, MergeScope } from "../../api/types";
import { useRetrStore } from "../../store/retr";
import { buildModelOptions } from "../../utils/endpointModels";
import {
  AgentTimeline,
  groupStreamBlocks,
  parseMessageSegments,
} from "../agent/AgentTimelineBlocks";
import { MarkdownMessage } from "../agent/MarkdownMessage";
import { type PendingRewindAction, RewindStagedDialog } from "../agent/RewindStagedDialog";
import {
  filterSlashCommands,
  type SlashCommandDef,
  SlashCommandMenu,
} from "../agent/SlashCommandMenu";
import { IconCheck, IconClose, IconPlus } from "../common/Icons";

interface WorkbenchRightPanelProps {
  selectedEntry: EntryRow | null;
  currentScope: MergeScope;
}

const MIN_WIDTH = 270;
const MAX_WIDTH = 500;

/**
 * Сворачиваемая правая панель Workbench в стиле Cursor:
 * вкладки «Чат» (мульти-сессии, живой стриминг, просмотр субагентов, контекстный чип `@файл #строка`)
 * и «Инспектор» (AST-ремарки, метаданные и Translation Memory).
 */
export function WorkbenchRightPanel({
  selectedEntry,
  currentScope,
}: WorkbenchRightPanelProps) {
  const project = useRetrStore((s) => s.project);
  const selectedFileId = useRetrStore((s) => s.selectedFileId);
  const selectedSceneLabel = useRetrStore((s) => s.selectedSceneLabel);
  const rightPanelTab = useRetrStore((s) => s.rightPanelTab);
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
  const tmMatch = useRetrStore((s) => s.tmMatch);

  const setInspectorOpen = useRetrStore((s) => s.setInspectorOpen);
  const setRightPanelTab = useRetrStore((s) => s.setRightPanelTab);
  const setSettingsOpen = useRetrStore((s) => s.setSettingsOpen);
  const setSelectedModel = useRetrStore((s) => s.setSelectedModel);
  const fetchEndpointModels = useRetrStore((s) => s.fetchEndpointModels);
  const selectSession = useRetrStore((s) => s.selectSession);
  const createSession = useRetrStore((s) => s.createSession);
  const renameSession = useRetrStore((s) => s.renameSession);
  const sendAgentPrompt = useRetrStore((s) => s.sendAgentPrompt);
  const retryLastPrompt = useRetrStore((s) => s.retryLastPrompt);
  const clearSessionError = useRetrStore((s) => s.clearSessionError);
  const previewMessageRewind = useRetrStore((s) => s.previewMessageRewind);
  const deleteChatMessage = useRetrStore((s) => s.deleteChatMessage);
  const editChatMessage = useRetrStore((s) => s.editChatMessage);
  const runQuickCommand = useRetrStore((s) => s.runQuickCommand);
  const cancelAgentTurn = useRetrStore((s) => s.cancelAgentTurn);
  const acceptScope = useRetrStore((s) => s.acceptScope);
  const setDraft = useRetrStore((s) => s.setDraft);
  const commitDraft = useRetrStore((s) => s.commitDraft);

  const [width, setWidth] = useState(332);
  const [composerText, setComposerText] = useState("");
  const [slashIdx, setSlashIdx] = useState(0);
  const [attachContext, setAttachContext] = useState(true);
  const [renamingSession, setRenamingSession] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const [editingMessageId, setEditingMessageId] = useState<number | null>(null);
  const [editingMessageText, setEditingMessageText] = useState("");
  const [pendingRewind, setPendingRewind] = useState<PendingRewindAction | null>(null);
  const feedEndRef = useRef<HTMLDivElement>(null);

  const liveStream =
    activeSessionId !== null ? streamingBySession[activeSessionId] ?? null : null;
  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? null;
  const isMainSession = activeSession === null || activeSession.kind === "main";
  const lastError =
    activeSessionId !== null ? lastErrorBySession[activeSessionId] ?? null : null;
  const lastMsg = messages[messages.length - 1] ?? null;
  const hasUserMessage = messages.some((m) => m.role === "user" && m.id > 0);
  const canRetryLast = Boolean(
    project &&
      isMainSession &&
      activeSessionId !== null &&
      !liveStream &&
      hasUserMessage &&
      (Boolean(lastError) || lastMsg?.role === "user"),
  );

  useEffect(() => {
    if (rightPanelTab === "chat") {
      feedEndRef.current?.scrollIntoView?.({ block: "end" });
    }
  }, [messages.length, liveStream?.text, rightPanelTab]);

  const activeFileName = useMemo(() => {
    if (!project) return null;
    const fid = selectedEntry?.file_id ?? selectedFileId;
    if (fid === null) return null;
    return project.files.find((f) => f.id === fid)?.rel_tl_path ?? null;
  }, [project, selectedEntry?.file_id, selectedFileId]);

  const contextLabel = useMemo(() => {
    if (selectedEntry) {
      const spk = selectedEntry.speaker_tag ? ` · ${selectedEntry.speaker_tag}` : "";
      return `@${activeFileName ?? "file"} #${selectedEntry.order_index + 1}${spk}`;
    }
    if (selectedSceneLabel) {
      return `@${selectedSceneLabel}`;
    }
    if (activeFileName) {
      return `@${activeFileName}`;
    }
    return null;
  }, [selectedEntry, selectedSceneLabel, activeFileName]);

  const handleResizeStart = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    const onMove = (ev: MouseEvent) => {
      const next = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, startW + (startX - ev.clientX)));
      setWidth(next);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const slashItems = useMemo(() => filterSlashCommands(composerText), [composerText]);
  const safeSlashIdx = slashItems.length > 0 ? Math.min(slashIdx, slashItems.length - 1) : 0;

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
    if (text.startsWith("/")) {
      await runQuickCommand(text);
      return;
    }
    const attachments: EntryAttachment[] =
      attachContext && selectedEntry
        ? [
            {
              entry_id: selectedEntry.id,
              file_id: selectedEntry.file_id,
              scene_label: selectedEntry.scene_label,
            },
          ]
        : [];
    await sendAgentPrompt(text, attachments);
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

  const pendingStaged = project?.overview.pending_staged_count ?? 0;
  const activeEp = endpoints.find((e) => e.id === activeEndpointId) ?? endpoints[0] ?? null;

  return (
    <aside
      className="wb-right-panel"
      style={{ width }}
      aria-label="Чат и инспектор Workbench"
      data-testid="workbench-right-panel"
    >
      <div
        className="wb-resize-handle"
        onMouseDown={handleResizeStart}
        title="Потяните, чтобы изменить ширину панели"
      />

      {/* Header with segmented Chat / Inspector switcher */}
      <div className="wb-side-head">
        <div className="m3-segmented" style={{ width: 168 }} role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={rightPanelTab === "chat"}
            className={rightPanelTab === "chat" ? "active" : ""}
            onClick={() => setRightPanelTab("chat")}
          >
            Чат
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={rightPanelTab === "inspector"}
            className={rightPanelTab === "inspector" ? "active" : ""}
            onClick={() => setRightPanelTab("inspector")}
          >
            Инспектор
          </button>
        </div>

        <button
          type="button"
          className="icon-btn"
          onClick={() => setInspectorOpen(false)}
          title="Скрыть панель (Ctrl+L)"
          aria-label="Скрыть правую панель"
        >
          <IconClose size={12} />
        </button>
      </div>

      {/* Tab 1: Cursor-style Compact Agent Chat */}
      {rightPanelTab === "chat" && (
        <div className="wb-chat-wrap" data-testid="workbench-chat-tab">
          {/* Session selector + Rename + New session button */}
          {sessions.length > 0 && (
            <div className="wb-chat-staged-bar">
              {renamingSession && activeSession ? (
                <input
                  className="m3-input"
                  style={{ flex: 1, minWidth: 0, padding: "2px 6px", fontSize: 11 }}
                  value={renameDraft}
                  autoFocus
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onBlur={() => {
                    const next = renameDraft.trim();
                    setRenamingSession(false);
                    if (next) void renameSession(activeSession.id, next);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      const next = renameDraft.trim();
                      setRenamingSession(false);
                      if (next) void renameSession(activeSession.id, next);
                    } else if (e.key === "Escape") {
                      setRenamingSession(false);
                    }
                  }}
                />
              ) : (
                <>
                  <select
                    className="m3-select"
                    style={{ flex: 1, minWidth: 0, padding: "2px 6px", fontSize: 11 }}
                    value={activeSessionId ?? sessions[0].id}
                    onChange={(e) => void selectSession(Number(e.target.value))}
                  >
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.kind === "main" ? s.title : `↳ ${s.title}`}
                      </option>
                    ))}
                  </select>
                  {activeSession && activeSession.kind === "main" && (
                    <button
                      type="button"
                      className="icon-btn"
                      title="Переименовать сессию"
                      onClick={() => {
                        setRenameDraft(activeSession.title);
                        setRenamingSession(true);
                      }}
                    >
                      ✎
                    </button>
                  )}
                </>
              )}
              <button
                type="button"
                className="icon-btn"
                title="Новая сессия чата"
                onClick={() => void createSession()}
              >
                <IconPlus size={12} />
              </button>
            </div>
          )}

          {pendingStaged > 0 && (
            <div className="wb-chat-staged-bar">
              <span className="badge staged">+{pendingStaged} staged</span>
              <button
                type="button"
                className="m3-btn success sm"
                onClick={() => void acceptScope(currentScope, true)}
              >
                <IconCheck size={11} /> Clean → Draft
              </button>
            </div>
          )}

          <div className="wb-chat-scroll">
            {messages.length === 0 && !liveStream ? (
              <div className="hud-muted" style={{ padding: "6px 2px", lineHeight: 1.5 }}>
                Чат синхронизирован с Agent Focus. Выделите реплику слева, чтобы прикрепить её как
                контекст, или нажмите <code>Ctrl+K</code> для точечной правки.
              </div>
            ) : (
              messages.map((msg) => {
                if (msg.role === "compaction") {
                  return (
                    <div key={msg.id} className="compaction-divider">
                      <details>
                        <summary>Контекст сжат</summary>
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
                        <div className="msg-edit-box">
                          <textarea
                            className="composer-input compact"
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
                          <div style={{ display: "flex", gap: 4, justifyContent: "flex-end" }}>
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
                            >
                              ↵
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="msg-user compact" style={{ whiteSpace: "pre-wrap" }}>
                            {msg.content}
                          </div>
                          {isMainSession && !liveStream && msg.id > 0 && (
                            <div className="msg-user-actions">
                              <button
                                type="button"
                                className="msg-action-btn"
                                title="Редактировать"
                                onClick={() => {
                                  setEditingMessageId(msg.id);
                                  setEditingMessageText(msg.content);
                                }}
                              >
                                ✎
                              </button>
                              <button
                                type="button"
                                className="msg-action-btn danger"
                                title="Удалить"
                                onClick={() => void requestDeleteMessage(msg.id)}
                              >
                                ×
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
                  <div key={msg.id} className="msg-agent compact">
                    <AgentTimeline segments={segments} compact />
                  </div>
                );
              })
            )}

            {liveStream && (
              <div className="msg-agent compact">
                <AgentTimeline
                  segments={groupStreamBlocks(liveStream.blocks)}
                  compact
                  streamingFallback="Агент работает…"
                />
              </div>
            )}
            <div ref={feedEndRef} />
          </div>

          <div className="wb-chat-composer-wrap">
            {lastError && activeSessionId !== null && (
              <div className="chat-error-bar" style={{ padding: "4px 7px", fontSize: 10.5 }}>
                <span className="chat-error-text" title={lastError}>
                  {lastError}
                </span>
                <button
                  type="button"
                  className="ctx-chip-x"
                  onClick={() => clearSessionError(activeSessionId)}
                  title="Скрыть"
                >
                  ×
                </button>
              </div>
            )}
            <div className="composer compact" style={{ position: "relative" }}>
              <SlashCommandMenu
                items={slashItems}
                selectedIndex={safeSlashIdx}
                onHover={setSlashIdx}
                onSelect={(cmd) => void applySlashCommand(cmd)}
              />
              {contextLabel && (
                <div className="ctx-chip-row">
                  {attachContext ? (
                    <span className="ctx-chip" title="Прикреплённый контекст для агента">
                      <span>{contextLabel}</span>
                      <button
                        type="button"
                        className="ctx-chip-x"
                        onClick={() => setAttachContext(false)}
                        aria-label="Убрать контекст"
                      >
                        ×
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="ctx-chip muted"
                      onClick={() => setAttachContext(true)}
                    >
                      + {contextLabel}
                    </button>
                  )}
                </div>
              )}

              <textarea
                className="composer-input compact"
                rows={2}
                placeholder="Спросить агента или / для команд…"
                value={composerText}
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
              />

              <div className="composer-bar">
                {activeEp ? (
                  <div style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0, flex: 1 }}>
                    <select
                      className="m3-select"
                      style={{ padding: "2px 5px", fontSize: 10.5, minWidth: 0, flex: 1 }}
                      value={selectedModel || activeEp.default_model}
                      onChange={(e) => setSelectedModel(e.target.value)}
                      title={`Эндпоинт: ${activeEp.name}`}
                      aria-label="Модель чата Workbench"
                      data-testid="workbench-model-select"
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
                      style={{ fontSize: 10, padding: "2px 6px" }}
                      disabled={Boolean(endpointModelsLoading[activeEp.id])}
                      onClick={() => void fetchEndpointModels(activeEp.id)}
                      title="Обновить список моделей с API"
                    >
                      {endpointModelsLoading[activeEp.id] ? "…" : "↻"}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="drv-chip"
                    style={{ fontSize: 10 }}
                    onClick={() => setSettingsOpen(true)}
                  >
                    + API Endpoint
                  </button>
                )}

                {liveStream ? (
                  <button
                    type="button"
                    className="m3-btn danger sm"
                    onClick={() => void cancelAgentTurn(activeSessionId)}
                  >
                    Стоп
                  </button>
                ) : !composerText.trim() && canRetryLast ? (
                  <button
                    type="button"
                    className="m3-btn primary sm"
                    title="Повторить последнее сообщение"
                    onClick={() => void retryLastPrompt(activeSessionId)}
                  >
                    ↻
                  </button>
                ) : (
                  <button
                    type="button"
                    className="m3-btn primary sm"
                    disabled={!composerText.trim()}
                    onClick={() => void handleSend()}
                  >
                    ↵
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
        </div>
      )}

      {/* Tab 2: Context & TM Inspector */}
      {rightPanelTab === "inspector" && (
        <div className="insp-body" data-testid="workbench-inspector-tab">
          {!selectedEntry ? (
            <div className="hud-muted">Выберите строку в таблице, чтобы увидеть контекст и TM.</div>
          ) : (
            <>
              <div className="insp-card">
                <span className="sb-title">Метаданные</span>
                <div className="hud-row">
                  <span className="hud-muted">ID / rev</span>
                  <span className="hud-mono">
                    #{selectedEntry.id} · r{selectedEntry.rev}
                  </span>
                </div>
                {selectedEntry.tl_id && (
                  <div className="hud-row">
                    <span className="hud-muted">tl_id</span>
                    <span className="hud-mono">{selectedEntry.tl_id}</span>
                  </div>
                )}
                <div className="hud-row">
                  <span className="hud-muted">Сцена</span>
                  <span className="hud-mono">{selectedEntry.scene_label ?? "—"}</span>
                </div>
                {selectedEntry.context?.source_file && (
                  <div className="hud-row">
                    <span className="hud-muted">Источник</span>
                    <span className="hud-mono">
                      {selectedEntry.context.source_file}
                      {selectedEntry.context.line ? `:${selectedEntry.context.line}` : ""}
                    </span>
                  </div>
                )}
              </div>

              {selectedEntry.context && selectedEntry.context.stage_directions.length > 0 && (
                <div className="insp-card">
                  <span className="sb-title">Ремарки сцены (AST)</span>
                  {selectedEntry.context.stage_directions.map((d, i) => (
                    <div key={i} className="hud-mono">
                      {d}
                    </div>
                  ))}
                </div>
              )}

              <div className="insp-card">
                <span className="sb-title">Translation Memory</span>
                {tmMatch ? (
                  <>
                    <div>{tmMatch.translated_text}</div>
                    <div className="hud-row">
                      <span className="hud-muted">Использований: {tmMatch.hits}</span>
                      <button
                        type="button"
                        className="m3-btn tonal sm"
                        onClick={() => {
                          setDraft(selectedEntry.id, tmMatch.translated_text);
                          void commitDraft(selectedEntry.id);
                        }}
                      >
                        Применить
                      </button>
                    </div>
                  </>
                ) : (
                  <span className="hud-muted">Точных совпадений в TM нет</span>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </aside>
  );
}
