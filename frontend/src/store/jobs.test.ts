import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/ipc";
import type { BatchReport, Item } from "../api/types";
import { useAiStore } from "./ai";
import { useJobsStore } from "./jobs";
import { useSessionStore } from "./session";
import { useUiStore } from "./ui";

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
    translateBatch: vi.fn(),
    translateBatchCancel: vi.fn(),
  },
}));

vi.mock("./settings", () => ({
  useSettingsStore: { getState: () => ({ setPatch: vi.fn(async () => true) }) },
  settingsRef: () => null,
}));

const mocked = vi.mocked(api);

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

function makeReport(over: Partial<BatchReport> = {}): BatchReport {
  return {
    total: 2,
    processed: 2,
    success: 2,
    errors: 0,
    warnings: 0,
    made_changes: true,
    cancelled: false,
    details: [],
    ...over,
  };
}

function seedSession(): void {
  useSessionStore.setState({
    tabs: [{ doc_id: 1, title: "a.rpy", path: "/a.rpy", modified: false }],
    activeDocId: 1,
    docs: {
      1: {
        meta: {
          path: "/a.rpy",
          output_path: "/a.rpy",
          mode: "translate",
          modified: false,
          item_count: 2,
          markers_count: 0,
          detected_lang: null,
          target_lang: null,
          source_lang: null,
          can_undo: false,
          can_redo: false,
        },
        items: [makeItem({ id: 1 }), makeItem({ id: 2, text: "World" })],
        total: 2,
      },
    },
    selectedIds: [1, 2],
    busy: false,
  });
}

function resetJobs(): void {
  useJobsStore.setState({
    batchJobId: null,
    batchDocId: null,
    batchRunning: false,
    batchProgress: null,
    batchReport: null,
    batchReportOpen: false,
  });
}

describe("jobs store (batch GT)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetJobs();
    seedSession();
    useAiStore.setState({
      languages: [],
      providers: [],
      provider: "gemini",
      model: "",
      models: [],
      modelsLoading: false,
      sourceLang: "en",
      targetLang: "ru",
      netOnline: true,
    });
    useUiStore.setState({ toasts: [], confirmState: null });
  });

  it("starts batch after confirmation and tracks the job", async () => {
    mocked.translateBatch!.mockResolvedValue({ job_id: 9 });
    const start = useJobsStore.getState().startBatch();
    // Ждём появления confirm-диалога и подтверждаем.
    await vi.waitFor(() => expect(useUiStore.getState().confirmState).not.toBeNull());
    useUiStore.getState().resolveConfirm("start");
    await start;

    expect(mocked.translateBatch).toHaveBeenCalledWith(1, [1, 2], "en", "ru");
    const s = useJobsStore.getState();
    expect(s.batchJobId).toBe(9);
    expect(s.batchRunning).toBe(true);
    expect(s.batchProgress).toEqual({ done: 0, total: 2 });
    expect(s.batchReportOpen).toBe(true);
  });

  it("does not start when user cancels the confirmation", async () => {
    mocked.translateBatch!.mockResolvedValue({ job_id: 9 });
    const start = useJobsStore.getState().startBatch();
    await vi.waitFor(() => expect(useUiStore.getState().confirmState).not.toBeNull());
    useUiStore.getState().resolveConfirm("cancel");
    await start;

    expect(mocked.translateBatch).not.toHaveBeenCalled();
    expect(useJobsStore.getState().batchRunning).toBe(false);
  });

  it("blocks start when offline", async () => {
    useAiStore.setState({ netOnline: false });
    await useJobsStore.getState().startBatch();
    expect(mocked.translateBatch).not.toHaveBeenCalled();
    expect(useUiStore.getState().toasts.some((t) => t.kind === "error")).toBe(true);
  });

  it("blocks start without target language", async () => {
    useAiStore.setState({ targetLang: "" });
    await useJobsStore.getState().startBatch();
    expect(mocked.translateBatch).not.toHaveBeenCalled();
  });

  it("updates progress and patches items pointwise", () => {
    useJobsStore.setState({ batchJobId: 9, batchRunning: true, batchReportOpen: true });

    useJobsStore.getState().handleProgress({ job_id: 9, done: 1, total: 2, message: null });
    expect(useJobsStore.getState().batchProgress).toEqual({ done: 1, total: 2 });

    useJobsStore.getState().handleItemUpdated({ job_id: 9, doc_id: 1, item_id: 1, text: "Привет" });
    const doc = useSessionStore.getState().docs[1];
    expect(doc.items[0].text).toBe("Привет");
    expect(doc.items[0].modified).toBe(true);
    expect(doc.meta.modified).toBe(true);

    // Чужой job игнорируется.
    useJobsStore.getState().handleItemUpdated({ job_id: 99, doc_id: 1, item_id: 2, text: "x" });
    expect(useSessionStore.getState().docs[1].items[1].text).toBe("World");
  });

  it("finishes with report and cancels on demand", async () => {
    mocked.translateBatchCancel!.mockResolvedValue({});
    useJobsStore.setState({ batchJobId: 9, batchRunning: true, batchReportOpen: true });

    useJobsStore.getState().handleFinished({ job_id: 9, cancelled: false, report: makeReport() });
    let s = useJobsStore.getState();
    expect(s.batchRunning).toBe(false);
    expect(s.batchReport?.success).toBe(2);
    expect(s.batchReportOpen).toBe(true);

    useJobsStore.setState({ batchRunning: true });
    await useJobsStore.getState().cancelBatch();
    expect(mocked.translateBatchCancel).toHaveBeenCalledWith(9);

    // Закрытие отчёта.
    s = useJobsStore.getState();
    s.setBatchReportOpen(false);
    expect(useJobsStore.getState().batchReportOpen).toBe(false);
  });

  it("ignores events for other job ids", () => {
    useJobsStore.setState({ batchJobId: 9, batchRunning: true });
    useJobsStore.getState().handleProgress({ job_id: 99, done: 1, total: 1, message: null });
    expect(useJobsStore.getState().batchProgress).toBeNull();
    useJobsStore.getState().handleFinished({ job_id: 99, cancelled: false, report: null });
    expect(useJobsStore.getState().batchRunning).toBe(true);
  });
});
