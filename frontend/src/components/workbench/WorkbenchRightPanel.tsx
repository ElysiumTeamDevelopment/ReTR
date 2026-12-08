import { useEffect, useMemo, useRef, useState } from "react";
import type { EntryRow, MergeScope } from "../../api/types";
import { useRetrStore } from "../../store/retr";
import { IconCheck, IconClose } from "../common/Icons";

interface WorkbenchRightPanelProps {
  selectedEntry: EntryRow | null;
  currentScope: MergeScope;
}

const MIN_WIDTH = 250;
const MAX_WIDTH = 460;

/**
 * Сворачиваемая правая панель Workbench в стиле Cursor:
 * вкладки «Чат» (общая лента с Agent Focus + контекстный чип выбранной строки/сцены)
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
  const activityFeed = useRetrStore((s) => s.activityFeed);
  const tmMatch = useRetrStore((s) => s.tmMatch);

  const setInspectorOpen = useRetrStore((s) => s.setInspectorOpen);
  const setRightPanelTab = useRetrStore((s) => s.setRightPanelTab);
  const runQuickCommand = useRetrStore((s) => s.runQuickCommand);
  const acceptScope = useRetrStore((s) => s.acceptScope);
  const setDraft = useRetrStore((s) => s.setDraft);
  const commitDraft = useRetrStore((s) => s.commitDraft);

  const [width, setWidth] = useState(304);
  const [composerText, setComposerText] = useState("");
  const [attachContext, setAttachContext] = useState(true);
  const feedEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (rightPanelTab === "chat") {
      feedEndRef.current?.scrollIntoView?.({ block: "end" });
    }
  }, [activityFeed.length, rightPanelTab]);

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

  const handleSend = async () => {
    const text = composerText.trim();
    if (!text) return;
    setComposerText("");
    await runQuickCommand(text);
  };

  const pendingStaged = project?.overview.pending_staged_count ?? 0;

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
            {activityFeed.length === 0 ? (
              <div className="hud-muted" style={{ padding: "6px 2px", lineHeight: 1.5 }}>
                Чат с агентом синхронизирован с режимом Agent Focus. Выделите реплику слева, чтобы
                прикрепить её как контекст.
              </div>
            ) : (
              activityFeed.map((msg) =>
                msg.role === "user" ? (
                  <div key={msg.id} className="msg-user compact">
                    {msg.text}
                  </div>
                ) : (
                  <div key={msg.id} className="msg-agent compact">
                    {msg.tools && msg.tools.length > 0 && (
                      <div className="tool-strip">
                        {msg.tools.map((t, i) => (
                          <span key={i} className="tool-chip">
                            <span className="ok-mark">✓</span> {t}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="agent-text compact">{msg.text}</div>
                  </div>
                ),
              )
            )}
            <div ref={feedEndRef} />
          </div>

          <div className="wb-chat-composer-wrap">
            <div className="composer compact">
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
                placeholder="Спросить агента или /qa, /sync, /bible…"
                value={composerText}
                onChange={(e) => setComposerText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
              />

              <div className="composer-bar">
                <span className="drv-chip" style={{ fontSize: 10 }}>
                  Agent · Этап 3
                </span>
                <button
                  type="button"
                  className="m3-btn primary sm"
                  disabled={!composerText.trim()}
                  onClick={() => void handleSend()}
                >
                  ↵
                </button>
              </div>
            </div>
          </div>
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
