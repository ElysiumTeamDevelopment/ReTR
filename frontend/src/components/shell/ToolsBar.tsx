import { useAiStore } from "../../store/ai";
import { useJobsStore } from "../../store/jobs";
import { activeDoc, useSessionStore } from "../../store/session";
import { useUiStore } from "../../store/ui";

export function ToolsBar() {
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
    ? `${provider} is not configured. Add an API key in Settings → API Keys.`
    : offline
      ? "No internet connection."
      : !hasSelection
        ? "Select a line first."
        : "Open dialog to edit selected line with AI.";
  const gtHint = offline
    ? "No internet connection."
    : targetLang === ""
      ? "Target language is not specified."
      : !hasSelection
        ? "Select a line first."
        : "Open dialog to translate selected line with Google Translate.";
  const batchHint = offline
    ? "No internet connection."
    : targetLang === ""
      ? "Target language is not specified."
      : !hasSelection
        ? "Select lines first."
        : "Translate selected lines using Google Translate.";

  return (
    <div className="tools-bar">
      <button
        className="btn"
        disabled={!aiReady}
        title={aiHint}
        onClick={() => setAiEditItem(lastSelected)}
      >
        AI
      </button>
      <button
        className="btn"
        disabled={!gtReady}
        title={gtHint}
        onClick={() => setTranslateItem(lastSelected)}
      >
        GTranslate
      </button>
      <button
        className="btn"
        disabled={!batchReady}
        title={batchHint}
        onClick={() => void startBatch()}
      >
        Batch GTranslate
      </button>
      <span className="tools-sep" />
      <button
        className="btn"
        disabled={!hasDoc || !hasSelection}
        onClick={() => void session.revertSelected()}
      >
        Revert
      </button>
      <button className="btn" disabled={!hasDoc} onClick={() => void session.revertAll()}>
        Revert All
      </button>
      <span className="tools-sep" />
      <button
        className="btn"
        disabled={!hasDoc || !hasSelection}
        onClick={() => void session.toggleMarkers(selectedIds)}
      >
        Marker
      </button>
      <button className="btn" disabled={!hasDoc} onClick={() => void session.nextMarker()}>
        Next Marker
      </button>
      <button className="btn" disabled={!hasDoc} onClick={() => void session.clearMarkers()}>
        Clear Markers
      </button>
      {isDirect && (
        <>
          <span className="tools-sep" />
          <button className="btn" disabled={!hasDoc} onClick={() => setInsertLineOpen(true)}>
            Add
          </button>
          <button
            className="btn btn-danger"
            disabled={!hasDoc || !hasSelection}
            onClick={() => void session.deleteLines(selectedIds)}
          >
            Delete
          </button>
        </>
      )}
    </div>
  );
}
