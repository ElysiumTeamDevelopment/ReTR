import { create } from "zustand";
import type { Mode } from "../api/types";

export interface Toast {
  id: number;
  kind: "info" | "warning" | "error";
  text: string;
}

export interface ConfirmButton {
  id: string;
  label: string;
  variant?: "primary" | "danger" | "default";
}

export interface ConfirmOptions {
  title: string;
  message: string;
  buttons: ConfirmButton[];
}

interface ConfirmState extends ConfirmOptions {
  resolve: (id: string | null) => void;
}

export interface ModeSelectState {
  doc_id: number;
  path: string;
  detected: Mode;
}

export interface SearchState {
  query: string;
  replacement: string;
  regex: boolean;
  case_sensitive: boolean;
  found_item_id: number | null;
}

export type LeftPanel = "search" | "project" | null;

interface UiState {
  leftPanel: LeftPanel;
  toasts: Toast[];
  confirmState: ConfirmState | null;
  modeSelect: ModeSelectState | null;
  insertLineOpen: boolean;
  settingsOpen: boolean;
  welcomeOpen: boolean;
  exitPromptOpen: boolean;
  search: SearchState;
  focusRequest: { item_id: number; seq: number } | null;
  aiEditItemId: number | null;
  translateItemId: number | null;
  apiKeyOpen: boolean;
  aboutOpen: boolean;

  setLeftPanel: (panel: LeftPanel) => void;
  pushToast: (kind: Toast["kind"], text: string) => void;
  dismissToast: (id: number) => void;
  confirm: (opts: ConfirmOptions) => Promise<string | null>;
  resolveConfirm: (id: string | null) => void;
  setModeSelect: (state: ModeSelectState | null) => void;
  setInsertLineOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setWelcomeOpen: (open: boolean) => void;
  setExitPromptOpen: (open: boolean) => void;
  setSearch: (patch: Partial<SearchState>) => void;
  requestFocus: (itemId: number) => void;
  setAiEditItem: (itemId: number | null) => void;
  setTranslateItem: (itemId: number | null) => void;
  setApiKeyOpen: (open: boolean) => void;
  setAboutOpen: (open: boolean) => void;
}

let toastSeq = 0;
let focusSeq = 0;

export const useUiStore = create<UiState>()((set, get) => ({
  leftPanel: "search",
  toasts: [],
  confirmState: null,
  modeSelect: null,
  insertLineOpen: false,
  settingsOpen: false,
  welcomeOpen: false,
  exitPromptOpen: false,
  search: {
    query: "",
    replacement: "",
    regex: false,
    case_sensitive: false,
    found_item_id: null,
  },
  focusRequest: null,
  aiEditItemId: null,
  translateItemId: null,
  apiKeyOpen: false,
  aboutOpen: false,

  setLeftPanel: (panel) => set({ leftPanel: panel }),

  pushToast: (kind, text) => {
    const id = ++toastSeq;
    set((s) => ({ toasts: [...s.toasts, { id, kind, text }] }));
    setTimeout(() => get().dismissToast(id), 6000);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  confirm: (opts) =>
    new Promise<string | null>((resolve) => {
      set({ confirmState: { ...opts, resolve } });
    }),
  resolveConfirm: (id) => {
    const st = get().confirmState;
    if (st) {
      st.resolve(id);
      set({ confirmState: null });
    }
  },

  setModeSelect: (state) => set({ modeSelect: state }),
  setInsertLineOpen: (open) => set({ insertLineOpen: open }),
  setSettingsOpen: (open) => set({ settingsOpen: open }),
  setWelcomeOpen: (open) => set({ welcomeOpen: open }),
  setExitPromptOpen: (open) => set({ exitPromptOpen: open }),
  setSearch: (patch) => set((s) => ({ search: { ...s.search, ...patch } })),
  requestFocus: (itemId) => {
    focusSeq += 1;
    set({ focusRequest: { item_id: itemId, seq: focusSeq } });
  },
  setAiEditItem: (itemId) => set({ aiEditItemId: itemId }),
  setTranslateItem: (itemId) => set({ translateItemId: itemId }),
  setApiKeyOpen: (open) => set({ apiKeyOpen: open }),
  setAboutOpen: (open) => set({ aboutOpen: open }),
}));
