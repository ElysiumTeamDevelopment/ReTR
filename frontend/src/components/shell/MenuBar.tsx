import { useEffect, useState } from "react";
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
  title: string;
  entries: (MenuEntry | "separator")[];
}

export function MenuBar() {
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
      title: "File",
      entries: [
        { label: "Open…", shortcut: "Ctrl+O", onSelect: () => void openFilesDialog() },
        { label: "Open Project…", onSelect: () => void openProjectDialog() },
        {
          label: "Save",
          shortcut: "Ctrl+S",
          disabled: !hasDoc,
          onSelect: () => void saveActiveDoc(),
        },
        { label: "Save As…", disabled: !hasDoc, onSelect: () => void saveActiveAs() },
        { label: "Save All", shortcut: "Ctrl+Shift+S", onSelect: () => void saveAllDocs() },
        "separator",
        { label: "Close Tab", shortcut: "Ctrl+W", disabled: !hasDoc, onSelect: closeActiveTab },
        "separator",
        { label: "Exit", shortcut: "Ctrl+Q", onSelect: () => void requestExit() },
      ],
    },
    {
      title: "Edit",
      entries: [
        {
          label: "Undo",
          shortcut: "Ctrl+Z",
          disabled: !doc?.meta.can_undo,
          onSelect: () => void session.undo(),
        },
        {
          label: "Redo",
          shortcut: "Ctrl+Shift+Z",
          disabled: !doc?.meta.can_redo,
          onSelect: () => void session.redo(),
        },
        "separator",
        {
          label: "Revert Selected",
          disabled: !hasDoc || !hasSelection,
          onSelect: () => void session.revertSelected(),
        },
        { label: "Revert All", disabled: !hasDoc, onSelect: () => void session.revertAll() },
      ],
    },
    {
      title: "Navigation",
      entries: [
        {
          label: "Previous Line",
          shortcut: "Ctrl+Up",
          disabled: !hasDoc,
          onSelect: () => navigateRows(-1),
        },
        {
          label: "Next Line",
          shortcut: "Ctrl+Down",
          disabled: !hasDoc,
          onSelect: () => navigateRows(1),
        },
        "separator",
        {
          label: "Next Marker",
          shortcut: "F2",
          disabled: !hasDoc,
          onSelect: () => void session.nextMarker(),
        },
      ],
    },
    {
      title: "Tools",
      entries: [
        {
          label: "Toggle Marker",
          shortcut: "F3",
          disabled: !hasDoc || !hasSelection,
          onSelect: () => void session.toggleMarkers(selectedIds),
        },
        {
          label: "Clear All Markers",
          disabled: !hasDoc,
          onSelect: () => void session.clearMarkers(),
        },
        "separator",
        {
          label: "Insert Line (Direct)",
          disabled: !isDirect,
          onSelect: () => setInsertLineOpen(true),
        },
        {
          label: "Delete Line (Direct)",
          disabled: !isDirect || !hasSelection,
          onSelect: () => void session.deleteLines(selectedIds),
        },
        "separator",
        {
          label: "Edit with AI…",
          disabled: !aiReady,
          onSelect: () => setAiEditItem(lastSelected),
        },
        {
          label: "Google Translate…",
          disabled: !gtReady,
          onSelect: () => setTranslateItem(lastSelected),
        },
        {
          label: "Batch Google Translate…",
          disabled: !batchReady,
          onSelect: () => void startBatch(),
        },
      ],
    },
    {
      title: "Settings",
      entries: [
        { label: "General…", onSelect: () => setSettingsOpen(true) },
        { label: "API Keys…", onSelect: () => setApiKeyOpen(true) },
      ],
    },
    {
      title: "View",
      entries: [
        { label: "Toggle Search Panel", onSelect: () => setLeftPanel("search") },
        { label: "Toggle Project Panel", onSelect: () => setLeftPanel("project") },
      ],
    },
    {
      title: "Help",
      entries: [
        {
          label: "About",
          onSelect: () =>
            void useUiStore.getState().confirm({
              title: "About",
              message: "rpyEdit — Ren'Py script editor (Rust + Tauri). Version 0.1.0.",
              buttons: [{ id: "ok", label: "OK", variant: "primary" }],
            }),
        },
      ],
    },
  ];

  return (
    <div className="menu-bar">
      {openMenu !== null && <div className="menu-backdrop" onClick={() => setOpenMenu(null)} />}
      {menus.map((menu) => (
        <div key={menu.title} className="menu-root">
          <button
            className={`menu-title ${openMenu === menu.title ? "open" : ""}`}
            onClick={() => setOpenMenu(openMenu === menu.title ? null : menu.title)}
            onMouseEnter={() => {
              if (openMenu !== null) setOpenMenu(menu.title);
            }}
          >
            {menu.title}
          </button>
          {openMenu === menu.title && (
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
