import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EntryRow, ProjectOverview, RetrProjectState } from "../api/types";
import { useRetrStore } from "./retr";

const mocks = vi.hoisted(() => ({
  retrOpenProject: vi.fn(),
  retrListRecentProjects: vi.fn(),
  retrProjectState: vi.fn(),
  retrListScenes: vi.fn(),
  retrQueryEntries: vi.fn(),
  retrSearchEntries: vi.fn(),
  retrUpdateEntry: vi.fn(),
  retrAcceptScope: vi.fn(),
  retrRollbackCheckpoint: vi.fn(),
  retrGetBible: vi.fn(),
  retrRecomputeQa: vi.fn(),
}));

vi.mock("../api/ipc", () => ({
  IpcError: class IpcError extends Error {
    readonly code: string;
    constructor(code: string, message: string) {
      super(message);
      this.name = "IpcError";
      this.code = code;
    }
  },
  api: mocks,
}));

const baseOverview: ProjectOverview = {
  source_lang: "english",
  target_lang: "russian",
  files_count: 1,
  dirty_files_count: 0,
  total_entries: 1,
  untranslated_count: 1,
  draft_count: 0,
  ai_reviewed_count: 0,
  approved_count: 0,
  pending_staged_count: 0,
  conflict_staged_count: 0,
  qa_warning_count: 0,
  qa_error_count: 0,
  characters_count: 1,
  glossary_count: 0,
};

const sampleEntry: EntryRow = {
  id: 101,
  file_id: 1,
  order_index: 0,
  tl_id: "start_11111111",
  block_kind: "dialogue",
  scene_label: "start",
  speaker_tag: "s",
  original_text: "Good morning, [player]!",
  current_text: "",
  rev: 1,
  context: null,
  review_status: "untranslated",
  qa_status: "ok",
  qa_issues: [],
  bookmarked: false,
  updated_at: 0,
  pending_staged: [],
};

const sampleState: RetrProjectState = {
  game_root: "C:/games/TestMod",
  name: "TestMod",
  target_lang: "russian",
  available_langs: ["russian"],
  has_game_dir: true,
  needs_prepare: false,
  overview: baseOverview,
  files: [
    {
      id: 1,
      rel_tl_path: "script.rpy",
      source_rpy_path: "script.rpy",
      disk_sha256: "abc",
      dirty_export: false,
      total_entries: 1,
      untranslated_count: 1,
      pending_staged_count: 0,
      qa_issue_count: 0,
    },
  ],
  checkpoints: [],
  external_modified: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.retrOpenProject.mockResolvedValue(sampleState);
  mocks.retrProjectState.mockResolvedValue(sampleState);
  mocks.retrListRecentProjects.mockResolvedValue([]);
  mocks.retrListScenes.mockResolvedValue([]);
  mocks.retrQueryEntries.mockResolvedValue([sampleEntry]);
  mocks.retrGetBible.mockResolvedValue({
    style_rules_md: "",
    write_policy: "checkpoint",
    characters: [],
    glossary: [],
  });
  useRetrStore.setState({
    uiMode: "agent",
    project: null,
    entries: [],
    drafts: {},
    candidateIndex: {},
    activityFeed: [],
  });
});

describe("useRetrStore", () => {
  it("opens project and preserves draft in Zustand store until committed", async () => {
    const ok = await useRetrStore.getState().openProject("C:/games/TestMod", "russian");
    expect(ok).toBe(true);
    expect(useRetrStore.getState().entries).toHaveLength(1);

    // Editing stores draft persistently (survives virtualized unmount/remount)
    useRetrStore.getState().setDraft(101, "Доброе утро, [player]!");
    expect(useRetrStore.getState().drafts[101]).toBe("Доброе утро, [player]!");

    const updatedEntry: EntryRow = {
      ...sampleEntry,
      current_text: "Доброе утро, [player]!",
      rev: 2,
      review_status: "draft",
    };
    mocks.retrUpdateEntry.mockResolvedValue({
      entry: updatedEntry,
      overview: { ...baseOverview, untranslated_count: 0, draft_count: 1, dirty_files_count: 1 },
    });

    const committed = await useRetrStore.getState().commitDraft(101);
    expect(committed).toBe(true);
    expect(useRetrStore.getState().drafts[101]).toBeUndefined();
    expect(useRetrStore.getState().entries[0].current_text).toBe("Доброе утро, [player]!");
  });

  it("cycles multiple staged candidates and runs local /qa quick command", async () => {
    await useRetrStore.getState().openProject("C:/games/TestMod", "russian");

    useRetrStore.getState().cycleCandidate(101, 3);
    expect(useRetrStore.getState().candidateIndex[101]).toBe(1);
    useRetrStore.getState().cycleCandidate(101, 3);
    expect(useRetrStore.getState().candidateIndex[101]).toBe(2);
    useRetrStore.getState().cycleCandidate(101, 3);
    expect(useRetrStore.getState().candidateIndex[101]).toBe(0);

    mocks.retrRecomputeQa.mockResolvedValue({ ...baseOverview, qa_warning_count: 2 });
    await useRetrStore.getState().runQuickCommand("/qa");
    expect(mocks.retrRecomputeQa).toHaveBeenCalledTimes(1);
    expect(useRetrStore.getState().project?.overview.qa_warning_count).toBe(2);
  });
});
