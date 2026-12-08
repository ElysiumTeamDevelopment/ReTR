import { useTranslation } from "react-i18next";
import type { ProviderId, ReasoningMode } from "../../api/types";
import {
  langLabel,
  PROVIDERS,
  REASONING_MODES,
  providerLabel,
  reasoningLabel,
  useAiStore,
} from "../../store/ai";

/** Панель глобальных настроек перевода/ИИ (паритет legacy «Global Settings»). */
export function TopBar() {
  const { t, i18n } = useTranslation();
  const ai = useAiStore();
  const languages = [...ai.languages].sort((a, b) =>
    langLabel(a, i18n.language).localeCompare(langLabel(b, i18n.language)),
  );

  const modelOptions =
    ai.models.includes(ai.model) || ai.model === "" ? ai.models : [ai.model, ...ai.models];
  return (
    <div className="top-bar">
      <label className="top-bar-field">
        <span>{t("topbar.target")}</span>
        <select
          value={ai.targetLang}
          title={t("topbar.targetTooltip")}
          onChange={(e) => void ai.setTargetLang(e.target.value)}
        >
          {!languages.some((l) => l.code === ai.targetLang) && ai.targetLang !== "" && (
            <option value={ai.targetLang}>{ai.targetLang}</option>
          )}
          {languages.map((l) => (
            <option key={l.code} value={l.code}>
              {langLabel(l, i18n.language)}
            </option>
          ))}
        </select>
      </label>
      <label className="top-bar-field">
        <span>{t("topbar.source")}</span>
        <select
          value={ai.sourceLang}
          title={t("topbar.sourceTooltip")}
          onChange={(e) => void ai.setSourceLang(e.target.value)}
        >
          <option value="auto">{t("common.auto")}</option>
          {!languages.some((l) => l.code === ai.sourceLang) &&
            ai.sourceLang !== "" &&
            ai.sourceLang !== "auto" && <option value={ai.sourceLang}>{ai.sourceLang}</option>}
          {languages.map((l) => (
            <option key={l.code} value={l.code}>
              {langLabel(l, i18n.language)}
            </option>
          ))}
        </select>
      </label>
      <span className="top-bar-spacer" />
      <label className="top-bar-field">
        <span>{t("topbar.provider")}</span>
        <select
          value={ai.provider}
          onChange={(e) => void ai.setProvider(e.target.value as ProviderId)}
        >
          {PROVIDERS.map((p) => (
            <option key={p.id} value={p.id}>
              {providerLabel(p.id)}
              {!ai.isConfigured(p.id) ? ` ${t("topbar.notConfigured")}` : ""}
            </option>
          ))}
        </select>
      </label>
      <label className="top-bar-field">
        <span>{t("topbar.model")}</span>
        <select
          value={ai.model}
          disabled={ai.modelsLoading}
          title={t("topbar.modelTooltip")}
          onChange={(e) => void ai.setModel(e.target.value)}
        >
          {ai.modelsLoading && <option value={ai.model}>{t("topbar.loadingModels")}</option>}
          {!ai.modelsLoading && ai.model === "" && (
            <option value="">{t("topbar.defaultModel")}</option>
          )}
          {!ai.modelsLoading &&
            modelOptions.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
        </select>
      </label>
      <label className="top-bar-field">
        <span>{t("topbar.reasoning")}</span>
        <select
          value={ai.reasoning}
          title={t("topbar.reasoningTooltip")}
          onChange={(e) => void ai.setReasoning(e.target.value as ReasoningMode)}
        >
          {REASONING_MODES.map((m) => (
            <option key={m.id} value={m.id}>
              {reasoningLabel(m.id)}
            </option>
          ))}
        </select>
      </label>
      <button
        className="btn"
        disabled={ai.modelsLoading}
        title={t("topbar.reloadModels")}
        onClick={() => void ai.loadModels(undefined, true)}
      >
        ↻
      </button>
    </div>
  );
}
