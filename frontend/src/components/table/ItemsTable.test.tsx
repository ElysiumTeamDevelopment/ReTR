import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { DocMeta, Item } from "../../api/types";
import { useSessionStore } from "../../store/session";
import { useUiStore } from "../../store/ui";
import { ItemsTable } from "./ItemsTable";

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 30,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        start: index * 30,
        size: 30,
        end: (index + 1) * 30,
        lane: 0,
      })),
    scrollToIndex: vi.fn(),
  }),
}));

vi.mock("../../api/ipc", () => ({
  IpcError: class IpcError extends Error {
    readonly code: string;
    constructor(code: string, message: string) {
      super(message);
      this.name = "IpcError";
      this.code = code;
    }
  },
  api: {
    docEditItem: vi.fn(),
    docToggleMarker: vi.fn(),
  },
}));

import { api } from "../../api/ipc";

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
    id: 1,
    kind: "dialogue",
    line_idx: 2,
    text: "Hello",
    initial_text: "Hello",
    span: { line: 2, start: 4, end: 11, quoted: true },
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

describe("ItemsTable", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useSessionStore.setState({
      tabs: [],
      activeDocId: null,
      docs: {},
      selectedIds: [],
      busy: false,
    });
    useUiStore.setState({
      focusRequest: null,
      search: {
        query: "",
        replacement: "",
        regex: false,
        case_sensitive: false,
        found_item_id: null,
      },
    });
  });

  it("renders editable rows via virtualizer", () => {
    useSessionStore.setState({
      activeDocId: 1,
      docs: {
        1: { meta: makeMeta(), items: [makeItem(), makeItem({ id: 2, text: "World" })], total: 2 },
      },
    });
    render(<ItemsTable />);
    expect(screen.getByDisplayValue("Hello")).toBeInTheDocument();
    expect(screen.getByDisplayValue("World")).toBeInTheDocument();
    expect(screen.getAllByText("Dialogue")).toHaveLength(2);
  });

  it("commits edit on Enter", async () => {
    useSessionStore.setState({
      activeDocId: 1,
      docs: { 1: { meta: makeMeta(), items: [makeItem()], total: 1 } },
    });
    vi.mocked(api.docEditItem).mockResolvedValue({
      warnings: [],
      item: makeItem({ text: "Changed", modified: true }),
    });
    render(<ItemsTable />);
    const input = screen.getByDisplayValue("Hello");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "Changed" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);
    await vi.waitFor(() => expect(api.docEditItem).toHaveBeenCalledWith(1, 1, "Changed"));
  });

  it("shows original column in translate mode", () => {
    useSessionStore.setState({
      activeDocId: 1,
      docs: {
        1: {
          meta: makeMeta({ mode: "translate" }),
          items: [
            makeItem({
              original: { line_idx: 1, text: "Original text", via: "comment" },
            }),
          ],
          total: 1,
        },
      },
    });
    render(<ItemsTable />);
    expect(screen.getByText("Original")).toBeInTheDocument();
    expect(screen.getByText("Original text")).toBeInTheDocument();
  });

  it("row click selects item", () => {
    useSessionStore.setState({
      activeDocId: 1,
      docs: { 1: { meta: makeMeta(), items: [makeItem({ id: 9 })], total: 1 } },
    });
    render(<ItemsTable />);
    fireEvent.click(screen.getByText("3"));
    expect(useSessionStore.getState().selectedIds).toEqual([9]);
  });

  function seedFiveRows(): void {
    useSessionStore.setState({
      activeDocId: 1,
      docs: {
        1: {
          meta: makeMeta({ item_count: 5 }),
          items: [
            makeItem({ id: 1, line_idx: 1 }),
            makeItem({ id: 2, line_idx: 2 }),
            makeItem({ id: 3, line_idx: 3 }),
            makeItem({ id: 4, line_idx: 4 }),
            makeItem({ id: 5, line_idx: 5 }),
          ],
          total: 5,
        },
      },
    });
  }

  it("shift+click selects range from the last clicked row", () => {
    seedFiveRows();
    render(<ItemsTable />);
    fireEvent.click(screen.getByText("2"));
    fireEvent.click(screen.getByText("4"), { shiftKey: true });
    expect(useSessionStore.getState().selectedIds).toEqual([1, 2, 3]);
  });

  it("shift+click extends from the anchor after ctrl+click, not from the first selected", () => {
    seedFiveRows();
    render(<ItemsTable />);
    fireEvent.click(screen.getByText("2"));
    fireEvent.click(screen.getByText("5"), { ctrlKey: true });
    fireEvent.click(screen.getByText("3"), { shiftKey: true });
    expect(useSessionStore.getState().selectedIds).toEqual([2, 3, 4]);
  });

  it("repeated shift+click keeps the original anchor", () => {
    seedFiveRows();
    render(<ItemsTable />);
    fireEvent.click(screen.getByText("4"));
    fireEvent.click(screen.getByText("5"), { shiftKey: true });
    fireEvent.click(screen.getByText("2"), { shiftKey: true });
    expect(useSessionStore.getState().selectedIds).toEqual([1, 2, 3]);
  });

  it("ctrl+shift+click adds the range to the current selection", () => {
    seedFiveRows();
    render(<ItemsTable />);
    fireEvent.click(screen.getByText("2"));
    fireEvent.click(screen.getByText("3"), { ctrlKey: true, shiftKey: true });
    expect(new Set(useSessionStore.getState().selectedIds)).toEqual(new Set([1, 2]));
  });

  it("shift+click with empty selection selects the clicked row", () => {
    seedFiveRows();
    render(<ItemsTable />);
    fireEvent.click(screen.getByText("3"), { shiftKey: true });
    expect(useSessionStore.getState().selectedIds).toEqual([2]);
  });

  it("shift mousedown suppresses native text selection", () => {
    seedFiveRows();
    render(<ItemsTable />);
    const row = screen.getByText("2").closest(".table-row");
    expect(row).not.toBeNull();
    const notCancelled = fireEvent.mouseDown(row!, { shiftKey: true });
    expect(notCancelled).toBe(false);
    const cancelledForPlainClick = fireEvent.mouseDown(row!, {});
    expect(cancelledForPlainClick).toBe(true);
  });
});
