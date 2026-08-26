import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import type { DocMeta, Item } from "../api/types";
import { useSessionStore } from "../store/session";
import { useHotkeys } from "./useHotkeys";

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
    docGet: vi.fn(),
    docUndo: vi.fn(),
    docRedo: vi.fn(),
  },
}));

vi.mock("../api/dialogs", () => ({
  pickRpyFiles: vi.fn(async () => []),
  pickSavePath: vi.fn(async () => null),
  pickProjectFolder: vi.fn(async () => null),
}));

import { api } from "../api/ipc";

function makeMeta(over: Partial<DocMeta> = {}): DocMeta {
  return {
    path: "/game/a.rpy",
    output_path: "/game/a.rpy",
    mode: "direct",
    modified: false,
    item_count: 1,
    markers_count: 0,
    detected_lang: null,
    target_lang: null,
    source_lang: null,
    can_undo: true,
    can_redo: false,
    ...over,
  };
}

function makeItem(): Item {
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
  };
}

function Harness() {
  useHotkeys();
  return null;
}

function pressKey(init: KeyboardEventInit): void {
  window.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
}

describe("useHotkeys", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useSessionStore.setState({
      tabs: [{ doc_id: 1, title: "a.rpy", path: "/game/a.rpy", modified: false }],
      activeDocId: 1,
      docs: { 1: { meta: makeMeta(), items: [makeItem()], total: 1 } },
      selectedIds: [],
      busy: false,
    });
  });

  it("Ctrl+Z triggers undo on the active document", async () => {
    vi.mocked(api.docUndo).mockResolvedValue({ applied: "edit_text", items_changed: [10] });
    vi.mocked(api.docGet).mockResolvedValue({ meta: makeMeta(), items: [makeItem()] });
    render(<Harness />);
    pressKey({ ctrlKey: true, key: "z", code: "KeyZ" });
    await vi.waitFor(() => expect(api.docUndo).toHaveBeenCalledWith(1));
  });

  it("Ctrl+Z works on non-Latin layouts (matched by physical key code)", async () => {
    vi.mocked(api.docUndo).mockResolvedValue({ applied: "delete_line", items_changed: [10] });
    vi.mocked(api.docGet).mockResolvedValue({ meta: makeMeta(), items: [makeItem()] });
    render(<Harness />);
    // Русская раскладка: физическая Z даёт e.key === "я".
    pressKey({ ctrlKey: true, key: "я", code: "KeyZ" });
    await vi.waitFor(() => expect(api.docUndo).toHaveBeenCalledWith(1));
  });

  it("Ctrl+Shift+Z triggers redo", async () => {
    vi.mocked(api.docRedo).mockResolvedValue({ applied: "insert_line", items_changed: [10] });
    vi.mocked(api.docGet).mockResolvedValue({ meta: makeMeta(), items: [makeItem()] });
    render(<Harness />);
    pressKey({ ctrlKey: true, shiftKey: true, key: "Z", code: "KeyZ" });
    await vi.waitFor(() => expect(api.docRedo).toHaveBeenCalledWith(1));
  });

  it("Ctrl+Z is ignored while typing in a field", () => {
    render(<Harness />);
    const textarea = document.createElement("textarea");
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.dispatchEvent(
      new KeyboardEvent("keydown", { ctrlKey: true, key: "z", code: "KeyZ", bubbles: true }),
    );
    expect(api.docUndo).not.toHaveBeenCalled();
    textarea.remove();
  });
});
