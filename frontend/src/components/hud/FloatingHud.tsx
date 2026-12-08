import { useEffect, useMemo, useRef } from "react";
import { useRetrStore } from "../../store/retr";
import { reasoningShortLabel } from "../agent/ModelPickerPopover";
import { IconBook, IconExternal, IconHistory, IconSync } from "../common/Icons";

function fmtTokens(n: number): string {
  if (n >= 1_000_000) {
    const m = n / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
  }
  if (n >= 1_000) {
    const k = n / 1_000;
    return `${k >= 100 || Number.isInteger(k) ? Math.round(k) : k.toFixed(1)}k`;
  }
  return String(n);
}

function fmtResetCountdown(resetsAt: number | null | undefined): string | null {
  if (!resetsAt || resetsAt <= 0) return null;
  const diffSec = resetsAt - Math.floor(Date.now() / 1000);
  if (diffSec <= 60) return "скоро";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `через ${mins}м`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) return remMins > 0 ? `через ${hours}ч ${remMins}м` : `через ${hours}ч`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `через ${days}д ${remHours}ч` : `через ${days}д`;
}

function quotaBarClass(pct: number): string {
  if (pct >= 90) return "err";
  if (pct >= 75) return "warn";
  return "";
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
  const endpointModelLimits = useRetrStore((s) => s.endpointModelLimits);
  const harnesses = useRetrStore((s) => s.harnesses);
  const activeHarnessId = useRetrStore((s) => s.activeHarnessId);
  const harnessModels = useRetrStore((s) => s.harnessModels);
  const harnessQuotas = useRetrStore((s) => s.harnessQuotas);
  const harnessQuotasLoading = useRetrStore((s) => s.harnessQuotasLoading);
  const selectedModel = useRetrStore((s) => s.selectedModel);
  const selectedReasoning = useRetrStore((s) => s.selectedReasoning);

  const setHudOpen = useRetrStore((s) => s.setHudOpen);
  const setUiMode = useRetrStore((s) => s.setUiMode);
  const setBibleDrawerOpen = useRetrStore((s) => s.setBibleDrawerOpen);
  const setWorkbenchTab = useRetrStore((s) => s.setWorkbenchTab);
  const openInExplorer = useRetrStore((s) => s.openInExplorer);
  const exportTl = useRetrStore((s) => s.exportTl);
  const selectSession = useRetrStore((s) => s.selectSession);
  const compactSession = useRetrStore((s) => s.compactSession);
  const compactingSessionId = useRetrStore((s) => s.compactingSessionId);
  const loadHarnessQuotas = useRetrStore((s) => s.loadHarnessQuotas);
  const fetchHarnessModels = useRetrStore((s) => s.fetchHarnessModels);
  const pauseBatch = useRetrStore((s) => s.pauseBatch);
  const resumeBatch = useRetrStore((s) => s.resumeBatch);
  const cancelBatch = useRetrStore((s) => s.cancelBatch);

  const ref = useRef<HTMLDivElement>(null);

  const activeHarness = useMemo(
    () => (activeHarnessId ? (harnesses.find((h) => h.id === activeHarnessId) ?? null) : null),
    [harnesses, activeHarnessId],
  );
  const activeEndpoint = useMemo(
    () =>
      activeHarness
        ? null
        : (endpoints.find((e) => e.id === activeEndpointId) ?? endpoints[0] ?? null),
    [activeHarness, endpoints, activeEndpointId],
  );

  useEffect(() => {
    if (!hudOpen) return;
    void loadHarnessQuotas();
    if (
      activeHarness &&
      activeHarness.installed &&
      activeHarness.supports_model_listing &&
      !(harnessModels[activeHarness.id]?.length)
    ) {
      void fetchHarnessModels(activeHarness.id, { silent: true });
    }
  }, [hudOpen, activeHarness, harnessModels, loadHarnessQuotas, fetchHarnessModels]);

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
  const currentModelId = activeHarness
    ? (selectedModel || activeHarness.default_model || "").trim()
    : (selectedModel || activeEndpoint?.default_model || "").trim();

  const matchedHarnessModel = activeHarness
    ? (harnessModels[activeHarness.id] ?? []).find(
        (m) =>
          m.id === currentModelId ||
          (m.reasoning_levels?.some((r) => r.model_id_override === currentModelId) ?? false),
      ) ?? null
    : null;

  // Подстраиваем контекстное окно под реально выбранную модель (Harness или API Endpoint)
  const selectedModelContextLimit = activeHarness
    ? (matchedHarnessModel?.context_limit ??
      (harnessModels[activeHarness.id]?.[0]?.context_limit ?? null))
    : activeEndpoint
      ? (activeEndpoint.context_limit ??
        endpointModelLimits[activeEndpoint.id]?.[currentModelId] ??
        null)
      : null;

  const ctxUsed = activeSess?.context_used ?? 0;
  const sessCtxLimit = activeSess?.context_limit ?? 0;
  const ctxLimit =
    ctxUsed > 0 && sessCtxLimit > 0 && sessCtxLimit !== 200_000
      ? sessCtxLimit
      : (selectedModelContextLimit ?? (sessCtxLimit > 0 ? sessCtxLimit : 200_000));
  const ctxPct = ctxLimit > 0 ? Math.min(100, Math.round((ctxUsed / ctxLimit) * 100)) : 0;

  const workerSessions = sessions.filter((s) => s.kind !== "main").slice(0, 5);
  const activeWorkersCount = workerSessions.filter((s) => s.status === "running").length;
  const activeBatch = batchJobs.find((j) =>
    ["running", "paused", "rate_limited"].includes(j.status),
  );

  const prepPct =
    preparing && preparing.total > 0
      ? Math.min(100, Math.round((preparing.done / preparing.total) * 100))
      : 0;

  const activeDisplayModel = activeHarness
    ? matchedHarnessModel?.display_name || currentModelId || "По умолчанию CLI"
    : currentModelId || "Модель не выбрана";

  return (
    <div
      className="hud-popover"
      ref={ref}
      role="dialog"
      aria-label="ReTR HUD"
      data-testid="floating-hud"
    >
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

      {/* Context window telemetry (adapts to selected model!) */}
      <div className="hud-section" data-testid="hud-context-section">
        <div className="hud-row">
          <strong style={{ whiteSpace: "nowrap" }}>Контекст</strong>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
            <span className="hud-mono" style={{ whiteSpace: "nowrap" }} data-testid="hud-ctx-value">
              {fmtTokens(ctxUsed)} / {fmtTokens(ctxLimit)} ({ctxPct}%)
            </span>
            {activeSess && !activeHarness && (
              <button
                type="button"
                className="m3-btn ghost sm"
                style={{ padding: "1px 6px", fontSize: 10.5 }}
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
          <span
            className={quotaBarClass(ctxPct)}
            style={{ width: `${ctxPct}%` }}
          />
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

      {/* Account Quotas / Rate Limits */}
      {(harnessQuotas.length > 0 || harnesses.some((h) => h.installed)) && (
        <div className="hud-section" data-testid="hud-quotas-section">
          <div className="hud-row">
            <strong>Лимиты аккаунтов</strong>
            <button
              type="button"
              className="mp-icon-btn"
              disabled={harnessQuotasLoading}
              title="Обновить лимиты аккаунтов"
              onClick={() => void loadHarnessQuotas()}
              data-testid="hud-quotas-refresh-btn"
            >
              {harnessQuotasLoading ? "…" : "↻"}
            </button>
          </div>
          {harnessQuotas.length === 0 ? (
            <div className="hud-muted">
              {harnessQuotasLoading
                ? "Загружаю лимиты CLI…"
                : "Лимиты появятся после первого хода в Codex / Claude / agy."}
            </div>
          ) : (
            <div className="hud-quota-list">
              {harnessQuotas.map((q) => (
                <div
                  key={q.harness_id}
                  className="hud-quota-item"
                  data-testid={`hud-quota-${q.harness_id}`}
                >
                  <div className="hud-row">
                    <span className="hud-quota-name">{q.harness_name}</span>
                    {q.plan && <span className="badge ok">{q.plan}</span>}
                  </div>
                  {q.windows.map((w, idx) => {
                    const pct =
                      w.used_percent !== null && w.used_percent !== undefined
                        ? Math.round(w.used_percent)
                        : null;
                    const resetStr = fmtResetCountdown(w.resets_at);
                    return (
                      <div key={`${q.harness_id}-${idx}`} className="hud-quota-win">
                        <div className="hud-row">
                          <span className="hud-muted">{w.label}</span>
                          <span className="hud-mono">
                            {pct !== null ? `${pct}%` : (w.detail ?? "—")}
                            {resetStr ? ` · ${resetStr}` : ""}
                          </span>
                        </div>
                        {pct !== null && (
                          <div className="mini-bar">
                            <span
                              className={quotaBarClass(pct)}
                              style={{ width: `${Math.min(100, pct)}%` }}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {q.note && <div className="hud-muted">{q.note}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Subagents & Batch */}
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
              <span
                className={`badge ${activeBatch.status === "rate_limited" ? "warn" : "staged"}`}
              >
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
                title="Открыть транскрипт воркера или субагента"
              >
                <span
                  style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                >
                  ↳ {w.title}
                </span>
                <span
                  className={`badge ${w.status === "running" ? "staged" : w.status === "completed" ? "ok" : ""}`}
                >
                  {w.status}
                </span>
              </button>
            ))}
          </div>
        ) : (
          !preparing && !activeBatch && <div className="hud-muted">Нет активных задач.</div>
        )}
      </div>

      {/* Active Source: External CLI Harness OR API Endpoint */}
      <div className="hud-section" data-testid="hud-active-source">
        {activeHarness ? (
          <>
            <div className="hud-row">
              <span style={{ display: "inline-flex", alignItems: "center", gap: 5, minWidth: 0 }}>
                <span className="mp-trig-badge">CLI</span>
                <strong
                  style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                >
                  {activeHarness.name}
                </strong>
              </span>
              <span className={`badge ${activeHarness.installed ? "ok" : "warn"}`}>
                {activeHarness.installed
                  ? activeHarness.version
                    ? `v${activeHarness.version}`
                    : "OK"
                  : "Нет"}
              </span>
            </div>
            <div className="hud-muted">
              {activeDisplayModel} · {reasoningShortLabel(selectedReasoning)} ·{" "}
              {activeHarness.strict_isolation ? "изоляция" : "свободный"}
            </div>
          </>
        ) : activeEndpoint ? (
          <>
            <div className="hud-row">
              <strong>{activeEndpoint.name}</strong>
              <span className="badge ok">API</span>
            </div>
            <div className="hud-muted">
              {activeDisplayModel} · {reasoningShortLabel(selectedReasoning)}
            </div>
          </>
        ) : (
          <>
            <div className="hud-row">
              <strong>Источник не выбран</strong>
              <span className="badge">Нет</span>
            </div>
            <div className="hud-muted">
              Выберите API Endpoint или внешний CLI Harness в селекторе.
            </div>
          </>
        )}
      </div>
    </div>
  );
}
