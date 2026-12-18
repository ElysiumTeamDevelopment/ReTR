import type { Settings } from "../../api/types";
import { useSettingsStore } from "../../store/settings";
import { normalizeTheme, resolveTheme, type Theme } from "../../theme";
import {
  isExplicitLogoVariant,
  LOGO_VARIANTS,
  resolveLogoVariant,
  RetrLogo,
} from "../brand/RetrLogo";
import { Wordmark } from "../brand/Wordmark";
import { IconCheck } from "../common/Icons";

const themes: { id: Theme; name: string }[] = [
  { id: "carbon", name: "Carbon" },
  { id: "index", name: "Index" },
  { id: "obsidian", name: "Obsidian" },
  { id: "system", name: "Системная" },
];

export function AppearanceSettings({ settings }: { settings: Settings }) {
  const setPatch = useSettingsStore((s) => s.setPatch);
  const selected = normalizeTheme(settings.theme);
  const resolvedTheme = resolveTheme(settings.theme);
  const isManualLogo = isExplicitLogoVariant(settings.logo_variant);
  const effectiveLogo = resolveLogoVariant(settings.logo_variant, resolvedTheme);

  return (
    <section className="set-section">
      <div className="set-section-title">Цветовая схема</div>
      <div className="theme-grid">
        {themes.map(({ id, name }) => (
          <button
            type="button"
            key={id}
            className={`theme-preview theme-${id}`}
            data-testid={`theme-opt-${id}`}
            aria-pressed={selected === id}
            onClick={() => void setPatch({ theme: id })}
          >
            <span className="theme-sample" aria-hidden="true">
              <Wordmark />
              <i />
            </span>
            <span className="theme-label">
              {name}
              {selected === id && <IconCheck />}
            </span>
          </button>
        ))}
      </div>
      <div className="set-row">
        <span>Плотность интерфейса</span>
        <div className="settings-switch">
          {(["comfortable", "compact"] as const).map((id) => (
            <button
              key={id}
              type="button"
              data-testid={`density-opt-${id}`}
              aria-pressed={(settings.ui_density ?? "comfortable") === id}
              onClick={() => void setPatch({ ui_density: id })}
            >
              {id === "comfortable" ? "Обычная" : "Компактная"}
            </button>
          ))}
        </div>
      </div>
      <label className="set-row">
        <span>Анимации интерфейса</span>
        <input
          data-testid="settings-motion"
          type="checkbox"
          checked={settings.ui_animations !== false}
          onChange={(e) => void setPatch({ ui_animations: e.target.checked })}
        />
      </label>
      <label className="set-row">
        <span>Язык интерфейса</span>
        <select
          className="m3-select"
          aria-label="Язык интерфейса"
          data-testid="settings-language-select"
          value={settings.ui_language}
          onChange={(e) => void setPatch({ ui_language: e.target.value })}
        >
          <option value="system">Системный</option>
          <option value="ru">Русский</option>
          <option value="en">English</option>
        </select>
      </label>
      <div className="set-section-head">
        <div className="set-section-title">Значок приложения</div>
        <button
          type="button"
          className="logo-auto-btn"
          data-testid="logo-opt-auto"
          aria-pressed={!isManualLogo}
          onClick={() => void setPatch({ logo_variant: "auto" })}
          title="Подбирать значок автоматически по активной цветовой схеме"
        >
          По теме
          {!isManualLogo && <IconCheck size={12} />}
        </button>
      </div>
      <div className="logo-picker-grid">
        {LOGO_VARIANTS.map((v) => (
          <button
            type="button"
            key={v.id}
            title={v.descRu}
            className="logo-opt"
            data-testid={`logo-opt-${v.id}`}
            aria-pressed={effectiveLogo === v.id}
            onClick={() => void setPatch({ logo_variant: v.id })}
          >
            <RetrLogo variant={v.id} size={28} />
            <span className="logo-opt-name">{v.label}</span>
            {effectiveLogo === v.id && <IconCheck size={13} />}
          </button>
        ))}
      </div>
    </section>
  );
}
