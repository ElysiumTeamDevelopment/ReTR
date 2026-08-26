import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Mode } from "../../api/types";
import { Modal } from "../common/Modal";
import { useSessionStore } from "../../store/session";
import { useUiStore } from "../../store/ui";

/** method=manual: выбор режима открытия (детектированный — по умолчанию). */
export function ModeSelectDialog() {
  const { t } = useTranslation();
  const sel = useUiStore((s) => s.modeSelect);
  const setModeSelect = useUiStore((s) => s.setModeSelect);
  const confirmModeSelection = useSessionStore((s) => s.confirmModeSelection);
  const [mode, setMode] = useState<Mode | null>(null);

  if (!sel) return null;
  const chosen = mode ?? sel.detected;

  return (
    <Modal
      title={t("dialogs.modeSelect.title")}
      onClose={() => setModeSelect(null)}
      footer={
        <>
          <button className="btn btn-primary" onClick={() => void confirmModeSelection(chosen)}>
            {t("dialogs.modeSelect.open")}
          </button>
          <button className="btn" onClick={() => setModeSelect(null)}>
            {t("common.cancel")}
          </button>
        </>
      }
    >
      <p className="dialog-message">
        {t("dialogs.modeSelect.file")} <code>{sel.path}</code>
        <br />
        {t("dialogs.modeSelect.detected")} <b>{sel.detected}</b>
      </p>
      <div className="field-col">
        <label className="check">
          <input
            type="radio"
            name="mode"
            checked={chosen === "direct"}
            onChange={() => setMode("direct")}
          />
          {t("dialogs.modeSelect.direct")}
        </label>
        <label className="check">
          <input
            type="radio"
            name="mode"
            checked={chosen === "translate"}
            onChange={() => setMode("translate")}
          />
          {t("dialogs.modeSelect.translate")}
        </label>
      </div>
    </Modal>
  );
}
