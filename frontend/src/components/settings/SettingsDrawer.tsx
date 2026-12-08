import { useEffect, useState } from "react";
import { api } from "../../api/ipc";
import type { AboutOk, ApiEndpoint, ApiProtocol } from "../../api/types";
import { useRetrStore } from "../../store/retr";
import { useSettingsStore } from "../../store/settings";
import { normalizeTheme, type Theme } from "../../theme";
import { checkForUpdatesInteractive } from "../../updates";
import { DEFAULT_LOGO_VARIANT, LOGO_VARIANTS, RetrLogo } from "../brand/RetrLogo";
import { IconClose, IconPlus, IconTrash } from "../common/Icons";

const THEME_OPTIONS: ReadonlyArray<{ id: Theme; label: string; swatch: string }> = [
  { id: "graphite", label: "Graphite", swatch: "#141417" },
  { id: "obsidian", label: "Obsidian", swatch: "#12151a" },
  { id: "light", label: "Paper", swatch: "#eceef2" },
  { id: "system", label: "System", swatch: "linear-gradient(135deg, #141417 50%, #eceef2 50%)" },
];

const ENDPOINT_PRESETS: ReadonlyArray<{
  label: string;
  protocol: ApiProtocol;
  base_url: string;
  default_model: string;
}> = [
  {
    label: "OpenRouter",
    protocol: "open_ai_compat",
    base_url: "https://openrouter.ai/api/v1",
    default_model: "anthropic/claude-sonnet-4",
  },
  {
    label: "Google Gemini",
    protocol: "gemini_native",
    base_url: "https://generativelanguage.googleapis.com/v1beta",
    default_model: "gemini-2.5-flash",
  },
  {
    label: "Anthropic",
    protocol: "anthropic",
    base_url: "https://api.anthropic.com",
    default_model: "claude-sonnet-4-5",
  },
  {
    label: "OpenAI-compat",
    protocol: "open_ai_compat",
    base_url: "https://api.openai.com/v1",
    default_model: "gpt-4.1-mini",
  },
  {
    label: "Ollama / LM Studio",
    protocol: "open_ai_compat",
    base_url: "http://127.0.0.1:1234/v1",
    default_model: "local-model",
  },
];

export function SettingsDrawer() {
  const open = useRetrStore((s) => s.settingsOpen);
  const setOpen = useRetrStore((s) => s.setSettingsOpen);
  const endpoints = useRetrStore((s) => s.endpoints);
  const activeEndpointId = useRetrStore((s) => s.activeEndpointId);
  const loadEndpoints = useRetrStore((s) => s.loadEndpoints);
  const upsertEndpoint = useRetrStore((s) => s.upsertEndpoint);
  const deleteEndpoint = useRetrStore((s) => s.deleteEndpoint);
  const setActiveEndpoint = useRetrStore((s) => s.setActiveEndpoint);
  const fetchEndpointModels = useRetrStore((s) => s.fetchEndpointModels);

  const settings = useSettingsStore((s) => s.settings);
  const setPatch = useSettingsStore((s) => s.setPatch);

  const [about, setAbout] = useState<AboutOk | null>(null);
  const [tlLangDraft, setTlLangDraft] = useState("russian");

  // Add/edit endpoint form
  const [epFormOpen, setEpFormOpen] = useState(false);
  const [epName, setEpName] = useState("");
  const [epProtocol, setEpProtocol] = useState<ApiProtocol>("open_ai_compat");
  const [epUrl, setEpUrl] = useState("");
  const [epModel, setEpModel] = useState("");
  const [epKey, setEpKey] = useState("");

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

  const applyPreset = (p: (typeof ENDPOINT_PRESETS)[number]) => {
    setEpName(p.label);
    setEpProtocol(p.protocol);
    setEpUrl(p.base_url);
    setEpModel(p.default_model);
    setEpKey("");
    setEpFormOpen(true);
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
    const id = endpoints.some((x) => x.id === slug) ? `${slug}-${Date.now() % 1000}` : slug;
    const payload: ApiEndpoint = {
      id,
      name: epName.trim(),
      protocol: epProtocol,
      base_url: epUrl.trim(),
      default_model: epModel.trim() || "default",
      reasoning: "auto",
      max_concurrency: 2,
      request_delay_ms: 150,
    };
    const ok = await upsertEndpoint(payload, epKey.trim() || null);
    if (ok) {
      setEpFormOpen(false);
      setEpKey("");
    }
  };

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
                onClick={() => setEpFormOpen((v) => !v)}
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
                <div className="form-grid-2">
                  <input
                    className="m3-input"
                    placeholder="Название (напр. OpenRouter)"
                    value={epName}
                    onChange={(e) => setEpName(e.target.value)}
                    required
                  />
                  <select
                    className="m3-select"
                    value={epProtocol}
                    onChange={(e) => setEpProtocol(e.target.value as ApiProtocol)}
                  >
                    <option value="open_ai_compat">OpenAI-compatible</option>
                    <option value="gemini_native">Google Gemini Native</option>
                    <option value="anthropic">Anthropic Messages</option>
                  </select>
                </div>
                <input
                  className="m3-input"
                  placeholder="Base URL (напр. http://127.0.0.1:1234/v1)"
                  value={epUrl}
                  onChange={(e) => setEpUrl(e.target.value)}
                  required
                />
                <div className="form-grid-2">
                  <input
                    className="m3-input"
                    placeholder="Модель по умолчанию"
                    value={epModel}
                    onChange={(e) => setEpModel(e.target.value)}
                  />
                  <input
                    className="m3-input"
                    type="password"
                    placeholder="API-ключ (в OS Keyring)"
                    value={epKey}
                    onChange={(e) => setEpKey(e.target.value)}
                  />
                </div>
                <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                  <button
                    type="button"
                    className="m3-btn ghost sm"
                    onClick={() => setEpFormOpen(false)}
                  >
                    Отмена
                  </button>
                  <button type="submit" className="m3-btn primary sm">
                    Сохранить эндпоинт
                  </button>
                </div>
              </form>
            )}

            {endpoints.length === 0 ? (
              <div className="hud-muted">
                Эндпоинты не настроены. Выберите пресет выше (OpenRouter, Gemini, Anthropic или
                локальный Ollama / LM Studio). Ключи хранятся только в связке ключей ОС.
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                {endpoints.map((ep) => {
                  const isActive = ep.id === activeEndpointId;
                  return (
                    <div key={ep.id} className="bible-card">
                      <div className="hud-row">
                        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                          <button
                            type="button"
                            className={`badge ${isActive ? "ok" : ""}`}
                            onClick={() => void setActiveEndpoint(ep.id)}
                          >
                            {isActive ? "✓ Активен" : "Выбрать"}
                          </button>
                          <strong>{ep.name}</strong>
                          <span className="hud-mono">{ep.default_model}</span>
                        </div>
                        <div style={{ display: "flex", gap: 3 }}>
                          <button
                            type="button"
                            className="m3-btn ghost sm"
                            onClick={() => void fetchEndpointModels(ep.id)}
                          >
                            Модели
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
                      <div className="hud-row">
                        <span className="hud-mono" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                          {ep.base_url}
                        </span>
                        <span className="badge">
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
