import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ApiProtocol, ReasoningMode } from "../../api/types";
import { useRetrStore } from "../../store/retr";
import { buildModelOptions, protocolShortLabel } from "../../utils/endpointModels";

export interface ModelPickerPopoverProps {
  compact?: boolean;
  preferredPlacement?: "top" | "bottom";
  testIdPrefix?: string;
}

const REASONING_OPTIONS: ReadonlyArray<{
  value: ReasoningMode;
  label: string;
  shortLabel: string;
  desc: string;
}> = [
  { value: "auto", label: "Авто", shortLabel: "Авто", desc: "По умолчанию модели" },
  { value: "off", label: "Выкл", shortLabel: "Выкл", desc: "Без размышлений, быстро" },
  { value: "low", label: "Низкий", shortLabel: "Низк.", desc: "Короткое обдумывание" },
  { value: "medium", label: "Средний", shortLabel: "Сред.", desc: "Баланс качества и скорости" },
  { value: "high", label: "Высокий", shortLabel: "Высок.", desc: "Глубокий анализ и правки" },
];

export function reasoningShortLabel(mode: ReasoningMode): string {
  return REASONING_OPTIONS.find((o) => o.value === mode)?.shortLabel ?? "Авто";
}

function protocolReasoningHint(protocol: ApiProtocol): string {
  switch (protocol) {
    case "gemini_native":
      return "Gemini: thinkingConfig";
    case "anthropic":
      return "Anthropic: thinking.budget";
    case "open_ai_compat":
      return "OpenAI: reasoning_effort";
  }
}

function fmtCtx(limit: number | undefined | null): string | null {
  if (!limit || limit <= 0) return null;
  if (limit >= 1_000_000) return `${(limit / 1_000_000).toFixed(limit % 1_000_000 === 0 ? 0 : 1)}M`;
  return `${Math.round(limit / 1000)}k`;
}

export function ModelPickerPopover({
  compact = false,
  preferredPlacement = "top",
  testIdPrefix = "agent-model-picker",
}: ModelPickerPopoverProps) {
  const endpoints = useRetrStore((s) => s.endpoints);
  const activeEndpointId = useRetrStore((s) => s.activeEndpointId);
  const endpointModels = useRetrStore((s) => s.endpointModels);
  const endpointModelLimits = useRetrStore((s) => s.endpointModelLimits);
  const endpointModelsLoading = useRetrStore((s) => s.endpointModelsLoading);
  const endpointModelsError = useRetrStore((s) => s.endpointModelsError);
  const selectedModel = useRetrStore((s) => s.selectedModel);
  const selectedReasoning = useRetrStore((s) => s.selectedReasoning);

  const setActiveEndpoint = useRetrStore((s) => s.setActiveEndpoint);
  const setSelectedModel = useRetrStore((s) => s.setSelectedModel);
  const setEndpointDefaultModel = useRetrStore((s) => s.setEndpointDefaultModel);
  const setSelectedReasoning = useRetrStore((s) => s.setSelectedReasoning);
  const fetchEndpointModels = useRetrStore((s) => s.fetchEndpointModels);
  const setSettingsOpen = useRetrStore((s) => s.setSettingsOpen);

  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [coords, setCoords] = useState<{ top: number; left: number; width: number } | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const activeEp = useMemo(
    () => endpoints.find((e) => e.id === activeEndpointId) ?? endpoints[0] ?? null,
    [endpoints, activeEndpointId],
  );
  const currentModel = selectedModel || activeEp?.default_model || "";
  const currentReasoning: ReasoningMode = selectedReasoning ?? activeEp?.reasoning ?? "auto";

  const allModels = useMemo(() => {
    if (!activeEp) return [];
    return buildModelOptions(
      activeEp.protocol,
      endpointModels[activeEp.id],
      currentModel,
      activeEp.default_model,
    );
  }, [activeEp, endpointModels, currentModel]);

  const filteredModels = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allModels;
    return allModels.filter((m) => m.toLowerCase().includes(q));
  }, [allModels, search]);

  const updatePosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth || 1200;
    const vh = window.innerHeight || 800;
    const panelW = Math.min(680, Math.max(320, vw - 24));
    const panelH = Math.min(340, Math.max(240, vh - 48));

    let left = rect.left;
    if (left + panelW > vw - 12) {
      left = vw - panelW - 12;
    }
    if (left < 12) {
      left = 12;
    }

    const spaceAbove = rect.top - 12;
    const spaceBelow = vh - rect.bottom - 12;
    let top: number;
    if (preferredPlacement === "bottom") {
      if (spaceBelow >= panelH || spaceBelow >= spaceAbove) {
        top = Math.min(vh - panelH - 12, rect.bottom + 8);
      } else {
        top = Math.max(12, rect.top - panelH - 8);
      }
    } else if (spaceAbove >= panelH || spaceAbove >= spaceBelow) {
      top = Math.max(12, rect.top - panelH - 8);
    } else {
      top = Math.min(vh - panelH - 12, rect.bottom + 8);
    }

    setCoords({ top, left, width: panelW });
  }, [preferredPlacement]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onResizeOrScroll = () => updatePosition();
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener("resize", onResizeOrScroll);
    window.addEventListener("scroll", onResizeOrScroll, true);
    document.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("resize", onResizeOrScroll);
      window.removeEventListener("scroll", onResizeOrScroll, true);
      document.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, updatePosition]);

  const handleSelectModel = (model: string) => {
    if (!activeEp) return;
    const trimmed = model.trim();
    if (!trimmed) return;
    setSelectedModel(trimmed);
    void setEndpointDefaultModel(activeEp.id, trimmed);
  };

  if (endpoints.length === 0 || !activeEp) {
    return (
      <button
        type="button"
        className="drv-chip"
        style={compact ? { fontSize: 10.5 } : undefined}
        onClick={() => setSettingsOpen(true)}
        data-testid={`${testIdPrefix}-setup-btn`}
      >
        + Настроить API Endpoint
      </button>
    );
  }

  const isLoading = Boolean(endpointModelsLoading[activeEp.id]);
  const modelsErr = endpointModelsError[activeEp.id] ?? null;
  const limitsMap = endpointModelLimits[activeEp.id] ?? {};
  const trimmedSearch = search.trim();
  const hasExactMatch =
    trimmedSearch.length > 0 &&
    allModels.some((m) => m.toLowerCase() === trimmedSearch.toLowerCase());

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`model-picker-trigger ${compact ? "compact" : ""} ${open ? "open" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Выбрать эндпоинт, модель и уровень размышлений"
        title={`${activeEp.name} · ${currentModel} · Размышления: ${reasoningShortLabel(currentReasoning)}`}
        onClick={() => {
          setOpen((v) => !v);
          setSearch("");
        }}
        data-testid={`${testIdPrefix}-trigger`}
      >
        {!compact && <span className="mp-trig-ep">{activeEp.name}</span>}
        {!compact && <span className="mp-trig-sep">·</span>}
        <span className="mp-trig-model">{currentModel || "Выбрать модель"}</span>
        <span
          className={`mp-trig-reason ${currentReasoning !== "auto" ? "custom" : ""}`}
          data-testid={`${testIdPrefix}-reasoning-badge`}
        >
          {reasoningShortLabel(currentReasoning)}
        </span>
        <span className="mp-trig-caret" aria-hidden="true">
          {open ? "▴" : "▾"}
        </span>
      </button>

      {open &&
        createPortal(
          <div
            ref={panelRef}
            className="model-picker-popover"
            role="dialog"
            aria-label="Выбор эндпоинта, модели и уровня размышлений"
            data-testid={`${testIdPrefix}-popover`}
            style={{
              top: coords?.top ?? 120,
              left: coords?.left ?? 24,
              width: coords?.width ?? 640,
            }}
          >
            {/* Left column: Endpoints */}
            <div className="mp-col mp-col-endpoints">
              <div className="mp-col-head">
                <span>Эндпоинты</span>
                <button
                  type="button"
                  className="mp-icon-btn"
                  title="Настроить API Endpoints"
                  onClick={() => {
                    setOpen(false);
                    setSettingsOpen(true);
                  }}
                >
                  ⚙
                </button>
              </div>
              <div className="mp-col-list" role="listbox" aria-label="Список эндпоинтов">
                {endpoints.map((ep) => {
                  const isActive = ep.id === activeEp.id;
                  return (
                    <button
                      key={ep.id}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      className={`mp-item ${isActive ? "active" : ""}`}
                      onClick={() => {
                        setSearch("");
                        void setActiveEndpoint(ep.id);
                      }}
                      data-testid={`mp-endpoint-${ep.id}`}
                    >
                      <span className="mp-item-main">
                        <span className={`mp-dot ${isActive ? "on" : ""}`} />
                        <span className="mp-item-title">{ep.name}</span>
                      </span>
                      <span className="mp-item-meta">{protocolShortLabel(ep.protocol)}</span>
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                className="mp-footer-btn"
                onClick={() => {
                  setOpen(false);
                  setSettingsOpen(true);
                }}
              >
                + Добавить эндпоинт
              </button>
            </div>

            {/* Center column: Models of selected endpoint */}
            <div className="mp-col mp-col-models">
              <div className="mp-col-head">
                <span>
                  Модели <span className="mp-count">({filteredModels.length})</span>
                </span>
                <button
                  type="button"
                  className="mp-icon-btn"
                  disabled={isLoading}
                  title="Обновить список моделей с API"
                  onClick={() => void fetchEndpointModels(activeEp.id)}
                  data-testid="mp-refresh-models-btn"
                >
                  {isLoading ? "…" : "↻"}
                </button>
              </div>
              <div className="mp-search-wrap">
                <input
                  type="text"
                  className="mp-search-input"
                  placeholder="Поиск или ID модели…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && trimmedSearch) {
                      e.preventDefault();
                      handleSelectModel(filteredModels[0] ?? trimmedSearch);
                    }
                  }}
                  data-testid="mp-model-search"
                />
              </div>
              {modelsErr && (
                <div className="mp-err-hint" title={modelsErr}>
                  {modelsErr}
                </div>
              )}
              <div className="mp-col-list" role="listbox" aria-label="Список моделей">
                {trimmedSearch && !hasExactMatch && (
                  <button
                    type="button"
                    className="mp-item mp-item-custom"
                    onClick={() => handleSelectModel(trimmedSearch)}
                    data-testid="mp-model-custom"
                  >
                    <span className="mp-item-title">Использовать «{trimmedSearch}»</span>
                    <span className="mp-item-meta">своя</span>
                  </button>
                )}
                {filteredModels.map((m) => {
                  const isSelected = m === currentModel;
                  const ctxLabel = fmtCtx(limitsMap[m]);
                  return (
                    <button
                      key={m}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      className={`mp-item ${isSelected ? "active" : ""}`}
                      onClick={() => handleSelectModel(m)}
                      data-testid={`mp-model-${m}`}
                    >
                      <span className="mp-item-title mp-mono">{m}</span>
                      <span className="mp-item-right">
                        {ctxLabel && <span className="mp-ctx-tag">{ctxLabel}</span>}
                        {isSelected && <span className="mp-check">✓</span>}
                      </span>
                    </button>
                  );
                })}
                {filteredModels.length === 0 && !trimmedSearch && (
                  <div className="mp-empty">Нажмите ↻, чтобы загрузить модели с API</div>
                )}
              </div>
            </div>

            {/* Right column: Reasoning / Thinking level */}
            <div className="mp-col mp-col-reasoning">
              <div className="mp-col-head">
                <span>Размышления</span>
              </div>
              <div className="mp-col-list" role="listbox" aria-label="Уровень размышлений">
                {REASONING_OPTIONS.map((opt) => {
                  const isSelected = currentReasoning === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      className={`mp-reason-item ${isSelected ? "active" : ""}`}
                      onClick={() => void setSelectedReasoning(opt.value)}
                      data-testid={`mp-reasoning-${opt.value}`}
                    >
                      <div className="mp-reason-top">
                        <strong>{opt.label}</strong>
                        {isSelected && <span className="mp-check">✓</span>}
                      </div>
                      <span className="mp-reason-desc">{opt.desc}</span>
                    </button>
                  );
                })}
              </div>
              <div className="mp-proto-hint">{protocolReasoningHint(activeEp.protocol)}</div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
