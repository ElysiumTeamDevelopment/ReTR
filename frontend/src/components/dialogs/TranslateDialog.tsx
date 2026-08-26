import { useEffect, useState } from "react";
import { api, IpcError } from "../../api/ipc";
import { useAiStore } from "../../store/ai";
import { activeDoc, useSessionStore } from "../../store/session";
import { useUiStore } from "../../store/ui";
import { varsChanged } from "../../vars";
import { Modal } from "../common/Modal";

export function TranslateDialog() {
  const itemId = useUiStore((s) => s.translateItemId);
  const setTranslateItem = useUiStore((s) => s.setTranslateItem);
  const doc = useSessionStore(activeDoc);
  const docId = useSessionStore((s) => s.activeDocId);
  const editItem = useSessionStore((s) => s.editItem);
  const ai = useAiStore();

  const [result, setResult] = useState("");
  const [translating, setTranslating] = useState(false);
  const [applying, setApplying] = useState(false);

  const item = itemId !== null ? doc?.items.find((i) => i.id === itemId) : undefined;
  const mode = doc?.meta.mode ?? "direct";

  useEffect(() => {
    if (itemId !== null) {
      setResult("");
      setTranslating(false);
      setApplying(false);
    }
  }, [itemId]);

  if (itemId === null || !doc || !item || docId === null) return null;

  const index = doc.items.indexOf(item);
  const original = item.original?.text ?? "";
  const textToTranslate = mode === "translate" && original ? original : item.text;

  const langName = (code: string): string => {
    const lang = ai.languages.find((l) => l.code === code);
    return lang ? `${lang.name_en} (${code})` : code || "auto";
  };

  function close(): void {
    setTranslateItem(null);
  }

  async function translate(): Promise<void> {
    setTranslating(true);
    setResult("");
    try {
      const res = await api.translateText(textToTranslate, ai.sourceLang, ai.targetLang);
      setResult(res.translation);
    } catch (e) {
      const ui = useUiStore.getState();
      ui.pushToast("error", e instanceof IpcError ? `[${e.code}] ${e.message}` : String(e));
    } finally {
      setTranslating(false);
    }
  }

  async function apply(): Promise<void> {
    const text = result;
    if (!text.trim()) return;
    const ui = useUiStore.getState();
    if (varsChanged(textToTranslate, text)) {
      const choice = await ui.confirm({
        title: "Variable Change Detected",
        message: "A change in '[…]' variables was detected! Continue applying?",
        buttons: [
          { id: "yes", label: "Apply anyway", variant: "danger" },
          { id: "no", label: "Cancel" },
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
      title="Translate via Google Translate"
      onClose={close}
      wide
      footer={
        <>
          <button
            className="btn btn-primary"
            disabled={applying || result.trim().length === 0}
            onClick={() => void apply()}
          >
            Apply Translation
          </button>
          <button className="btn" onClick={close}>
            Cancel
          </button>
        </>
      }
    >
      <p className="panel-hint">
        Item {index + 1} / {doc.items.length} (mode: {mode})
      </p>
      <p className="panel-hint">
        Source: {langName(ai.sourceLang)} · Target: {langName(ai.targetLang)}
      </p>
      <label className="field">
        <span>Text to Translate (Original)</span>
        <textarea readOnly value={textToTranslate} rows={3} />
      </label>
      <label className="field">
        <span>Current Text/Translation</span>
        <textarea readOnly value={item.text} rows={3} />
      </label>
      <button
        className="btn"
        disabled={translating || textToTranslate.trim().length === 0 || !ai.targetLang}
        onClick={() => void translate()}
      >
        {translating ? "Translating…" : "Translate"}
      </button>
      <label className="field">
        <span>Google Translation Result</span>
        <textarea
          value={result}
          rows={4}
          placeholder="Translation will appear here…"
          onChange={(e) => setResult(e.target.value)}
        />
      </label>
    </Modal>
  );
}
