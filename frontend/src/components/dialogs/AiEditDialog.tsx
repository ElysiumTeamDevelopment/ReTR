import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, IpcError } from "../../api/ipc";
import { providerLabel, useAiStore } from "../../store/ai";
import { activeDoc, useSessionStore } from "../../store/session";
import { useUiStore } from "../../store/ui";
import { varsChanged } from "../../vars";
import { Modal } from "../common/Modal";

export function AiEditDialog() {
  const { t } = useTranslation();
  const itemId = useUiStore((s) => s.aiEditItemId);
  const setAiEditItem = useUiStore((s) => s.setAiEditItem);
  const doc = useSessionStore(activeDoc);
  const editItem = useSessionStore((s) => s.editItem);
  const ai = useAiStore();

  const [instruction, setInstruction] = useState("");
  const [suggestion, setSuggestion] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [applying, setApplying] = useState(false);

  const item = itemId !== null ? doc?.items.find((i) => i.id === itemId) : undefined;
  const mode = doc?.meta.mode ?? "direct";
  const docId = useSessionStore((s) => s.activeDocId);

  useEffect(() => {
    if (itemId !== null) {
      setInstruction("");
      setSuggestion("");
      setWarnings([]);
      setSending(false);
      setApplying(false);
    }
  }, [itemId]);

  if (itemId === null || !doc || !item || docId === null) return null;

  const index = doc.items.indexOf(item);
  const original = item.original?.text ?? "";

  function close(): void {
    setAiEditItem(null);
  }

  async function send(): Promise<void> {
    setSending(true);
    setSuggestion("");
    setWarnings([]);
    try {
      const res = await api.aiRefine(
        docId!,
        itemId!,
        instruction.trim() || t("dialogs.aiEdit.defaultInstruction"),
        ai.provider,
        ai.model,
        ai.reasoning,
      );
      setSuggestion(res.suggestion);
      setWarnings(res.warnings);
    } catch (e) {
      const ui = useUiStore.getState();
      ui.pushToast("error", e instanceof IpcError ? `[${e.code}] ${e.message}` : String(e));
    } finally {
      setSending(false);
    }
  }

  async function apply(): Promise<void> {
    const text = suggestion;
    if (!text.trim()) return;
    const ui = useUiStore.getState();
    const compareWith = mode === "translate" && original ? original : item!.text;
    if (varsChanged(compareWith, text)) {
      const choice = await ui.confirm({
        title: t("dialogs.aiEdit.varsTitle"),
        message: t("dialogs.aiEdit.varsMessage"),
        buttons: [
          { id: "yes", label: t("dialogs.aiEdit.applyAnyway"), variant: "danger" },
          { id: "no", label: t("common.cancel") },
        ],
      });
      if (choice !== "yes") return;
    }
    setApplying(true);
    const ok = await editItem(itemId!, text);
    setApplying(false);
    if (ok) close();
  }

  return (
    <Modal
      title={t("dialogs.aiEdit.title", { provider: providerLabel(ai.provider) })}
      onClose={close}
      wide
      footer={
        <>
          <button
            className="btn btn-primary"
            disabled={sending || applying || suggestion.trim().length === 0}
            onClick={() => void apply()}
          >
            {t("dialogs.aiEdit.apply")}
          </button>
          <button className="btn" onClick={close}>
            {t("common.cancel")}
          </button>
        </>
      }
    >
      <p className="panel-hint">
        {t("dialogs.aiEdit.itemIndex", {
          i: index + 1,
          n: doc.items.length,
          mode,
          provider: providerLabel(ai.provider),
        })}
        {ai.model ? t("dialogs.aiEdit.modelSuffix", { model: ai.model }) : ""}
      </p>
      {mode === "translate" && (
        <label className="field">
          <span>{t("dialogs.aiEdit.original")}</span>
          <textarea readOnly value={original} rows={3} />
        </label>
      )}
      <label className="field">
        <span>
          {mode === "translate"
            ? t("dialogs.aiEdit.currentTranslation")
            : t("dialogs.aiEdit.currentText")}
        </span>
        <textarea readOnly value={item.text} rows={3} />
      </label>
      <label className="field">
        <span>{t("dialogs.aiEdit.instruction")}</span>
        <textarea
          value={instruction}
          rows={2}
          placeholder={t("dialogs.aiEdit.instructionPlaceholder")}
          onChange={(e) => setInstruction(e.target.value)}
        />
      </label>
      <button className="btn" disabled={sending} onClick={() => void send()}>
        {sending
          ? t("dialogs.aiEdit.sending")
          : t("dialogs.aiEdit.send", { provider: providerLabel(ai.provider) })}
      </button>
      <label className="field">
        <span>{t("dialogs.aiEdit.suggestion")}</span>
        <textarea
          value={suggestion}
          rows={4}
          placeholder={t("dialogs.aiEdit.suggestionPlaceholder")}
          onChange={(e) => setSuggestion(e.target.value)}
        />
      </label>
      {warnings.length > 0 && (
        <div className="prep-details">
          <h4>{t("dialogs.aiEdit.warnings")}</h4>
          <ul>
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  );
}
