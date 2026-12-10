import { useState, type FormEvent } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useRetrStore } from "../../store/retr";
import { useUiStore } from "../../store/ui";

export interface HarnessAuthBoxState {
  running: boolean;
  message?: string | null;
  url?: string | null;
  needsInput?: boolean;
  error?: string | null;
}

export function HarnessAuthBox({
  harnessId,
  authUi,
}: {
  harnessId: string;
  authUi?: HarnessAuthBoxState;
}) {
  const submitHarnessAuthInput = useRetrStore((s) => s.submitHarnessAuthInput);
  const [codeDraft, setCodeDraft] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (!authUi || (!authUi.message && !authUi.error && !authUi.url && !authUi.needsInput)) {
    return null;
  }

  const handleOpenUrl = async (url: string) => {
    try {
      await openUrl(url);
    } catch {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  const handleCopyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      useUiStore.getState().pushToast("info", "Ссылка скопирована (можно открыть в режиме инкогнито)");
    } catch {
      /* noop */
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = codeDraft.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      const ok = await submitHarnessAuthInput(harnessId, trimmed);
      if (ok) {
        setCodeDraft("");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className={authUi.error ? "ep-status-err" : "ep-status-ok harness-auth-box"}
      data-testid={`harness-auth-log-${harnessId}`}
    >
      {(authUi.error || authUi.message) && <div>{authUi.error ?? authUi.message}</div>}

      {authUi.url && (
        <div className="harness-auth-url-row">
          <button
            type="button"
            className="m3-btn tonal sm"
            onClick={() => void handleOpenUrl(authUi.url!)}
            data-testid={`harness-auth-open-url-${harnessId}`}
          >
            Открыть в браузере
          </button>
          <button
            type="button"
            className="m3-btn ghost sm"
            onClick={() => void handleCopyUrl(authUi.url!)}
            title="Скопировать OAuth-ссылку (удобно для входа во второй аккаунт в окне инкогнито)"
          >
            Копировать ссылку
          </button>
        </div>
      )}

      {authUi.running && authUi.needsInput && (
        <form
          className="harness-auth-code-form"
          onSubmit={(e) => void handleSubmit(e)}
          data-testid={`harness-auth-code-form-${harnessId}`}
        >
          <input
            className="m3-input"
            style={{ flex: 1, minWidth: 0 }}
            placeholder="Вставьте код авторизации или callback URL…"
            value={codeDraft}
            onChange={(e) => setCodeDraft(e.target.value)}
            autoFocus
            data-testid={`harness-auth-code-input-${harnessId}`}
          />
          <button
            type="submit"
            className="m3-btn primary sm"
            disabled={!codeDraft.trim() || submitting}
            data-testid={`harness-auth-code-submit-${harnessId}`}
          >
            {submitting ? "…" : "Подтвердить"}
          </button>
        </form>
      )}
    </div>
  );
}
