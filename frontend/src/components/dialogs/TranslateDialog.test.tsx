import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { api } from "../../api/ipc";
import type { DocMeta, Item } from "../../api/types";
import { useAiStore } from "../../store/ai";
import { useSessionStore } from "../../store/session";
import { useUiStore } from "../../store/ui";
import { TranslateDialog } from "./TranslateDialog";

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
    translateText: vi.fn(),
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
    original: { line_idx: 1, text: "Hello [name]", via: "comment" },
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
  useUiStore.setState({
    translateItemId: itemId,
    confirmState: null,
    toasts: [],
  });
}

describe("TranslateDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAiStore.setState({
      languages: [
        { code: "en", name_en: "English", name_ru: "Английский" },
        { code: "ru", name_en: "Russian", name_ru: "Русский" },
      ],
      providers: [],
      provider: "gemini",
      model: "",
      models: [],
      modelsLoading: false,
      sourceLang: "en",
      targetLang: "ru",
      netOnline: true,
    });
  });

  it("is hidden when no item selected", () => {
    seed(makeItem());
    resetUi(null);
    const { container } = render(<TranslateDialog />);
    expect(container.firstChild).toBeNull();
  });

  it("translates the original text and applies the result", async () => {
    seed(makeItem());
    resetUi(1);
    mocked.translateText!.mockResolvedValue({ translation: "Привет, [name]" });
    mocked.docEditItem!.mockResolvedValue({
      warnings: [],
      item: makeItem({ text: "Привет, [name]" }),
    });

    render(<TranslateDialog />);
    expect(screen.getByText(/Source: English \(en\)/)).toBeInTheDocument();
    expect(screen.getByText(/Target: Russian \(ru\)/)).toBeInTheDocument();

    fireEvent.click(screen.getByText("Translate"));
    await waitFor(() =>
      expect(mocked.translateText).toHaveBeenCalledWith("Hello [name]", "en", "ru"),
    );
    await waitFor(() => expect(screen.getByDisplayValue("Привет, [name]")).toBeInTheDocument());

    fireEvent.click(screen.getByText("Apply Translation"));
    await waitFor(() => expect(mocked.docEditItem).toHaveBeenCalledWith(1, 1, "Привет, [name]"));
    // Диалог закрылся после успешного Apply.
    expect(useUiStore.getState().translateItemId).toBeNull();
  });

  it("asks confirmation when variables change", async () => {
    seed(makeItem());
    resetUi(1);
    mocked.translateText!.mockResolvedValue({ translation: "Привет" });
    mocked.docEditItem!.mockResolvedValue({ warnings: [], item: makeItem({ text: "Привет" }) });

    render(<TranslateDialog />);
    fireEvent.click(screen.getByText("Translate"));
    await waitFor(() => expect(screen.getByDisplayValue("Привет")).toBeInTheDocument());

    fireEvent.click(screen.getByText("Apply Translation"));
    // Переменная [name] потеряна — ждём подтверждение.
    await vi.waitFor(() => expect(useUiStore.getState().confirmState).not.toBeNull());
    expect(mocked.docEditItem).not.toHaveBeenCalled();

    useUiStore.getState().resolveConfirm("no");
    await vi.waitFor(() => expect(useUiStore.getState().confirmState).toBeNull());
    expect(mocked.docEditItem).not.toHaveBeenCalled();
    // Диалог остался открыт.
    expect(useUiStore.getState().translateItemId).toBe(1);

    // Повтор с подтверждением «применить всё равно».
    fireEvent.click(screen.getByText("Apply Translation"));
    await vi.waitFor(() => expect(useUiStore.getState().confirmState).not.toBeNull());
    useUiStore.getState().resolveConfirm("yes");
    await waitFor(() => expect(mocked.docEditItem).toHaveBeenCalledWith(1, 1, "Привет"));
  });

  it("disables Translate without target language", () => {
    seed(makeItem());
    resetUi(1);
    useAiStore.setState({ targetLang: "" });
    render(<TranslateDialog />);
    expect(screen.getByText("Translate")).toBeDisabled();
  });
});
