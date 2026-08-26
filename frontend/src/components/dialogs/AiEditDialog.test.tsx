import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { api } from "../../api/ipc";
import type { DocMeta, Item } from "../../api/types";
import { useAiStore } from "../../store/ai";
import { useSessionStore } from "../../store/session";
import { useUiStore } from "../../store/ui";
import { AiEditDialog } from "./AiEditDialog";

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
    aiRefine: vi.fn(),
    docEditItem: vi.fn(),
  },
}));

vi.mock("../../store/settings", () => ({
  useSettingsStore: { getState: () => ({ setPatch: vi.fn(async () => true) }) },
  settingsRef: () => null,
}));

const mocked = vi.mocked(api);

function makeMeta(over: Partial<DocMeta> = {}): DocMeta {
  return {
    path: "/a.rpy",
    output_path: "/a.rpy",
    mode: "translate",
    modified: false,
    item_count: 1,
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
    text: "Привет",
    initial_text: "Привет",
    span: { line: 2, start: 4, end: 14, quoted: true },
    char_tag: "e",
    variable_name: null,
    var_keyword: null,
    context: { label: null, screen: null, translate_lang: "russian", translate_id: "x" },
    original: { line_idx: 1, text: "Hello", via: "comment" },
    has_marker: false,
    modified: false,
    ...over,
  };
}

function seed(item: Item, meta: DocMeta = makeMeta()): void {
  useSessionStore.setState({
    tabs: [{ doc_id: 1, title: "a.rpy", path: "/a.rpy", modified: false }],
    activeDocId: 1,
    docs: { 1: { meta, items: [item], total: 1 } },
    selectedIds: [item.id],
    busy: false,
  });
}

function resetUi(itemId: number | null): void {
  useUiStore.setState({ aiEditItemId: itemId, confirmState: null, toasts: [] });
}

describe("AiEditDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAiStore.setState({
      languages: [],
      providers: [],
      provider: "gemini",
      model: "gemini-2.0-flash",
      models: ["gemini-2.0-flash"],
      modelsLoading: false,
      reasoning: "auto",
      sourceLang: "en",
      targetLang: "ru",
      netOnline: true,
    });
  });

  it("is hidden when no item selected", () => {
    seed(makeItem());
    resetUi(null);
    const { container } = render(<AiEditDialog />);
    expect(container.firstChild).toBeNull();
  });

  it("sends refine request with default instruction and applies suggestion", async () => {
    seed(makeItem());
    resetUi(1);
    mocked.aiRefine!.mockResolvedValue({ suggestion: "Привет!", warnings: [] });
    mocked.docEditItem!.mockResolvedValue({ warnings: [], item: makeItem({ text: "Привет!" }) });

    render(<AiEditDialog />);
    expect(screen.getByText(/Edit with AI \(Google Gemini\)/)).toBeInTheDocument();

    fireEvent.click(screen.getByText("Send Request to Google Gemini"));
    await waitFor(() =>
      expect(mocked.aiRefine).toHaveBeenCalledWith(
        1,
        1,
        expect.stringContaining("Improve the text"),
        "gemini",
        "gemini-2.0-flash",
        "auto",
      ),
    );
    await waitFor(() => expect(screen.getByDisplayValue("Привет!")).toBeInTheDocument());

    fireEvent.click(screen.getByText("Apply Result"));
    await waitFor(() => expect(mocked.docEditItem).toHaveBeenCalledWith(1, 1, "Привет!"));
    expect(useUiStore.getState().aiEditItemId).toBeNull();
  });

  it("shows backend warnings and keeps custom instruction", async () => {
    seed(makeItem());
    resetUi(1);
    mocked.aiRefine!.mockResolvedValue({
      suggestion: "Привет [name]",
      warnings: ["missing variable: [x]"],
    });
    mocked.docEditItem!.mockResolvedValue({ warnings: [], item: makeItem() });

    render(<AiEditDialog />);
    const instruction = screen.getByPlaceholderText(/conversational/);
    fireEvent.change(instruction, { target: { value: "Make it shorter" } });
    fireEvent.click(screen.getByText("Send Request to Google Gemini"));
    await waitFor(() =>
      expect(mocked.aiRefine).toHaveBeenCalledWith(
        1,
        1,
        "Make it shorter",
        "gemini",
        "gemini-2.0-flash",
        "auto",
      ),
    );
    await waitFor(() => expect(screen.getByText("missing variable: [x]")).toBeInTheDocument());

    // Переменная [name] появилась — Apply требует подтверждения.
    fireEvent.click(screen.getByText("Apply Result"));
    await vi.waitFor(() => expect(useUiStore.getState().confirmState).not.toBeNull());
    useUiStore.getState().resolveConfirm("yes");
    await waitFor(() => expect(mocked.docEditItem).toHaveBeenCalledWith(1, 1, "Привет [name]"));
  });

  it("keeps Apply disabled until suggestion arrives", () => {
    seed(makeItem());
    resetUi(1);
    render(<AiEditDialog />);
    expect(screen.getByText("Apply Result")).toBeDisabled();
  });
});
