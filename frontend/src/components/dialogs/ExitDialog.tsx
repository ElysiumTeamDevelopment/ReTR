import { confirmExit } from "../../actions";
import { Modal } from "../common/Modal";
import { useUiStore } from "../../store/ui";

/** Подтверждение выхода с несохранёнными документами (Save All / Exit / Cancel). */
export function ExitDialog() {
  const open = useUiStore((s) => s.exitPromptOpen);
  if (!open) return null;
  return (
    <Modal
      title="Exit"
      onClose={() => void confirmExit("cancel")}
      footer={
        <>
          <button className="btn btn-primary" onClick={() => void confirmExit("save_all")}>
            Save All & Exit
          </button>
          <button className="btn btn-danger" onClick={() => void confirmExit("exit")}>
            Exit without saving
          </button>
          <button className="btn" onClick={() => void confirmExit("cancel")}>
            Cancel
          </button>
        </>
      }
    >
      <p className="dialog-message">Some documents have unsaved changes.</p>
    </Modal>
  );
}
