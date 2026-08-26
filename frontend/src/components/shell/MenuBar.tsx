import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  closeActiveTab,
  navigateRows,
  openFilesDialog,
  openProjectDialog,
  requestExit,
  saveActiveAs,
  saveActiveDoc,
  saveAllDocs,
} from "../../actions";
import { checkForUpdatesInteractive } from "../../updates";
import { useAiStore } from "../../store/ai";
import { useJobsStore } from "../../store/jobs";
import { activeDoc, useSessionStore } from "../../store/session";
import { useUiStore } from "../../store/ui";

interface MenuEntry {
  label: string;
  shortcut?: string;
  disabled?: boolean;
  onSelect: () => void;
}

interface MenuDef {
  id: string;
  title: string;
  entries: (MenuEntry | "separator")[];
}

export function MenuBar() {
  const { t } = useTranslation();
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const doc = useSessionStore(activeDoc);
  const selectedIds = useSessionStore((s) => s.selectedIds);
  const session = useSessionStore();
  const setLeftPanel = useUiStore((s) => s.setLeftPanel);
  const setSettingsOpen = useUiStore((s) => s.setSettingsOpen);
  const setInsertLineOpen = useUiStore((s) => s.setInsertLineOpen);
  const setAiEditItem = useUiStore((s) => s.setAiEditItem);
  const setTranslateItem = useUiStore((s) => s.setTranslateItem);
  const setApiKeyOpen = useUiStore((s) => s.setApiKeyOpen);
  const setAboutOpen = useUiStore((s) => s.setAboutOpen);
  const startBatch = useJobsStore((s) => s.startBatch);
  const batchRunning = useJobsStore((s) => s.batchRunning);
  const netOnline = useAiStore((s) => s.netOnline);
  const isConfigured = useAiStore((s) => s.isConfigured);
  const targetLang = useAiStore((s) => s.targetLang);

  useEffect(() => {
    if (openMenu === null) return;
    function onKey(e: KeyboardEvent): void {
      if (e.key === "Escape") setOpenMenu(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openMenu]);

  const hasDoc = doc !== undefined;
  const hasSelection = selectedIds.length > 0;
  const isDirect = doc?.meta.mode === "direct";
  const offline = netOnline === false;
  const lastSelected = hasSelection ? selectedIds[selectedIds.length - 1] : null;
  const aiReady = hasDoc && hasSelection && !offline && isConfigured();
  const gtReady = hasDoc && hasSelection && !offline && targetLang !== "";
  const batchReady = gtReady && !batchRunning;

  const menus: MenuDef[] = [
    {
      id: "file",
      title: t("menu.file.title"),
      entries: [
        { label: t("menu.file.open"), shortcut: "Ctrl+O", onSelect: () => void openFilesDialog() },
        { label: t("menu.file.openProject"), onSelect: () => void openProjectDialog() },
        {
          label: t("menu.file.save"),
          shortcut: "Ctrl+S",
          disabled: !hasDoc,
          onSelect: () => void saveActiveDoc(),
        },
        { label: t("menu.file.saveAs"), disabled: !hasDoc, onSelect: () => void saveActiveAs() },
        {
          label: t("menu.file.saveAll"),
          shortcut: "Ctrl+Shift+S",
          onSelect: () => void saveAllDocs(),
        },
        "separator",
        {
          label: t("menu.file.closeTab"),
          shortcut: "Ctrl+W",
          disabled: !hasDoc,
          onSelect: closeActiveTab,
        },
        "separator",
        { label: t("menu.file.exit"), shortcut: "Ctrl+Q", onSelect: () => void requestExit() },
      ],
    },
    {
      id: "edit",
      title: t("menu.edit.title"),
      entries: [
        {
          label: t("menu.edit.undo"),
          shortcut: "Ctrl+Z",
          disabled: !doc?.meta.can_undo,
          onSelect: () => void session.undo(),
        },
        {
          label: t("menu.edit.redo"),
          shortcut: "Ctrl+Shift+Z",
          disabled: !doc?.meta.can_redo,
          onSelect: () => void session.redo(),
        },
        "separator",
        {
          label: t("menu.edit.revertSelected"),
          disabled: !hasDoc || !hasSelection,
          onSelect: () => void session.revertSelected(),
        },
        {
          label: t("menu.edit.revertAll"),
          disabled: !hasDoc,
          onSelect: () => void session.revertAll(),
        },
      ],
    },
    {
      id: "navigation",
      title: t("menu.navigation.title"),
      entries: [
        {
          label: t("menu.navigation.prevLine"),
          shortcut: "Ctrl+Up",
          disabled: !hasDoc,
          onSelect: () => navigateRows(-1),
        },
        {
          label: t("menu.navigation.nextLine"),
          shortcut: "Ctrl+Down",
          disabled: !hasDoc,
          onSelect: () => navigateRows(1),
        },
        "separator",
        {
          label: t("menu.navigation.nextMarker"),
          shortcut: "F2",
          disabled: !hasDoc,
          onSelect: () => void session.nextMarker(),
        },
      ],
    },
    {
      id: "tools",
      title: t("menu.tools.title"),
      entries: [
        {
          label: t("menu.tools.toggleMarker"),
          shortcut: "F3",
          disabled: !hasDoc || !hasSelection,
          onSelect: () => void session.toggleMarkers(selectedIds),
        },
        {
          label: t("menu.tools.clearMarkers"),
          disabled: !hasDoc,
          onSelect: () => void session.clearMarkers(),
        },
        "separator",
        {
          label: t("menu.tools.insertLine"),
          disabled: !isDirect,
          onSelect: () => setInsertLineOpen(true),
        },
        {
          label: t("menu.tools.deleteLine"),
          disabled: !isDirect || !hasSelection,
          onSelect: () => void session.deleteLines(selectedIds),
        },
        "separator",
        {
          label: t("menu.tools.aiEdit"),
          disabled: !aiReady,
          onSelect: () => setAiEditItem(lastSelected),
        },
        {
          label: t("menu.tools.translate"),
          disabled: !gtReady,
          onSelect: () => setTranslateItem(lastSelected),
        },
        {
          label: t("menu.tools.batchTranslate"),
          disabled: !batchReady,
          onSelect: () => void startBatch(),
        },
      ],
    },
    {
      id: "settings",
      title: t("menu.settings.title"),
      entries: [
        { label: t("menu.settings.general"), onSelect: () => setSettingsOpen(true) },
        { label: t("menu.settings.apiKeys"), onSelect: () => setApiKeyOpen(true) },
      ],
    },
    {
      id: "view",
      title: t("menu.view.title"),
      entries: [
        { label: t("menu.view.toggleSearch"), onSelect: () => setLeftPanel("search") },
        { label: t("menu.view.toggleProject"), onSelect: () => setLeftPanel("project") },
      ],
    },
    {
      id: "help",
      title: t("menu.help.title"),
      entries: [
        { label: t("menu.help.checkUpdates"), onSelect: () => void checkForUpdatesInteractive() },
        { label: t("menu.help.about"), onSelect: () => setAboutOpen(true) },
      ],
    },
  ];

  return (
    <div className="menu-bar">
      {openMenu !== null && <div className="menu-backdrop" onClick={() => setOpenMenu(null)} />}
      {menus.map((menu) => (
        <div key={menu.id} className="menu-root">
          <button
            className={`menu-title ${openMenu === menu.id ? "open" : ""}`}
            onClick={() => setOpenMenu(openMenu === menu.id ? null : menu.id)}
            onMouseEnter={() => {
              if (openMenu !== null) setOpenMenu(menu.id);
            }}
          >
            {menu.title}
          </button>
          {openMenu === menu.id && (
            <div className="menu-dropdown">
              {menu.entries.map((entry, i) =>
                entry === "separator" ? (
                  <div key={`sep-${i}`} className="menu-sep" />
                ) : (
                  <button
                    key={entry.label}
                    className="menu-item"
                    disabled={entry.disabled}
                    onClick={() => {
                      setOpenMenu(null);
                      entry.onSelect();
                    }}
                  >
                    <span>{entry.label}</span>
                    {entry.shortcut && <span className="menu-shortcut">{entry.shortcut}</span>}
                  </button>
                ),
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
