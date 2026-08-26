import { providerLabel, useAiStore } from "../../store/ai";
import { activeDoc, useSessionStore } from "../../store/session";

function basename(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

export function StatusBar() {
  const doc = useSessionStore(activeDoc);
  const selectedIds = useSessionStore((s) => s.selectedIds);
  const busy = useSessionStore((s) => s.busy);
  const netOnline = useAiStore((s) => s.netOnline);
  const provider = useAiStore((s) => s.provider);
  const isConfigured = useAiStore((s) => s.isConfigured);

  const meta = doc?.meta;
  const selected =
    doc && selectedIds.length > 0
      ? doc.items.find((i) => i.id === selectedIds[selectedIds.length - 1])
      : undefined;

  const flags: string[] = [];
  if (selected?.has_marker) flags.push("MARKER");
  if (selected?.modified) flags.push("MODIFIED");

  return (
    <footer className="status-bar">
      <span className="status-seg" title="Project (Phase 3)">
        Project: —
      </span>
      <span className="status-seg" title={meta?.output_path ?? undefined}>
        File: {meta ? `${basename(meta.output_path)}${meta.modified ? " *" : ""}` : "—"}
      </span>
      <span className="status-seg">Mode: {meta?.mode ?? "—"}</span>
      <span className="status-seg">Items: {meta?.item_count ?? 0}</span>
      <span className="status-seg">Selected: {selectedIds.length}</span>
      <span className="status-seg">Line: {selected ? selected.line_idx + 1 : "—"}</span>
      <span className="status-seg">Char: {selected?.char_tag ?? "—"}</span>
      <span className="status-seg">Type: {selected?.kind ?? "—"}</span>
      {flags.length > 0 && <span className="status-seg status-flag">[{flags.join("|")}]</span>}
      <span className="status-spacer" />
      {busy && <span className="status-seg">Working…</span>}
      <span className="status-seg" title="AI provider (Phase 4)">
        AI: {providerLabel(provider)}
        {isConfigured() ? "" : " (not configured)"}
      </span>
      <span
        className={`status-seg ${netOnline === false ? "status-flag" : ""}`}
        title="Network status (TTL 30 s)"
      >
        {netOnline === false ? "Offline" : netOnline === true ? "Online" : "Net: …"}
      </span>
    </footer>
  );
}
