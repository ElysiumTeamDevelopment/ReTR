import { useEffect, useState } from "react";
import { api } from "../../api/ipc";
import type {
  AboutOk,
  ApiEndpoint,
  ApiEndpointInfo,
  ApiProtocol,
  DriverKind,
  HarnessDetectedInfo,
  HarnessModelInfo,
  ModelSlot,
  ReasoningMode,
} from "../../api/types";
import { useRetrStore } from "../../store/retr";
import { useSettingsStore } from "../../store/settings";
import { normalizeTheme, type Theme } from "../../theme";
import { checkForUpdatesInteractive } from "../../updates";
import {
  buildModelOptions,
  ENDPOINT_PRESETS,
  protocolShortLabel,
} from "../../utils/endpointModels";
import { DEFAULT_LOGO_VARIANT, LOGO_VARIANTS, RetrLogo } from "../brand/RetrLogo";
import { IconClose, IconPlus, IconTrash } from "../common/Icons";

type SettingsTab = "endpoints" | "agent" | "appearance" | "project" | "harnesses";

const SETTINGS_TABS: ReadonlyArray<{ id: SettingsTab; label: string; desc: string }> = [
  { id: "endpoints", label: "API Endpoints", desc: "Ключи, URL и модели" },
  { id: "agent", label: "Агент и контекст", desc: "Шаги, кэш, автосжатие" },
  { id: "appearance", label: "Оформление", desc: "Тема, масштаб, логотип" },
  { id: "project", label: "Проект и Ren'Py", desc: "Папка tl, экспорт, о ReTR" },
  { id: "harnesses", label: "Внешние Harness'ы", desc: "CLI / ACP · MCP" },
];

function driverKindLabel(kind: DriverKind): string {
  switch (kind) {
    case "acp":
      return "ACP";
    case "claude_code":
      return "Claude CLI";
    case "codex":
      return "Codex CLI";
    case "pi_rpc":
      return "pi CLI";
    default:
      return "API";
  }
}

const THEME_OPTIONS: ReadonlyArray<{ id: Theme; label: string; swatch: string }> = [
  { id: "graphite", label: "Graphite", swatch: "#141417" },
  { id: "obsidian", label: "Obsidian", swatch: "#12151a" },
  { id: "light", label: "Paper", swatch: "#eceef2" },
  { id: "system", label: "System", swatch: "linear-gradient(135deg, #141417 50%, #eceef2 50%)" },
];

const REASONING_LABELS: Record<ReasoningMode, string> = {
  auto: "Авто",
  off: "Выкл",
  minimal: "Минимальный",
  low: "Низкий",
  medium: "Средний",
  high: "Высокий",
  xhigh: "Очень высокий (xhigh)",
  max: "Максимум (max)",
  ultra: "Ультра (ultra)",
};

const ALL_SLOT_REASONING_MODES: ReadonlyArray<ReasoningMode> = [
  "auto",
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "ultra",
];

function matchHarnessSlotModel(
  models: HarnessModelInfo[],
  modelId: string | null | undefined,
): { model: HarnessModelInfo; variantReasoning: ReasoningMode | null } | null {
  if (!modelId) return null;
  for (const m of models) {
    if (m.id === modelId) return { model: m, variantReasoning: null };
    const hit = m.reasoning_levels?.find((r) => r.model_id_override === modelId);
    if (hit) return { model: m, variantReasoning: hit.value };
  }
  return null;
}

function fmtCtx(limit: number | undefined | null): string | null {
  if (!limit || limit <= 0) return null;
  if (limit >= 1_000_000) return `${(limit / 1_000_000).toFixed(limit % 1_000_000 === 0 ? 0 : 1)}M`;
  return `${Math.round(limit / 1000)}k`;
}

export function SettingsDrawer() {
  const open = useRetrStore((s) => s.settingsOpen);
  const setOpen = useRetrStore((s) => s.setSettingsOpen);
  const endpoints = useRetrStore((s) => s.endpoints);
  const activeEndpointId = useRetrStore((s) => s.activeEndpointId);
  const endpointModels = useRetrStore((s) => s.endpointModels);
  const endpointModelLimits = useRetrStore((s) => s.endpointModelLimits);
  const endpointModelsLoading = useRetrStore((s) => s.endpointModelsLoading);
  const endpointModelsError = useRetrStore((s) => s.endpointModelsError);
  const loadEndpoints = useRetrStore((s) => s.loadEndpoints);
  const upsertEndpoint = useRetrStore((s) => s.upsertEndpoint);
  const deleteEndpoint = useRetrStore((s) => s.deleteEndpoint);
  const setActiveEndpoint = useRetrStore((s) => s.setActiveEndpoint);
  const fetchEndpointModels = useRetrStore((s) => s.fetchEndpointModels);
  const probeEndpointModels = useRetrStore((s) => s.probeEndpointModels);
  const setEndpointDefaultModel = useRetrStore((s) => s.setEndpointDefaultModel);

  const harnesses = useRetrStore((s) => s.harnesses);
  const activeHarnessId = useRetrStore((s) => s.activeHarnessId);
  const harnessesLoading = useRetrStore((s) => s.harnessesLoading);
  const harnessModels = useRetrStore((s) => s.harnessModels);
  const harnessModelsLoading = useRetrStore((s) => s.harnessModelsLoading);
  const harnessModelsError = useRetrStore((s) => s.harnessModelsError);
  const loadHarnesses = useRetrStore((s) => s.loadHarnesses);
  const setActiveHarness = useRetrStore((s) => s.setActiveHarness);
  const upsertHarness = useRetrStore((s) => s.upsertHarness);
  const fetchHarnessModels = useRetrStore((s) => s.fetchHarnessModels);
  const setHarnessDefaultModel = useRetrStore((s) => s.setHarnessDefaultModel);

  const settings = useSettingsStore((s) => s.settings);
  const setPatch = useSettingsStore((s) => s.setPatch);

  const [tab, setTab] = useState<SettingsTab>("endpoints");
  const [about, setAbout] = useState<AboutOk | null>(null);
  const [tlLangDraft, setTlLangDraft] = useState("russian");
  const [maxTurnsDraft, setMaxTurnsDraft] = useState("200");
  const [compactPctDraft, setCompactPctDraft] = useState(80);

  // Add/edit endpoint form
  const [epFormOpen, setEpFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingHasKey, setEditingHasKey] = useState(false);
  const [epName, setEpName] = useState("");
  const [epProtocol, setEpProtocol] = useState<ApiProtocol>("gemini_native");
  const [epUrl, setEpUrl] = useState("");
  const [epModel, setEpModel] = useState("");
  const [epReasoning, setEpReasoning] = useState<ReasoningMode>("auto");
  const [epKey, setEpKey] = useState("");
  const [epCtxOverride, setEpCtxOverride] = useState("");
  const [customModelMode, setCustomModelMode] = useState(false);
  const [probeModels, setProbeModels] = useState<string[]>([]);
  const [probeLoading, setProbeLoading] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [probeCount, setProbeCount] = useState<number | null>(null);

  // Expanded searchable model picker per saved endpoint card
  const [expandedModelsEpId, setExpandedModelsEpId] = useState<string | null>(null);
  const [modelSearch, setModelSearch] = useState("");

  // External harness inline editor & models panel
  const [editingHarnessId, setEditingHarnessId] = useState<string | null>(null);
  const [hBinaryDraft, setHBinaryDraft] = useState("");
  const [hModelDraft, setHModelDraft] = useState("");
  const [hExtraArgsDraft, setHExtraArgsDraft] = useState("");
  const [hStrictDraft, setHStrictDraft] = useState(true);
  const [expandedModelsHarnessId, setExpandedModelsHarnessId] = useState<string | null>(null);
  const [harnessModelSearch, setHarnessModelSearch] = useState("");

  useEffect(() => {
    if (!open) return;
    if (settings) {
      setTlLangDraft(settings.default_tl_language || "russian");
      setMaxTurnsDraft(String(settings.agent_max_tool_turns ?? 200));
      setCompactPctDraft(settings.auto_compact_threshold_pct ?? 80);
    }
    void loadEndpoints();
    void loadHarnesses();
    void api.appAbout().then(setAbout).catch(() => {});
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, settings, setOpen, loadEndpoints, loadHarnesses]);

  useEffect(() => {
    if (!open || tab !== "agent" || !settings) return;
    const slotHarnessIds = [
      settings.subagent_fast_slot?.harness_id,
      settings.subagent_strong_slot?.harness_id,
    ].filter((id): id is string => Boolean(id));
    for (const hid of slotHarnessIds) {
      const h = harnesses.find((x) => x.id === hid);
      if (
        h?.installed &&
        h.supports_model_listing &&
        !harnessModels[hid] &&
        !harnessModelsLoading[hid]
      ) {
        void fetchHarnessModels(hid);
      }
    }
  }, [open, tab, settings, harnesses, harnessModels, harnessModelsLoading, fetchHarnessModels]);

  if (!open || !settings) return null;

  const currentTheme = normalizeTheme(settings.theme);
  const currentDensity = settings.ui_density === "compact" ? "compact" : "comfortable";
  const currentLogo = settings.logo_variant || DEFAULT_LOGO_VARIANT;

  const resetFormState = () => {
    setEditingId(null);
    setEditingHasKey(false);
    setCustomModelMode(false);
    setEpReasoning("auto");
    setEpCtxOverride("");
    setProbeModels([]);
    setProbeError(null);
    setProbeCount(null);
    setProbeLoading(false);
  };

  const applyPreset = (p: (typeof ENDPOINT_PRESETS)[number]) => {
    resetFormState();
    setEpName(p.label);
    setEpProtocol(p.protocol);
    setEpUrl(p.base_url);
    setEpModel(p.default_model);
    setEpKey("");
    setEpFormOpen(true);
  };

  const openEditEndpoint = (ep: ApiEndpointInfo) => {
    resetFormState();
    setEditingId(ep.id);
    setEditingHasKey(ep.key_present);
    setEpName(ep.name);
    setEpProtocol(ep.protocol);
    setEpUrl(ep.base_url);
    setEpModel(ep.default_model);
    setEpReasoning(ep.reasoning ?? "auto");
    setEpCtxOverride(ep.context_limit ? String(ep.context_limit) : "");
    setEpKey("");
    const cached = endpointModels[ep.id] ?? [];
    setProbeModels(cached);
    if (cached.length > 0) setProbeCount(cached.length);
    setEpFormOpen(true);
  };

  const handleProbeFormModels = async () => {
    setProbeLoading(true);
    setProbeError(null);
    const res = await probeEndpointModels({
      protocol: epProtocol,
      baseUrl: epUrl.trim(),
      apiKey: epKey.trim() || null,
      endpointId: editingId,
    });
    setProbeLoading(false);
    if (res.error) {
      setProbeError(res.error);
      return;
    }
    setProbeModels(res.models);
    setProbeCount(res.models.length);
    if (res.models.length > 0 && (!epModel.trim() || epModel === "default")) {
      setEpModel(res.models[0]);
    }
    setCustomModelMode(false);
  };

  const handleSaveEndpoint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!epName.trim() || !epUrl.trim()) return;
    const slug =
      epName
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || `ep-${Date.now()}`;
    const id =
      editingId ??
      (endpoints.some((x) => x.id === slug) ? `${slug}-${Date.now() % 1000}` : slug);
    const fallbackModel = buildModelOptions(epProtocol, probeModels, epModel)[0] ?? "default";
    const parsedCtx = Number.parseInt(epCtxOverride.trim(), 10);
    const payload: ApiEndpoint = {
      id,
      name: epName.trim(),
      protocol: epProtocol,
      base_url: epUrl.trim(),
      default_model: epModel.trim() || fallbackModel,
      reasoning: epReasoning,
      max_concurrency: 2,
      request_delay_ms: 150,
      context_limit: Number.isFinite(parsedCtx) && parsedCtx > 0 ? parsedCtx : null,
    };
    const ok = await upsertEndpoint(payload, epKey.trim() || null);
    if (ok) {
      setEpFormOpen(false);
      setEpKey("");
      resetFormState();
    }
  };

  const handleCardModelsClick = async (ep: ApiEndpointInfo) => {
    setModelSearch("");
    if (expandedModelsEpId === ep.id && (endpointModels[ep.id]?.length ?? 0) > 0) {
      setExpandedModelsEpId(null);
      return;
    }
    setExpandedModelsEpId(ep.id);
    await fetchEndpointModels(ep.id);
  };

  const openEditHarness = (h: HarnessDetectedInfo) => {
    if (editingHarnessId === h.id) {
      setEditingHarnessId(null);
      return;
    }
    setEditingHarnessId(h.id);
    setHBinaryDraft(h.binary_override ?? "");
    setHModelDraft(h.default_model ?? "");
    setHExtraArgsDraft(h.extra_args.join(" "));
    setHStrictDraft(h.strict_isolation);
  };

  const handleSaveHarness = async (h: HarnessDetectedInfo, e: React.FormEvent) => {
    e.preventDefault();
    const extraArgs = hExtraArgsDraft
      .trim()
      .split(/\s+/)
      .filter((s) => s.length > 0);
    const ok = await upsertHarness({
      id: h.id,
      name: h.name,
      driver_kind: h.driver_kind,
      binary_override: hBinaryDraft.trim() || null,
      default_model: hModelDraft.trim(),
      reasoning: h.reasoning,
      extra_args: extraArgs,
      strict_isolation: hStrictDraft,
    });
    if (ok) {
      setEditingHarnessId(null);
    }
  };

  const handleHarnessModelsClick = async (h: HarnessDetectedInfo) => {
    setHarnessModelSearch("");
    if (expandedModelsHarnessId === h.id && (harnessModels[h.id]?.length ?? 0) > 0) {
      setExpandedModelsHarnessId(null);
      return;
    }
    setExpandedModelsHarnessId(h.id);
    await fetchHarnessModels(h.id);
  };

  const formModelOptions = buildModelOptions(epProtocol, probeModels, epModel);

  return (
    <div
      className="settings-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <section
        className="settings-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Настройки ReTR"
        data-testid="settings-drawer"
      >
        <div className="settings-modal-head">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <RetrLogo variant={currentLogo} size={22} />
            <div>
              <div className="drawer-title">Настройки ReTR</div>
              <div className="hud-muted">Подключения, агент, оформление и параметры проекта</div>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setOpen(false)}
            aria-label="Закрыть настройки"
          >
            <IconClose size={14} />
          </button>
        </div>

        <div className="settings-modal-body">
          {/* Left Tab Navigation */}
          <nav className="settings-nav" role="tablist" aria-label="Разделы настроек">
            {SETTINGS_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                className={`settings-nav-item ${tab === t.id ? "active" : ""}`}
                onClick={() => setTab(t.id)}
                data-testid={`settings-tab-${t.id}`}
              >
                <span className="settings-nav-label">{t.label}</span>
                <span className="settings-nav-desc">{t.desc}</span>
              </button>
            ))}
          </nav>

          {/* Right Content Pane */}
          <div className="settings-pane">
            {tab === "endpoints" && (
              <section className="set-section">
                <div className="hud-row">
                  <span className="set-section-title">API Endpoints (Агент и Батч)</span>
                  <button
                    type="button"
                    className="m3-btn tonal sm"
                    onClick={() => {
                      if (epFormOpen) {
                        setEpFormOpen(false);
                        resetFormState();
                      } else {
                        applyPreset(ENDPOINT_PRESETS[0]);
                      }
                    }}
                    data-testid="add-endpoint-btn"
                  >
                    <IconPlus size={12} /> Добавить
                  </button>
                </div>

                <div className="chip-row">
                  {ENDPOINT_PRESETS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      className="filter-chip"
                      onClick={() => applyPreset(p)}
                    >
                      + {p.label}
                    </button>
                  ))}
                </div>

                {epFormOpen && (
                  <form className="bible-form" onSubmit={(e) => void handleSaveEndpoint(e)}>
                    <div className="hud-row">
                      <strong>
                        {editingId ? "Редактирование эндпоинта" : "Новый API Endpoint"}
                      </strong>
                      <span className="hud-muted">{protocolShortLabel(epProtocol)}</span>
                    </div>
                    <div className="form-grid-2">
                      <input
                        className="m3-input"
                        placeholder="Название (напр. Google Gemini)"
                        value={epName}
                        onChange={(e) => setEpName(e.target.value)}
                        required
                      />
                      <select
                        className="m3-select"
                        value={epProtocol}
                        onChange={(e) => {
                          const nextProto = e.target.value as ApiProtocol;
                          setEpProtocol(nextProto);
                          setProbeModels([]);
                          setProbeCount(null);
                          setProbeError(null);
                          const matched = ENDPOINT_PRESETS.find((p) => p.protocol === nextProto);
                          if (matched && !editingId) {
                            setEpUrl(matched.base_url);
                            setEpModel(matched.default_model);
                          }
                        }}
                      >
                        <option value="gemini_native">Google Gemini Native</option>
                        <option value="open_ai_compat">OpenAI-compatible</option>
                        <option value="anthropic">Anthropic Messages</option>
                      </select>
                    </div>
                    <input
                      className="m3-input"
                      placeholder="Base URL (напр. https://generativelanguage.googleapis.com/v1beta)"
                      value={epUrl}
                      onChange={(e) => setEpUrl(e.target.value)}
                      required
                    />
                    <div className="form-grid-2">
                      <input
                        className="m3-input"
                        type="password"
                        placeholder={
                          editingHasKey
                            ? "Ключ сохранён (введите новый для замены)"
                            : "API-ключ (OS Keyring; пусто для Ollama)"
                        }
                        value={epKey}
                        onChange={(e) => setEpKey(e.target.value)}
                      />
                      <input
                        className="m3-input"
                        type="number"
                        min={4096}
                        step={1024}
                        placeholder="Окно контекста (авто из API)"
                        title="Оставьте пустым для автоматического определения из API (удобно задать вручную для Ollama/LM Studio)"
                        value={epCtxOverride}
                        onChange={(e) => setEpCtxOverride(e.target.value)}
                      />
                    </div>

                    <div className="ep-model-row">
                      {customModelMode ? (
                        <input
                          className="m3-input"
                          style={{ flex: 1, minWidth: 0 }}
                          placeholder="ID модели (напр. gemini-2.5-flash)"
                          value={epModel}
                          onChange={(e) => setEpModel(e.target.value)}
                        />
                      ) : (
                        <select
                          className="m3-select"
                          style={{ flex: 1, minWidth: 0 }}
                          value={epModel || formModelOptions[0] || ""}
                          onChange={(e) => setEpModel(e.target.value)}
                          data-testid="form-model-select"
                        >
                          {formModelOptions.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                      )}
                      <button
                        type="button"
                        className="m3-btn tonal sm"
                        disabled={probeLoading || !epUrl.trim()}
                        onClick={() => void handleProbeFormModels()}
                        title="Загрузить актуальный список моделей с API"
                        data-testid="probe-models-btn"
                      >
                        {probeLoading ? "Загрузка…" : "↻ Модели"}
                      </button>
                      <button
                        type="button"
                        className="m3-btn ghost sm"
                        onClick={() => setCustomModelMode((v) => !v)}
                      >
                        {customModelMode ? "Список" : "Вручную"}
                      </button>
                    </div>

                    {probeError && <div className="ep-status-err">{probeError}</div>}
                    {!probeError && probeCount !== null && (
                      <div className="ep-status-ok">
                        ✓ Загружено моделей с API: {probeCount}. Выберите нужную в списке выше.
                      </div>
                    )}

                    <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                      <button
                        type="button"
                        className="m3-btn ghost sm"
                        onClick={() => {
                          setEpFormOpen(false);
                          resetFormState();
                        }}
                      >
                        Отмена
                      </button>
                      <button type="submit" className="m3-btn primary sm">
                        {editingId ? "Сохранить изменения" : "Сохранить эндпоинт"}
                      </button>
                    </div>
                  </form>
                )}

                {endpoints.length === 0 ? (
                  <div className="hud-muted">
                    Эндпоинты не настроены. Выберите пресет выше (Google Gemini, OpenRouter,
                    Anthropic или локальный Ollama / LM Studio). Ключи хранятся только в связке
                    ключей ОС.
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {endpoints.map((ep) => {
                      const isActive = ep.id === activeEndpointId;
                      const loaded = endpointModels[ep.id] ?? [];
                      const limits = endpointModelLimits[ep.id] ?? {};
                      const isLoading = Boolean(endpointModelsLoading[ep.id]);
                      const loadErr = endpointModelsError[ep.id] ?? null;
                      const options = buildModelOptions(ep.protocol, loaded, ep.default_model);
                      const panelOpen = expandedModelsEpId === ep.id;
                      const filteredList = (loaded.length > 0 ? loaded : options).filter((m) =>
                        !modelSearch.trim()
                          ? true
                          : m.toLowerCase().includes(modelSearch.trim().toLowerCase()),
                      );
                      const ctxLabel = fmtCtx(ep.context_limit ?? limits[ep.default_model]);

                      return (
                        <div key={ep.id} className="bible-card" data-testid={`endpoint-card-${ep.id}`}>
                          <div className="hud-row">
                            <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                              <button
                                type="button"
                                className={`badge ${isActive ? "ok" : ""}`}
                                onClick={() => void setActiveEndpoint(ep.id)}
                              >
                                {isActive ? "✓ Активен" : "Выбрать"}
                              </button>
                              <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {ep.name}
                              </strong>
                              <span className="badge">{protocolShortLabel(ep.protocol)}</span>
                              {ctxLabel && <span className="badge">{ctxLabel} ctx</span>}
                            </div>
                            <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                              <button
                                type="button"
                                className="m3-btn ghost sm"
                                onClick={() => openEditEndpoint(ep)}
                              >
                                Изменить
                              </button>
                              <button
                                type="button"
                                className="icon-btn"
                                title="Удалить эндпоинт"
                                onClick={() => void deleteEndpoint(ep.id)}
                              >
                                <IconTrash size={13} />
                              </button>
                            </div>
                          </div>

                          <div className="ep-model-row">
                            <select
                              className="m3-select"
                              style={{ flex: 1, minWidth: 0 }}
                              value={ep.default_model}
                              onChange={(e) => void setEndpointDefaultModel(ep.id, e.target.value)}
                              aria-label={`Модель для ${ep.name}`}
                              data-testid={`endpoint-model-select-${ep.id}`}
                            >
                              {options.map((m) => {
                                const ml = fmtCtx(limits[m]);
                                return (
                                  <option key={m} value={m}>
                                    {ml ? `${m} (${ml})` : m}
                                  </option>
                                );
                              })}
                            </select>
                            <button
                              type="button"
                              className={`m3-btn ${panelOpen ? "tonal" : "ghost"} sm`}
                              disabled={isLoading}
                              onClick={() => void handleCardModelsClick(ep)}
                              data-testid={`endpoint-models-btn-${ep.id}`}
                            >
                              {isLoading
                                ? "Загрузка…"
                                : loaded.length > 0
                                  ? `Модели (${loaded.length})`
                                  : "↻ Модели"}
                            </button>
                          </div>

                          {loadErr && (
                            <div className="ep-status-err" data-testid={`endpoint-models-err-${ep.id}`}>
                              {loadErr}
                            </div>
                          )}

                          {panelOpen && (
                            <div
                              className="ep-models-panel"
                              data-testid={`endpoint-models-panel-${ep.id}`}
                            >
                              <div className="ep-model-row">
                                <input
                                  className="m3-input"
                                  style={{ flex: 1, minWidth: 0 }}
                                  placeholder="Поиск модели… (напр. flash, pro, gemma)"
                                  value={modelSearch}
                                  onChange={(e) => setModelSearch(e.target.value)}
                                />
                                <button
                                  type="button"
                                  className="m3-btn ghost sm"
                                  disabled={isLoading}
                                  onClick={() => void fetchEndpointModels(ep.id)}
                                  title="Обновить список с сервера"
                                >
                                  ↻
                                </button>
                              </div>
                              {isLoading ? (
                                <div className="hud-muted">Запрашиваю список моделей у API…</div>
                              ) : filteredList.length === 0 ? (
                                <div className="hud-muted">
                                  {loaded.length === 0
                                    ? "Не удалось получить модели. Проверьте API-ключ и URL."
                                    : "Ничего не найдено по фильтру."}
                                </div>
                              ) : (
                                <div className="ep-models-list">
                                  {filteredList.slice(0, 80).map((m) => {
                                    const selected = m === ep.default_model;
                                    const ml = fmtCtx(limits[m]);
                                    return (
                                      <button
                                        key={m}
                                        type="button"
                                        className={`ep-model-item ${selected ? "active" : ""}`}
                                        onClick={() => {
                                          void setEndpointDefaultModel(ep.id, m);
                                          setExpandedModelsEpId(null);
                                        }}
                                      >
                                        <span className="hud-mono">{m}</span>
                                        <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                                          {ml && <span className="hud-muted">{ml}</span>}
                                          {selected && <span className="badge ok">✓</span>}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}

                          <div className="hud-row">
                            <span className="hud-mono" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                              {ep.base_url}
                            </span>
                            <span className={`badge ${ep.key_present ? "ok" : "warn"}`}>
                              {ep.key_present ? `key ${ep.masked_tail ?? "OK"}` : "без ключа"}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {tab === "agent" && (
              <section className="set-section">
                <div className="set-section-title">Цикл инструментов и лимиты</div>
                <div className="set-row">
                  <div>
                    <div>Максимум шагов инструментов за ход</div>
                    <div className="hud-muted">
                      По умолчанию 200 (0 = без лимита). Детектор зацикливания работает всегда.
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <input
                      className="m3-input"
                      type="number"
                      min={0}
                      max={1000}
                      style={{ width: 92 }}
                      value={maxTurnsDraft}
                      onChange={(e) => setMaxTurnsDraft(e.target.value)}
                      onBlur={() => {
                        const n = Math.max(0, Number.parseInt(maxTurnsDraft, 10) || 0);
                        setMaxTurnsDraft(String(n));
                        if (n !== (settings.agent_max_tool_turns ?? 200)) {
                          void setPatch({ agent_max_tool_turns: n });
                        }
                      }}
                      data-testid="agent-max-turns-input"
                    />
                    <button
                      type="button"
                      className="m3-btn ghost sm"
                      onClick={() => {
                        setMaxTurnsDraft("0");
                        void setPatch({ agent_max_tool_turns: 0 });
                      }}
                    >
                      Без лимита
                    </button>
                  </div>
                </div>

                <div className="set-section-title" style={{ marginTop: 10 }}>
                  Суммаризация контекста (`/compact`) и KV-кэш
                </div>
                <label className="set-row">
                  <div>
                    <div>Автоматическое сжатие контекста</div>
                    <div className="hud-muted">
                      Срабатывает строго между ходами — никогда не ломает KV-кэш внутри цикла.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.auto_compact_enabled ?? true}
                    onChange={(e) => void setPatch({ auto_compact_enabled: e.target.checked })}
                  />
                </label>

                <div className="set-row">
                  <div>
                    <div>Порог авто-суммаризации</div>
                    <div className="hud-muted">
                      Доля от реального окна контекста выбранной модели ({compactPctDraft}%).
                    </div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <input
                      type="range"
                      min={50}
                      max={95}
                      step={5}
                      value={compactPctDraft}
                      disabled={!(settings.auto_compact_enabled ?? true)}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setCompactPctDraft(v);
                        void setPatch({ auto_compact_threshold_pct: v });
                      }}
                      data-testid="auto-compact-threshold-slider"
                    />
                    <span className="hud-mono" style={{ minWidth: 36, textAlign: "right" }}>
                      {compactPctDraft}%
                    </span>
                  </div>
                </div>

                <div className="set-section-title" style={{ marginTop: 10 }}>
                  Субагенты (`spawn_subagent`) и маршрутизация моделей
                </div>
                {(
                  [
                    {
                      key: "subagent_fast_slot" as const,
                      title: "Быстрая модель (profile: fast)",
                      desc: "Используется для рутинных субагентов и фонового батч-перевода.",
                    },
                    {
                      key: "subagent_strong_slot" as const,
                      title: "Сильная модель (profile: strong)",
                      desc: "Используется для сложных сцен, аудита Библии и QA-вычитки.",
                    },
                  ] as const
                ).map((slotDef) => {
                  const slot: ModelSlot = settings[slotDef.key] ?? {};
                  const slotHarness = slot.harness_id
                    ? harnesses.find((h) => h.id === slot.harness_id) ?? null
                    : null;
                  const slotEp = !slotHarness && slot.endpoint_id
                    ? endpoints.find((e) => e.id === slot.endpoint_id) ?? null
                    : null;
                  const providerValue = slotHarness
                    ? `harness:${slotHarness.id}`
                    : slotEp
                      ? `ep:${slotEp.id}`
                      : "";

                  const slotApiModels = slotEp
                    ? buildModelOptions(
                        slotEp.protocol,
                        endpointModels[slotEp.id],
                        slot.model ?? "",
                        slotEp.default_model,
                      )
                    : [];

                  const hModels: HarnessModelInfo[] = slotHarness
                    ? harnessModels[slotHarness.id] ?? []
                    : [];
                  const hModelsLoading = slotHarness
                    ? Boolean(harnessModelsLoading[slotHarness.id])
                    : false;
                  const matchedHarnessModel = slotHarness
                    ? matchHarnessSlotModel(hModels, slot.model || slotHarness.default_model)
                    : null;
                  const activeHarnessModelValue = matchedHarnessModel
                    ? matchedHarnessModel.model.id
                    : slot.model ?? "";
                  const harnessHasVariantIds = Boolean(
                    matchedHarnessModel?.model.reasoning_levels?.some((r) => r.model_id_override),
                  );
                  const slotReasoningOptions: ReadonlyArray<{
                    value: ReasoningMode;
                    label: string;
                    modelIdOverride?: string | null;
                  }> =
                    slotHarness && matchedHarnessModel?.model.reasoning_levels?.length
                      ? matchedHarnessModel.model.reasoning_levels.map((r) => ({
                          value: r.value,
                          label: REASONING_LABELS[r.value] || r.value,
                          modelIdOverride: r.model_id_override,
                        }))
                      : ALL_SLOT_REASONING_MODES.map((m) => ({
                          value: m,
                          label: REASONING_LABELS[m],
                        }));
                  const effectiveReasoningValue: string = harnessHasVariantIds
                    ? matchedHarnessModel?.variantReasoning ?? slot.reasoning ?? ""
                    : slot.reasoning ?? "";

                  const updateSlot = (patch: Partial<ModelSlot>) => {
                    const next: ModelSlot = {
                      harness_id: slot.harness_id ?? null,
                      endpoint_id: slot.endpoint_id ?? null,
                      model: slot.model ?? null,
                      reasoning: slot.reasoning ?? null,
                      ...patch,
                    };
                    void setPatch({ [slotDef.key]: next });
                  };
                  return (
                    <div
                      key={slotDef.key}
                      className="slot-card"
                      data-testid={`settings-${slotDef.key}`}
                    >
                      <div className="slot-card-head">
                        <strong>{slotDef.title}</strong>
                        <span className="hud-muted">{slotDef.desc}</span>
                      </div>
                      <div className="slot-grid">
                        <select
                          className="m3-select"
                          value={providerValue}
                          onChange={(e) => {
                            const raw = e.target.value;
                            if (!raw) {
                              updateSlot({
                                harness_id: null,
                                endpoint_id: null,
                                model: null,
                                reasoning: null,
                              });
                              return;
                            }
                            if (raw.startsWith("harness:")) {
                              const hid = raw.slice("harness:".length);
                              const nextH = harnesses.find((x) => x.id === hid) ?? null;
                              if (
                                nextH?.installed &&
                                nextH.supports_model_listing &&
                                !harnessModels[hid] &&
                                !harnessModelsLoading[hid]
                              ) {
                                void fetchHarnessModels(hid);
                              }
                              updateSlot({
                                harness_id: hid,
                                endpoint_id: null,
                                model: nextH?.default_model || null,
                                reasoning: null,
                              });
                              return;
                            }
                            if (raw.startsWith("ep:")) {
                              const eid = raw.slice("ep:".length);
                              const nextEp = endpoints.find((x) => x.id === eid) ?? null;
                              updateSlot({
                                harness_id: null,
                                endpoint_id: eid,
                                model: nextEp ? nextEp.default_model : null,
                                reasoning: null,
                              });
                            }
                          }}
                          aria-label={`${slotDef.title} — провайдер`}
                          data-testid={`${slotDef.key}-provider-select`}
                        >
                          <option value="">Как в основном чате</option>
                          {endpoints.length > 0 && (
                            <optgroup label="API Endpoints">
                              {endpoints.map((ep) => (
                                <option key={ep.id} value={`ep:${ep.id}`}>
                                  {ep.name}
                                </option>
                              ))}
                            </optgroup>
                          )}
                          {harnesses.length > 0 && (
                            <optgroup label="Внешние CLI Harness'ы">
                              {harnesses.map((h) => (
                                <option key={h.id} value={`harness:${h.id}`}>
                                  {h.name}
                                  {h.installed ? " · CLI" : " · не найден"}
                                </option>
                              ))}
                            </optgroup>
                          )}
                        </select>

                        {slotHarness ? (
                          <select
                            className="m3-select"
                            value={activeHarnessModelValue}
                            onChange={(e) => {
                              const pickedId = e.target.value || null;
                              if (!pickedId) {
                                updateSlot({ model: null });
                                return;
                              }
                              const picked = hModels.find((m) => m.id === pickedId);
                              const defLvl = picked?.reasoning_levels?.find(
                                (r) => r.value === picked.default_reasoning,
                              );
                              const resolvedId = defLvl?.model_id_override || pickedId;
                              updateSlot({ model: resolvedId });
                            }}
                            aria-label={`${slotDef.title} — модель`}
                            data-testid={`${slotDef.key}-model-select`}
                          >
                            <option value="">
                              {hModelsLoading
                                ? "Загрузка моделей CLI…"
                                : slotHarness.default_model
                                  ? `По умолчанию (${slotHarness.default_model})`
                                  : "По умолчанию CLI"}
                            </option>
                            {slot.model &&
                              !matchedHarnessModel &&
                              slot.model !== slotHarness.default_model && (
                                <option value={slot.model}>{slot.model}</option>
                              )}
                            {hModels.map((m) => (
                              <option key={m.id} value={m.id} disabled={Boolean(m.disabled)}>
                                {m.display_name || m.id}
                                {m.badge ? ` (${m.badge})` : ""}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <select
                            className="m3-select"
                            disabled={!slotEp}
                            value={slot.model ?? slotEp?.default_model ?? ""}
                            onChange={(e) => updateSlot({ model: e.target.value || null })}
                            aria-label={`${slotDef.title} — модель`}
                            data-testid={`${slotDef.key}-model-select`}
                          >
                            {!slotEp ? (
                              <option value="">— наследовать модель —</option>
                            ) : (
                              slotApiModels.map((m) => (
                                <option key={m} value={m}>
                                  {m}
                                </option>
                              ))
                            )}
                          </select>
                        )}

                        <select
                          className="m3-select"
                          disabled={
                            Boolean(
                              slotHarness &&
                                matchedHarnessModel &&
                                matchedHarnessModel.model.supports_reasoning === false,
                            )
                          }
                          value={effectiveReasoningValue}
                          onChange={(e) => {
                            const val = (e.target.value || null) as ReasoningMode | null;
                            if (val && harnessHasVariantIds && matchedHarnessModel) {
                              const opt = matchedHarnessModel.model.reasoning_levels?.find(
                                (r) => r.value === val,
                              );
                              if (opt?.model_id_override) {
                                updateSlot({
                                  model: opt.model_id_override,
                                  reasoning: val,
                                });
                                return;
                              }
                            }
                            updateSlot({ reasoning: val });
                          }}
                          aria-label={`${slotDef.title} — уровень размышлений`}
                          data-testid={`${slotDef.key}-reasoning-select`}
                        >
                          <option value="">Размышл.: по профилю</option>
                          {slotReasoningOptions.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  );
                })}

                <label className="set-row">
                  <div>
                    <div>Разрешить агенту выбирать модель из других эндпоинтов и CLI harness&apos;ов</div>
                    <div className="hud-muted">
                      По умолчанию выключено, чтобы агент не мог случайно запускать дорогие модели
                      или другие подписки в обход профилей выше.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.subagent_allow_model_override ?? false}
                    onChange={(e) =>
                      void setPatch({ subagent_allow_model_override: e.target.checked })
                    }
                    data-testid="subagent-allow-override-checkbox"
                  />
                </label>

                <div className="bible-card">
                  <strong>Защита Prompt Cache (KV-кэша)</strong>
                  <div className="hud-muted" style={{ lineHeight: 1.5 }}>
                    Системный промпт статичен, порядок 15 MCP-инструментов детерминирован, а ответы
                    инструментов внутри хода не переписываются на лету. Правила стиля Библии
                    передаются внутри <code>read_scene</code>, а сжатие истории происходит только в
                    момент <code>/compact</code> или при достижении порога выше.
                  </div>
                </div>
              </section>
            )}

            {tab === "appearance" && (
              <section className="set-section">
                <div className="set-section-title">Тема оформления</div>
                <div className="theme-grid">
                  {THEME_OPTIONS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className={`theme-opt ${currentTheme === t.id ? "active" : ""}`}
                      onClick={() => void setPatch({ theme: t.id })}
                      data-testid={`theme-opt-${t.id}`}
                    >
                      <span className="theme-swatch" style={{ background: t.swatch }} />
                      <span>{t.label}</span>
                    </button>
                  ))}
                </div>

                <div className="set-section-title" style={{ marginTop: 10 }}>
                  Масштаб и плотность интерфейса
                </div>
                <div className="theme-grid">
                  <button
                    type="button"
                    className={`theme-opt ${currentDensity === "comfortable" ? "active" : ""}`}
                    onClick={() => void setPatch({ ui_density: "comfortable" })}
                    data-testid="density-opt-comfortable"
                  >
                    <span>Обычный (рекомендуется)</span>
                  </button>
                  <button
                    type="button"
                    className={`theme-opt ${currentDensity === "compact" ? "active" : ""}`}
                    onClick={() => void setPatch({ ui_density: "compact" })}
                    data-testid="density-opt-compact"
                  >
                    <span>Компактный</span>
                  </button>
                </div>

                <div className="set-section-title" style={{ marginTop: 10 }}>
                  Расцветка логотипа (Concept D)
                </div>
                <div className="logo-picker-grid">
                  {LOGO_VARIANTS.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      className={`logo-opt ${currentLogo === v.id ? "active" : ""}`}
                      onClick={() => void setPatch({ logo_variant: v.id })}
                      data-testid={`logo-opt-${v.id}`}
                    >
                      <RetrLogo variant={v.id} size={28} />
                      <div className="logo-opt-info">
                        <span className="logo-opt-name">{v.label}</span>
                        <span className="logo-opt-desc">{v.descRu}</span>
                      </div>
                    </button>
                  ))}
                </div>

                <div className="set-row" style={{ marginTop: 6 }}>
                  <span>Язык интерфейса</span>
                  <select
                    className="m3-select"
                    value={settings.ui_language}
                    onChange={(e) => void setPatch({ ui_language: e.target.value })}
                  >
                    <option value="system">Системный</option>
                    <option value="ru">Русский</option>
                    <option value="en">English</option>
                  </select>
                </div>
              </section>
            )}

            {tab === "project" && (
              <section className="set-section">
                <div className="set-section-title">Перевод и проекты Ren&apos;Py</div>
                <div className="set-row">
                  <span>Папка tl по умолчанию</span>
                  <input
                    className="m3-input"
                    style={{ width: 140 }}
                    value={tlLangDraft}
                    onChange={(e) => setTlLangDraft(e.target.value)}
                    onBlur={() => {
                      const v = tlLangDraft.trim() || "russian";
                      if (v !== settings.default_tl_language) {
                        void setPatch({ default_tl_language: v });
                      }
                    }}
                  />
                </div>
                <label className="set-row">
                  <span>Автоподготовка проекта (.rpa / .rpyc → tl)</span>
                  <input
                    type="checkbox"
                    checked={settings.auto_prepare_project}
                    onChange={(e) => void setPatch({ auto_prepare_project: e.target.checked })}
                  />
                </label>
                <label className="set-row">
                  <span>Автоэкспорт в game/tl/ после Accept</span>
                  <input
                    type="checkbox"
                    checked={settings.auto_export_on_merge}
                    onChange={(e) => void setPatch({ auto_export_on_merge: e.target.checked })}
                  />
                </label>

                <div className="set-section-title" style={{ marginTop: 10 }}>
                  О приложении
                </div>
                <div className="bible-card">
                  <div className="hud-row">
                    <strong>
                      {about?.name ?? "ReTR"} v{about?.version ?? "0.99.0"}
                    </strong>
                    <span className={`badge ${about?.unrpyc_available ? "ok" : "warn"}`}>
                      {about?.unrpyc_available ? "sidecar готов" : "нет sidecar"}
                    </span>
                  </div>
                  <div className="hud-muted">
                    Integrated Translation Environment for Ren&apos;Py · SQLite WAL + FTS5 + MCP
                  </div>
                  <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
                    <button
                      type="button"
                      className="m3-btn tonal sm"
                      onClick={() => void checkForUpdatesInteractive()}
                    >
                      Проверить обновления
                    </button>
                  </div>
                </div>
              </section>
            )}

            {tab === "harnesses" && (
              <section className="set-section">
                <div className="hud-row">
                  <span className="set-section-title">Внешние CLI/ACP Harness&apos;ы</span>
                  <button
                    type="button"
                    className="m3-btn tonal sm"
                    disabled={harnessesLoading}
                    onClick={() => void loadHarnesses()}
                    data-testid="harnesses-redetect-btn"
                  >
                    {harnessesLoading ? "Поиск…" : "↻ Обновить детекцию"}
                  </button>
                </div>

                <div className="bible-card">
                  <strong>Изолированное подключение через ReTR MCP</strong>
                  <div className="hud-muted" style={{ lineHeight: 1.5 }}>
                    ReTR запускает официальные локальные CLI-бинарники с их собственной
                    авторизацией и подключает к ним локальный MCP-сервер (Streamable HTTP с
                    одноразовым Bearer-токеном). В строгом режиме встроенные файловые/shell-инструменты
                    CLI отключены, рабочий каталог изолирован в <code>.retr/sandbox/</code>, а все
                    правки проходят только через <code>stage_edits</code> и QA-проверки.
                  </div>
                </div>

                {harnesses.length === 0 ? (
                  <div className="hud-muted">
                    {harnessesLoading
                      ? "Сканирую PATH на наличие agy, opencode, claude, codex и pi…"
                      : "Список harness'ов пуст. Нажмите «Обновить детекцию»."}
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {harnesses.map((h) => {
                      const isActive = activeHarnessId === h.id;
                      const isEditing = editingHarnessId === h.id;
                      const panelOpen = expandedModelsHarnessId === h.id;
                      const loaded = harnessModels[h.id] ?? [];
                      const isLoadingModels = Boolean(harnessModelsLoading[h.id]);
                      const loadErr = harnessModelsError[h.id] ?? null;
                      const filteredModels = loaded.filter((m) => {
                        const q = harnessModelSearch.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          m.id.toLowerCase().includes(q) ||
                          (m.display_name?.toLowerCase().includes(q) ?? false)
                        );
                      });

                      return (
                        <div
                          key={h.id}
                          className={`harness-card ${isActive ? "active" : ""}`}
                          data-testid={`harness-card-${h.id}`}
                        >
                          <div className="hud-row">
                            <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, flexWrap: "wrap" }}>
                              <button
                                type="button"
                                className={`badge ${isActive ? "ok" : ""}`}
                                onClick={() => void setActiveHarness(isActive ? null : h.id)}
                                data-testid={`harness-activate-${h.id}`}
                              >
                                {isActive ? "✓ Активен" : "Выбрать"}
                              </button>
                              <strong>{h.name}</strong>
                              <span className="badge">{driverKindLabel(h.driver_kind)}</span>
                              <span className={`badge ${h.installed ? "ok" : "warn"}`}>
                                {h.installed
                                  ? h.version
                                    ? `Установлен (${h.version})`
                                    : "Установлен"
                                  : "Не найден"}
                              </span>
                            </div>
                            <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                              {h.installed && h.supports_model_listing && (
                                <button
                                  type="button"
                                  className={`m3-btn ${panelOpen ? "tonal" : "ghost"} sm`}
                                  disabled={isLoadingModels}
                                  onClick={() => void handleHarnessModelsClick(h)}
                                  data-testid={`harness-models-btn-${h.id}`}
                                >
                                  {isLoadingModels
                                    ? "Загрузка…"
                                    : loaded.length > 0
                                      ? `Модели (${loaded.length})`
                                      : "↻ Модели"}
                                </button>
                              )}
                              <button
                                type="button"
                                className={`m3-btn ${isEditing ? "tonal" : "ghost"} sm`}
                                onClick={() => openEditHarness(h)}
                                data-testid={`harness-edit-btn-${h.id}`}
                              >
                                {isEditing ? "Скрыть" : "Настроить"}
                              </button>
                            </div>
                          </div>

                          <div className="harness-path-row">
                            <span
                              className="hud-mono"
                              style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                              title={h.binary_path ?? "Не найден в PATH"}
                            >
                              {h.binary_path ?? "Не найден в PATH — установите CLI или укажите путь вручную"}
                            </span>
                            <div style={{ display: "inline-flex", gap: 6, alignItems: "center", flexShrink: 0 }}>
                              <span className="hud-mono">
                                {h.default_model ? h.default_model : "модель: по умолчанию"}
                              </span>
                              <span
                                className={`badge ${h.strict_isolation ? "ok" : "warn"}`}
                                title={
                                  h.strict_isolation
                                    ? "Строгая 4-слойная изоляция включена"
                                    : "Строгая изоляция ослаблена (экспериментальный режим)"
                                }
                              >
                                {h.strict_isolation ? "Изоляция: Строгая" : "Изоляция: Свободная"}
                              </span>
                            </div>
                          </div>

                          {loadErr && (
                            <div className="ep-status-err" data-testid={`harness-models-err-${h.id}`}>
                              {loadErr}
                            </div>
                          )}

                          {panelOpen && (
                            <div
                              className="ep-models-panel"
                              data-testid={`harness-models-panel-${h.id}`}
                            >
                              <div className="ep-model-row">
                                <input
                                  className="m3-input"
                                  style={{ flex: 1, minWidth: 0 }}
                                  placeholder="Поиск модели CLI…"
                                  value={harnessModelSearch}
                                  onChange={(e) => setHarnessModelSearch(e.target.value)}
                                />
                                <button
                                  type="button"
                                  className="m3-btn ghost sm"
                                  disabled={isLoadingModels}
                                  onClick={() => void fetchHarnessModels(h.id)}
                                  title="Повторить запрос списка моделей"
                                >
                                  ↻
                                </button>
                              </div>
                              {isLoadingModels ? (
                                <div className="hud-muted">Запрашиваю список моделей у CLI…</div>
                              ) : filteredModels.length === 0 ? (
                                <div className="hud-muted">
                                  {loaded.length === 0
                                    ? "CLI не вернул список моделей (возможно, требуется авторизация в CLI)."
                                    : "Ничего не найдено по фильтру."}
                                </div>
                              ) : (
                                <div className="ep-models-list">
                                  {filteredModels.slice(0, 80).map((m) => {
                                    const selected =
                                      m.id === h.default_model ||
                                      (m.reasoning_levels?.some(
                                        (r) => r.model_id_override === h.default_model,
                                      ) ?? false);
                                    const isDisabled = Boolean(m.disabled);
                                    const pickModelId =
                                      m.reasoning_levels?.find(
                                        (r) => r.value === m.default_reasoning && r.model_id_override,
                                      )?.model_id_override ??
                                      m.reasoning_levels?.find((r) => r.model_id_override)
                                        ?.model_id_override ??
                                      m.id;
                                    return (
                                      <button
                                        key={m.id}
                                        type="button"
                                        disabled={isDisabled}
                                        title={
                                          isDisabled
                                            ? `${m.id} — недоступно на текущем тарифе${m.badge ? ` (${m.badge})` : ""}`
                                            : m.id
                                        }
                                        className={`ep-model-item ${selected ? "active" : ""} ${isDisabled ? "disabled" : ""}`}
                                        onClick={() => {
                                          if (isDisabled) return;
                                          void setHarnessDefaultModel(h.id, pickModelId);
                                          setExpandedModelsHarnessId(null);
                                        }}
                                      >
                                        <span className={m.display_name ? "" : "hud-mono"}>
                                          {m.display_name || m.id}
                                        </span>
                                        <span
                                          style={{
                                            display: "inline-flex",
                                            alignItems: "center",
                                            gap: 5,
                                          }}
                                        >
                                          {m.badge && (
                                            <span
                                              className={`mp-plan-tag ${isDisabled ? "locked" : ""}`}
                                            >
                                              {m.badge}
                                            </span>
                                          )}
                                          {selected && <span className="badge ok">✓</span>}
                                        </span>
                                      </button>
                                    );
                                  })}
                                  {filteredModels.length > 80 && (
                                    <div className="hud-muted" style={{ padding: "4px 6px" }}>
                                      Показано 80 из {filteredModels.length} — уточните поиск выше
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          )}

                          {isEditing && (
                            <form
                              className="harness-config-form"
                              onSubmit={(e) => void handleSaveHarness(h, e)}
                              data-testid={`harness-form-${h.id}`}
                            >
                              <div className="form-grid-2">
                                <label className="harness-field">
                                  <span>Путь к бинарнику (необязательно)</span>
                                  <input
                                    className="m3-input"
                                    placeholder="Авто из PATH"
                                    value={hBinaryDraft}
                                    onChange={(e) => setHBinaryDraft(e.target.value)}
                                  />
                                </label>
                                <label className="harness-field">
                                  <span>Модель по умолчанию</span>
                                  <input
                                    className="m3-input"
                                    placeholder="Пусто = по умолчанию CLI"
                                    value={hModelDraft}
                                    onChange={(e) => setHModelDraft(e.target.value)}
                                  />
                                </label>
                              </div>
                              <label className="harness-field">
                                <span>Дополнительные аргументы CLI (через пробел)</span>
                                <input
                                  className="m3-input"
                                  placeholder="Например: --max-turns 25"
                                  value={hExtraArgsDraft}
                                  onChange={(e) => setHExtraArgsDraft(e.target.value)}
                                />
                              </label>
                              <label className="set-row">
                                <div>
                                  <div>Строгая 4-слойная изоляция (рекомендуется)</div>
                                  <div className="hud-muted">
                                    Отключает встроенные файловые/shell-инструменты CLI, запускает в
                                    изолированном <code>.retr/sandbox/</code> и проверяет целостность{" "}
                                    <code>game/tl/</code> после хода.
                                  </div>
                                </div>
                                <input
                                  type="checkbox"
                                  checked={hStrictDraft}
                                  onChange={(e) => setHStrictDraft(e.target.checked)}
                                  data-testid={`harness-strict-${h.id}`}
                                />
                              </label>
                              <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                                <button
                                  type="button"
                                  className="m3-btn ghost sm"
                                  onClick={() => setEditingHarnessId(null)}
                                >
                                  Отмена
                                </button>
                                <button type="submit" className="m3-btn primary sm">
                                  Сохранить профиль
                                </button>
                              </div>
                            </form>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
