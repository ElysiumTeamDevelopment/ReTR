import { create } from "zustand";
import { api, IpcError } from "../api/ipc";
import type { DocMeta, Item, Mode, TabInfo } from "../api/types";
import i18n from "../i18n";
import { useUiStore } from "./ui";

const PAGE_SIZE = 5000;

export interface DocState {
  meta: DocMeta;
  items: Item[];
  total: number;
}

interface SessionState {
  tabs: TabInfo[];
  activeDocId: number | null;
  docs: Record<number, DocState>;
  selectedIds: number[];
  busy: boolean;

  syncFromBackend: () => Promise<void>;
  openFiles: (paths: string[]) => Promise<void>;
  confirmModeSelection: (mode: Mode) => Promise<void>;
  closeTab: (docId: number, action: "save" | "discard") => Promise<void>;
  setActive: (docId: number) => Promise<void>;
  loadDoc: (docId: number) => Promise<void>;
  loadMore: (docId: number) => Promise<void>;
  refetchDoc: (docId: number) => Promise<void>;

  selectOnly: (itemId: number) => void;
  toggleSelect: (itemId: number) => void;
  selectMany: (itemIds: number[]) => void;
  clearSelection: () => void;

  applyMeta: (docId: number, meta: DocMeta) => void;
  patchItem: (docId: number, item: Item) => void;
  patchItems: (docId: number, items: Item[]) => void;
  applyItemText: (docId: number, itemId: number, text: string) => void;

  editItem: (itemId: number, text: string) => Promise<boolean>;
  revertSelected: () => Promise<void>;
  revertAll: () => Promise<void>;
  toggleMarker: (itemId: number) => Promise<void>;
  clearMarkers: () => Promise<void>;
  nextMarker: () => Promise<void>;
  searchNext: () => Promise<void>;
  replaceCurrent: () => Promise<void>;
  replaceAll: () => Promise<void>;
  insertLine: (afterItemId: number | null, rawLine: string) => Promise<boolean>;
  deleteLines: (itemIds: number[]) => Promise<void>;
  toggleMarkers: (itemIds: number[]) => Promise<void>;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  saveActive: () => Promise<boolean>;
  saveAs: (path: string) => Promise<boolean>;
  saveAll: () => Promise<boolean>;
}

function reportError(e: unknown): void {
  const ui = useUiStore.getState();
  if (e instanceof IpcError) {
    ui.pushToast("error", `[${e.code}] ${e.message}`);
  } else {
    ui.pushToast("error", e instanceof Error ? e.message : String(e));
  }
}

function findItem(doc: DocState | undefined, id: number): Item | undefined {
  return doc?.items.find((i) => i.id === id);
}

/** Локальная правка меты документа + индикатора вкладки (до прихода app://doc_meta). */
function withMetaPatch(
  s: SessionState,
  docId: number,
  patch: Partial<DocMeta>,
): Partial<SessionState> {
  const doc = s.docs[docId];
  const docs = doc ? { ...s.docs, [docId]: { ...doc, meta: { ...doc.meta, ...patch } } } : s.docs;
  const modified = patch.modified;
  const tabs =
    modified === undefined
      ? s.tabs
      : s.tabs.map((t) => (t.doc_id === docId ? { ...t, modified } : t));
  return { docs, tabs };
}

/** Вставка/удаление строки — новая undo-операция: redo-стек очищается. */
const STRUCTURAL_OP: Partial<DocMeta> = { modified: true, can_undo: true, can_redo: false };

export const useSessionStore = create<SessionState>()((set, get) => ({
  tabs: [],
  activeDocId: null,
  docs: {},
  selectedIds: [],
  busy: false,

  syncFromBackend: async () => {
    try {
      const st = await api.sessionState();
      set({ tabs: st.tabs, activeDocId: st.active });
      if (st.active !== null && !get().docs[st.active]) {
        await get().loadDoc(st.active);
      }
    } catch (e) {
      reportError(e);
    }
  },

  openFiles: async (paths) => {
    const ui = useUiStore.getState();
    set({ busy: true });
    try {
      for (const path of paths) {
        try {
          const opened = await api.docOpen(path, "auto");
          await get().loadDoc(opened.doc_id);
          await get().syncFromBackend();
          if (opened.needs_mode_selection) {
            ui.setModeSelect({
              doc_id: opened.doc_id,
              path,
              detected: opened.detected_mode,
            });
          }
        } catch (e) {
          reportError(e);
        }
      }
    } finally {
      set({ busy: false });
    }
  },

  confirmModeSelection: async (mode) => {
    const ui = useUiStore.getState();
    const sel = ui.modeSelect;
    if (!sel) return;
    ui.setModeSelect(null);
    try {
      await api.docOpen(sel.path, mode);
      await get().loadDoc(sel.doc_id);
      await get().syncFromBackend();
    } catch (e) {
      reportError(e);
    }
  },

  closeTab: async (docId, action) => {
    try {
      if (action === "save") {
        await api.docSave(docId);
      }
      await api.docClose(docId);
      set((s) => {
        const docs = { ...s.docs };
        delete docs[docId];
        return { docs };
      });
      await get().syncFromBackend();
    } catch (e) {
      reportError(e);
    }
  },

  setActive: async (docId) => {
    try {
      await api.sessionSetActive(docId);
      set({ activeDocId: docId, selectedIds: [] });
      if (!get().docs[docId]) {
        await get().loadDoc(docId);
      }
    } catch (e) {
      reportError(e);
    }
  },

  loadDoc: async (docId) => {
    try {
      const snap = await api.docGet(docId, 0, PAGE_SIZE);
      set((s) => ({
        docs: {
          ...s.docs,
          [docId]: { meta: snap.meta, items: snap.items, total: snap.meta.item_count },
        },
      }));
    } catch (e) {
      reportError(e);
    }
  },

  loadMore: async (docId) => {
    const doc = get().docs[docId];
    if (!doc || doc.items.length >= doc.total) return;
    try {
      const snap = await api.docGet(docId, doc.items.length, PAGE_SIZE);
      set((s) => ({
        docs: {
          ...s.docs,
          [docId]: { ...doc, items: [...doc.items, ...snap.items] },
        },
      }));
    } catch (e) {
      reportError(e);
    }
  },

  refetchDoc: async (docId) => {
    await get().loadDoc(docId);
    set((s) => ({
      selectedIds: s.selectedIds.filter((id) => get().docs[docId]?.items.some((i) => i.id === id)),
    }));
  },

  selectOnly: (itemId) => set({ selectedIds: [itemId] }),
  toggleSelect: (itemId) =>
    set((s) => ({
      selectedIds: s.selectedIds.includes(itemId)
        ? s.selectedIds.filter((id) => id !== itemId)
        : [...s.selectedIds, itemId],
    })),
  selectMany: (itemIds) => set({ selectedIds: itemIds }),
  clearSelection: () => set({ selectedIds: [] }),

  applyMeta: (docId, meta) => {
    set((s) => {
      const doc = s.docs[docId];
      const tabs = s.tabs.map((t) =>
        t.doc_id === docId
          ? {
              ...t,
              modified: meta.modified,
              title: meta.output_path.split(/[\\/]/).pop() ?? t.title,
            }
          : t,
      );
      return {
        tabs,
        docs: doc ? { ...s.docs, [docId]: { ...doc, meta } } : s.docs,
      };
    });
  },

  patchItem: (docId, item) => {
    set((s) => {
      const doc = s.docs[docId];
      if (!doc) return s;
      return {
        docs: {
          ...s.docs,
          [docId]: {
            ...doc,
            items: doc.items.map((i) => (i.id === item.id ? item : i)),
          },
        },
      };
    });
  },

  patchItems: (docId, items) => {
    set((s) => {
      const doc = s.docs[docId];
      if (!doc) return s;
      const byId = new Map(items.map((i) => [i.id, i]));
      return {
        docs: {
          ...s.docs,
          [docId]: {
            ...doc,
            items: doc.items.map((i) => byId.get(i.id) ?? i),
          },
        },
      };
    });
  },

  applyItemText: (docId, itemId, text) => {
    set((s) => {
      const doc = s.docs[docId];
      if (!doc) return s;
      const items = doc.items.map((i) => (i.id === itemId ? { ...i, text, modified: true } : i));
      const meta = { ...doc.meta, modified: true };
      const tabs = s.tabs.map((t) => (t.doc_id === docId ? { ...t, modified: true } : t));
      return {
        tabs,
        docs: { ...s.docs, [docId]: { ...doc, items, meta } },
      };
    });
  },

  editItem: async (itemId, text) => {
    const { activeDocId, docs } = get();
    if (activeDocId === null) return false;
    const before = findItem(docs[activeDocId], itemId)?.text;
    try {
      const res = await api.docEditItem(activeDocId, itemId, text);
      get().patchItem(activeDocId, res.item);
      for (const w of res.warnings) {
        useUiStore.getState().pushToast("warning", w);
      }
      return true;
    } catch (e) {
      reportError(e);
      if (before !== undefined) {
        const doc = get().docs[activeDocId];
        const item = findItem(doc, itemId);
        if (item) get().patchItem(activeDocId, { ...item, text: before });
      }
      return false;
    }
  },

  revertSelected: async () => {
    const { activeDocId, selectedIds } = get();
    if (activeDocId === null || selectedIds.length === 0) return;
    try {
      const res = await api.docRevertItems(activeDocId, selectedIds);
      get().patchItems(activeDocId, res.items);
      await get().syncFromBackend();
    } catch (e) {
      reportError(e);
    }
  },

  revertAll: async () => {
    const { activeDocId } = get();
    if (activeDocId === null) return;
    try {
      const res = await api.docRevertAll(activeDocId);
      get().patchItems(activeDocId, res.items);
      await get().syncFromBackend();
    } catch (e) {
      reportError(e);
    }
  },

  toggleMarker: async (itemId) => {
    const { activeDocId, docs } = get();
    if (activeDocId === null) return;
    const item = findItem(docs[activeDocId], itemId);
    if (!item) return;
    try {
      const res = await api.docToggleMarker(activeDocId, itemId);
      const doc = get().docs[activeDocId];
      if (doc) {
        get().patchItems(
          activeDocId,
          doc.items
            .filter((i) => i.line_idx === item.line_idx)
            .map((i) => ({ ...i, has_marker: res.has_marker })),
        );
      }
    } catch (e) {
      reportError(e);
    }
  },

  clearMarkers: async () => {
    const { activeDocId } = get();
    if (activeDocId === null) return;
    try {
      await api.docClearMarkers(activeDocId);
      const doc = get().docs[activeDocId];
      if (doc) {
        get().patchItems(
          activeDocId,
          doc.items.map((i) => ({ ...i, has_marker: false })),
        );
      }
    } catch (e) {
      reportError(e);
    }
  },

  nextMarker: async () => {
    const { activeDocId, selectedIds, docs } = get();
    if (activeDocId === null) return;
    const doc = docs[activeDocId];
    if (!doc) return;
    const from = selectedIds.length > 0 ? selectedIds[selectedIds.length - 1] : undefined;
    try {
      const res = await api.docNextMarker(activeDocId, from);
      if (res.item_id !== null) {
        set({ selectedIds: [res.item_id] });
        useUiStore.getState().requestFocus(res.item_id);
      } else {
        useUiStore.getState().pushToast("info", i18n.t("toasts.noMarkers"));
      }
    } catch (e) {
      reportError(e);
    }
  },

  searchNext: async () => {
    const { activeDocId, selectedIds } = get();
    const ui = useUiStore.getState();
    const { query, regex, case_sensitive } = ui.search;
    if (activeDocId === null || query.length === 0) return;
    const from = selectedIds.length > 0 ? selectedIds[selectedIds.length - 1] : undefined;
    try {
      const res = await api.docSearchNext(activeDocId, query, regex, case_sensitive, from);
      if (res.item_id !== null) {
        set({ selectedIds: [res.item_id] });
        ui.setSearch({ found_item_id: res.item_id });
        ui.requestFocus(res.item_id);
      } else {
        ui.setSearch({ found_item_id: null });
        ui.pushToast("info", i18n.t("toasts.noMatches"));
      }
    } catch (e) {
      reportError(e);
    }
  },

  replaceCurrent: async () => {
    const { activeDocId, selectedIds } = get();
    const ui = useUiStore.getState();
    const { query, replacement, regex, case_sensitive, found_item_id } = ui.search;
    if (activeDocId === null || query.length === 0) return;
    const target = found_item_id ?? selectedIds[0];
    if (target === undefined) {
      await get().searchNext();
      return;
    }
    try {
      const res = await api.docReplace(
        activeDocId,
        target,
        query,
        replacement,
        regex,
        case_sensitive,
      );
      get().patchItem(activeDocId, res.item);
      if (res.next_item_id !== null) {
        set({ selectedIds: [res.next_item_id] });
        ui.setSearch({ found_item_id: res.next_item_id });
        ui.requestFocus(res.next_item_id);
      } else {
        ui.setSearch({ found_item_id: null });
      }
    } catch (e) {
      reportError(e);
    }
  },

  replaceAll: async () => {
    const { activeDocId } = get();
    const ui = useUiStore.getState();
    const { query, replacement, regex, case_sensitive } = ui.search;
    if (activeDocId === null || query.length === 0) return;
    try {
      const res = await api.docReplaceAll(activeDocId, query, replacement, regex, case_sensitive);
      ui.pushToast("info", i18n.t("toasts.replaced", { count: res.total }));
      if (res.total > 0) {
        await get().refetchDoc(activeDocId);
      }
    } catch (e) {
      reportError(e);
    }
  },

  insertLine: async (afterItemId, rawLine) => {
    const { activeDocId } = get();
    if (activeDocId === null) return false;
    try {
      await api.docInsertLine(activeDocId, afterItemId, rawLine);
      await get().refetchDoc(activeDocId);
      set((s) => withMetaPatch(s, activeDocId, STRUCTURAL_OP));
      return true;
    } catch (e) {
      reportError(e);
      return false;
    }
  },

  deleteLines: async (itemIds) => {
    const { activeDocId } = get();
    if (activeDocId === null || itemIds.length === 0) return;
    try {
      await api.docDeleteLines(activeDocId, itemIds);
      set((s) => ({ selectedIds: s.selectedIds.filter((id) => !itemIds.includes(id)) }));
      await get().refetchDoc(activeDocId);
      set((s) => withMetaPatch(s, activeDocId, STRUCTURAL_OP));
    } catch (e) {
      reportError(e);
    }
  },

  toggleMarkers: async (itemIds) => {
    const { activeDocId, docs } = get();
    if (activeDocId === null || itemIds.length === 0) return;
    const doc = docs[activeDocId];
    if (!doc) return;
    // Единый семантический toggle: если хоть одна строка без маркера — ставим всем,
    // иначе снимаем со всех.
    const selected = doc.items.filter((i) => itemIds.includes(i.id));
    if (selected.length === 0) return;
    const mark = selected.some((i) => !i.has_marker);
    try {
      const res = await api.docSetMarkers(activeDocId, itemIds, mark);
      const fresh = get().docs[activeDocId];
      if (fresh) {
        // Маркер ставится на строку целиком: обновляем все Item затронутых строк.
        const lines = new Set(selected.map((i) => i.line_idx));
        get().patchItems(
          activeDocId,
          fresh.items.filter((i) => lines.has(i.line_idx)).map((i) => ({ ...i, has_marker: mark })),
        );
      }
      if (res.changed > 0) {
        set((s) => withMetaPatch(s, activeDocId, { can_undo: true, can_redo: false }));
      }
    } catch (e) {
      reportError(e);
    }
  },

  undo: async () => {
    const { activeDocId } = get();
    if (activeDocId === null) return;
    try {
      const res = await api.docUndo(activeDocId);
      if (res.applied !== null) {
        await get().refetchDoc(activeDocId);
        set((s) => withMetaPatch(s, activeDocId, { can_redo: true }));
      }
    } catch (e) {
      reportError(e);
    }
  },

  redo: async () => {
    const { activeDocId } = get();
    if (activeDocId === null) return;
    try {
      const res = await api.docRedo(activeDocId);
      if (res.applied !== null) {
        await get().refetchDoc(activeDocId);
        set((s) => withMetaPatch(s, activeDocId, { can_undo: true }));
      }
    } catch (e) {
      reportError(e);
    }
  },

  saveActive: async () => {
    const { activeDocId } = get();
    if (activeDocId === null) return false;
    try {
      await api.docSave(activeDocId);
      await get().refetchDoc(activeDocId);
      await get().syncFromBackend();
      return true;
    } catch (e) {
      reportError(e);
      return false;
    }
  },

  saveAs: async (path) => {
    const { activeDocId } = get();
    if (activeDocId === null) return false;
    try {
      await api.docSaveAs(activeDocId, path);
      await get().refetchDoc(activeDocId);
      await get().syncFromBackend();
      return true;
    } catch (e) {
      reportError(e);
      return false;
    }
  },

  saveAll: async () => {
    try {
      const results = await api.docSaveAll();
      const failed = results.filter((r) => !r.ok);
      for (const f of failed) {
        useUiStore
          .getState()
          .pushToast("error", f.error ?? i18n.t("toasts.failedToSave", { id: f.doc_id }));
      }
      const { activeDocId } = get();
      if (activeDocId !== null) {
        await get().refetchDoc(activeDocId);
      }
      await get().syncFromBackend();
      return failed.length === 0;
    } catch (e) {
      reportError(e);
      return false;
    }
  },
}));

export function activeDoc(s: SessionState): DocState | undefined {
  return s.activeDocId !== null ? s.docs[s.activeDocId] : undefined;
}
