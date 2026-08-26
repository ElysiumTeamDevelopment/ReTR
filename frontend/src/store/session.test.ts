import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/ipc";
import type { DocMeta, Item } from "../api/types";
import { useUiStore } from "./ui";
import { activeDoc, useSessionStore, type DocState } from "./session";

vi.mock("../api/ipc", () => ({
  IpcError: class IpcError extends Error {
    readonly code: string;
    constructor(code: string, message: string) {
      super(message);
      this.name = "IpcError";
      this.code = code;
    }
  },
  api: {
    sessionState: vi.fn(),
    docGet: vi.fn(),
    docEditItem: vi.fn(),
    docSave: vi.fn(),
    docClose: vi.fn(),
    docSearchNext: vi.fn(),
    docToggleMarker: vi.fn(),
    docInsertLine: vi.fn(),
    docDeleteLine: vi.fn(),
    docDeleteLines: vi.fn(),
    docSetMarkers: vi.fn(),
    docUndo: vi.fn(),
    docRedo: vi.fn(),
  },
}));

function makeMeta(over: Partial<DocMeta> = {}): DocMeta {
  return {
    path: "/game/a.rpy",
    output_path: "/game/a.rpy",
    mode: "direct",
    modified: false,
    item_count: 2,
    markers_count: 0,
    detected_lang: null,
    target_lang: null,
    source_lang: null,
    can_undo: false,
    can_redo: false,
    ...over,
  };
}

function makeItem(over: Partial<Item> = {}): Item {
  return {
    id: 10,
    kind: "dialogue",
    line_idx: 1,
    text: "hello",
    initial_text: "hello",
    span: { line: 1, start: 0, end: 5, quoted: true },
    char_tag: "e",
    variable_name: null,
    var_keyword: null,
    context: { label: null, screen: null, translate_lang: null, translate_id: null },
    original: null,
    has_marker: false,
    modified: false,
    ...over,
  };
}

function seedDoc(docId: number, doc: DocState): void {
  useSessionStore.setState({
    tabs: [{ doc_id: docId, title: "a.rpy", path: "/game/a.rpy", modified: false }],
    activeDocId: docId,
    docs: { [docId]: doc },
    selectedIds: [],
    busy: false,
  });
}

function resetUi(): void {
  useUiStore.setState({
    toasts: [],
    search: {
      query: "",
      replacement: "",
      regex: false,
      case_sensitive: false,
      found_item_id: null,
    },
    focusRequest: null,
  });
}

describe("session store", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetUi();
    useSessionStore.setState({
      tabs: [],
      activeDocId: null,
      docs: {},
      selectedIds: [],
      busy: false,
    });
  });

  it("editItem applies returned item and returns true", async () => {
    seedDoc(1, { meta: makeMeta(), items: [makeItem()], total: 1 });
    const updated = makeItem({ text: "changed", modified: true });
    vi.mocked(api.docEditItem).mockResolvedValue({ warnings: [], item: updated });

    const ok = await useSessionStore.getState().editItem(10, "changed");
    expect(ok).toBe(true);
    expect(activeDoc(useSessionStore.getState())?.items[0].text).toBe("changed");
  });

  it("editItem reverts local text and reports error on failure", async () => {
    seedDoc(1, { meta: makeMeta(), items: [makeItem()], total: 1 });
    vi.mocked(api.docEditItem).mockRejectedValue({ code: "E_VALIDATION", message: "bad" });

    const ok = await useSessionStore.getState().editItem(10, "x");
    expect(ok).toBe(false);
    expect(activeDoc(useSessionStore.getState())?.items[0].text).toBe("hello");
    expect(useUiStore.getState().toasts.length).toBeGreaterThan(0);
  });

  it("toggleMarker flips marker on all items of the same line", async () => {
    seedDoc(1, {
      meta: makeMeta(),
      items: [
        makeItem({ id: 1, line_idx: 4 }),
        makeItem({ id: 2, line_idx: 4, kind: "narration" }),
      ],
      total: 2,
    });
    vi.mocked(api.docToggleMarker).mockResolvedValue({ has_marker: true });

    await useSessionStore.getState().toggleMarker(1);
    const items = activeDoc(useSessionStore.getState())?.items ?? [];
    expect(items.every((i) => i.has_marker)).toBe(true);
  });

  it("searchNext selects and focuses the found item", async () => {
    seedDoc(1, { meta: makeMeta(), items: [makeItem({ id: 1 }), makeItem({ id: 2 })], total: 2 });
    useUiStore.setState((s) => ({ search: { ...s.search, query: "he" } }));
    vi.mocked(api.docSearchNext).mockResolvedValue({ item_id: 2 });

    await useSessionStore.getState().searchNext();
    expect(useSessionStore.getState().selectedIds).toEqual([2]);
    expect(useUiStore.getState().focusRequest?.item_id).toBe(2);
    expect(useUiStore.getState().search.found_item_id).toBe(2);
  });

  it("insertLine marks the document modified and undoable", async () => {
    seedDoc(1, { meta: makeMeta(), items: [makeItem()], total: 1 });
    vi.mocked(api.docInsertLine).mockResolvedValue({
      item_id: 11,
      item: makeItem({ id: 11, modified: true }),
    });
    // Снапшот бэкенда может нести устаревший modified — стор помечает сам.
    vi.mocked(api.docGet).mockResolvedValue({
      meta: makeMeta({ item_count: 2 }),
      items: [makeItem(), makeItem({ id: 11, modified: true })],
    });

    const ok = await useSessionStore.getState().insertLine(10, 'e "New"');
    expect(ok).toBe(true);
    const meta = activeDoc(useSessionStore.getState())?.meta;
    expect(meta?.modified).toBe(true);
    expect(meta?.can_undo).toBe(true);
    expect(meta?.can_redo).toBe(false);
    expect(useSessionStore.getState().tabs[0].modified).toBe(true);
  });

  it("deleteLines removes all selected rows and marks the document modified", async () => {
    seedDoc(1, {
      meta: makeMeta(),
      items: [makeItem({ id: 10 }), makeItem({ id: 11 }), makeItem({ id: 12 })],
      total: 3,
    });
    useSessionStore.setState({ selectedIds: [10, 12] });
    vi.mocked(api.docDeleteLines).mockResolvedValue({ deleted: 2 });
    vi.mocked(api.docGet).mockResolvedValue({
      meta: makeMeta({ item_count: 1 }),
      items: [makeItem({ id: 11 })],
    });

    await useSessionStore.getState().deleteLines([10, 12]);
    expect(api.docDeleteLines).toHaveBeenCalledWith(1, [10, 12]);
    const meta = activeDoc(useSessionStore.getState())?.meta;
    expect(meta?.modified).toBe(true);
    expect(meta?.can_undo).toBe(true);
    expect(meta?.can_redo).toBe(false);
    expect(useSessionStore.getState().tabs[0].modified).toBe(true);
    expect(useSessionStore.getState().selectedIds).toEqual([]);
    expect(activeDoc(useSessionStore.getState())?.items.map((i) => i.id)).toEqual([11]);
  });

  it("undo after batch delete refetches and enables redo", async () => {
    seedDoc(1, { meta: makeMeta(), items: [makeItem({ id: 11 })], total: 1 });
    vi.mocked(api.docUndo).mockResolvedValue({ applied: "delete_lines", items_changed: [10, 12] });
    vi.mocked(api.docGet).mockResolvedValue({
      meta: makeMeta({ item_count: 3 }),
      items: [makeItem({ id: 10 }), makeItem({ id: 11 }), makeItem({ id: 12 })],
    });

    await useSessionStore.getState().undo();
    expect(api.docUndo).toHaveBeenCalledWith(1);
    const state = useSessionStore.getState();
    expect(activeDoc(state)?.items.map((i) => i.id)).toEqual([10, 11, 12]);
    expect(activeDoc(state)?.meta.can_redo).toBe(true);
  });

  it("toggleMarkers sets markers on all selected rows when any is unmarked", async () => {
    seedDoc(1, {
      meta: makeMeta(),
      items: [
        makeItem({ id: 10, has_marker: true }),
        makeItem({ id: 11, has_marker: false }),
        makeItem({ id: 12, has_marker: false }),
      ],
      total: 3,
    });
    vi.mocked(api.docSetMarkers).mockResolvedValue({ changed: 2 });

    await useSessionStore.getState().toggleMarkers([10, 11, 12]);
    expect(api.docSetMarkers).toHaveBeenCalledWith(1, [10, 11, 12], true);
    const items = activeDoc(useSessionStore.getState())?.items ?? [];
    expect(items.every((i) => i.has_marker)).toBe(true);
    expect(activeDoc(useSessionStore.getState())?.meta.can_undo).toBe(true);
  });

  it("toggleMarkers clears markers when all selected rows are marked", async () => {
    seedDoc(1, {
      meta: makeMeta(),
      items: [makeItem({ id: 10, has_marker: true }), makeItem({ id: 11, has_marker: true })],
      total: 2,
    });
    vi.mocked(api.docSetMarkers).mockResolvedValue({ changed: 2 });

    await useSessionStore.getState().toggleMarkers([10, 11]);
    expect(api.docSetMarkers).toHaveBeenCalledWith(1, [10, 11], false);
    const items = activeDoc(useSessionStore.getState())?.items ?? [];
    expect(items.every((i) => !i.has_marker)).toBe(true);
  });

  it("closeTab saves first when action=save", async () => {
    seedDoc(1, { meta: makeMeta(), items: [makeItem()], total: 1 });
    vi.mocked(api.docSave).mockResolvedValue({ changed_lines: 1 });
    vi.mocked(api.docClose).mockResolvedValue({ closed: true, was_modified: true });
    vi.mocked(api.sessionState).mockResolvedValue({ tabs: [], active: null });

    await useSessionStore.getState().closeTab(1, "save");
    expect(api.docSave).toHaveBeenCalledWith(1);
    expect(api.docClose).toHaveBeenCalledWith(1);
    expect(useSessionStore.getState().docs[1]).toBeUndefined();
  });
});
