import { useState } from "react";
import { pickProjectFolder } from "../../api/dialogs";
import { useRetrStore } from "../../store/retr";
import { IconClose, IconPlus } from "../common/Icons";

export function ProjectsSidebar() {
  const recentProjects = useRetrStore((s) => s.recentProjects);
  const project = useRetrStore((s) => s.project);
  const sessions = useRetrStore((s) => s.sessions);
  const activeSessionId = useRetrStore((s) => s.activeSessionId);
  const streamingBySession = useRetrStore((s) => s.streamingBySession);

  const inspectFolderForOpen = useRetrStore((s) => s.inspectFolderForOpen);
  const openProject = useRetrStore((s) => s.openProject);
  const removeRecentProject = useRetrStore((s) => s.removeRecentProject);
  const createSession = useRetrStore((s) => s.createSession);
  const selectSession = useRetrStore((s) => s.selectSession);
  const renameSession = useRetrStore((s) => s.renameSession);
  const deleteSession = useRetrStore((s) => s.deleteSession);
  const cancelAgentTurn = useRetrStore((s) => s.cancelAgentTurn);

  const [renamingSessionId, setRenamingSessionId] = useState<number | null>(null);
  const [renameDraft, setRenameDraft] = useState("");

  const startRename = (id: number, currentTitle: string) => {
    setRenamingSessionId(id);
    setRenameDraft(currentTitle);
  };

  const commitRename = async () => {
    if (renamingSessionId === null) return;
    const id = renamingSessionId;
    const next = renameDraft.trim();
    setRenamingSessionId(null);
    if (next) {
      await renameSession(id, next);
    }
  };

  const handleAdd = async () => {
    const folder = await pickProjectFolder();
    if (folder) await inspectFolderForOpen(folder);
  };

  const mainSessions = sessions.filter((s) => s.kind === "main");
  const childSessionsByParent = new Map<number, typeof sessions>();
  for (const s of sessions) {
    if (s.kind !== "main" && s.parent_session_id !== null) {
      const list = childSessionsByParent.get(s.parent_session_id) ?? [];
      list.push(s);
      childSessionsByParent.set(s.parent_session_id, list);
    }
  }

  return (
    <aside className="sidebar-projects" aria-label="Проекты переводов">
      <div className="sb-head">
        <span className="sb-title">Проекты</span>
        <button type="button" className="m3-btn tonal sm" onClick={() => void handleAdd()}>
          <IconPlus size={11} /> Открыть
        </button>
      </div>

      <div className="projects-scroll">
        {recentProjects.length === 0 ? (
          <div className="hud-muted" style={{ padding: "8px 4px", lineHeight: 1.5 }}>
            Здесь появятся ваши игры и моды Ren&apos;Py с живым прогрессом перевода и сессиями.
          </div>
        ) : (
          recentProjects.map((item) => {
            const isActive =
              project !== null &&
              project.game_root.toLowerCase() === item.game_root.toLowerCase();
            const ov = isActive ? project.overview : item.overview;
            const total = ov?.total_entries ?? 0;
            const translated = total - (ov?.untranslated_count ?? 0);
            const pct = total > 0 ? Math.round((translated / total) * 100) : 0;
            const qaTotal = (ov?.qa_error_count ?? 0) + (ov?.qa_warning_count ?? 0);

            return (
              <div
                key={item.game_root}
                className={`proj-card ${isActive ? "active" : ""}`}
                onClick={() => {
                  if (!isActive) void openProject(item.game_root, item.target_lang);
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !isActive) {
                    void openProject(item.game_root, item.target_lang);
                  }
                }}
              >
                <div className="proj-top">
                  <span className="proj-name" title={item.game_root}>
                    {item.name}
                  </span>
                  <span className="proj-pct">{ov ? `${pct}%` : "—"}</span>
                </div>

                <div className="mini-bar">
                  <span style={{ width: `${pct}%` }} />
                </div>

                <div className="proj-badges">
                  <span className="badge">tl/{item.target_lang}</span>
                  {ov && ov.pending_staged_count > 0 && (
                    <span className="badge staged">+{ov.pending_staged_count}</span>
                  )}
                  {qaTotal > 0 && (
                    <span className={`badge ${ov && ov.qa_error_count > 0 ? "err" : "warn"}`}>
                      QA {qaTotal}
                    </span>
                  )}
                  {ov && ov.pending_staged_count === 0 && qaTotal === 0 && total > 0 && (
                    <span className="badge ok">{total} стр.</span>
                  )}
                  {!item.exists && <span className="badge err">нет папки</span>}

                  <button
                    type="button"
                    className="proj-remove"
                    title="Убрать из списка"
                    aria-label={`Убрать ${item.name} из списка`}
                    onClick={(e) => {
                      e.stopPropagation();
                      void removeRecentProject(item.game_root);
                    }}
                  >
                    <IconClose size={10} />
                  </button>
                </div>

                {/* Multi-sessions + Subagent transcripts tree inside active project */}
                {isActive && (
                  <div className="proj-sublinks" onClick={(e) => e.stopPropagation()}>
                    <div className="hud-row" style={{ padding: "2px 4px" }}>
                      <span className="sb-title" style={{ fontSize: 9.5 }}>
                        Сессии ({mainSessions.length})
                      </span>
                      <button
                        type="button"
                        className="m3-btn ghost sm"
                        style={{ padding: "0 5px", fontSize: 10.5 }}
                        onClick={() => void createSession()}
                        data-testid="new-session-btn"
                      >
                        + Сессия
                      </button>
                    </div>

                    {mainSessions.map((sess) => {
                      const isSel = activeSessionId === sess.id;
                      const isRunning =
                        sess.status === "running" || Boolean(streamingBySession[sess.id]);
                      const children = childSessionsByParent.get(sess.id) ?? [];

                      return (
                        <div key={sess.id}>
                          <div
                            className={`proj-sublink ${isSel ? "active" : ""}`}
                            style={{
                              background: isSel ? "var(--primary-cont)" : undefined,
                              color: isSel ? "var(--on-primary-cont)" : undefined,
                            }}
                            onClick={() => {
                              if (renamingSessionId !== sess.id) void selectSession(sess.id);
                            }}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              startRename(sess.id, sess.title);
                            }}
                            role="button"
                            tabIndex={0}
                          >
                            {renamingSessionId === sess.id ? (
                              <input
                                className="m3-input"
                                style={{ flex: 1, minWidth: 0, padding: "1px 5px", fontSize: 11 }}
                                value={renameDraft}
                                autoFocus
                                data-testid={`rename-session-input-${sess.id}`}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                onBlur={() => void commitRename()}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    void commitRename();
                                  } else if (e.key === "Escape") {
                                    e.preventDefault();
                                    setRenamingSessionId(null);
                                  }
                                }}
                              />
                            ) : (
                              <>
                                <span
                                  style={{
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                    whiteSpace: "nowrap",
                                  }}
                                  title="Двойной клик для переименования"
                                >
                                  {sess.title}
                                </span>
                                <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                                  {isRunning && <span className="status-dot busy" />}
                                  <button
                                    type="button"
                                    className="ctx-chip-x"
                                    title="Переименовать сессию"
                                    aria-label={`Переименовать сессию ${sess.title}`}
                                    data-testid={`rename-session-btn-${sess.id}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      startRename(sess.id, sess.title);
                                    }}
                                  >
                                    ✎
                                  </button>
                                  {mainSessions.length > 1 && (
                                    <button
                                      type="button"
                                      className="ctx-chip-x"
                                      title="Удалить сессию"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void deleteSession(sess.id);
                                      }}
                                    >
                                      ×
                                    </button>
                                  )}
                                </span>
                              </>
                            )}
                          </div>

                          {/* Nested child subagents / batch chunk workers */}
                          {children.map((ch) => {
                            const chRunning =
                              ch.status === "running" || Boolean(streamingBySession[ch.id]);
                            return (
                              <div
                                key={ch.id}
                                role="button"
                                tabIndex={0}
                                className="proj-sublink"
                                style={{
                                  paddingLeft: 14,
                                  fontSize: 10.5,
                                  background:
                                    activeSessionId === ch.id ? "var(--tertiary-cont)" : undefined,
                                  color: activeSessionId === ch.id ? "var(--tertiary)" : undefined,
                                }}
                                onClick={() => void selectSession(ch.id)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    void selectSession(ch.id);
                                  }
                                }}
                              >
                                <span
                                  style={{
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  ↳ {ch.title}
                                </span>
                                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                                  {chRunning && <span className="status-dot busy" />}
                                  {chRunning && (
                                    <button
                                      type="button"
                                      className="ctx-chip-x"
                                      title="Остановить субагента"
                                      aria-label={`Остановить субагента ${ch.title}`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void cancelAgentTurn(ch.id);
                                      }}
                                    >
                                      ■
                                    </button>
                                  )}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
