import { useEffect } from "react";
import type { MessageRewindPreview } from "../../api/types";

export interface PendingRewindAction {
  mode: "edit" | "delete";
  sessionId: number;
  messageId: number;
  newContent?: string;
  preview: MessageRewindPreview;
}

interface RewindStagedDialogProps {
  pending: PendingRewindAction | null;
  onConfirm: (discardStaged: boolean) => void;
  onCancel: () => void;
}

/**
 * Компактное всплывающее окно при редактировании или удалении сообщения пользователя,
 * если после этого сообщения в буфере остались непринятые правки (`staged_edits`).
 */
export function RewindStagedDialog({ pending, onConfirm, onCancel }: RewindStagedDialogProps) {
  useEffect(() => {
    if (!pending) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pending, onCancel]);

  if (!pending) return null;

  const { mode, preview } = pending;
  const isEdit = mode === "edit";

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Непринятые правки после сообщения"
      data-testid="rewind-staged-dialog"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="modal-card">
        <div className="modal-head">
          <strong>
            {isEdit
              ? "Редактирование сообщения и непринятые правки"
              : "Удаление сообщения и непринятые правки"}
          </strong>
        </div>

        <p className="modal-body-text">
          {isEdit
            ? `Последующая переписка (${preview.deleted_messages_count} сообщ.) будет стёрта, а агент выполнит обновлённый запрос заново.`
            : `Это сообщение и вся последующая переписка (${preview.deleted_messages_count} сообщ.) будут удалены.`}
        </p>

        <div className="modal-highlight">
          После этого сообщения агент предложил{" "}
          <strong>+{preview.pending_staged_count} непринятых правок</strong> в буфере{" "}
          <code>staged_edits</code>. Что сделать с ними?
        </div>

        <div className="modal-actions">
          <button
            type="button"
            className="m3-btn ghost sm"
            onClick={onCancel}
            data-testid="rewind-cancel-btn"
          >
            Отмена
          </button>
          <button
            type="button"
            className="m3-btn tonal sm"
            onClick={() => onConfirm(false)}
            data-testid="rewind-keep-staged-btn"
          >
            Оставить правки в буфере
          </button>
          <button
            type="button"
            className="m3-btn danger sm"
            onClick={() => onConfirm(true)}
            data-testid="rewind-discard-staged-btn"
          >
            Отменить правки (+{preview.pending_staged_count})
          </button>
        </div>
      </div>
    </div>
  );
}
