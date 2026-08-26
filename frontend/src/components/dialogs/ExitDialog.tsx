import { useTranslation } from "react-i18next";
import { confirmExit } from "../../actions";
import { Modal } from "../common/Modal";
import { useUiStore } from "../../store/ui";

/** Подтверждение выхода с несохранёнными документами (Save All / Exit / Cancel). */
export function ExitDialog() {
  const { t } = useTranslation();
  const open = useUiStore((s) => s.exitPromptOpen);
  if (!open) return null;
  return (
    <Modal
      title={t("dialogs.exit.title")}
      onClose={() => void confirmExit("cancel")}
      footer={
        <>
          <button className="btn btn-primary" onClick={() => void confirmExit("save_all")}>
            {t("dialogs.exit.saveAllExit")}
          </button>
          <button className="btn btn-danger" onClick={() => void confirmExit("exit")}>
            {t("dialogs.exit.exitNoSave")}
          </button>
          <button className="btn" onClick={() => void confirmExit("cancel")}>
            {t("common.cancel")}
          </button>
        </>
      }
    >
      <p className="dialog-message">{t("dialogs.exit.message")}</p>
    </Modal>
  );
}
