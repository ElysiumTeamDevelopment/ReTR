import { useEffect, useRef } from "react";
import { useRetrStore } from "../../store/retr";
import { IconBook, IconExternal, IconHistory, IconSync } from "../common/Icons";

function fmtTokens(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

export function FloatingHud() {
  const hudOpen = useRetrStore((s) => s.hudOpen);
  const uiMode = useRetrStore((s) => s.uiMode);
  const project = useRetrStore((s) => s.project);
  const preparing = useRetrStore((s) => s.preparing);
  const sessions = useRetrStore((s) => s.sessions);
  const activeSessionId = useRetrStore((s) => s.activeSessionId);
  const batchJobs = useRetrStore((s) => s.batchJobs);
  const endpoints = useRetrStore((s) => s.endpoints);
  const activeEndpointId = useRetrStore((s) => s.activeEndpointId);

  const setHudOpen = useRetrStore((s) => s.setHudOpen);
  const setUiMode = useRetrStore((s) => s.setUiMode);
  const setBibleDrawerOpen = useRetrStore((s) => s.setBibleDrawerOpen);
  const setWorkbenchTab = useRetrStore((s) => s.setWorkbenchTab);
  const openInExplorer = useRetrStore((s) => s.openInExplorer);
  const exportTl = useRetrStore((s) => s.exportTl);
  const selectSession = useRetrStore((s) => s.selectSession);
  const compactSession = useRetrStore((s) => s.compactSession);
  const compactingSessionId = useRetrStore((s) => s.compactingSessionId);
  const pauseBatch = useRetrStore((s) => s.pauseBatch);
  const resumeBatch = useRetrStore((s) => s.resumeBatch);
  const cancelBatch = useRetrStore((s) => s.cancelBatch);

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
  const activeSess = sessions.find((s) => s.id === activeSessionId) ?? null;
  const ctxUsed = activeSess?.context_used ?? 0;
  const ctxLimit = activeSess?.context_limit || 200_000;
  const ctxPct = ctxLimit > 0 ? Math.min(100, Math.round((ctxUsed / ctxLimit) * 100)) : 0;

  const workerSessions = sessions.filter((s) => s.kind !== "main").slice(0, 5);
  const activeWorkersCount = workerSessions.filter((s) => s.status === "running").length;
  const activeBatch = batchJobs.find((j) =>
    ["running", "paused", "rate_limited"].includes(j.status),
  );
  const activeEndpoint = endpoints.find((e) => e.id === activeEndpointId) ?? endpoints[0] ?? null;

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
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span className="hud-mono">
              {fmtTokens(ctxUsed)} / {fmtTokens(ctxLimit)} ({ctxPct}%)
            </span>
            {activeSess && (
              <button
                type="button"
                className="m3-btn ghost sm"
                style={{ padding: "1px 6px", fontSize: 11 }}
                disabled={compactingSessionId === activeSess.id}
                onClick={() => void compactSession(activeSess.id)}
                title="Сжать историю сессии (/compact)"
              >
                {compactingSessionId === activeSess.id ? "…" : "/compact"}
              </button>
            )}
          </div>
        </div>
        <div className="mini-bar">
          <span style={{ width: `${ctxPct}%` }} />
        </div>
        {activeSess && (
          <div className="hud-muted">
            Сессия: {fmtTokens(activeSess.tokens_in)} in · {fmtTokens(activeSess.tokens_out)} out
            {(activeSess.cache_read_tokens ?? 0) > 0
              ? ` · кэш ${fmtTokens(activeSess.cache_read_tokens ?? 0)}`
              : ""}
          </div>
        )}
      </div>

      {/* Subagents & chunk workers (clickable to view transcript!) */}
      <div className="hud-section">
        <div className="hud-row">
          <strong>Субагенты и батч</strong>
          <span className={`badge ${activeWorkersCount > 0 || preparing ? "staged" : ""}`}>
            {preparing ? "prep" : `${activeWorkersCount} активны`}
          </span>
        </div>

        {preparing && (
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
          </>
        )}

        {activeBatch && (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <div className="hud-row">
              <span>
                Батч #{activeBatch.id} ({activeBatch.done_chunks}/{activeBatch.total_chunks})
              </span>
              <span className={`badge ${activeBatch.status === "rate_limited" ? "warn" : "staged"}`}>
                {activeBatch.status}
              </span>
            </div>
            <div style={{ display: "flex", gap: 4 }}>
              {activeBatch.status === "running" ? (
                <button
                  type="button"
                  className="mini-act"
                  onClick={() => void pauseBatch(activeBatch.id)}
                >
                  Пауза
                </button>
              ) : (
                <button
                  type="button"
                  className="mini-act ok"
                  onClick={() => void resumeBatch(activeBatch.id)}
                >
                  Продолжить
                </button>
              )}
              <button
                type="button"
                className="mini-act no"
                onClick={() => void cancelBatch(activeBatch.id)}
              >
                Отмена
              </button>
            </div>
          </div>
        )}

        {workerSessions.length > 0 ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            {workerSessions.map((w) => (
              <button
                key={w.id}
                type="button"
                className="proj-sublink"
                onClick={() => {
                  setHudOpen(false);
                  void selectSession(w.id);
                }}
                title="Открыть транскрипт чата субагента"
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  ↳ {w.title}
                </span>
                <span className={`badge ${w.status === "running" ? "staged" : w.status === "completed" ? "ok" : ""}`}>
                  {w.status}
                </span>
              </button>
            ))}
          </div>
        ) : (
          !preparing && !activeBatch && <div className="hud-muted">Нет активных воркеров чанков.</div>
        )}
      </div>

      {/* Endpoint & Harness status */}
      <div className="hud-section">
        <div className="hud-row">
          <strong>{activeEndpoint ? activeEndpoint.name : "API / Harness"}</strong>
          <span className={`badge ${activeEndpoint ? "ok" : ""}`}>
            {activeEndpoint ? "OK" : "Не настроен"}
          </span>
        </div>
        <div className="hud-muted">
          {activeEndpoint
            ? `${activeEndpoint.default_model} · встроенный API Endpoint`
            : "Добавьте API Endpoint в Настройках (⚙). Внешние harness'ы — на Этапе 4."}
        </div>
      </div>
    </div>
  );
}
