import { useTranslation } from "react-i18next";
import { providerLabel, useAiStore } from "../../store/ai";
import { useJobsStore } from "../../store/jobs";
import { activeDoc, useSessionStore } from "../../store/session";
import { useUiStore } from "../../store/ui";

export function ToolsBar() {
  const { t } = useTranslation();
  const doc = useSessionStore(activeDoc);
  const selectedIds = useSessionStore((s) => s.selectedIds);
  const session = useSessionStore();
  const setInsertLineOpen = useUiStore((s) => s.setInsertLineOpen);
  const setAiEditItem = useUiStore((s) => s.setAiEditItem);
  const setTranslateItem = useUiStore((s) => s.setTranslateItem);
  const startBatch = useJobsStore((s) => s.startBatch);
  const batchRunning = useJobsStore((s) => s.batchRunning);

  const provider = useAiStore((s) => s.provider);
  const netOnline = useAiStore((s) => s.netOnline);
  const targetLang = useAiStore((s) => s.targetLang);
  const isConfigured = useAiStore((s) => s.isConfigured);

  const hasDoc = doc !== undefined;
  const hasSelection = selectedIds.length > 0;
  const isDirect = doc?.meta.mode === "direct";
  const offline = netOnline === false;

  const lastSelected = selectedIds.length > 0 ? selectedIds[selectedIds.length - 1] : null;

  const aiReady = hasDoc && hasSelection && !offline && isConfigured();
  const gtReady = hasDoc && hasSelection && !offline && targetLang !== "";
  const batchReady = hasDoc && hasSelection && !offline && targetLang !== "" && !batchRunning;

  const aiHint = !isConfigured()
    ? t("toolbar.providerNotConfigured", { provider: providerLabel(provider) })
    : offline
      ? t("toolbar.noInternet")
      : !hasSelection
        ? t("toolbar.selectLine")
        : t("toolbar.aiHintOk");
  const gtHint = offline
    ? t("toolbar.noInternet")
    : targetLang === ""
      ? t("toolbar.targetNotSpecified")
      : !hasSelection
        ? t("toolbar.selectLine")
        : t("toolbar.gtHintOk");
  const batchHint = offline
    ? t("toolbar.noInternet")
    : targetLang === ""
      ? t("toolbar.targetNotSpecified")
      : !hasSelection
        ? t("toolbar.selectLines")
        : t("toolbar.batchHintOk");

  return (
    <div className="tools-bar">
      <button
        className="btn"
        disabled={!aiReady}
        title={aiHint}
        onClick={() => setAiEditItem(lastSelected)}
      >
        {t("toolbar.ai")}
      </button>
      <button
        className="btn"
        disabled={!gtReady}
        title={gtHint}
        onClick={() => setTranslateItem(lastSelected)}
      >
        {t("toolbar.gtranslate")}
      </button>
      <button
        className="btn"
        disabled={!batchReady}
        title={batchHint}
        onClick={() => void startBatch()}
      >
        {t("toolbar.batch")}
      </button>
      <span className="tools-sep" />
      <button
        className="btn"
        disabled={!hasDoc || !hasSelection}
        onClick={() => void session.revertSelected()}
      >
        {t("toolbar.revert")}
      </button>
      <button className="btn" disabled={!hasDoc} onClick={() => void session.revertAll()}>
        {t("toolbar.revertAll")}
      </button>
      <span className="tools-sep" />
      <button
        className="btn"
        disabled={!hasDoc || !hasSelection}
        onClick={() => void session.toggleMarkers(selectedIds)}
      >
        {t("toolbar.marker")}
      </button>
      <button className="btn" disabled={!hasDoc} onClick={() => void session.nextMarker()}>
        {t("toolbar.nextMarker")}
      </button>
      <button className="btn" disabled={!hasDoc} onClick={() => void session.clearMarkers()}>
        {t("toolbar.clearMarkers")}
      </button>
      {isDirect && (
        <>
          <span className="tools-sep" />
          <button className="btn" disabled={!hasDoc} onClick={() => setInsertLineOpen(true)}>
            {t("toolbar.add")}
          </button>
          <button
            className="btn btn-danger"
            disabled={!hasDoc || !hasSelection}
            onClick={() => void session.deleteLines(selectedIds)}
          >
            {t("toolbar.delete")}
          </button>
        </>
      )}
    </div>
  );
}
