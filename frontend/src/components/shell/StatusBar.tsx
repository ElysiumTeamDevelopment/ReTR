import { useTranslation } from "react-i18next";
import { providerLabel, useAiStore } from "../../store/ai";
import { useProjectStore } from "../../store/project";
import { activeDoc, useSessionStore } from "../../store/session";
import { kindLabel } from "../table/ItemsTable";

function basename(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

export function StatusBar() {
  const { t } = useTranslation();
  const doc = useSessionStore(activeDoc);
  const selectedIds = useSessionStore((s) => s.selectedIds);
  const busy = useSessionStore((s) => s.busy);
  const projectRoot = useProjectStore((s) => s.root);
  const netOnline = useAiStore((s) => s.netOnline);
  const provider = useAiStore((s) => s.provider);
  const isConfigured = useAiStore((s) => s.isConfigured);

  const meta = doc?.meta;
  const selected =
    doc && selectedIds.length > 0
      ? doc.items.find((i) => i.id === selectedIds[selectedIds.length - 1])
      : undefined;

  const flags: string[] = [];
  if (selected?.has_marker) flags.push(t("statusbar.marker"));
  if (selected?.modified) flags.push(t("statusbar.modified"));

  return (
    <footer className="status-bar">
      <span className="status-seg" title={projectRoot ?? t("statusbar.projectTooltip")}>
        {t("statusbar.project")}: {projectRoot ? basename(projectRoot) : "—"}
      </span>
      <span className="status-seg" title={meta?.output_path ?? undefined}>
        {t("statusbar.file")}:{" "}
        {meta ? `${basename(meta.output_path)}${meta.modified ? " *" : ""}` : "—"}
      </span>
      <span className="status-seg">
        {t("statusbar.mode")}: {meta?.mode ?? "—"}
      </span>
      <span className="status-seg">
        {t("statusbar.items")}: {meta?.item_count ?? 0}
      </span>
      <span className="status-seg">
        {t("statusbar.selected")}: {selectedIds.length}
      </span>
      <span className="status-seg">
        {t("statusbar.line")}: {selected ? selected.line_idx + 1 : "—"}
      </span>
      <span className="status-seg">
        {t("statusbar.char")}: {selected?.char_tag ?? "—"}
      </span>
      <span className="status-seg">
        {t("statusbar.type")}: {selected ? kindLabel(selected.kind, t) : "—"}
      </span>
      {flags.length > 0 && <span className="status-seg status-flag">[{flags.join("|")}]</span>}
      <span className="status-spacer" />
      {busy && <span className="status-seg">{t("statusbar.working")}</span>}
      <span className="status-seg" title={t("statusbar.aiTooltip")}>
        {t("statusbar.ai")}: {providerLabel(provider)}
        {isConfigured() ? "" : ` ${t("statusbar.notConfigured")}`}
      </span>
      <span
        className={`status-seg ${netOnline === false ? "status-flag" : ""}`}
        title={t("statusbar.netTooltip")}
      >
        {netOnline === false
          ? t("statusbar.offline")
          : netOnline === true
            ? t("statusbar.online")
            : `${t("statusbar.net")}: …`}
      </span>
    </footer>
  );
}
