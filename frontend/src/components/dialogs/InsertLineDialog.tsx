import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal } from "../common/Modal";
import { useSessionStore } from "../../store/session";
import { useUiStore } from "../../store/ui";

/** Вставка строки (direct-режим); валидация — на бэкенде (rpy-core parse_single_line). */
export function InsertLineDialog() {
  const { t } = useTranslation();
  const open = useUiStore((s) => s.insertLineOpen);
  const setOpen = useUiStore((s) => s.setInsertLineOpen);
  const selectedIds = useSessionStore((s) => s.selectedIds);
  const insertLine = useSessionStore((s) => s.insertLine);
  const [raw, setRaw] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const afterId = selectedIds.length > 0 ? selectedIds[selectedIds.length - 1] : null;
  const position =
    afterId !== null ? t("dialogs.insertLine.afterSelected") : t("dialogs.insertLine.atTop");

  async function submit(): Promise<void> {
    if (raw.trim().length === 0) return;
    const ok = await insertLine(afterId, raw);
    if (ok) {
      setRaw("");
      setError(null);
      setOpen(false);
    } else {
      setError(t("dialogs.insertLine.rejected"));
    }
  }

  return (
    <Modal
      title={t("dialogs.insertLine.title")}
      onClose={() => setOpen(false)}
      footer={
        <>
          <button
            className="btn btn-primary"
            disabled={raw.trim().length === 0}
            onClick={() => void submit()}
          >
            {t("dialogs.insertLine.insert")}
          </button>
          <button className="btn" onClick={() => setOpen(false)}>
            {t("common.cancel")}
          </button>
        </>
      }
    >
      <p className="dialog-message">{t("dialogs.insertLine.positionNote", { position })}</p>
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
        <span>{t("dialogs.insertLine.examples")}</span>
        <code>e "Dialogue text"</code>
        <code>"Narration text"</code>
        <code>$ var = "value"</code>
        <code>define var = "value"</code>
      </div>
    </Modal>
  );
}
