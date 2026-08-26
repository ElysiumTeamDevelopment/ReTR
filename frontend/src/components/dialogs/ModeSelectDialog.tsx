import { useState } from "react";
import type { Mode } from "../../api/types";
import { Modal } from "../common/Modal";
import { useSessionStore } from "../../store/session";
import { useUiStore } from "../../store/ui";

/** method=manual: выбор режима открытия (детектированный — по умолчанию). */
export function ModeSelectDialog() {
  const sel = useUiStore((s) => s.modeSelect);
  const setModeSelect = useUiStore((s) => s.setModeSelect);
  const confirmModeSelection = useSessionStore((s) => s.confirmModeSelection);
  const [mode, setMode] = useState<Mode | null>(null);

  if (!sel) return null;
  const chosen = mode ?? sel.detected;

  return (
    <Modal
      title="Select edit mode"
      onClose={() => setModeSelect(null)}
      footer={
        <>
          <button className="btn btn-primary" onClick={() => void confirmModeSelection(chosen)}>
            Open
          </button>
          <button className="btn" onClick={() => setModeSelect(null)}>
            Cancel
          </button>
        </>
      }
    >
      <p className="dialog-message">
        File: <code>{sel.path}</code>
        <br />
        Detected mode: <b>{sel.detected}</b>
      </p>
      <div className="field-col">
        <label className="check">
          <input
            type="radio"
            name="mode"
            checked={chosen === "direct"}
            onChange={() => setMode("direct")}
          />
          Direct — edit text in place
        </label>
        <label className="check">
          <input
            type="radio"
            name="mode"
            checked={chosen === "translate"}
            onChange={() => setMode("translate")}
          />
          Translate — edit with original column
        </label>
      </div>
    </Modal>
  );
}
