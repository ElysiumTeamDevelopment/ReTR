import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ProviderId, ReasoningMode, Settings } from "../../api/types";
import { Modal } from "../common/Modal";
import { applyUiLanguage, UI_LANGUAGES } from "../../i18n";
import { providerLabel, PROVIDERS, reasoningLabel, REASONING_MODES } from "../../store/ai";
import { useSettingsStore } from "../../store/settings";
import { useUiStore } from "../../store/ui";
import { applyTheme, THEMES } from "../../theme";

type Draft = Pick<
  Settings,
  | "mode_selection_method"
  | "default_source_language"
  | "default_target_language"
  | "use_detected_target_lang"
  | "auto_prepare_project"
  | "allow_empty_strings"
  | "theme"
  | "ui_language"
  | "check_updates_on_start"
  | "crash_reports"
  | "default_provider"
  | "default_model"
  | "default_reasoning"
  | "openai_base_url"
>;

function draftOf(s: Settings): Draft {
  return {
    mode_selection_method: s.mode_selection_method,
    default_source_language: s.default_source_language,
    default_target_language: s.default_target_language,
    use_detected_target_lang: s.use_detected_target_lang,
    auto_prepare_project: s.auto_prepare_project,
    allow_empty_strings: s.allow_empty_strings,
    theme: s.theme,
    ui_language: s.ui_language,
    check_updates_on_start: s.check_updates_on_start,
    crash_reports: s.crash_reports,
    default_provider: s.default_provider,
    default_model: s.default_model,
    default_reasoning: s.default_reasoning,
    openai_base_url: s.openai_base_url,
  };
}

export function SettingsDialog() {
  const { t } = useTranslation();
  const open = useUiStore((s) => s.settingsOpen);
  const setOpen = useUiStore((s) => s.setSettingsOpen);
  const setApiKeyOpen = useUiStore((s) => s.setApiKeyOpen);
  const settings = useSettingsStore((s) => s.settings);
  const setPatch = useSettingsStore((s) => s.setPatch);
  const [draft, setDraft] = useState<Draft | null>(null);

  useEffect(() => {
    if (open && settings) setDraft(draftOf(settings));
  }, [open, settings]);

  if (!open || !settings || !draft) return null;

  async function save(): Promise<void> {
    if (!draft) return;
    const ok = await setPatch(draft);
    if (ok) {
      applyUiLanguage(draft.ui_language);
      applyTheme(draft.theme);
      setOpen(false);
    }
  }

  return (
    <Modal
      title={t("dialogs.settings.title")}
      onClose={() => setOpen(false)}
      footer={
        <>
          <button className="btn btn-primary" onClick={() => void save()}>
            {t("common.save")}
          </button>
          <button className="btn" onClick={() => setOpen(false)}>
            {t("common.cancel")}
          </button>
        </>
      }
    >
      <div className="settings-grid">
        <label className="field">
          <span>{t("dialogs.settings.modeSelection")}</span>
          <select
            value={draft.mode_selection_method ?? "auto"}
            onChange={(e) =>
              setDraft({
                ...draft,
                mode_selection_method: e.target.value as "auto" | "manual",
              })
            }
          >
            <option value="auto">{t("dialogs.settings.modeAuto")}</option>
            <option value="manual">{t("dialogs.settings.modeManual")}</option>
          </select>
        </label>
        <label className="field">
          <span>{t("dialogs.settings.sourceLang")}</span>
          <input
            value={draft.default_source_language}
            onChange={(e) => setDraft({ ...draft, default_source_language: e.target.value })}
          />
        </label>
        <label className="field">
          <span>{t("dialogs.settings.targetLang")}</span>
          <input
            value={draft.default_target_language}
            onChange={(e) => setDraft({ ...draft, default_target_language: e.target.value })}
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={draft.use_detected_target_lang}
            onChange={(e) => setDraft({ ...draft, use_detected_target_lang: e.target.checked })}
          />
          {t("dialogs.settings.useDetectedTarget")}
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={draft.auto_prepare_project}
            onChange={(e) => setDraft({ ...draft, auto_prepare_project: e.target.checked })}
          />
          {t("dialogs.settings.autoPrepare")}
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={draft.allow_empty_strings}
            onChange={(e) => setDraft({ ...draft, allow_empty_strings: e.target.checked })}
          />
          {t("dialogs.settings.allowEmpty")}
        </label>

        <h4 className="settings-section">{t("dialogs.settings.appearanceSection")}</h4>
        <label className="field">
          <span>{t("dialogs.settings.uiLanguage")}</span>
          <select
            value={draft.ui_language}
            onChange={(e) => setDraft({ ...draft, ui_language: e.target.value })}
          >
            {UI_LANGUAGES.map((lng) => (
              <option key={lng} value={lng}>
                {lng === "system" ? t("dialogs.settings.langSystem") : lng.toUpperCase()}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t("dialogs.settings.theme")}</span>
          <select
            value={draft.theme}
            onChange={(e) => setDraft({ ...draft, theme: e.target.value })}
          >
            {THEMES.map((th) => (
              <option key={th} value={th}>
                {th === "system"
                  ? t("dialogs.settings.themeSystem")
                  : th === "dark"
                    ? t("dialogs.settings.themeDark")
                    : t("dialogs.settings.themeLight")}
              </option>
            ))}
          </select>
        </label>

        <h4 className="settings-section">{t("dialogs.settings.updatesSection")}</h4>
        <label className="check">
          <input
            type="checkbox"
            checked={draft.check_updates_on_start}
            onChange={(e) => setDraft({ ...draft, check_updates_on_start: e.target.checked })}
          />
          {t("dialogs.settings.checkUpdates")}
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={draft.crash_reports}
            onChange={(e) => setDraft({ ...draft, crash_reports: e.target.checked })}
          />
          {t("dialogs.settings.crashReports")}
        </label>

        <h4 className="settings-section">{t("dialogs.settings.aiSection")}</h4>
        <label className="field">
          <span>{t("dialogs.settings.defaultProvider")}</span>
          <select
            value={draft.default_provider ?? "gemini"}
            onChange={(e) => setDraft({ ...draft, default_provider: e.target.value as ProviderId })}
          >
            {PROVIDERS.map((p) => (
              <option key={p.id} value={p.id}>
                {providerLabel(p.id)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t("dialogs.settings.defaultModel")}</span>
          <input
            value={draft.default_model}
            placeholder={t("dialogs.settings.modelPlaceholder")}
            onChange={(e) => setDraft({ ...draft, default_model: e.target.value })}
          />
        </label>
        <label className="field">
          <span>{t("dialogs.settings.defaultReasoning")}</span>
          <select
            value={draft.default_reasoning}
            onChange={(e) =>
              setDraft({ ...draft, default_reasoning: e.target.value as ReasoningMode })
            }
          >
            {REASONING_MODES.map((m) => (
              <option key={m.id} value={m.id}>
                {reasoningLabel(m.id)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t("dialogs.settings.openaiBaseUrl")}</span>
          <input
            value={draft.openai_base_url ?? ""}
            placeholder={t("dialogs.settings.openaiPlaceholder")}
            onChange={(e) => setDraft({ ...draft, openai_base_url: e.target.value || null })}
          />
        </label>
        <button
          type="button"
          className="btn"
          onClick={() => {
            setOpen(false);
            setApiKeyOpen(true);
          }}
        >
          {t("dialogs.settings.apiKeys")}
        </button>
        <p className="panel-hint">{t("dialogs.settings.keysHint")}</p>
      </div>
    </Modal>
  );
}
