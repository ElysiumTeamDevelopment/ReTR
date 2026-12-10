import { Modal } from "./Modal";
import { useUiStore } from "../../store/ui";

/** Универсальный Promise-based confirm (`useUiStore.confirm`). */
export function ConfirmDialog() {
  const state = useUiStore((s) => s.confirmState);
  const resolve = useUiStore((s) => s.resolveConfirm);
  if (!state) return null;
  return (
    <Modal
      title={state.title}
      onClose={() => resolve(null)}
      footer={
        <>
          {state.buttons.map((b) => (
            <button
              key={b.id}
              type="button"
              className={`btn ${b.variant === "primary" ? "btn-primary" : ""} ${
                b.variant === "danger" ? "btn-danger" : ""
              }`}
              onClick={() => resolve(b.id)}
            >
              {b.label}
            </button>
          ))}
        </>
      }
    >
      <p className="dialog-message">{state.message}</p>
    </Modal>
  );
}
