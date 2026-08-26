import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { ModeMethod } from "../../api/types";
import { Modal } from "../common/Modal";
import { useSettingsStore } from "../../store/settings";
import { useUiStore } from "../../store/ui";

/** Первый запуск: выбор способа выбора режима (как legacy). */
export function WelcomeDialog() {
  const { t } = useTranslation();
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
      title={t("dialogs.welcome.title")}
      footer={
        <button className="btn btn-primary" onClick={() => void choose()}>
          {t("dialogs.welcome.continue")}
        </button>
      }
    >
      <p className="dialog-message">{t("dialogs.welcome.question")}</p>
      <div className="field-col">
        <label className="check">
          <input
            type="radio"
            name="welcome-method"
            checked={method === "auto"}
            onChange={() => setMethod("auto")}
          />
          {t("dialogs.welcome.auto")}
        </label>
        <label className="check">
          <input
            type="radio"
            name="welcome-method"
            checked={method === "manual"}
            onChange={() => setMethod("manual")}
          />
          {t("dialogs.welcome.manual")}
        </label>
      </div>
      <p className="panel-hint">{t("dialogs.welcome.hint")}</p>
    </Modal>
  );
}
