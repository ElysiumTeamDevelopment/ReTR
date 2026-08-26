import type { ProviderId, ReasoningMode } from "../../api/types";
import { PROVIDERS, REASONING_MODES, useAiStore } from "../../store/ai";

/** Панель глобальных настроек перевода/ИИ (паритет legacy «Global Settings»). */
export function TopBar() {
  const ai = useAiStore();
  const languages = [...ai.languages].sort((a, b) => a.name_en.localeCompare(b.name_en));

  const modelOptions =
    ai.models.includes(ai.model) || ai.model === "" ? ai.models : [ai.model, ...ai.models];
  return (
    <div className="top-bar">
      <label className="top-bar-field">
        <span>Target:</span>
        <select
          value={ai.targetLang}
          title="Target translation language. Used for Google Translate and as a hint for AI."
          onChange={(e) => void ai.setTargetLang(e.target.value)}
        >
          {!languages.some((l) => l.code === ai.targetLang) && ai.targetLang !== "" && (
            <option value={ai.targetLang}>{ai.targetLang}</option>
          )}
          {languages.map((l) => (
            <option key={l.code} value={l.code}>
              {l.name_en}
            </option>
          ))}
        </select>
      </label>
      <label className="top-bar-field">
        <span>Source:</span>
        <select
          value={ai.sourceLang}
          title="Original source language. Used for Google Translate and as a hint for AI."
          onChange={(e) => void ai.setSourceLang(e.target.value)}
        >
          <option value="auto">Auto</option>
          {!languages.some((l) => l.code === ai.sourceLang) &&
            ai.sourceLang !== "" &&
            ai.sourceLang !== "auto" && <option value={ai.sourceLang}>{ai.sourceLang}</option>}
          {languages.map((l) => (
            <option key={l.code} value={l.code}>
              {l.name_en}
            </option>
          ))}
        </select>
      </label>
      <span className="top-bar-spacer" />
      <label className="top-bar-field">
        <span>Provider:</span>
        <select
          value={ai.provider}
          onChange={(e) => void ai.setProvider(e.target.value as ProviderId)}
        >
          {PROVIDERS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
              {!ai.isConfigured(p.id) ? " (not configured)" : ""}
            </option>
          ))}
        </select>
      </label>
      <label className="top-bar-field">
        <span>Model:</span>
        <select
          value={ai.model}
          disabled={ai.modelsLoading}
          title="Model list loads after the provider is configured (cached 5 min)."
          onChange={(e) => void ai.setModel(e.target.value)}
        >
          {ai.modelsLoading && <option value={ai.model}>Loading models…</option>}
          {!ai.modelsLoading && ai.model === "" && <option value="">(default)</option>}
          {!ai.modelsLoading &&
            modelOptions.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
        </select>
      </label>
      <label className="top-bar-field">
        <span>Reasoning:</span>
        <select
          value={ai.reasoning}
          title="Reasoning (chain-of-thought) effort for AI providers that support it. Off speeds up models that otherwise think for a long time."
          onChange={(e) => void ai.setReasoning(e.target.value as ReasoningMode)}
        >
          {REASONING_MODES.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </label>
      <button
        className="btn"
        disabled={ai.modelsLoading}
        title="Reload model list"
        onClick={() => void ai.loadModels()}
      >
        ↻
      </button>
    </div>
  );
}
