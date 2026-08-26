import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import App from "./App";

const fixtures = vi.hoisted(() => {
  const meta = {
    path: "/game/script.rpy",
    output_path: "/game/script.rpy",
    mode: "direct",
    modified: true,
    item_count: 1,
    markers_count: 0,
    detected_lang: null,
    target_lang: null,
    source_lang: "en",
    can_undo: false,
    can_redo: false,
  };
  const item = {
    id: 1,
    kind: "dialogue",
    line_idx: 3,
    text: "Hello world",
    initial_text: "Hello world",
    span: { line: 3, start: 4, end: 17, quoted: true },
    char_tag: "e",
    variable_name: null,
    var_keyword: null,
    context: { label: "start", screen: null, translate_lang: null, translate_id: null },
    original: null,
    has_marker: false,
    modified: false,
  };
  const settings = {
    schema_version: 3,
    mode_selection_method: "auto",
    default_source_language: "en",
    default_target_language: "ru",
    default_provider: null,
    default_model: "",
    default_reasoning: "auto",
    openai_base_url: null,
    use_detected_target_lang: true,
    auto_prepare_project: true,
    context_lines: 15,
    request_delay_ms: 1000,
    batch_delay_ms: 100,
    allow_empty_strings: true,
    theme: "system",
    ui_language: "system",
    check_updates_on_start: false,
    crash_reports: false,
    window: { w: 1200, h: 800, maximized: false },
  };
  return { meta, item, settings };
});

vi.mock("./api/ipc", () => ({
  IpcError: class IpcError extends Error {
    readonly code: string;
    constructor(code: string, message: string) {
      super(message);
      this.name = "IpcError";
      this.code = code;
    }
  },
  api: {
    sessionState: vi.fn(async () => ({
      tabs: [{ doc_id: 1, title: "script.rpy", path: "/game/script.rpy", modified: true }],
      active: 1,
    })),
    docGet: vi.fn(async () => ({ meta: fixtures.meta, items: [fixtures.item] })),
    settingsGet: vi.fn(async () => ({ settings: fixtures.settings })),
    translateLanguages: vi.fn(async () => ({ languages: [] })),
    aiProviders: vi.fn(async () => ({ providers: [] })),
    aiListModels: vi.fn(async () => ({ models: [] })),
  },
}));

vi.mock("./api/events", () => ({
  onDocMeta: vi.fn(async () => () => undefined),
  onExitRequested: vi.fn(async () => () => undefined),
  onJobProgress: vi.fn(async () => () => undefined),
  onJobFinished: vi.fn(async () => () => undefined),
  onJobItemUpdated: vi.fn(async () => () => undefined),
  onNetStatus: vi.fn(async () => () => undefined),
}));

vi.mock("./api/dialogs", () => ({
  pickRpyFiles: vi.fn(async () => []),
  pickSavePath: vi.fn(async () => null),
  pickProjectFolder: vi.fn(async () => null),
}));

describe("App", () => {
  it("renders shell: tab with modified marker, table header, status bar", async () => {
    render(<App />);
    await waitFor(() => expect(screen.getByText("script.rpy")).toBeInTheDocument());
    expect(screen.getByText("*")).toBeInTheDocument();
    expect(screen.getByText("Mode: direct")).toBeInTheDocument();
    expect(screen.getByText("File: script.rpy *")).toBeInTheDocument();
    expect(screen.getByText("Items: 1")).toBeInTheDocument();
    expect(screen.getByText("Editable")).toBeInTheDocument();
  });
});
