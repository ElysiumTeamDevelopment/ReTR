import { useState } from "react";
import { pickProjectFolder } from "../../api/dialogs";
import type { BatchJobSummary, BatchMode } from "../../api/types";
import { useRetrStore } from "../../store/retr";
import { IconClose, IconPlus } from "../common/Icons";

function parseJobModeLabel(job: BatchJobSummary): string {
  try {
    const parsed = JSON.parse(job.config_json) as { mode?: BatchMode };
    const m = parsed.mode ?? "auto";
    if (m === "pipeline") return "Конвейер";
    if (m === "autonomous_agent") return "Агент";
  } catch {
    // ignore invalid config_json
  }
  return job.driver_kind === "builtin_api" ? "Конвейер" : "Агент";
}

export function ProjectsSidebar() {
  const recentProjects = useRetrStore((s) => s.recentProjects);
  const project = useRetrStore((s) => s.project);
  const sessions = useRetrStore((s) => s.sessions);
  const batchJobs = useRetrStore((s) => s.batchJobs);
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
  const pauseBatch = useRetrStore((s) => s.pauseBatch);
  const resumeBatch = useRetrStore((s) => s.resumeBatch);
  const cancelBatch = useRetrStore((s) => s.cancelBatch);

  const [renamingSessionId, setRenamingSessionId] = useState<number | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [expandedBatchIds, setExpandedBatchIds] = useState<Record<number, boolean>>({});

  const toggleBatchExpand = (jobId: number, defaultExpanded: boolean) => {
    setExpandedBatchIds((prev) => ({
      ...prev,
      [jobId]: !(prev[jobId] ?? defaultExpanded),
    }));
  };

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
  // Под обычными чатами показываем только настоящих субагентов (batch_worker сгруппированы в «Батч-задачи» ниже!)
  const subagentsByParent = new Map<number, typeof sessions>();
  const workersByBatchJob = new Map<number, typeof sessions>();
  for (const s of sessions) {
    if (s.kind === "batch_worker" && s.batch_job_id !== null) {
      const list = workersByBatchJob.get(s.batch_job_id) ?? [];
      list.push(s);
      workersByBatchJob.set(s.batch_job_id, list);
    } else if (s.kind !== "main" && s.parent_session_id !== null) {
      const list = subagentsByParent.get(s.parent_session_id) ?? [];
      list.push(s);
      subagentsByParent.set(s.parent_session_id, list);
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
                      const children = subagentsByParent.get(sess.id) ?? [];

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

                          {/* Nested child subagents */}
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

                    {/* Grouped Batch Jobs: 1 collapsible card per job (with file-level workers inside) */}
                    {batchJobs.length > 0 && (
                      <div className="sb-batch-section" data-testid="sidebar-batch-section">
                        <div className="hud-row" style={{ padding: "4px 4px 2px" }}>
                          <span className="sb-title" style={{ fontSize: 9.5 }}>
                            Батч-задачи ({batchJobs.length})
                          </span>
                        </div>
                        {batchJobs.slice(0, 6).map((job) => {
                          const workers = workersByBatchJob.get(job.id) ?? [];
                          const isJobActive = ["running", "paused", "rate_limited"].includes(
                            job.status,
                          );
                          const isExpanded =
                            expandedBatchIds[job.id] ?? (job.status === "running");
                          const modeLabel = parseJobModeLabel(job);

                          return (
                            <div
                              key={job.id}
                              className={`sb-batch-card ${isJobActive ? "active" : ""}`}
                              data-testid={`sidebar-batch-job-${job.id}`}
                            >
                              <div
                                className="sb-batch-head"
                                role="button"
                                tabIndex={0}
                                onClick={() => toggleBatchExpand(job.id, job.status === "running")}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    toggleBatchExpand(job.id, job.status === "running");
                                  }
                                }}
                              >
                                <span className="sb-batch-title">
                                  <span className="sb-batch-caret">
                                    {isExpanded ? "▾" : "▸"}
                                  </span>
                                  <span>Батч #{job.id}</span>
                                  <span className="sb-batch-mode">{modeLabel}</span>
                                </span>
                                <span className="sb-batch-right">
                                  <span className="hud-mono" style={{ fontSize: 10 }}>
                                    {job.done_chunks}/{job.total_chunks}
                                  </span>
                                  {job.status === "running" && <span className="status-dot busy" />}
                                  {job.status === "running" ? (
                                    <button
                                      type="button"
                                      className="ctx-chip-x"
                                      title="Пауза батча"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void pauseBatch(job.id);
                                      }}
                                    >
                                      ⏸
                                    </button>
                                  ) : isJobActive ? (
                                    <button
                                      type="button"
                                      className="ctx-chip-x"
                                      title="Продолжить батч"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void resumeBatch(job.id);
                                      }}
                                    >
                                      ▶
                                    </button>
                                  ) : null}
                                  {isJobActive && (
                                    <button
                                      type="button"
                                      className="ctx-chip-x"
                                      title="Отменить батч"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void cancelBatch(job.id);
                                      }}
                                    >
                                      ×
                                    </button>
                                  )}
                                </span>
                              </div>

                              {isExpanded && workers.length > 0 && (
                                <div className="sb-batch-workers">
                                  {workers.map((w) => {
                                    const wRunning =
                                      w.status === "running" || Boolean(streamingBySession[w.id]);
                                    return (
                                      <div
                                        key={w.id}
                                        role="button"
                                        tabIndex={0}
                                        className={`proj-sublink ${activeSessionId === w.id ? "active" : ""}`}
                                        style={{
                                          paddingLeft: 14,
                                          fontSize: 10.5,
                                          background:
                                            activeSessionId === w.id
                                              ? "var(--tertiary-cont)"
                                              : undefined,
                                          color:
                                            activeSessionId === w.id
                                              ? "var(--tertiary)"
                                              : undefined,
                                        }}
                                        onClick={() => void selectSession(w.id)}
                                        onKeyDown={(e) => {
                                          if (e.key === "Enter" || e.key === " ") {
                                            e.preventDefault();
                                            void selectSession(w.id);
                                          }
                                        }}
                                        data-testid={`sidebar-batch-worker-${w.id}`}
                                      >
                                        <span
                                          style={{
                                            overflow: "hidden",
                                            textOverflow: "ellipsis",
                                            whiteSpace: "nowrap",
                                          }}
                                          title={w.title}
                                        >
                                          ↳ {w.title}
                                        </span>
                                        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                                          {wRunning && <span className="status-dot busy" />}
                                          {w.status === "completed" && (
                                            <span style={{ color: "var(--success)", fontSize: 10 }}>✓</span>
                                          )}
                                          {w.status === "failed" && (
                                            <span style={{ color: "var(--error)", fontSize: 10 }}>!</span>
                                          )}
                                        </span>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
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
