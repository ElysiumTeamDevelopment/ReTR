import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRetrStore } from "../../store/retr";
import { IconClose } from "../common/Icons";
import { QuotaItemCard, quotaBarClass } from "../hud/QuotasModal";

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

export interface ContextQuotaPopoverProps {
  compact?: boolean;
  testIdPrefix?: string;
}

/**
 * Компактный индикатор контекста текущего чата (`%` или `—`) в поле ввода.
 * По клику открывает карточку заполнения контекста чата (со сжатием `/compact`)
 * и живые лимиты аккаунтов CLI с переходом в окно «Все аккаунты».
 */
export function ContextQuotaPopover({
  compact = false,
  testIdPrefix = "composer-context",
}: ContextQuotaPopoverProps) {
  const sessions = useRetrStore((s) => s.sessions);
  const activeSessionId = useRetrStore((s) => s.activeSessionId);
  const endpoints = useRetrStore((s) => s.endpoints);
  const activeEndpointId = useRetrStore((s) => s.activeEndpointId);
  const endpointModelLimits = useRetrStore((s) => s.endpointModelLimits);
  const harnesses = useRetrStore((s) => s.harnesses);
  const activeHarnessId = useRetrStore((s) => s.activeHarnessId);
  const harnessModels = useRetrStore((s) => s.harnessModels);
  const harnessQuotas = useRetrStore((s) => s.harnessQuotas);
  const harnessQuotasLoading = useRetrStore((s) => s.harnessQuotasLoading);
  const selectedModel = useRetrStore((s) => s.selectedModel);
  const compactingSessionId = useRetrStore((s) => s.compactingSessionId);

  const compactSession = useRetrStore((s) => s.compactSession);
  const loadHarnessQuotas = useRetrStore((s) => s.loadHarnessQuotas);
  const fetchHarnessModels = useRetrStore((s) => s.fetchHarnessModels);
  const setQuotasModalOpen = useRetrStore((s) => s.setQuotasModalOpen);

  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const fetchedRef = useRef<Set<string>>(new Set());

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
  const activeSess = useMemo(
    () => (activeSessionId !== null ? (sessions.find((s) => s.id === activeSessionId) ?? null) : null),
    [sessions, activeSessionId],
  );

  const currentModelId = activeHarness
    ? (selectedModel || activeHarness.default_model || "").trim()
    : (selectedModel || activeEndpoint?.default_model || "").trim();

  const matchedHarnessModel = useMemo(() => {
    if (!activeHarness) return null;
    const list = harnessModels[activeHarness.id] ?? [];
    return (
      list.find(
        (m) =>
          m.id === currentModelId ||
          (m.reasoning_levels?.some((r) => r.model_id_override === currentModelId) ?? false),
      ) ?? null
    );
  }, [activeHarness, harnessModels, currentModelId]);

  const selectedModelContextLimit: number | null = activeHarness
    ? (matchedHarnessModel?.context_limit ?? null)
    : activeEndpoint
      ? (activeEndpoint.context_limit ??
        endpointModelLimits[activeEndpoint.id]?.[currentModelId] ??
        null)
      : null;

  const ctxUsed = activeSess?.context_used ?? 0;
  const sessCtxLimit = activeSess?.context_limit && activeSess.context_limit > 0
    ? activeSess.context_limit
    : null;

  // При неизвестном лимите НЕ подставляем фиктивный 200k — показываем прочерк «—».
  const ctxLimit: number | null =
    selectedModelContextLimit && selectedModelContextLimit > 0
      ? selectedModelContextLimit
      : sessCtxLimit;

  const ctxPct: number | null =
    ctxLimit !== null && ctxLimit > 0
      ? Math.min(100, Math.round((ctxUsed / ctxLimit) * 100))
      : null;

  const updatePosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth || 1200;
    const vh = window.innerHeight || 800;
    const panelW = Math.min(320, Math.max(250, vw - 24));
    const measuredH = panelRef.current?.offsetHeight ?? 280;
    const panelH = Math.min(measuredH || 280, vh - 32);

    let left = rect.right - panelW;
    if (left < 12) left = 12;
    if (left + panelW > vw - 12) left = vw - panelW - 12;

    const spaceAbove = rect.top - 12;
    const spaceBelow = vh - rect.bottom - 12;
    const top =
      spaceAbove >= panelH || spaceAbove >= spaceBelow
        ? Math.max(12, rect.top - panelH - 8)
        : Math.min(vh - panelH - 12, rect.bottom + 8);

    setCoords({ top, left, width: panelW });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition, harnessQuotas.length, harnessQuotasLoading]);

  useEffect(() => {
    if (!open) {
      fetchedRef.current.clear();
      return;
    }
    void loadHarnessQuotas();
    if (
      activeHarness &&
      activeHarness.installed &&
      activeHarness.supports_model_listing &&
      harnessModels[activeHarness.id] === undefined &&
      !fetchedRef.current.has(activeHarness.id)
    ) {
      fetchedRef.current.add(activeHarness.id);
      void fetchHarnessModels(activeHarness.id, { silent: true });
    }
  }, [open, activeHarness, harnessModels, loadHarnessQuotas, fetchHarnessModels]);

  useEffect(() => {
    if (!open) return;
    const onResize = () => updatePosition();
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onResize, true);
    document.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onResize, true);
      document.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, updatePosition]);

  const activeQuota = activeHarness
    ? harnessQuotas.find((q) => q.harness_id === activeHarness.id) ?? null
    : null;
  const hasCliInstalled = harnesses.some((h) => h.installed) || harnessQuotas.length > 0;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`ctx-trigger ${compact ? "compact" : ""} ${open ? "open" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Контекст чата и лимиты аккаунтов"
        title={
          ctxPct !== null && ctxLimit !== null
            ? `Контекст чата: ${ctxPct}% (${fmtTokens(ctxUsed)} / ${fmtTokens(ctxLimit)}). Нажмите для подробностей и лимитов аккаунтов.`
            : "Контекст чата и лимиты аккаунтов (размер окна модели неизвестен)"
        }
        onClick={() => setOpen((v) => !v)}
        data-testid={`${testIdPrefix}-trigger`}
      >
        <i
          className="ctx-gauge"
          style={{ ["--pct" as string]: `${ctxPct ?? 0}%` }}
          aria-hidden="true"
        />
        <span data-testid={`${testIdPrefix}-pct`}>
          {ctxPct !== null ? `${ctxPct}%` : "—"}
        </span>
      </button>

      {open &&
        createPortal(
          <div
            ref={panelRef}
            className="ctx-popover"
            role="dialog"
            aria-label="Контекст чата и лимиты аккаунтов"
            data-testid={`${testIdPrefix}-popover`}
            style={{
              top: coords?.top ?? 120,
              left: coords?.left ?? 24,
              width: coords?.width ?? 304,
            }}
          >
            <div className="ctx-pop-head">
              <strong>Контекст чата</strong>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setOpen(false)}
                aria-label="Закрыть"
              >
                <IconClose size={12} />
              </button>
            </div>

            <div className="ctx-pop-section">
              <div className="bargraph">
                <i
                  className={ctxPct !== null ? quotaBarClass(ctxPct) : ""}
                  style={{ width: `${ctxPct ?? 0}%` }}
                />
              </div>

              <div className="ctx-pop-row">
                <span className="hud-mono" data-testid={`${testIdPrefix}-value`}>
                  {ctxPct !== null && ctxLimit !== null
                    ? `${ctxPct}% · ${fmtTokens(ctxUsed)} / ${fmtTokens(ctxLimit)}`
                    : `${fmtTokens(ctxUsed)} / —`}
                </span>
                {activeSess && !activeHarness && (
                  <button
                    type="button"
                    className="m3-btn ghost sm"
                    disabled={compactingSessionId === activeSess.id}
                    onClick={() => void compactSession(activeSess.id)}
                    title="Сжать историю сессии (/compact)"
                    data-testid={`${testIdPrefix}-compact-btn`}
                  >
                    {compactingSessionId === activeSess.id ? "Сжимаю…" : "Сжать"}
                  </button>
                )}
              </div>

              {activeSess && (
                <div className="hud-muted">
                  Токены: {fmtTokens(activeSess.tokens_in)} in · {fmtTokens(activeSess.tokens_out)} out
                  {(activeSess.cache_read_tokens ?? 0) > 0
                    ? ` · кэш ${fmtTokens(activeSess.cache_read_tokens ?? 0)}`
                    : ""}
                </div>
              )}
            </div>

            {hasCliInstalled && (
              <>
                <div className="ctx-pop-rule" />
                <div className="ctx-pop-section" data-testid={`${testIdPrefix}-quotas-section`}>
                  <div className="ctx-pop-row">
                    <strong>{activeHarness ? "Лимиты аккаунта" : "Лимиты CLI"}</strong>
                    <div className="ctx-pop-actions">
                      <button
                        type="button"
                        className="m3-btn ghost sm"
                        onClick={() => {
                          setOpen(false);
                          setQuotasModalOpen(true);
                        }}
                        data-testid={`${testIdPrefix}-quotas-all-btn`}
                      >
                        Все аккаунты
                      </button>
                      <button
                        type="button"
                        className="mp-icon-btn"
                        disabled={harnessQuotasLoading}
                        title="Обновить лимиты"
                        onClick={() => void loadHarnessQuotas()}
                        data-testid={`${testIdPrefix}-quotas-refresh-btn`}
                      >
                        {harnessQuotasLoading ? "…" : "↻"}
                      </button>
                    </div>
                  </div>

                  {!activeHarness ? (
                    <div className="hud-muted" data-testid={`${testIdPrefix}-quota-api-hint`}>
                      Активен API-профиль — сводка квот CLI доступна в окне «Все аккаунты».
                    </div>
                  ) : activeQuota ? (
                    <div className="hud-quota-list">
                      <QuotaItemCard quota={activeQuota} testIdPrefix={`${testIdPrefix}-quota`} />
                    </div>
                  ) : (
                    <div className="hud-muted" data-testid={`${testIdPrefix}-quota-empty`}>
                      {harnessQuotasLoading
                        ? "Загружаю лимиты CLI…"
                        : activeHarness.kind === "opencode" || activeHarness.kind === "pi"
                          ? "Этот CLI не отдаёт телеметрию лимитов."
                          : "Лимиты появятся после авторизации или первого хода в чате."}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
