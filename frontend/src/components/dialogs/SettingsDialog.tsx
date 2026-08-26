import { useEffect, useState } from "react";
import type { ProviderId, ReasoningMode, Settings } from "../../api/types";
import { Modal } from "../common/Modal";
import { PROVIDERS, REASONING_MODES } from "../../store/ai";
import { useSettingsStore } from "../../store/settings";
import { useUiStore } from "../../store/ui";

type Draft = Pick<
  Settings,
  | "mode_selection_method"
  | "default_source_language"
  | "default_target_language"
  | "use_detected_target_lang"
  | "auto_prepare_project"
  | "allow_empty_strings"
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
    default_provider: s.default_provider,
    default_model: s.default_model,
    default_reasoning: s.default_reasoning,
    openai_base_url: s.openai_base_url,
  };
}

export function SettingsDialog() {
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
    if (ok) setOpen(false);
  }

  return (
    <Modal
      title="Settings"
      onClose={() => setOpen(false)}
      footer={
        <>
          <button className="btn btn-primary" onClick={() => void save()}>
            Save
          </button>
          <button className="btn" onClick={() => setOpen(false)}>
            Cancel
          </button>
        </>
      }
    >
      <div className="settings-grid">
        <label className="field">
          <span>Mode selection</span>
          <select
            value={draft.mode_selection_method ?? "auto"}
            onChange={(e) =>
              setDraft({
                ...draft,
                mode_selection_method: e.target.value as "auto" | "manual",
              })
            }
          >
            <option value="auto">Auto (use detected mode)</option>
            <option value="manual">Manual (ask on open)</option>
          </select>
        </label>
        <label className="field">
          <span>Default source language</span>
          <input
            value={draft.default_source_language}
            onChange={(e) => setDraft({ ...draft, default_source_language: e.target.value })}
          />
        </label>
        <label className="field">
          <span>Default target language</span>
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
          Use detected target language
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={draft.auto_prepare_project}
            onChange={(e) => setDraft({ ...draft, auto_prepare_project: e.target.checked })}
          />
          Auto-prepare project on open (Phase 3)
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={draft.allow_empty_strings}
            onChange={(e) => setDraft({ ...draft, allow_empty_strings: e.target.checked })}
          />
          Allow empty strings
        </label>
        <h4 className="settings-section">AI / Translation</h4>
        <label className="field">
          <span>Default provider</span>
          <select
            value={draft.default_provider ?? "gemini"}
            onChange={(e) => setDraft({ ...draft, default_provider: e.target.value as ProviderId })}
          >
            {PROVIDERS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Default model</span>
          <input
            value={draft.default_model}
            placeholder="e.g. gemini-2.0-flash"
            onChange={(e) => setDraft({ ...draft, default_model: e.target.value })}
          />
        </label>
        <label className="field">
          <span>Default reasoning</span>
          <select
            value={draft.default_reasoning}
            onChange={(e) =>
              setDraft({ ...draft, default_reasoning: e.target.value as ReasoningMode })
            }
          >
            {REASONING_MODES.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>OpenAI-compatible endpoint (base URL)</span>
          <input
            value={draft.openai_base_url ?? ""}
            placeholder="https://api.openai.com"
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
          API Keys…
        </button>
        <p className="panel-hint">
          API keys are stored in the OS keychain only, never in settings.
        </p>
      </div>
    </Modal>
  );
}
