import { useMemo, useState } from "react";
import { useRetrStore } from "../../store/retr";
import { BibleEditor } from "../bible/BibleEditor";
import { IconAlert, IconBook, IconFolder, IconHistory, IconTrash } from "../common/Icons";

export function WorkbenchSidebar() {
  const project = useRetrStore((s) => s.project);
  const scenes = useRetrStore((s) => s.scenes);
  const workbenchTab = useRetrStore((s) => s.workbenchTab);
  const selectedFileId = useRetrStore((s) => s.selectedFileId);
  const selectedSceneLabel = useRetrStore((s) => s.selectedSceneLabel);
  const qaEntries = useRetrStore((s) => s.qaEntries);
  const qaRules = useRetrStore((s) => s.qaRules);

  const setWorkbenchTab = useRetrStore((s) => s.setWorkbenchTab);
  const selectFile = useRetrStore((s) => s.selectFile);
  const jumpToEntry = useRetrStore((s) => s.jumpToEntry);
  const rollbackCheckpoint = useRetrStore((s) => s.rollbackCheckpoint);
  const recomputeQa = useRetrStore((s) => s.recomputeQa);
  const resolveQaIssue = useRetrStore((s) => s.resolveQaIssue);
  const upsertQaRule = useRetrStore((s) => s.upsertQaRule);
  const deleteQaRule = useRetrStore((s) => s.deleteQaRule);

  const [showRules, setShowRules] = useState(false);

  const fileNameById = useMemo(() => {
    const map = new Map<number, string>();
    for (const f of project?.files ?? []) map.set(f.id, f.rel_tl_path);
    return map;
  }, [project?.files]);

  const scenesByFile = useMemo(() => {
    const map = new Map<number, typeof scenes>();
    for (const sc of scenes) {
      const list = map.get(sc.file_id) ?? [];
      list.push(sc);
      map.set(sc.file_id, list);
    }
    return map;
  }, [scenes]);

  const qaTotal = (project?.overview.qa_error_count ?? 0) + (project?.overview.qa_warning_count ?? 0);

  return (
    <>
      {/* 38px Activity Rail */}
      <nav className="wb-rail" aria-label="Навигация Workbench">
        <button
          type="button"
          className={`rail-btn ${workbenchTab === "files" ? "active" : ""}`}
          title="Файлы и сцены"
          aria-label="Файлы и сцены"
          onClick={() => setWorkbenchTab("files")}
        >
          <IconFolder size={15} />
        </button>
        <button
          type="button"
          className={`rail-btn ${workbenchTab === "bible" ? "active" : ""}`}
          title="Библия перевода"
          aria-label="Библия перевода"
          onClick={() => setWorkbenchTab("bible")}
        >
          <IconBook size={15} />
        </button>
        <button
          type="button"
          className={`rail-btn ${workbenchTab === "qa" ? "active" : ""}`}
          title={`QA-линтер (${qaTotal})`}
          aria-label="QA-линтер"
          onClick={() => setWorkbenchTab("qa")}
        >
          <IconAlert size={15} />
          {qaTotal > 0 && <span className="rail-dot" />}
        </button>
        <button
          type="button"
          className={`rail-btn ${workbenchTab === "checkpoints" ? "active" : ""}`}
          title="История чекпоинтов"
          aria-label="Чекпоинты"
          onClick={() => setWorkbenchTab("checkpoints")}
        >
          <IconHistory size={15} />
        </button>
      </nav>

      {/* Side Panel */}
      <aside className={`wb-side ${workbenchTab === "bible" ? "wide" : ""}`}>
        {workbenchTab === "files" && (
          <>
            <div className="wb-side-head">
              <span className="sb-title">tl/{project?.target_lang ?? "—"}</span>
              <span className="hud-mono">{project?.files.length ?? 0}</span>
            </div>
            <div className="wb-side-body">
              <button
                type="button"
                className={`tree-item ${selectedFileId === null ? "active" : ""}`}
                onClick={() => void selectFile(null, undefined)}
              >
                <span className="tree-name">Все файлы проекта</span>
                <span className="badge">{project?.overview.total_entries ?? 0}</span>
              </button>

              {(project?.files ?? []).map((f) => {
                const isActiveFile = selectedFileId === f.id;
                const fileScenes = scenesByFile.get(f.id) ?? [];
                const pct =
                  f.total_entries > 0
                    ? Math.round(((f.total_entries - f.untranslated_count) / f.total_entries) * 100)
                    : 100;
                return (
                  <div key={f.id}>
                    <button
                      type="button"
                      className={`tree-item ${isActiveFile && selectedSceneLabel === undefined ? "active" : ""}`}
                      onClick={() => void selectFile(f.id, undefined)}
                      title={f.rel_tl_path}
                    >
                      <span className="tree-name">
                        {f.dirty_export && <span className="dirty-dot" title="Не синхронизировано на диск" />}
                        <span>{f.rel_tl_path}</span>
                      </span>
                      <span style={{ display: "inline-flex", gap: 3 }}>
                        {f.pending_staged_count > 0 && (
                          <span className="badge staged">+{f.pending_staged_count}</span>
                        )}
                        {f.qa_issue_count > 0 && (
                          <span className="badge warn">⚠{f.qa_issue_count}</span>
                        )}
                        {f.pending_staged_count === 0 && f.qa_issue_count === 0 && (
                          <span className={`badge ${pct === 100 ? "ok" : ""}`}>
                            {pct === 100 ? "✓" : `${pct}%`}
                          </span>
                        )}
                      </span>
                    </button>

                    {isActiveFile && fileScenes.length > 1 && (
                      <div>
                        {fileScenes.map((sc, idx) => {
                          const labelKey = sc.scene_label ?? "__global__";
                          const isSceneActive =
                            selectedSceneLabel !== undefined &&
                            selectedSceneLabel === sc.scene_label;
                          return (
                            <button
                              key={`${labelKey}-${idx}`}
                              type="button"
                              className={`tree-item sub ${isSceneActive ? "active" : ""}`}
                              onClick={() => void selectFile(f.id, sc.scene_label)}
                            >
                              <span className="tree-name">{sc.scene_label ?? "(strings / global)"}</span>
                              <span style={{ display: "inline-flex", gap: 3 }}>
                                {sc.pending_staged_count > 0 && (
                                  <span className="badge staged">+{sc.pending_staged_count}</span>
                                )}
                                {sc.qa_issue_count > 0 && (
                                  <span className="badge warn">{sc.qa_issue_count}</span>
                                )}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}

        {workbenchTab === "bible" && (
          <>
            <div className="wb-side-head">
              <span className="sb-title">Библия перевода</span>
            </div>
            <div className="wb-side-body">
              <BibleEditor />
            </div>
          </>
        )}

        {workbenchTab === "qa" && (
          <>
            <div className="wb-side-head">
              <span className="sb-title">QA ({qaEntries.length})</span>
              <div style={{ display: "flex", gap: 3 }}>
                <button
                  type="button"
                  className={`m3-btn ${showRules ? "primary" : "ghost"} sm`}
                  onClick={() => setShowRules((v) => !v)}
                >
                  Правила ({qaRules.length})
                </button>
                <button
                  type="button"
                  className="m3-btn ghost sm"
                  onClick={() => void recomputeQa()}
                >
                  ↻
                </button>
              </div>
            </div>
            <div className="wb-side-body">
              {showRules ? (
                qaRules.length === 0 ? (
                  <div className="hud-muted" style={{ padding: 8 }}>
                    Правил исключений QA пока нет. Их может добавлять как человек (кнопка «+ Правило»
                    на Warning), так и агент через MCP.
                  </div>
                ) : (
                  qaRules.map((r) => (
                    <div key={r.id} className="bible-card">
                      <div className="hud-row">
                        <span className="badge primary">{r.qa_code}</span>
                        <span className="badge">{r.created_by}</span>
                        <button
                          type="button"
                          className="icon-btn"
                          title="Удалить правило (откат доступен в чекпоинтах)"
                          onClick={() => void deleteQaRule(r.id)}
                        >
                          <IconTrash size={11} />
                        </button>
                      </div>
                      <div className="hud-mono">
                        {r.scope}
                        {r.scope_value ? `:${r.scope_value}` : ""} · {r.pattern_type}=
                        {r.pattern_value}
                      </div>
                      <div className="hud-muted">{r.reason}</div>
                    </div>
                  ))
                )
              ) : qaEntries.length === 0 ? (
                <div className="hud-muted" style={{ padding: 8 }}>
                  Ошибок и предупреждений QA не найдено.
                </div>
              ) : (
                qaEntries.map((row) => {
                  const first = row.qa_issues[0];
                  return (
                    <div key={row.id} className="qa-item">
                      <div
                        style={{ cursor: "pointer" }}
                        onClick={() => void jumpToEntry(row.file_id, row.id, "all")}
                      >
                        <div className="hud-row">
                          <span className={`badge ${row.qa_status === "error" ? "err" : "warn"}`}>
                            {first?.code ?? row.qa_status}
                          </span>
                          <span className="hud-mono">
                            {fileNameById.get(row.file_id) ?? `#${row.file_id}`}
                          </span>
                        </div>
                        <div style={{ fontSize: 11, color: "var(--text)", marginTop: 3 }}>
                          {first?.message ?? row.current_text}
                        </div>
                      </div>

                      {first && (
                        <div style={{ display: "flex", gap: 4, marginTop: 3, flexWrap: "wrap" }}>
                          <button
                            type="button"
                            className="mini-act ok"
                            onClick={() =>
                              void resolveQaIssue(row.id, first.code, "resolved", "Проверено вручную")
                            }
                          >
                            ✓ Резолвить
                          </button>
                          <button
                            type="button"
                            className="mini-act"
                            onClick={() =>
                              void resolveQaIssue(row.id, first.code, "ignore", "Игнор вручную")
                            }
                          >
                            Игнор
                          </button>
                          {first.severity === "warning" && (
                            <button
                              type="button"
                              className="mini-act"
                              title="Создать проектное правило исключения для этого оригинала"
                              onClick={() =>
                                void upsertQaRule({
                                  qa_code: first.code,
                                  scope: "project",
                                  scope_value: null,
                                  pattern_type: "exact_orig",
                                  pattern_value: row.original_text,
                                  reason: "Добавлено из панели QA",
                                  enabled: true,
                                })
                              }
                            >
                              + Правило
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}

        {workbenchTab === "checkpoints" && (
          <>
            <div className="wb-side-head">
              <span className="sb-title">Чекпоинты ({project?.checkpoints.length ?? 0})</span>
            </div>
            <div className="wb-side-body">
              {(project?.checkpoints ?? []).length === 0 ? (
                <div className="hud-muted" style={{ padding: 8 }}>
                  История чекпоинтов пока пуста. Каждый Merge и каждая правка Библии/QA-правил
                  создают точку отката.
                </div>
              ) : (
                (project?.checkpoints ?? []).map((cp) => (
                  <div key={cp.id} className="cp-item">
                    <div className="cp-meta">
                      <span className="cp-label" title={cp.label}>
                        {cp.label}
                      </span>
                      <span className="hud-muted">
                        {cp.kind === "bible" ? "Библия / QA" : "Реплики"} · {cp.items_count}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="m3-btn tonal sm"
                      onClick={() => void rollbackCheckpoint(cp.id)}
                    >
                      ↺
                    </button>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </aside>
    </>
  );
}
