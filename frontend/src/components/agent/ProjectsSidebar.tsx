import { pickProjectFolder } from "../../api/dialogs";
import { useRetrStore } from "../../store/retr";
import { IconClose, IconPlus } from "../common/Icons";

export function ProjectsSidebar() {
  const recentProjects = useRetrStore((s) => s.recentProjects);
  const project = useRetrStore((s) => s.project);
  const inspectFolderForOpen = useRetrStore((s) => s.inspectFolderForOpen);
  const openProject = useRetrStore((s) => s.openProject);
  const removeRecentProject = useRetrStore((s) => s.removeRecentProject);
  const setUiMode = useRetrStore((s) => s.setUiMode);
  const setWorkbenchTab = useRetrStore((s) => s.setWorkbenchTab);
  const setBibleDrawerOpen = useRetrStore((s) => s.setBibleDrawerOpen);

  const handleAdd = async () => {
    const folder = await pickProjectFolder();
    if (folder) await inspectFolderForOpen(folder);
  };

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
            Здесь появятся ваши игры и моды Ren&apos;Py с живым прогрессом перевода.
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

                {isActive && (
                  <div className="proj-sublinks" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="proj-sublink"
                      onClick={() => setUiMode("workbench")}
                    >
                      <span>Таблица Workbench</span>
                      <span className="hud-mono">{project.files.length} ф.</span>
                    </button>
                    <button
                      type="button"
                      className="proj-sublink"
                      onClick={() => setBibleDrawerOpen(true)}
                    >
                      <span>Библия перевода</span>
                      <span className="hud-mono">
                        {project.overview.characters_count}п · {project.overview.glossary_count}г
                      </span>
                    </button>
                    <button
                      type="button"
                      className="proj-sublink"
                      onClick={() => {
                        setUiMode("workbench");
                        setWorkbenchTab("checkpoints");
                      }}
                    >
                      <span>Чекпоинты</span>
                      <span className="hud-mono">{project.checkpoints.length}</span>
                    </button>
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
