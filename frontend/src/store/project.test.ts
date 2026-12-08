import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/ipc";
import type { TreeEntry } from "../api/types";
import { useProjectStore } from "./project";
import { useSettingsStore } from "./settings";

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
    projectOpen: vi.fn(),
    projectPrepare: vi.fn(),
    projectTree: vi.fn(),
  },
}));

vi.mock("./session", () => ({
  useSessionStore: { getState: () => ({ openFiles: vi.fn() }) },
}));

const mocked = vi.mocked(api);

function entry(name: string, isDir: boolean, base = "/proj"): TreeEntry {
  return { name, path: `${base}/${name}`, is_dir: isDir };
}

function reset(): void {
  useProjectStore.setState({
    root: null,
    hasGameDir: true,
    entries: {},
    expanded: {},
    preparing: false,
    prepareJobId: null,
    progress: null,
    lastReport: null,
    reportOpen: false,
  });
}

beforeEach(() => {
  reset();
  vi.clearAllMocks();
  useSettingsStore.setState({ settings: null, loading: false });
});

describe("project store", () => {
  it("opens project and auto-prepares", async () => {
    mocked.projectOpen.mockResolvedValue({ tree_root: "/proj", has_game_dir: true, job_id: null });
    mocked.projectTree.mockResolvedValue([entry("game", true)]);
    mocked.projectPrepare.mockResolvedValue({ job_id: 7 });

    await useProjectStore.getState().openProject("/proj");

    expect(mocked.projectOpen).toHaveBeenCalledWith("/proj", false);
    const s = useProjectStore.getState();
    expect(s.root).toBe("/proj");
    expect(s.entries["/proj"]).toHaveLength(1);
    expect(s.expanded["/proj"]).toBe(true);
    // settings null → auto_prepare по умолчанию true → job запущен.
    expect(mocked.projectPrepare).toHaveBeenCalledWith("/proj", false);
    expect(s.prepareJobId).toBe(7);
    expect(s.preparing).toBe(true);
  });

  it("skips prepare when setting disabled", async () => {
    useSettingsStore.setState({
      settings: {
        schema_version: 3,
        mode_selection_method: "auto",
        default_source_language: "en",
        default_target_language: "ru",
        default_tl_language: "russian",
        default_provider: null,
        default_model: "",
        default_reasoning: "auto",
        openai_base_url: null,
        use_detected_target_lang: true,
        auto_prepare_project: false,
        auto_export_on_merge: false,
        context_lines: 15,
        request_delay_ms: 1000,
        batch_delay_ms: 100,
        allow_empty_strings: true,
        theme: "graphite",
        logo_variant: "d6",
        ui_language: "system",
        check_updates_on_start: false,
        crash_reports: false,
        recent_projects: [],
        window: { w: 1200, h: 800, maximized: false },
      },
      loading: false,
    });
    mocked.projectOpen.mockResolvedValue({ tree_root: "/proj", has_game_dir: true, job_id: null });
    mocked.projectTree.mockResolvedValue([]);

    await useProjectStore.getState().openProject("/proj");

    expect(mocked.projectPrepare).not.toHaveBeenCalled();
    expect(useProjectStore.getState().preparing).toBe(false);
  });

  it("updates progress and finishes with report", () => {
    useProjectStore.setState({ preparing: true, prepareJobId: 5 });

    useProjectStore.getState().handleProgress({ job_id: 5, done: 3, total: 10, message: "a.rpa" });
    expect(useProjectStore.getState().progress).toEqual({ done: 3, total: 10, message: "a.rpa" });

    const report = {
      rpa_processed: 1,
      rpa_skipped: 0,
      rpa_errors: 0,
      rpa_error_details: [],
      rpyc_processed: 2,
      rpyc_skipped: 0,
      rpyc_errors: 0,
      rpyc_error_details: [],
      unrpa_available: true,
      unrpyc_available: true,
      duration_ms: 123,
    };
    useProjectStore.getState().handleFinished({ job_id: 5, cancelled: false, report });

    const s = useProjectStore.getState();
    expect(s.preparing).toBe(false);
    expect(s.lastReport).toEqual(report);
    expect(s.reportOpen).toBe(true);
  });

  it("ignores events for other job ids", () => {
    useProjectStore.setState({ preparing: true, prepareJobId: 5 });
    useProjectStore.getState().handleProgress({ job_id: 99, done: 1, total: 1, message: null });
    expect(useProjectStore.getState().progress).toBeNull();
    useProjectStore.getState().handleFinished({ job_id: 99, cancelled: false, report: null });
    expect(useProjectStore.getState().preparing).toBe(true);
  });

  it("refreshes all loaded tree dirs when prepare finishes", async () => {
    mocked.projectTree.mockResolvedValue([entry("script.rpy", false, "/proj/game")]);
    useProjectStore.setState({
      preparing: true,
      prepareJobId: 5,
      root: "/proj",
      entries: {
        "/proj": [entry("game", true)],
        "/proj/game": [],
      },
      expanded: { "/proj": true, "/proj/game": true },
    });

    useProjectStore.getState().handleFinished({ job_id: 5, cancelled: false, report: null });

    // Новые .rpy появляются в подпапках — перечитываются все загруженные папки.
    await vi.waitFor(() => {
      expect(mocked.projectTree).toHaveBeenCalledWith("/proj");
      expect(mocked.projectTree).toHaveBeenCalledWith("/proj/game");
    });
    expect(mocked.projectTree).toHaveBeenCalledTimes(2);
    const s = useProjectStore.getState();
    expect(s.entries["/proj/game"]).toHaveLength(1);
    expect(s.preparing).toBe(false);
  });

  it("lazily loads directory children on expand", async () => {
    mocked.projectTree.mockResolvedValue([entry("tl", true, "/proj/game")]);
    useProjectStore.setState({ root: "/proj", entries: { "/proj": [entry("game", true)] } });

    await useProjectStore.getState().toggleDir("/proj/game");
    expect(mocked.projectTree).toHaveBeenCalledWith("/proj/game");
    const s = useProjectStore.getState();
    expect(s.expanded["/proj/game"]).toBe(true);
    expect(s.entries["/proj/game"]).toHaveLength(1);

    // Повторное сворачивание/раскрытие не делает повторный запрос.
    await useProjectStore.getState().toggleDir("/proj/game"); // collapse
    await useProjectStore.getState().toggleDir("/proj/game"); // expand
    expect(mocked.projectTree).toHaveBeenCalledTimes(1);
  });
});
