import { useEffect, useState } from "react";
import type { Settings } from "../../api/types";
import { Modal } from "../common/Modal";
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
>;

function draftOf(s: Settings): Draft {
  return {
    mode_selection_method: s.mode_selection_method,
    default_source_language: s.default_source_language,
    default_target_language: s.default_target_language,
    use_detected_target_lang: s.use_detected_target_lang,
    auto_prepare_project: s.auto_prepare_project,
    allow_empty_strings: s.allow_empty_strings,
  };
}

/** Настройки Фазы 2 (без ИИ-полей до Фазы 4). */
export function SettingsDialog() {
  const open = useUiStore((s) => s.settingsOpen);
  const setOpen = useUiStore((s) => s.setSettingsOpen);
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
      </div>
    </Modal>
  );
}
