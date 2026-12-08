import { useEffect, useState } from "react";
import { api } from "../../api/ipc";
import type { AboutOk, ApiEndpoint, ApiEndpointInfo, ApiProtocol } from "../../api/types";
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

const THEME_OPTIONS: ReadonlyArray<{ id: Theme; label: string; swatch: string }> = [
  { id: "graphite", label: "Graphite", swatch: "#141417" },
  { id: "obsidian", label: "Obsidian", swatch: "#12151a" },
  { id: "light", label: "Paper", swatch: "#eceef2" },
  { id: "system", label: "System", swatch: "linear-gradient(135deg, #141417 50%, #eceef2 50%)" },
];

export function SettingsDrawer() {
  const open = useRetrStore((s) => s.settingsOpen);
  const setOpen = useRetrStore((s) => s.setSettingsOpen);
  const endpoints = useRetrStore((s) => s.endpoints);
  const activeEndpointId = useRetrStore((s) => s.activeEndpointId);
  const endpointModels = useRetrStore((s) => s.endpointModels);
  const endpointModelsLoading = useRetrStore((s) => s.endpointModelsLoading);
  const endpointModelsError = useRetrStore((s) => s.endpointModelsError);
  const loadEndpoints = useRetrStore((s) => s.loadEndpoints);
  const upsertEndpoint = useRetrStore((s) => s.upsertEndpoint);
  const deleteEndpoint = useRetrStore((s) => s.deleteEndpoint);
  const setActiveEndpoint = useRetrStore((s) => s.setActiveEndpoint);
  const fetchEndpointModels = useRetrStore((s) => s.fetchEndpointModels);
  const probeEndpointModels = useRetrStore((s) => s.probeEndpointModels);
  const setEndpointDefaultModel = useRetrStore((s) => s.setEndpointDefaultModel);

  const settings = useSettingsStore((s) => s.settings);
  const setPatch = useSettingsStore((s) => s.setPatch);

  const [about, setAbout] = useState<AboutOk | null>(null);
  const [tlLangDraft, setTlLangDraft] = useState("russian");

  // Add/edit endpoint form
  const [epFormOpen, setEpFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingHasKey, setEditingHasKey] = useState(false);
  const [epName, setEpName] = useState("");
  const [epProtocol, setEpProtocol] = useState<ApiProtocol>("gemini_native");
  const [epUrl, setEpUrl] = useState("");
  const [epModel, setEpModel] = useState("");
  const [epKey, setEpKey] = useState("");
  const [customModelMode, setCustomModelMode] = useState(false);
  const [probeModels, setProbeModels] = useState<string[]>([]);
  const [probeLoading, setProbeLoading] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [probeCount, setProbeCount] = useState<number | null>(null);

  // Expanded searchable model picker per saved endpoint card
  const [expandedModelsEpId, setExpandedModelsEpId] = useState<string | null>(null);
  const [modelSearch, setModelSearch] = useState("");

  useEffect(() => {
    if (!open) return;
    if (settings) setTlLangDraft(settings.default_tl_language || "russian");
    void loadEndpoints();
    void api.appAbout().then(setAbout).catch(() => {});
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, settings, setOpen, loadEndpoints]);

  if (!open || !settings) return null;

  const currentTheme = normalizeTheme(settings.theme);
  const currentLogo = settings.logo_variant || DEFAULT_LOGO_VARIANT;

  const resetFormState = () => {
    setEditingId(null);
    setEditingHasKey(false);
    setCustomModelMode(false);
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
    const payload: ApiEndpoint = {
      id,
      name: epName.trim(),
      protocol: epProtocol,
      base_url: epUrl.trim(),
      default_model: epModel.trim() || fallbackModel,
      reasoning: "auto",
      max_concurrency: 2,
      request_delay_ms: 150,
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

  const formModelOptions = buildModelOptions(epProtocol, probeModels, epModel);

  return (
    <div
      className="drawer-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <aside className="drawer-panel" role="dialog" aria-label="Настройки ReTR" data-testid="settings-drawer">
        <div className="drawer-head">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <RetrLogo variant={currentLogo} size={20} />
            <span className="drawer-title">Настройки ReTR</span>
          </div>
          <button type="button" className="icon-btn" onClick={() => setOpen(false)} aria-label="Закрыть">
            <IconClose size={13} />
          </button>
        </div>

        <div className="drawer-body">
          {/* API Endpoints (Stage 3 — unified OpenAI-compat, Gemini, Anthropic, Local) */}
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
                <IconPlus size={11} /> Добавить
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
                  <strong style={{ fontSize: 11.5 }}>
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
                <input
                  className="m3-input"
                  type="password"
                  placeholder={
                    editingHasKey
                      ? "API-ключ уже сохранён (введите новый, чтобы заменить)"
                      : "API-ключ (хранится в OS Keyring; пусто для Ollama/LM Studio)"
                  }
                  value={epKey}
                  onChange={(e) => setEpKey(e.target.value)}
                />

                {/* Model selector + live fetch right inside the form */}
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
                    title={customModelMode ? "Выбрать из списка" : "Ввести ID модели вручную"}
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

                <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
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
                Эндпоинты не настроены. Выберите пресет выше (Google Gemini, OpenRouter, Anthropic
                или локальный Ollama / LM Studio). Ключи хранятся только в связке ключей ОС.
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {endpoints.map((ep) => {
                  const isActive = ep.id === activeEndpointId;
                  const loaded = endpointModels[ep.id] ?? [];
                  const isLoading = Boolean(endpointModelsLoading[ep.id]);
                  const loadErr = endpointModelsError[ep.id] ?? null;
                  const options = buildModelOptions(ep.protocol, loaded, ep.default_model);
                  const panelOpen = expandedModelsEpId === ep.id;
                  const filteredList = (loaded.length > 0 ? loaded : options).filter((m) =>
                    !modelSearch.trim()
                      ? true
                      : m.toLowerCase().includes(modelSearch.trim().toLowerCase()),
                  );

                  return (
                    <div key={ep.id} className="bible-card" data-testid={`endpoint-card-${ep.id}`}>
                      <div className="hud-row">
                        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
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
                        </div>
                        <div style={{ display: "flex", gap: 3, alignItems: "center" }}>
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
                            <IconTrash size={12} />
                          </button>
                        </div>
                      </div>

                      {/* Inline model picker right on the card */}
                      <div className="ep-model-row">
                        <select
                          className="m3-select"
                          style={{ flex: 1, minWidth: 0, fontSize: 11.5 }}
                          value={ep.default_model}
                          onChange={(e) => void setEndpointDefaultModel(ep.id, e.target.value)}
                          aria-label={`Модель для ${ep.name}`}
                          data-testid={`endpoint-model-select-${ep.id}`}
                        >
                          {options.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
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
                              placeholder="Поиск модели… (напр. flash, pro)"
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
                              {filteredList.slice(0, 60).map((m) => {
                                const selected = m === ep.default_model;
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
                                    {selected && <span className="badge ok">✓</span>}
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

          {/* Theme */}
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
          </section>

          {/* Logo Colorway Picker (D1–D6, default D6) */}
          <section className="set-section">
            <div className="set-section-title">Расцветка логотипа (Concept D)</div>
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
          </section>

          {/* Workflow & Project Defaults */}
          <section className="set-section">
            <div className="set-section-title">Перевод и проекты</div>
            <div className="set-row">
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
            <div className="set-row">
              <span>Папка tl по умолчанию</span>
              <input
                className="m3-input"
                style={{ width: 120 }}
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
              <span>Авто-экспорт в game/tl/ после Merge</span>
              <input
                type="checkbox"
                checked={settings.auto_export_on_merge}
                onChange={(e) => void setPatch({ auto_export_on_merge: e.target.checked })}
              />
            </label>
            <label className="set-row">
              <span>Автоподготовка проекта при открытии</span>
              <input
                type="checkbox"
                checked={settings.auto_prepare_project}
                onChange={(e) => void setPatch({ auto_prepare_project: e.target.checked })}
              />
            </label>
          </section>

          {/* Diagnostics & About */}
          <section className="set-section">
            <div className="set-section-title">Диагностика и версия</div>
            <label className="set-row">
              <span>Проверять обновления при старте</span>
              <input
                type="checkbox"
                checked={settings.check_updates_on_start}
                onChange={(e) => void setPatch({ check_updates_on_start: e.target.checked })}
              />
            </label>
            <label className="set-row">
              <span>Локальный crash-лог при сбое</span>
              <input
                type="checkbox"
                checked={settings.crash_reports}
                onChange={(e) => void setPatch({ crash_reports: e.target.checked })}
              />
            </label>
            {about && (
              <div className="hud-row" style={{ paddingTop: 4 }}>
                <span className="hud-muted">
                  ReTR v{about.version} · sidecar{" "}
                  <strong style={{ color: about.unrpyc_available ? "var(--success)" : "var(--warning)" }}>
                    {about.unrpyc_available ? "OK" : "не собран"}
                  </strong>
                </span>
                <button
                  type="button"
                  className="m3-btn tonal sm"
                  onClick={() => void checkForUpdatesInteractive()}
                >
                  Обновления
                </button>
              </div>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
}
