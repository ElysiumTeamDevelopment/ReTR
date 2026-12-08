import { useEffect, useRef } from "react";
import { useRetrStore } from "../../store/retr";
import { IconBook, IconExternal, IconHistory, IconSync } from "../common/Icons";

export function FloatingHud() {
  const hudOpen = useRetrStore((s) => s.hudOpen);
  const uiMode = useRetrStore((s) => s.uiMode);
  const project = useRetrStore((s) => s.project);
  const preparing = useRetrStore((s) => s.preparing);
  const setHudOpen = useRetrStore((s) => s.setHudOpen);
  const setUiMode = useRetrStore((s) => s.setUiMode);
  const setBibleDrawerOpen = useRetrStore((s) => s.setBibleDrawerOpen);
  const setWorkbenchTab = useRetrStore((s) => s.setWorkbenchTab);
  const openInExplorer = useRetrStore((s) => s.openInExplorer);
  const exportTl = useRetrStore((s) => s.exportTl);
  const prepareProject = useRetrStore((s) => s.prepareProject);

  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!hudOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setHudOpen(false);
    };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-testid="hud-toggle-btn"]')) return;
      if (ref.current && !ref.current.contains(target)) {
        setHudOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onMouseDown);
    };
  }, [hudOpen, setHudOpen]);

  if (!hudOpen) return null;

  const dirtyCount = project?.overview.dirty_files_count ?? 0;
  const prepPct =
    preparing && preparing.total > 0
      ? Math.min(100, Math.round((preparing.done / preparing.total) * 100))
      : 0;

  return (
    <div className="hud-popover" ref={ref} role="dialog" aria-label="ReTR HUD" data-testid="floating-hud">
      {/* Mode switcher */}
      <div className="m3-segmented" role="tablist" aria-label="Режим интерфейса">
        <button
          type="button"
          role="tab"
          aria-selected={uiMode === "agent"}
          className={uiMode === "agent" ? "active" : ""}
          onClick={() => setUiMode("agent")}
        >
          Agent
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={uiMode === "workbench"}
          className={uiMode === "workbench" ? "active" : ""}
          onClick={() => setUiMode("workbench")}
        >
          Workbench
        </button>
      </div>

      {/* Quick actions */}
      <div className="hud-quick">
        <button
          type="button"
          className="hud-tile"
          disabled={!project}
          onClick={() => setBibleDrawerOpen(true)}
        >
          <IconBook size={13} />
          <span>Библия</span>
        </button>
        <button
          type="button"
          className="hud-tile"
          disabled={!project}
          onClick={() => {
            setHudOpen(false);
            void openInExplorer();
          }}
        >
          <IconExternal size={13} />
          <span>Проводник</span>
        </button>
        <button
          type="button"
          className="hud-tile"
          disabled={!project}
          onClick={() => {
            setHudOpen(false);
            void exportTl(false);
          }}
        >
          <IconSync size={13} />
          <span>{dirtyCount > 0 ? `Sync (${dirtyCount})` : "Sync tl/"}</span>
        </button>
        <button
          type="button"
          className="hud-tile"
          disabled={!project}
          onClick={() => {
            setUiMode("workbench");
            setWorkbenchTab("checkpoints");
          }}
        >
          <IconHistory size={13} />
          <span>Чекпоинты</span>
        </button>
      </div>

      {/* Context window telemetry */}
      <div className="hud-section">
        <div className="hud-row">
          <strong>Контекстное окно</strong>
          <span className="hud-mono">0 / 200k (0%)</span>
        </div>
        <div className="mini-bar">
          <span style={{ width: "0%" }} />
        </div>
        <div className="hud-muted">Активная сессия агента подключится на Этапе 3</div>
      </div>

      {/* Subagents & chunk workers */}
      <div className="hud-section">
        <div className="hud-row">
          <strong>Субагенты и задачи</strong>
          {preparing ? (
            <span className="badge staged">1 активна</span>
          ) : (
            <span className="badge">0 активны</span>
          )}
        </div>
        {preparing ? (
          <>
            <div className="hud-row">
              <span>Подготовка tl/{preparing.targetLang}</span>
              <span className="hud-mono">
                {preparing.done}/{Math.max(preparing.total, 1)} ({prepPct}%)
              </span>
            </div>
            <div className="mini-bar">
              <span style={{ width: `${prepPct}%` }} />
            </div>
            {preparing.message && <div className="hud-muted">{preparing.message}</div>}
          </>
        ) : (
          <div className="hud-muted">
            Нет активных воркеров чанков.
            {project && (
              <>
                {" "}
                <button
                  type="button"
                  className="m3-btn ghost sm"
                  style={{ padding: "0 4px" }}
                  onClick={() => {
                    setHudOpen(false);
                    void prepareProject(project.game_root, project.target_lang, false);
                  }}
                >
                  Обновить tl из .rpyc
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Account limits (official harness protocol telemetry only — RETR_ARCH §7.4) */}
      <div className="hud-section">
        <div className="hud-row">
          <strong>Лимиты аккаунта</strong>
          <span className="badge">Не подключён</span>
        </div>
        <div className="hud-muted">
          Claude Code · Codex · Antigravity · OpenCode · pi — телеметрия из официального протокола harness&apos;а (Этап 4)
        </div>
      </div>
    </div>
  );
}
