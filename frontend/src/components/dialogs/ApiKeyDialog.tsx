import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, IpcError } from "../../api/ipc";
import type { ProviderId } from "../../api/types";
import { PROVIDERS, providerLabel, useAiStore } from "../../store/ai";
import { useUiStore } from "../../store/ui";
import { Modal } from "../common/Modal";

/** Ключи — только в keyring (ARCH §6.6). */
const KEY_PROVIDERS: ProviderId[] = ["gemini", "openai_compat"];

export function ApiKeyDialog() {
  const { t } = useTranslation();
  const open = useUiStore((s) => s.apiKeyOpen);
  const setOpen = useUiStore((s) => s.setApiKeyOpen);
  const ai = useAiStore();

  const [provider, setProvider] = useState<ProviderId>("gemini");
  const [present, setPresent] = useState(false);
  const [maskedTail, setMaskedTail] = useState<string | null>(null);
  const [key, setKey] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);

  async function refreshStatus(p: ProviderId): Promise<void> {
    try {
      const res = await api.apiKeyStatus(p);
      setPresent(res.present);
      setMaskedTail(res.masked_tail);
    } catch {
      setPresent(false);
      setMaskedTail(null);
    }
  }

  useEffect(() => {
    if (!open) return;
    const initial: ProviderId = KEY_PROVIDERS.includes(ai.provider) ? ai.provider : "gemini";
    setProvider(initial);
    setKey("");
    setShow(false);
    setBusy(false);
    void refreshStatus(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  function selectProvider(p: ProviderId): void {
    setProvider(p);
    setKey("");
    void refreshStatus(p);
  }

  function report(e: unknown): void {
    const ui = useUiStore.getState();
    ui.pushToast("error", e instanceof IpcError ? `[${e.code}] ${e.message}` : String(e));
  }

  async function afterChange(): Promise<void> {
    await refreshStatus(provider);
    await ai.refreshProviders();
    await ai.loadModels(provider);
  }

  async function save(): Promise<void> {
    const trimmed = key.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      await api.apiKeySet(provider, trimmed);
      setKey("");
      useUiStore
        .getState()
        .pushToast("info", t("dialogs.apiKey.saved", { provider: providerLabel(provider) }));
      await afterChange();
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }

  async function remove(): Promise<void> {
    const ui = useUiStore.getState();
    const choice = await ui.confirm({
      title: t("dialogs.apiKey.deleteTitle"),
      message: t("dialogs.apiKey.deleteMessage", { provider: providerLabel(provider) }),
      buttons: [
        { id: "delete", label: t("common.delete"), variant: "danger" },
        { id: "cancel", label: t("common.cancel") },
      ],
    });
    if (choice !== "delete") return;
    setBusy(true);
    try {
      await api.apiKeyDelete(provider);
      useUiStore
        .getState()
        .pushToast("info", t("dialogs.apiKey.deleted", { provider: providerLabel(provider) }));
      await afterChange();
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={t("dialogs.apiKey.title")}
      onClose={() => setOpen(false)}
      footer={
        <>
          <button
            className="btn btn-primary"
            disabled={busy || key.trim().length === 0}
            onClick={() => void save()}
          >
            {t("dialogs.apiKey.saveKey")}
          </button>
          <button
            className="btn btn-danger"
            disabled={busy || !present}
            onClick={() => void remove()}
          >
            {t("dialogs.apiKey.deleteKey")}
          </button>
          <button className="btn" onClick={() => setOpen(false)}>
            {t("common.close")}
          </button>
        </>
      }
    >
      <label className="field">
        <span>{t("dialogs.apiKey.provider")}</span>
        <select value={provider} onChange={(e) => selectProvider(e.target.value as ProviderId)}>
          {PROVIDERS.filter((p) => KEY_PROVIDERS.includes(p.id)).map((p) => (
            <option key={p.id} value={p.id}>
              {providerLabel(p.id)}
            </option>
          ))}
        </select>
      </label>
      <p className="panel-hint">
        {present
          ? t("dialogs.apiKey.current", { tail: maskedTail ?? "…" })
          : t("dialogs.apiKey.absent")}
      </p>
      <label className="field">
        <span>{t("dialogs.apiKey.newKey")}</span>
        <input
          type={show ? "text" : "password"}
          value={key}
          placeholder={t("dialogs.apiKey.newKeyPlaceholder")}
          onChange={(e) => setKey(e.target.value)}
        />
      </label>
      <label className="check">
        <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
        {t("dialogs.apiKey.showKey")}
      </label>
    </Modal>
  );
}
