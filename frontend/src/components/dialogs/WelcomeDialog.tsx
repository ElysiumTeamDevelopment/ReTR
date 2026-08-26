import { useState } from "react";
import type { ModeMethod } from "../../api/types";
import { Modal } from "../common/Modal";
import { useSettingsStore } from "../../store/settings";
import { useUiStore } from "../../store/ui";

/** Первый запуск: выбор способа выбора режима (как legacy). */
export function WelcomeDialog() {
  const open = useUiStore((s) => s.welcomeOpen);
  const setOpen = useUiStore((s) => s.setWelcomeOpen);
  const setPatch = useSettingsStore((s) => s.setPatch);
  const [method, setMethod] = useState<ModeMethod>("auto");

  if (!open) return null;

  async function choose(): Promise<void> {
    const ok = await setPatch({ mode_selection_method: method });
    if (ok) setOpen(false);
  }

  return (
    <Modal
      title="Welcome to rpyEdit"
      footer={
        <button className="btn btn-primary" onClick={() => void choose()}>
          Continue
        </button>
      }
    >
      <p className="dialog-message">How should the edit mode be chosen when opening a file?</p>
      <div className="field-col">
        <label className="check">
          <input
            type="radio"
            name="welcome-method"
            checked={method === "auto"}
            onChange={() => setMethod("auto")}
          />
          Automatic — detect mode from file contents
        </label>
        <label className="check">
          <input
            type="radio"
            name="welcome-method"
            checked={method === "manual"}
            onChange={() => setMethod("manual")}
          />
          Manual — ask every time a file is opened
        </label>
      </div>
      <p className="panel-hint">You can change this later in Settings.</p>
    </Modal>
  );
}
