import { useState } from "react";
import { Modal } from "../common/Modal";
import { useSessionStore } from "../../store/session";
import { useUiStore } from "../../store/ui";

/** Вставка строки (direct-режим); валидация — на бэкенде (rpy-core parse_single_line). */
export function InsertLineDialog() {
  const open = useUiStore((s) => s.insertLineOpen);
  const setOpen = useUiStore((s) => s.setInsertLineOpen);
  const selectedIds = useSessionStore((s) => s.selectedIds);
  const insertLine = useSessionStore((s) => s.insertLine);
  const [raw, setRaw] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const afterId = selectedIds.length > 0 ? selectedIds[selectedIds.length - 1] : null;
  const position = afterId !== null ? "after the selected line" : "at the top of the document";

  async function submit(): Promise<void> {
    if (raw.trim().length === 0) return;
    const ok = await insertLine(afterId, raw);
    if (ok) {
      setRaw("");
      setError(null);
      setOpen(false);
    } else {
      setError("Line was rejected (see toast for details).");
    }
  }

  return (
    <Modal
      title="Insert line (direct mode)"
      onClose={() => setOpen(false)}
      footer={
        <>
          <button
            className="btn btn-primary"
            disabled={raw.trim().length === 0}
            onClick={() => void submit()}
          >
            Insert
          </button>
          <button className="btn" onClick={() => setOpen(false)}>
            Cancel
          </button>
        </>
      }
    >
      <p className="dialog-message">New line will be inserted {position}.</p>
      <textarea
        className="insert-input"
        value={raw}
        placeholder={'e "Hello!"'}
        onChange={(e) => setRaw(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void submit();
          }
        }}
      />
      {error && <p className="dialog-error">{error}</p>}
      <div className="insert-examples">
        <span>Examples:</span>
        <code>e "Dialogue text"</code>
        <code>"Narration text"</code>
        <code>$ var = "value"</code>
        <code>define var = "value"</code>
      </div>
    </Modal>
  );
}
