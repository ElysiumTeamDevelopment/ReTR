import { useEffect, useState } from "react";
import { api } from "../../api/ipc";
import type { AboutOk } from "../../api/types";
import { useRetrStore } from "../../store/retr";
import { useSettingsStore } from "../../store/settings";
import { normalizeTheme, type Theme } from "../../theme";
import { checkForUpdatesInteractive } from "../../updates";
import { DEFAULT_LOGO_VARIANT, LOGO_VARIANTS, RetrLogo } from "../brand/RetrLogo";
import { IconClose } from "../common/Icons";

const THEME_OPTIONS: ReadonlyArray<{ id: Theme; label: string; swatch: string }> = [
  { id: "graphite", label: "Graphite", swatch: "#141417" },
  { id: "obsidian", label: "Obsidian", swatch: "#12151a" },
  { id: "light", label: "Paper", swatch: "#eceef2" },
  { id: "system", label: "System", swatch: "linear-gradient(135deg, #141417 50%, #eceef2 50%)" },
];

export function SettingsDrawer() {
  const open = useRetrStore((s) => s.settingsOpen);
  const setOpen = useRetrStore((s) => s.setSettingsOpen);
  const settings = useSettingsStore((s) => s.settings);
  const setPatch = useSettingsStore((s) => s.setPatch);

  const [about, setAbout] = useState<AboutOk | null>(null);
  const [tlLangDraft, setTlLangDraft] = useState("russian");

  useEffect(() => {
    if (!open) return;
    if (settings) setTlLangDraft(settings.default_tl_language || "russian");
    void api.appAbout().then(setAbout).catch(() => {});
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, settings, setOpen]);

  if (!open || !settings) return null;

  const currentTheme = normalizeTheme(settings.theme);
  const currentLogo = settings.logo_variant || DEFAULT_LOGO_VARIANT;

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
              <div style={{ display: "flex", gap: 5 }}>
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
