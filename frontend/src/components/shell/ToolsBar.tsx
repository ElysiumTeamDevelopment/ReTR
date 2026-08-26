import { activeDoc, useSessionStore } from "../../store/session";
import { useUiStore } from "../../store/ui";

export function ToolsBar() {
  const doc = useSessionStore(activeDoc);
  const selectedIds = useSessionStore((s) => s.selectedIds);
  const session = useSessionStore();
  const setInsertLineOpen = useUiStore((s) => s.setInsertLineOpen);

  const hasDoc = doc !== undefined;
  const hasSelection = selectedIds.length > 0;
  const isDirect = doc?.meta.mode === "direct";

  return (
    <div className="tools-bar">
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
