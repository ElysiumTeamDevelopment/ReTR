import { create } from "zustand";
import { api, IpcError } from "../api/ipc";
import type {
  AgentEvent,
  ApiEndpoint,
  ApiEndpointInfo,
  ApiProtocol,
  BatchConfig,
  BatchJobSummary,
  BibleSnapshot,
  BibleWritePolicy,
  CharacterCard,
  ChatMessageRow,
  ChatSessionRow,
  DetectedLanguages,
  EntryAttachment,
  EntryFilter,
  EntryRow,
  GlossaryTermInput,
  HarnessAuthEvent,
  HarnessAuthInfo,
  HarnessDetectedInfo,
  HarnessModelInfo,
  HarnessPresetInfo,
  HarnessProfile,
  HarnessQuotaInfo,
  JobFinishedPayload,
  JobProgressPayload,
  MergeScope,
  MessageRewindPreview,
  QaAction,
  QaSuppressionRuleInput,
  QaSuppressionRuleRow,
  ReasoningMode,
  RecentProjectSummary,
  RejectTarget,
  RetrProjectState,
  ReviewStatus,
  SceneSummary,
  StageEditInput,
  TlPrepReport,
  TmMatch,
} from "../api/types";
import { useUiStore } from "./ui";
import { canAutoFetchModels } from "../utils/endpointModels";

export type UiMode = "agent" | "workbench";
export type WorkbenchTab = "files" | "bible" | "qa" | "checkpoints";
export type RightPanelTab = "chat" | "inspector";
export type FilterPreset =
  | "all"
  | "untranslated"
  | "draft"
  | "approved"
  | "staged"
  | "conflicts"
  | "qa"
  | "bookmarked";

export interface PreparingState {
  jobId: number;
  gameRoot: string;
  targetLang: string;
  done: number;
  total: number;
  message: string | null;
}

export interface ActivityItem {
  id: string;
  role: "user" | "system";
  text: string;
  tools?: string[];
  timestamp: number;
}

export interface StreamToolState {
  id: string;
  name: string;
  ok?: boolean;
  summary?: string;
}

export type StreamBlock =
  | { type: "reasoning"; text: string }
  | { type: "text"; text: string }
  | { type: "tool"; id: string; name: string; ok?: boolean; summary?: string };

export interface SessionStreamState {
  text: string;
  tools: StreamToolState[];
  blocks: StreamBlock[];
}

function errMsg(e: unknown): string {
  return e instanceof IpcError ? e.message : String(e);
}

function buildEntryFilter(
  fileId: number | null,
  sceneLabel: string | null | undefined,
  preset: FilterPreset,
): EntryFilter {
  return {
    file_id: fileId,
    scene_label: sceneLabel ?? null,
    speaker_tag: null,
    review_status:
      preset === "untranslated"
        ? "untranslated"
        : preset === "draft"
          ? "draft"
          : preset === "approved"
            ? "approved"
            : null,
    only_staged: preset === "staged",
    only_conflicts: preset === "conflicts",
    only_qa_issues: preset === "qa",
    only_bookmarked: preset === "bookmarked",
    offset: null,
    limit: null,
  };
}

let activitySeq = 1;
function mkActivity(role: "user" | "system", text: string, tools?: string[]): ActivityItem {
  return {
    id: `act-${activitySeq++}`,
    role,
    text,
    tools,
    timestamp: Date.now(),
  };
}

interface RetrState {
  uiMode: UiMode;
  hudOpen: boolean;
  quotasModalOpen: boolean;
  bibleDrawerOpen: boolean;
  settingsOpen: boolean;
  workbenchTab: WorkbenchTab;

  recentProjects: RecentProjectSummary[];
  project: RetrProjectState | null;
  scenes: SceneSummary[];
  selectedFileId: number | null;
  selectedSceneLabel: string | null | undefined;
  filterPreset: FilterPreset;
  searchQuery: string;

  entries: EntryRow[];
  stagedPreview: EntryRow[];
  qaEntries: EntryRow[];
  entriesLoading: boolean;
  selectedEntryId: number | null;
  inspectorOpen: boolean;
  rightPanelTab: RightPanelTab;
  tmMatch: TmMatch | null;

  /** Черновики активного редактирования по `entry_id` — не теряются при скролле таблицы! */
  drafts: Record<number, string>;
  /** Выбранный индекс кандидата `pending_staged` по `entry_id` (1/N). */
  candidateIndex: Record<number, number>;

  bible: BibleSnapshot | null;
  preparing: PreparingState | null;
  preparePrompt: DetectedLanguages | null;
  activityFeed: ActivityItem[];

  // Stage 3: Endpoints, Multi-Sessions, Streaming, QA Rules, Batch, Ctrl+K
  endpoints: ApiEndpointInfo[];
  activeEndpointId: string | null;
  endpointModels: Record<string, string[]>;
  endpointModelLimits: Record<string, Record<string, number>>;
  endpointModelsLoading: Record<string, boolean>;
  endpointModelsError: Record<string, string | null>;
  // Stage 4A: External CLI/ACP Harnesses (multi-account isolated instances)
  harnesses: HarnessDetectedInfo[];
  harnessPresets: HarnessPresetInfo[];
  activeHarnessId: string | null;
  harnessesLoading: boolean;
  harnessModels: Record<string, HarnessModelInfo[]>;
  harnessModelsLoading: Record<string, boolean>;
  harnessModelsError: Record<string, string | null>;
  harnessQuotas: HarnessQuotaInfo[];
  harnessQuotasLoading: boolean;
  harnessAuthState: Record<
    string,
    {
      running: boolean;
      message?: string | null;
      url?: string | null;
      needsInput?: boolean;
      error?: string | null;
    }
  >;
  onboardingOpen: boolean;
  selectedModel: string;
  selectedReasoning: ReasoningMode;
  compactingSessionId: number | null;
  sessions: ChatSessionRow[];
  activeSessionId: number | null;
  messages: ChatMessageRow[];
  streamingBySession: Record<number, SessionStreamState>;
  lastErrorBySession: Record<number, string | null>;
  qaRules: QaSuppressionRuleRow[];
  batchJobs: BatchJobSummary[];
  inlineEditEntryId: number | null;
  inlineEditBusy: boolean;

  setUiMode: (mode: UiMode) => void;
  toggleUiMode: () => void;
  setHudOpen: (open: boolean) => void;
  toggleHud: () => void;
  setQuotasModalOpen: (open: boolean) => void;
  setBibleDrawerOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setOnboardingOpen: (open: boolean) => void;
  setWorkbenchTab: (tab: WorkbenchTab) => void;
  setInspectorOpen: (open: boolean) => void;
  setRightPanelTab: (tab: RightPanelTab) => void;

  loadRecentProjects: () => Promise<void>;
  removeRecentProject: (gameRoot: string) => Promise<void>;
  inspectFolderForOpen: (gameRoot: string) => Promise<void>;
  dismissPreparePrompt: () => void;
  openProject: (gameRoot: string, targetLang?: string | null) => Promise<boolean>;
  prepareProject: (gameRoot: string, targetLang?: string | null, force?: boolean) => Promise<boolean>;
  refreshProjectState: () => Promise<void>;

  selectFile: (fileId: number | null, sceneLabel?: string | null) => Promise<void>;
  setFilterPreset: (preset: FilterPreset) => Promise<void>;
  setSearchQuery: (query: string) => Promise<void>;
  reloadEntries: () => Promise<void>;
  loadQaEntries: () => Promise<void>;
  loadStagedPreview: () => Promise<void>;

  selectEntry: (entryId: number | null) => Promise<void>;
  jumpToEntry: (fileId: number, entryId: number, preset?: FilterPreset) => Promise<void>;

  setDraft: (entryId: number, text: string) => void;
  clearDraft: (entryId: number) => void;
  commitDraft: (entryId: number, reviewStatus?: ReviewStatus | null) => Promise<boolean>;
  cycleCandidate: (entryId: number, total: number) => void;

  toggleBookmark: (entryId: number, bookmarked: boolean) => Promise<void>;
  setReviewStatus: (entryId: number, status: ReviewStatus) => Promise<void>;
  approveEntries: (entryIds: number[]) => Promise<void>;

  stageEdits: (
    edits: StageEditInput[],
    meta?: { driverKind?: string; model?: string; summary?: string },
  ) => Promise<boolean>;
  acceptSingle: (
    stagedId: number,
    overrideText?: string | null,
    markApproved?: boolean,
  ) => Promise<boolean>;
  acceptScope: (scope: MergeScope, cleanOnly: boolean) => Promise<boolean>;
  rejectScope: (target: RejectTarget) => Promise<boolean>;
  rollbackCheckpoint: (checkpointId: number) => Promise<boolean>;

  loadBible: () => Promise<void>;
  updateStyleRules: (rulesMd: string) => Promise<boolean>;
  setBibleWritePolicy: (policy: BibleWritePolicy) => Promise<boolean>;
  upsertCharacter: (card: CharacterCard) => Promise<boolean>;
  deleteCharacter: (tag: string) => Promise<boolean>;
  upsertGlossaryTerm: (term: GlossaryTermInput) => Promise<boolean>;
  deleteGlossaryTerm: (sourceTerm: string) => Promise<boolean>;

  recomputeQa: () => Promise<void>;
  exportTl: (forceOverwriteExternal?: boolean) => Promise<boolean>;
  openInExplorer: (path?: string | null) => Promise<void>;

  runQuickCommand: (input: string) => Promise<void>;
  handleJobProgress: (payload: JobProgressPayload) => void;
  handleJobFinished: (payload: JobFinishedPayload) => void;

  // Stage 3 actions
  loadEndpoints: () => Promise<void>;
  upsertEndpoint: (endpoint: ApiEndpoint, apiKey?: string | null) => Promise<boolean>;
  deleteEndpoint: (id: string) => Promise<void>;
  setActiveEndpoint: (id: string | null) => Promise<void>;
  setEndpointKey: (id: string, key: string) => Promise<boolean>;
  deleteEndpointKey: (id: string) => Promise<void>;
  fetchEndpointModels: (id: string, opts?: { silent?: boolean }) => Promise<string[]>;
  probeEndpointModels: (params: {
    protocol: ApiProtocol;
    baseUrl: string;
    apiKey?: string | null;
    endpointId?: string | null;
  }) => Promise<{ models: string[]; error: string | null }>;
  setEndpointDefaultModel: (id: string, model: string) => Promise<boolean>;
  setEndpointReasoning: (id: string, reasoning: ReasoningMode) => Promise<boolean>;
  // Stage 4A actions: External CLI/ACP Harnesses
  loadHarnesses: () => Promise<void>;
  setActiveHarness: (id: string | null) => Promise<void>;
  upsertHarness: (profile: HarnessProfile, opts?: { silent?: boolean }) => Promise<boolean>;
  deleteHarness: (id: string, wipeProfileData?: boolean) => Promise<boolean>;
  checkHarnessAuth: (id: string) => Promise<HarnessAuthInfo | null>;
  loginHarness: (id: string, provider?: string | null) => Promise<void>;
  submitHarnessAuthInput: (id: string, input: string) => Promise<boolean>;
  cancelHarnessLogin: (id: string) => Promise<void>;
  logoutHarness: (id: string) => Promise<void>;
  handleHarnessAuthEvent: (ev: HarnessAuthEvent) => void;
  fetchHarnessModels: (id: string, opts?: { silent?: boolean }) => Promise<HarnessModelInfo[]>;
  loadHarnessQuotas: () => Promise<void>;
  setHarnessDefaultModel: (id: string, model: string) => Promise<boolean>;
  setHarnessReasoning: (id: string, reasoning: ReasoningMode) => Promise<boolean>;
  setHarnessModelAndReasoning: (
    id: string,
    model: string,
    reasoning: ReasoningMode,
  ) => Promise<boolean>;
  setSelectedModel: (model: string) => void;
  setSelectedReasoning: (reasoning: ReasoningMode) => Promise<void>;

  loadSessions: () => Promise<void>;
  createSession: (title?: string) => Promise<ChatSessionRow | null>;
  selectSession: (sessionId: number) => Promise<void>;
  renameSession: (sessionId: number, title: string) => Promise<boolean>;
  deleteSession: (sessionId: number) => Promise<void>;

  sendAgentPrompt: (prompt: string, attachments?: EntryAttachment[]) => Promise<void>;
  retryLastPrompt: (sessionId?: number | null) => Promise<void>;
  compactSession: (sessionId?: number | null) => Promise<boolean>;
  clearSessionError: (sessionId: number) => void;
  previewMessageRewind: (
    sessionId: number,
    messageId: number,
    mode: "edit" | "delete",
  ) => Promise<MessageRewindPreview | null>;
  deleteChatMessage: (
    sessionId: number,
    messageId: number,
    discardStaged: boolean,
  ) => Promise<boolean>;
  editChatMessage: (
    sessionId: number,
    messageId: number,
    newContent: string,
    discardStaged: boolean,
  ) => Promise<boolean>;
  cancelAgentTurn: (sessionId?: number | null) => Promise<void>;
  buildBibleWithAgent: () => Promise<void>;

  setInlineEditEntryId: (entryId: number | null) => void;
  runInlineEdit: (entryIds: number[], instruction: string) => Promise<boolean>;

  loadBatchJobs: () => Promise<void>;
  startBatch: (config?: Partial<BatchConfig>) => Promise<boolean>;
  pauseBatch: (jobId: number) => Promise<void>;
  resumeBatch: (jobId: number) => Promise<void>;
  cancelBatch: (jobId: number) => Promise<void>;

  loadQaRules: () => Promise<void>;
  resolveQaIssue: (
    entryId: number,
    qaCode: string,
    action: QaAction,
    reason: string,
  ) => Promise<boolean>;
  upsertQaRule: (rule: QaSuppressionRuleInput) => Promise<boolean>;
  deleteQaRule: (ruleId: number) => Promise<boolean>;

  handleAgentEvent: (event: AgentEvent) => void;
}

export const useRetrStore = create<RetrState>()((set, get) => ({
  uiMode: "agent",
  hudOpen: false,
  quotasModalOpen: false,
  bibleDrawerOpen: false,
  settingsOpen: false,
  workbenchTab: "files",

  recentProjects: [],
  project: null,
  scenes: [],
  selectedFileId: null,
  selectedSceneLabel: undefined,
  filterPreset: "all",
  searchQuery: "",

  entries: [],
  stagedPreview: [],
  qaEntries: [],
  entriesLoading: false,
  selectedEntryId: null,
  inspectorOpen: true,
  rightPanelTab: "chat",
  tmMatch: null,

  drafts: {},
  candidateIndex: {},

  bible: null,
  preparing: null,
  preparePrompt: null,
  activityFeed: [],

  endpoints: [],
  activeEndpointId: null,
  endpointModels: {},
  endpointModelLimits: {},
  endpointModelsLoading: {},
  endpointModelsError: {},
  harnesses: [],
  harnessPresets: [],
  activeHarnessId: null,
  harnessesLoading: false,
  harnessModels: {},
  harnessModelsLoading: {},
  harnessModelsError: {},
  harnessQuotas: [],
  harnessQuotasLoading: false,
  harnessAuthState: {},
  onboardingOpen: false,
  selectedModel: "",
  selectedReasoning: "auto",
  compactingSessionId: null,
  sessions: [],
  activeSessionId: null,
  messages: [],
  streamingBySession: {},
  lastErrorBySession: {},
  qaRules: [],
  batchJobs: [],
  inlineEditEntryId: null,
  inlineEditBusy: false,

  setUiMode: (mode) =>
    set({
      uiMode: mode,
      hudOpen: false,
    }),

  toggleUiMode: () => {
    const next: UiMode = get().uiMode === "agent" ? "workbench" : "agent";
    set({ uiMode: next, hudOpen: false });
  },

  setHudOpen: (open) => set({ hudOpen: open }),
  toggleHud: () => set((s) => ({ hudOpen: !s.hudOpen })),
  setQuotasModalOpen: (open) => set({ quotasModalOpen: open, hudOpen: false }),

  setBibleDrawerOpen: (open) => {
    set({ bibleDrawerOpen: open, hudOpen: false });
    if (open && get().project) {
      void get().loadBible();
    }
  },

  setSettingsOpen: (open) => set({ settingsOpen: open, hudOpen: false }),
  setOnboardingOpen: (open) => set({ onboardingOpen: open, hudOpen: false }),

  setWorkbenchTab: (tab) => {
    set({ workbenchTab: tab });
    if (tab === "bible" && get().project) void get().loadBible();
    if (tab === "qa" && get().project) {
      void get().loadQaEntries();
      void get().loadQaRules();
    }
  },

  setInspectorOpen: (open) => set({ inspectorOpen: open }),
  setRightPanelTab: (tab) => set({ rightPanelTab: tab, inspectorOpen: true }),

  loadRecentProjects: async () => {
    try {
      const list = await api.retrListRecentProjects();
      set({ recentProjects: list });
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
    }
  },

  removeRecentProject: async (gameRoot) => {
    try {
      await api.retrRemoveRecentProject(gameRoot);
      await get().loadRecentProjects();
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
    }
  },

  inspectFolderForOpen: async (gameRoot) => {
    try {
      const detected = await api.retrDetectLanguages(gameRoot);
      if (detected.has_db || detected.languages.length > 0) {
        await get().openProject(gameRoot, detected.recommended_lang);
      } else {
        // Новый проект без tl/ и без project.db — показываем компактную полосу выбора языка и генерации tl.
        set({ preparePrompt: detected });
      }
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
    }
  },

  dismissPreparePrompt: () => set({ preparePrompt: null }),

  openProject: async (gameRoot, targetLang) => {
    try {
      const state = await api.retrOpenProject(gameRoot, targetLang);
      const firstFileId = state.files[0]?.id ?? null;
      set({
        project: state,
        preparePrompt: null,
        selectedFileId: firstFileId,
        selectedSceneLabel: undefined,
        filterPreset: "all",
        searchQuery: "",
        drafts: {},
        candidateIndex: {},
        selectedEntryId: null,
        tmMatch: null,
        activityFeed: [
          mkActivity(
            "system",
            `Открыт проект «${state.name}» (tl/${state.target_lang}): ${state.overview.files_count} файлов, ${state.overview.total_entries} строк.`,
            ["project_overview"],
          ),
        ],
      });
      await Promise.all([
        get().loadRecentProjects(),
        get().loadBible(),
        get().loadStagedPreview(),
        get().loadSessions(),
        get().loadQaRules(),
        get().loadBatchJobs(),
        api.retrListScenes(null).then((scenes) => set({ scenes })),
      ]);
      await get().reloadEntries();
      return true;
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  prepareProject: async (gameRoot, targetLang, force = false) => {
    try {
      const started = await api.retrPrepareProject(gameRoot, targetLang, force);
      set({
        preparePrompt: null,
        preparing: {
          jobId: started.job_id,
          gameRoot: started.game_root,
          targetLang: started.target_lang,
          done: 0,
          total: 0,
          message: null,
        },
      });
      return true;
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  refreshProjectState: async () => {
    try {
      const state = await api.retrProjectState();
      if (!state) return;
      set({ project: state });
      const scenes = await api.retrListScenes(null);
      set({ scenes });
      await Promise.all([
        get().loadRecentProjects(),
        get().loadStagedPreview(),
        get().loadSessions(),
        get().loadQaRules(),
        get().loadBatchJobs(),
      ]);
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
    }
  },

  selectFile: async (fileId, sceneLabel) => {
    set({
      selectedFileId: fileId,
      selectedSceneLabel: sceneLabel,
      searchQuery: "",
    });
    await get().reloadEntries();
  },

  setFilterPreset: async (preset) => {
    set({ filterPreset: preset, searchQuery: "" });
    await get().reloadEntries();
  },

  setSearchQuery: async (query) => {
    set({ searchQuery: query });
    await get().reloadEntries();
  },

  reloadEntries: async () => {
    const { project, selectedFileId, selectedSceneLabel, filterPreset, searchQuery } = get();
    if (!project) {
      set({ entries: [], entriesLoading: false });
      return;
    }
    set({ entriesLoading: true });
    try {
      const q = searchQuery.trim();
      const rows = q
        ? await api.retrSearchEntries(q, 300)
        : await api.retrQueryEntries(
            buildEntryFilter(
              filterPreset === "all" || filterPreset === "untranslated" || filterPreset === "draft" || filterPreset === "approved"
                ? selectedFileId
                : selectedFileId,
              selectedSceneLabel,
              filterPreset,
            ),
          );
      set({ entries: rows, entriesLoading: false });
    } catch (e) {
      set({ entriesLoading: false });
      useUiStore.getState().pushToast("error", errMsg(e));
    }
  },

  loadQaEntries: async () => {
    if (!get().project) return;
    try {
      const rows = await api.retrQueryEntries({
        file_id: null,
        scene_label: null,
        speaker_tag: null,
        review_status: null,
        only_staged: false,
        only_conflicts: false,
        only_qa_issues: true,
        only_bookmarked: false,
        offset: null,
        limit: 500,
      });
      set({ qaEntries: rows });
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
    }
  },

  loadStagedPreview: async () => {
    if (!get().project) {
      set({ stagedPreview: [] });
      return;
    }
    try {
      const rows = await api.retrQueryEntries({
        file_id: null,
        scene_label: null,
        speaker_tag: null,
        review_status: null,
        only_staged: true,
        only_conflicts: false,
        only_qa_issues: false,
        only_bookmarked: false,
        offset: null,
        limit: 6,
      });
      set({ stagedPreview: rows });
    } catch {
      set({ stagedPreview: [] });
    }
  },

  selectEntry: async (entryId) => {
    set({ selectedEntryId: entryId, tmMatch: null });
    if (entryId === null) return;
    const row = get().entries.find((e) => e.id === entryId);
    if (!row || !row.original_text.trim()) return;
    try {
      const tm = await api.retrFindTmExact(row.original_text);
      if (get().selectedEntryId === entryId) {
        set({ tmMatch: tm });
      }
    } catch {
      // ignore TM lookup failure
    }
  },

  jumpToEntry: async (fileId, entryId, preset = "all") => {
    set({
      uiMode: "workbench",
      hudOpen: false,
      selectedFileId: fileId,
      selectedSceneLabel: undefined,
      filterPreset: preset,
      searchQuery: "",
      selectedEntryId: entryId,
    });
    await get().reloadEntries();
    await get().selectEntry(entryId);
  },

  setDraft: (entryId, text) =>
    set((s) => ({
      drafts: { ...s.drafts, [entryId]: text },
    })),

  clearDraft: (entryId) =>
    set((s) => {
      if (!(entryId in s.drafts)) return s;
      const next = { ...s.drafts };
      delete next[entryId];
      return { drafts: next };
    }),

  commitDraft: async (entryId, reviewStatus) => {
    const draft = get().drafts[entryId];
    const current = get().entries.find((e) => e.id === entryId);
    if (draft === undefined) return true;
    if (current && draft === current.current_text && !reviewStatus) {
      get().clearDraft(entryId);
      return true;
    }
    try {
      const res = await api.retrUpdateEntry(entryId, draft, reviewStatus ?? null);
      set((s) => {
        const nextDrafts = { ...s.drafts };
        delete nextDrafts[entryId];
        return {
          drafts: nextDrafts,
          entries: s.entries.map((e) => (e.id === entryId ? res.entry : e)),
          project: s.project ? { ...s.project, overview: res.overview } : null,
        };
      });
      await get().refreshProjectState();
      return true;
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  cycleCandidate: (entryId, total) => {
    if (total <= 1) return;
    set((s) => ({
      candidateIndex: {
        ...s.candidateIndex,
        [entryId]: ((s.candidateIndex[entryId] ?? 0) + 1) % total,
      },
    }));
  },

  toggleBookmark: async (entryId, bookmarked) => {
    try {
      const updated = await api.retrSetBookmarked(entryId, bookmarked);
      set((s) => ({
        entries: s.entries.map((e) => (e.id === entryId ? updated : e)),
      }));
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
    }
  },

  setReviewStatus: async (entryId, status) => {
    try {
      const res = await api.retrSetReviewStatus(entryId, status);
      set((s) => ({
        entries: s.entries.map((e) => (e.id === entryId ? res.entry : e)),
        project: s.project ? { ...s.project, overview: res.overview } : null,
      }));
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
    }
  },

  approveEntries: async (entryIds) => {
    if (entryIds.length === 0) return;
    try {
      const overview = await api.retrApproveEntries(entryIds);
      set((s) => ({
        project: s.project ? { ...s.project, overview } : null,
      }));
      await get().reloadEntries();
      useUiStore.getState().pushToast("info", `Утверждено строк: ${entryIds.length}`);
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
    }
  },

  stageEdits: async (edits, meta) => {
    try {
      const rep = await api.retrStageEdits(edits, meta);
      await Promise.all([get().refreshProjectState(), get().reloadEntries()]);
      set((s) => ({
        activityFeed: [
          ...s.activityFeed,
          mkActivity(
            "system",
            `Добавлено предложений в буфер (staged): ${rep.outcomes.length} (QA ошибок: ${rep.error_count}, предупреждений: ${rep.warning_count}).`,
            ["stage_edits", "run_qa"],
          ),
        ],
      }));
      return true;
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  acceptSingle: async (stagedId, overrideText, markApproved = false) => {
    try {
      const res = await api.retrAcceptSingle(stagedId, overrideText ?? null, markApproved);
      set((s) => ({
        project: s.project
          ? {
              ...s.project,
              overview: res.overview,
              files: res.files,
              checkpoints: res.checkpoints,
            }
          : null,
      }));
      await Promise.all([get().reloadEntries(), get().loadStagedPreview(), get().loadRecentProjects()]);
      useUiStore
        .getState()
        .pushToast(
          "info",
          markApproved ? "Правка принята и отмечена Approved" : "Правка принята в Draft",
        );
      return true;
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  acceptScope: async (scope, cleanOnly) => {
    try {
      const res = await api.retrAcceptScope(scope, cleanOnly);
      set((s) => ({
        project: s.project
          ? {
              ...s.project,
              overview: res.overview,
              files: res.files,
              checkpoints: res.checkpoints,
            }
          : null,
        activityFeed: [
          ...s.activityFeed,
          mkActivity(
            "system",
            `${cleanOnly ? "Accept Clean → Draft" : "Accept All → Draft"}: принято ${res.report.accepted_count}, пропущено конфликтов ${res.report.skipped_conflicts}, конкурирующих ${res.report.skipped_competing}, QA ${res.report.skipped_qa}.`,
            ["accept_scope"],
          ),
        ],
      }));
      await Promise.all([get().reloadEntries(), get().loadStagedPreview(), get().loadRecentProjects()]);
      useUiStore
        .getState()
        .pushToast(
          res.report.accepted_count > 0 ? "info" : "warning",
          `Принято в Draft: ${res.report.accepted_count}`,
        );
      return true;
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  rejectScope: async (target) => {
    try {
      const count = await api.retrRejectScope(target);
      await Promise.all([get().refreshProjectState(), get().reloadEntries()]);
      useUiStore.getState().pushToast("info", `Отклонено предложений: ${count}`);
      return true;
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  rollbackCheckpoint: async (checkpointId) => {
    try {
      const res = await api.retrRollbackCheckpoint(checkpointId);
      set((s) => ({
        project: s.project
          ? {
              ...s.project,
              overview: res.overview,
              files: res.files,
              checkpoints: res.checkpoints,
            }
          : null,
        activityFeed: [
          ...s.activityFeed,
          mkActivity("system", `Откачен чекпоинт #${checkpointId}: восстановлено записей ${res.restored_count}.`, [
            "rollback_checkpoint",
          ]),
        ],
      }));
      await Promise.all([
        get().reloadEntries(),
        get().loadBible(),
        get().loadStagedPreview(),
        get().loadRecentProjects(),
      ]);
      useUiStore
        .getState()
        .pushToast("info", `Чекпоинт откачен (восстановлено: ${res.restored_count})`);
      return true;
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  loadBible: async () => {
    if (!get().project) return;
    try {
      const bible = await api.retrGetBible();
      set({ bible });
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
    }
  },

  updateStyleRules: async (rulesMd) => {
    try {
      const res = await api.retrUpdateStyleRules(rulesMd);
      set((s) => ({
        bible: res.bible,
        project: s.project
          ? { ...s.project, overview: res.overview, checkpoints: res.checkpoints }
          : null,
      }));
      useUiStore.getState().pushToast("info", "Правила стиля сохранены (создан чекпоинт)");
      return true;
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  setBibleWritePolicy: async (policy) => {
    try {
      const bible = await api.retrSetBibleWritePolicy(policy);
      set({ bible });
      return true;
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  upsertCharacter: async (card) => {
    try {
      const res = await api.retrUpsertCharacter(card);
      set((s) => ({
        bible: res.bible,
        project: s.project
          ? { ...s.project, overview: res.overview, checkpoints: res.checkpoints }
          : null,
      }));
      useUiStore.getState().pushToast("info", `Персонаж ${card.tag} сохранён`);
      return true;
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  deleteCharacter: async (tag) => {
    try {
      const res = await api.retrDeleteCharacter(tag);
      set((s) => ({
        bible: res.bible,
        project: s.project
          ? { ...s.project, overview: res.overview, checkpoints: res.checkpoints }
          : null,
      }));
      useUiStore.getState().pushToast("info", `Персонаж ${tag} удалён (можно откатить)`);
      return true;
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  upsertGlossaryTerm: async (term) => {
    try {
      const res = await api.retrUpsertGlossaryTerm(term);
      set((s) => ({
        bible: res.bible,
        project: s.project
          ? { ...s.project, overview: res.overview, checkpoints: res.checkpoints }
          : null,
      }));
      await get().reloadEntries();
      useUiStore.getState().pushToast("info", `Термин «${term.source_term}» сохранён, QA пересчитан`);
      return true;
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  deleteGlossaryTerm: async (sourceTerm) => {
    try {
      const res = await api.retrDeleteGlossaryTerm(sourceTerm);
      set((s) => ({
        bible: res.bible,
        project: s.project
          ? { ...s.project, overview: res.overview, checkpoints: res.checkpoints }
          : null,
      }));
      await get().reloadEntries();
      useUiStore.getState().pushToast("info", `Термин «${sourceTerm}» удалён`);
      return true;
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  recomputeQa: async () => {
    try {
      const overview = await api.retrRecomputeQa();
      set((s) => ({
        project: s.project ? { ...s.project, overview } : null,
      }));
      await Promise.all([get().reloadEntries(), get().loadQaEntries()]);
      useUiStore
        .getState()
        .pushToast(
          "info",
          `QA пересчитан: ${overview.qa_error_count} ошибок, ${overview.qa_warning_count} предупреждений`,
        );
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
    }
  },

  exportTl: async (forceOverwriteExternal = false) => {
    try {
      const res = await api.retrExportTl(forceOverwriteExternal);
      set((s) => ({
        project: s.project
          ? {
              ...s.project,
              overview: res.overview,
              files: res.files,
              external_modified: res.external_modified,
            }
          : null,
        activityFeed: [
          ...s.activityFeed,
          mkActivity(
            "system",
            `Синхронизация в game/tl/ завершена: обновлено файлов ${res.report.files_exported}, записано строк ${res.report.entries_written}.`,
            ["export_tl"],
          ),
        ],
      }));
      useUiStore
        .getState()
        .pushToast(
          "info",
          `Sync завершён: ${res.report.files_exported} файл(ов), ${res.report.entries_written} строк`,
        );
      return true;
    } catch (e) {
      if (e instanceof IpcError && e.code === "E_CONFLICT") {
        await get().refreshProjectState();
        useUiStore
          .getState()
          .pushToast(
            "warning",
            `${e.message}. Проверьте внешние изменения или подтвердите перезапись.`,
          );
      } else {
        useUiStore.getState().pushToast("error", errMsg(e));
      }
      return false;
    }
  },

  openInExplorer: async (path) => {
    try {
      await api.retrOpenInExplorer(path ?? null);
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
    }
  },

  runQuickCommand: async (raw) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    set((s) => ({
      activityFeed: [...s.activityFeed, mkActivity("user", trimmed)],
    }));

    const lower = trimmed.toLowerCase();
    if (lower === "/qa" || lower === "/lint") {
      await get().recomputeQa();
      const ov = get().project?.overview;
      if (ov) {
        set((s) => ({
          activityFeed: [
            ...s.activityFeed,
            mkActivity(
              "system",
              `QA-проверка завершена: ${ov.qa_error_count} ошибок, ${ov.qa_warning_count} предупреждений.`,
              ["run_qa"],
            ),
          ],
        }));
      }
      return;
    }
    if (lower === "/sync" || lower === "/export") {
      await get().exportTl(false);
      return;
    }
    if (lower === "/bible") {
      get().setBibleDrawerOpen(true);
      set((s) => ({
        activityFeed: [
          ...s.activityFeed,
          mkActivity("system", "Открыл Библию перевода.", ["get_bible"]),
        ],
      }));
      return;
    }
    if (lower === "/compact") {
      await get().compactSession();
      return;
    }
    if (lower === "/batch") {
      await get().startBatch();
      return;
    }
    if (lower === "/workbench") {
      set({ uiMode: "workbench" });
      return;
    }
    if (lower.startsWith("/search ")) {
      const q = trimmed.slice(8).trim();
      set({ uiMode: "workbench", searchQuery: q });
      await get().reloadEntries();
      return;
    }

    await get().sendAgentPrompt(trimmed);
  },

  handleJobProgress: (payload) => {
    const cur = get().preparing;
    if (!cur || cur.jobId !== payload.job_id) return;
    set({
      preparing: {
        ...cur,
        done: payload.done,
        total: payload.total,
        message: payload.message,
      },
    });
  },

  handleJobFinished: (payload) => {
    const cur = get().preparing;
    if (!cur || cur.jobId !== payload.job_id) return;
    set({ preparing: null });

    if (payload.cancelled) {
      useUiStore.getState().pushToast("warning", "Подготовка проекта отменена");
      return;
    }
    const rep = payload.report;
    if (rep && "error" in rep) {
      useUiStore.getState().pushToast("error", rep.error);
      return;
    }
    const tlRep = rep as TlPrepReport | null;
    void get()
      .openProject(cur.gameRoot, cur.targetLang)
      .then(() => {
        if (tlRep) {
          set((s) => ({
            activityFeed: [
              ...s.activityFeed,
              mkActivity(
                "system",
                `Конвейер tl завершён за ${(tlRep.duration_ms / 1000).toFixed(1)} с: RPA ${tlRep.rpa_processed}, RPYC ${tlRep.rpyc_processed}, добавлено диалогов ${tlRep.dialogues_added}, строк ${tlRep.strings_added}, персонажей ${tlRep.import_report.characters_seeded}.`,
                ["extract_rpa", "retr-unrpyc --generate-tl", "import_tl_dir"],
              ),
            ],
          }));
        }
      });
  },

  // ── Stage 3: API Endpoints, Multi-Sessions, Streaming Agent, Batch & QA Rules ──

  loadEndpoints: async () => {
    try {
      const res = await api.retrEndpointsList();
      const activeEp =
        res.endpoints.find((e) => e.id === res.active_endpoint_id) ?? res.endpoints[0];
      set((s) => ({
        endpoints: res.endpoints,
        activeEndpointId: res.active_endpoint_id,
        selectedModel: s.activeHarnessId ? s.selectedModel : s.selectedModel || activeEp?.default_model || "",
        selectedReasoning: s.activeHarnessId
          ? s.selectedReasoning
          : (activeEp?.reasoning ?? s.selectedReasoning),
      }));
      if (
        !get().activeHarnessId &&
        activeEp &&
        canAutoFetchModels(activeEp) &&
        !(get().endpointModels[activeEp.id]?.length) &&
        !get().endpointModelsLoading[activeEp.id]
      ) {
        void get().fetchEndpointModels(activeEp.id, { silent: true });
      }
    } catch {
      // ignore on early boot / mocks
    }
  },

  upsertEndpoint: async (endpoint, apiKey) => {
    try {
      const res = await api.retrEndpointUpsert(endpoint, apiKey ?? null);
      set({
        endpoints: res.endpoints,
        activeEndpointId: res.active_endpoint_id,
        selectedModel: endpoint.default_model,
        selectedReasoning: endpoint.reasoning,
      });
      useUiStore.getState().pushToast("info", `API Endpoint «${endpoint.name}» сохранён`);
      const saved = res.endpoints.find((e) => e.id === endpoint.id);
      if (saved && canAutoFetchModels(saved)) {
        void get().fetchEndpointModels(saved.id, { silent: true });
      }
      return true;
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  deleteEndpoint: async (id) => {
    try {
      const res = await api.retrEndpointDelete(id);
      set({ endpoints: res.endpoints, activeEndpointId: res.active_endpoint_id });
      useUiStore.getState().pushToast("info", "API Endpoint удалён");
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
    }
  },

  setActiveEndpoint: async (id) => {
    try {
      const res = await api.retrEndpointSetActive(id);
      const ep = res.endpoints.find((e) => e.id === res.active_endpoint_id);
      set({
        endpoints: res.endpoints,
        activeEndpointId: res.active_endpoint_id,
        activeHarnessId: id ? null : get().activeHarnessId,
        selectedModel: ep?.default_model ?? "",
        selectedReasoning: ep?.reasoning ?? "auto",
      });
      if (
        ep &&
        canAutoFetchModels(ep) &&
        !(get().endpointModels[ep.id]?.length) &&
        !get().endpointModelsLoading[ep.id]
      ) {
        void get().fetchEndpointModels(ep.id, { silent: true });
      }
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
    }
  },

  setEndpointKey: async (id, key) => {
    try {
      const res = await api.retrEndpointKeySet(id, key);
      set({ endpoints: res.endpoints, activeEndpointId: res.active_endpoint_id });
      useUiStore.getState().pushToast("info", "API-ключ сохранён в связке ключей ОС");
      void get().fetchEndpointModels(id, { silent: true });
      return true;
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  deleteEndpointKey: async (id) => {
    try {
      const res = await api.retrEndpointKeyDelete(id);
      set({ endpoints: res.endpoints, activeEndpointId: res.active_endpoint_id });
      useUiStore.getState().pushToast("info", "API-ключ удалён");
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
    }
  },

  fetchEndpointModels: async (id, opts) => {
    const silent = opts?.silent === true;
    set((s) => ({
      endpointModelsLoading: { ...s.endpointModelsLoading, [id]: true },
      endpointModelsError: { ...s.endpointModelsError, [id]: null },
    }));
    try {
      let models: string[];
      const limits: Record<string, number> = {};
      if (typeof api.retrEndpointListModelsInfo === "function") {
        const infos = await api.retrEndpointListModelsInfo(id);
        if (Array.isArray(infos)) {
          models = infos.map((m) => m.id);
          for (const m of infos) {
            if (typeof m.context_limit === "number" && m.context_limit > 0) {
              limits[m.id] = m.context_limit;
            }
          }
        } else {
          models = await api.retrEndpointListModels(id);
        }
      } else {
        models = await api.retrEndpointListModels(id);
      }
      set((s) => ({
        endpointModels: { ...s.endpointModels, [id]: models },
        endpointModelLimits: {
          ...s.endpointModelLimits,
          [id]: { ...(s.endpointModelLimits[id] ?? {}), ...limits },
        },
        endpointModelsLoading: { ...s.endpointModelsLoading, [id]: false },
        endpointModelsError: { ...s.endpointModelsError, [id]: null },
      }));
      if (!silent) {
        useUiStore.getState().pushToast("info", `Загружено моделей: ${models.length}`);
      }
      return models;
    } catch (e) {
      const msg = errMsg(e);
      set((s) => ({
        endpointModelsLoading: { ...s.endpointModelsLoading, [id]: false },
        endpointModelsError: { ...s.endpointModelsError, [id]: msg },
      }));
      if (!silent) {
        useUiStore.getState().pushToast("error", msg);
      }
      return [];
    }
  },

  probeEndpointModels: async (params) => {
    try {
      let models: string[];
      const limits: Record<string, number> = {};
      if (typeof api.retrEndpointProbeModelsInfo === "function") {
        const infos = await api.retrEndpointProbeModelsInfo(params);
        if (Array.isArray(infos)) {
          models = infos.map((m) => m.id);
          for (const m of infos) {
            if (typeof m.context_limit === "number" && m.context_limit > 0) {
              limits[m.id] = m.context_limit;
            }
          }
        } else {
          models = await api.retrEndpointProbeModels(params);
        }
      } else {
        models = await api.retrEndpointProbeModels(params);
      }
      if (params.endpointId) {
        set((s) => ({
          endpointModels: { ...s.endpointModels, [params.endpointId!]: models },
          endpointModelLimits: {
            ...s.endpointModelLimits,
            [params.endpointId!]: { ...(s.endpointModelLimits[params.endpointId!] ?? {}), ...limits },
          },
          endpointModelsError: { ...s.endpointModelsError, [params.endpointId!]: null },
        }));
      }
      return { models, error: null };
    } catch (e) {
      return { models: [], error: errMsg(e) };
    }
  },

  setEndpointDefaultModel: async (id, model) => {
    const trimmed = model.trim();
    if (!trimmed) return false;
    const ep = get().endpoints.find((e) => e.id === id);
    if (!ep) return false;
    const payload: ApiEndpoint = {
      id: ep.id,
      name: ep.name,
      protocol: ep.protocol,
      base_url: ep.base_url,
      default_model: trimmed,
      reasoning: ep.reasoning,
      max_concurrency: ep.max_concurrency,
      request_delay_ms: ep.request_delay_ms,
      context_limit: ep.context_limit ?? null,
    };
    try {
      const res = await api.retrEndpointUpsert(payload, null);
      set((s) => ({
        endpoints: res.endpoints,
        activeEndpointId: res.active_endpoint_id,
        selectedModel: s.activeEndpointId === id ? trimmed : s.selectedModel,
      }));
      return true;
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  setEndpointReasoning: async (id, reasoning) => {
    const ep = get().endpoints.find((e) => e.id === id);
    if (!ep) return false;
    set((s) => ({
      selectedReasoning: s.activeEndpointId === id || !s.activeEndpointId ? reasoning : s.selectedReasoning,
      endpoints: s.endpoints.map((item) => (item.id === id ? { ...item, reasoning } : item)),
    }));
    const payload: ApiEndpoint = {
      id: ep.id,
      name: ep.name,
      protocol: ep.protocol,
      base_url: ep.base_url,
      default_model: ep.default_model,
      reasoning,
      max_concurrency: ep.max_concurrency,
      request_delay_ms: ep.request_delay_ms,
      context_limit: ep.context_limit ?? null,
    };
    try {
      const res = await api.retrEndpointUpsert(payload, null);
      set({
        endpoints: res.endpoints,
        activeEndpointId: res.active_endpoint_id,
      });
      return true;
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  // ── Stage 4A: External CLI/ACP Harnesses ─────────────────────────────────

  loadHarnesses: async () => {
    if (typeof api.retrHarnessesDetect !== "function") return;
    set({ harnessesLoading: true });
    try {
      const res = await api.retrHarnessesDetect();
      const activeH = res.harnesses.find((h) => h.id === res.active_harness_id) ?? null;
      set((s) => ({
        harnesses: res.harnesses,
        harnessPresets: res.presets?.length ? res.presets : s.harnessPresets,
        activeHarnessId: res.active_harness_id,
        harnessesLoading: false,
        selectedModel: activeH ? activeH.default_model : s.selectedModel,
        selectedReasoning: activeH ? activeH.reasoning : s.selectedReasoning,
      }));
      if (
        activeH &&
        activeH.installed &&
        activeH.supports_model_listing &&
        !(get().harnessModels[activeH.id]?.length) &&
        !get().harnessModelsLoading[activeH.id]
      ) {
        void get().fetchHarnessModels(activeH.id, { silent: true });
      }
    } catch {
      set({ harnessesLoading: false });
    }
  },

  setActiveHarness: async (id) => {
    const prev = get().harnesses.find((h) => h.id === id) ?? null;
    if (id !== null && prev && !prev.installed) {
      useUiStore
        .getState()
        .pushToast(
          "error",
          `CLI для «${prev.name}» не установлен на ПК — установите программу или укажите путь к бинарнику в Настройках.`,
        );
      return;
    }
    if (id !== null && prev) {
      set({
        activeHarnessId: id,
        selectedModel: prev.default_model,
        selectedReasoning: prev.reasoning,
      });
    } else if (id === null) {
      const activeEp =
        get().endpoints.find((e) => e.id === get().activeEndpointId) ?? get().endpoints[0] ?? null;
      set({
        activeHarnessId: null,
        selectedModel: activeEp?.default_model ?? "",
        selectedReasoning: activeEp?.reasoning ?? "auto",
      });
    }
    try {
      const res = await api.retrHarnessSetActive(id);
      const activeH = res.harnesses.find((h) => h.id === res.active_harness_id) ?? null;
      set((s) => ({
        harnesses: res.harnesses,
        harnessPresets: res.presets?.length ? res.presets : s.harnessPresets,
        activeHarnessId: res.active_harness_id,
        selectedModel: activeH ? activeH.default_model : s.selectedModel,
        selectedReasoning: activeH ? activeH.reasoning : s.selectedReasoning,
      }));
      if (
        activeH &&
        activeH.installed &&
        activeH.supports_model_listing &&
        !(get().harnessModels[activeH.id]?.length) &&
        !get().harnessModelsLoading[activeH.id]
      ) {
        void get().fetchHarnessModels(activeH.id, { silent: true });
      }
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
    }
  },

  upsertHarness: async (profile, opts) => {
    const prevHarnesses = get().harnesses;
    const prevPresets = get().harnessPresets;
    const kind = profile.kind ?? undefined;
    const preset = kind ? prevPresets.find((p) => p.kind === kind) : undefined;
    const exists = prevHarnesses.some((h) => h.id === profile.id);

    // Оптимистичное мгновенное обновление UI (без задержки ожидания IPC!)
    set((s) => {
      const nextList = exists
        ? s.harnesses.map((h) =>
            h.id === profile.id
              ? {
                  ...h,
                  name: profile.name,
                  kind: profile.kind ?? h.kind,
                  driver_kind: profile.driver_kind,
                  binary_override: profile.binary_override ?? null,
                  default_model: profile.default_model,
                  reasoning: profile.reasoning,
                  extra_args: profile.extra_args,
                  strict_isolation: profile.strict_isolation,
                }
              : h,
          )
        : [
            ...s.harnesses,
            {
              id: profile.id,
              name: profile.name,
              kind,
              driver_kind: profile.driver_kind,
              installed: preset?.installed ?? false,
              binary_path: preset?.binary_path ?? null,
              version: preset?.version ?? null,
              auth_status: preset?.installed ? ("unauthenticated" as const) : ("not_installed" as const),
              auth_account: null,
              auth_detail: preset?.installed
                ? "Изолированный профиль — нажмите «Войти»"
                : (preset?.install_hint ?? null),
              install_hint: preset?.install_hint,
              login_mode: preset?.login_mode,
              default_model: profile.default_model,
              reasoning: profile.reasoning,
              extra_args: profile.extra_args,
              strict_isolation: profile.strict_isolation,
              binary_override: profile.binary_override ?? null,
              supports_model_listing: true,
            },
          ];
      return {
        harnesses: nextList,
        selectedModel:
          s.activeHarnessId === profile.id ? profile.default_model : s.selectedModel,
        selectedReasoning:
          s.activeHarnessId === profile.id ? profile.reasoning : s.selectedReasoning,
      };
    });

    try {
      const res = await api.retrHarnessUpsert(profile);
      set((s) => ({
        harnesses: res.harnesses,
        harnessPresets: res.presets?.length ? res.presets : s.harnessPresets,
        activeHarnessId: res.active_harness_id,
        selectedModel:
          s.activeHarnessId === profile.id ? profile.default_model : s.selectedModel,
        selectedReasoning:
          s.activeHarnessId === profile.id ? profile.reasoning : s.selectedReasoning,
      }));
      if (!opts?.silent) {
        useUiStore.getState().pushToast("info", `Подключение «${profile.name}» сохранено`);
      }
      return true;
    } catch (e) {
      set({ harnesses: prevHarnesses });
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  deleteHarness: async (id, wipeProfileData = true) => {
    const prevHarnesses = get().harnesses;
    const prevActive = get().activeHarnessId;
    const target = prevHarnesses.find((h) => h.id === id);

    // Оптимистичное мгновенное удаление из списка (0ms задержки)
    set((s) => {
      const nextModels = { ...s.harnessModels };
      delete nextModels[id];
      const nextAuth = { ...s.harnessAuthState };
      delete nextAuth[id];
      return {
        harnesses: s.harnesses.filter((h) => h.id !== id),
        activeHarnessId: s.activeHarnessId === id ? null : s.activeHarnessId,
        harnessModels: nextModels,
        harnessAuthState: nextAuth,
        harnessQuotas: s.harnessQuotas.filter((q) => q.harness_id !== id),
      };
    });

    try {
      const res = await api.retrHarnessDelete(id, wipeProfileData);
      set((s) => {
        const activeH = res.harnesses.find((h) => h.id === res.active_harness_id) ?? null;
        const activeEp =
          s.endpoints.find((e) => e.id === s.activeEndpointId) ?? s.endpoints[0] ?? null;
        return {
          harnesses: res.harnesses,
          harnessPresets: res.presets?.length ? res.presets : s.harnessPresets,
          activeHarnessId: res.active_harness_id,
          selectedModel: activeH
            ? activeH.default_model
            : prevActive === id
              ? (activeEp?.default_model ?? "")
              : s.selectedModel,
          selectedReasoning: activeH
            ? activeH.reasoning
            : prevActive === id
              ? (activeEp?.reasoning ?? "auto")
              : s.selectedReasoning,
        };
      });
      useUiStore
        .getState()
        .pushToast("info", `Подключение «${target?.name ?? id}» удалено`);
      return true;
    } catch (e) {
      set({ harnesses: prevHarnesses, activeHarnessId: prevActive });
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  checkHarnessAuth: async (id) => {
    if (typeof api.retrHarnessAuthCheck !== "function") return null;
    try {
      const auth = await api.retrHarnessAuthCheck(id);
      set((s) => ({
        harnesses: s.harnesses.map((h) =>
          h.id === id
            ? {
                ...h,
                auth_status: auth.status,
                auth_account: auth.account ?? null,
                auth_detail: auth.detail ?? null,
              }
            : h,
        ),
      }));
      if (auth.status === "authenticated") {
        void get().fetchHarnessModels(id, { silent: true });
        void get().loadHarnessQuotas();
      }
      return auth;
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
      return null;
    }
  },

  loginHarness: async (id, provider) => {
    set((s) => ({
      harnessAuthState: {
        ...s.harnessAuthState,
        [id]: {
          running: true,
          message: "Запуск входа…",
          url: null,
          needsInput: false,
          error: null,
        },
      },
    }));
    try {
      await api.retrHarnessAuthLogin(id, provider);
    } catch (e) {
      const msg = errMsg(e);
      set((s) => ({
        harnessAuthState: {
          ...s.harnessAuthState,
          [id]: { running: false, message: null, url: null, needsInput: false, error: msg },
        },
      }));
      useUiStore.getState().pushToast("error", msg);
    }
  },

  submitHarnessAuthInput: async (id, input) => {
    const trimmed = input.trim();
    if (!trimmed) return false;
    try {
      await api.retrHarnessAuthSubmitInput(id, trimmed);
      set((s) => {
        const prev = s.harnessAuthState[id];
        return {
          harnessAuthState: {
            ...s.harnessAuthState,
            [id]: {
              running: true,
              message: "Проверяю код авторизации…",
              url: prev?.url ?? null,
              needsInput: false,
              error: null,
            },
          },
        };
      });
      return true;
    } catch (e) {
      const msg = errMsg(e);
      useUiStore.getState().pushToast("error", msg);
      return false;
    }
  },

  cancelHarnessLogin: async (id) => {
    try {
      await api.retrHarnessAuthCancel(id);
    } catch {
      /* noop */
    }
    set((s) => ({
      harnessAuthState: {
        ...s.harnessAuthState,
        [id]: {
          running: false,
          message: "Вход отменён",
          url: null,
          needsInput: false,
          error: null,
        },
      },
    }));
  },

  logoutHarness: async (id) => {
    try {
      const auth = await api.retrHarnessAuthLogout(id);
      set((s) => ({
        harnesses: s.harnesses.map((h) =>
          h.id === id
            ? {
                ...h,
                auth_status: auth.status,
                auth_account: auth.account ?? null,
                auth_detail: auth.detail ?? null,
              }
            : h,
        ),
        harnessAuthState: {
          ...s.harnessAuthState,
          [id]: { running: false, message: "Выполнен выход из аккаунта", url: null, error: null },
        },
        harnessQuotas: s.harnessQuotas.filter((q) => q.harness_id !== id),
      }));
      useUiStore.getState().pushToast("info", "Выход из изолированного профиля выполнен");
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
    }
  },

  handleHarnessAuthEvent: (ev) => {
    const id = ev.harness_id;
    if (ev.state === "running" || ev.state === "output" || ev.state === "awaiting_input") {
      set((s) => {
        const prev = s.harnessAuthState[id];
        return {
          harnessAuthState: {
            ...s.harnessAuthState,
            [id]: {
              running: true,
              message: ev.message ?? prev?.message ?? null,
              url: ev.url ?? prev?.url ?? null,
              needsInput:
                ev.state === "awaiting_input" || ev.needs_input === true
                  ? true
                  : (prev?.needsInput ?? false),
              error: null,
            },
          },
        };
      });
      return;
    }

    if (ev.state === "done") {
      const auth = ev.auth;
      set((s) => ({
        harnessAuthState: {
          ...s.harnessAuthState,
          [id]: {
            running: false,
            message:
              auth?.status === "authenticated"
                ? `Авторизован${auth.account ? `: ${auth.account}` : ""}`
                : (ev.message ?? "Завершено"),
            url: null,
            needsInput: false,
            error: null,
          },
        },
        harnesses: auth
          ? s.harnesses.map((h) =>
              h.id === id
                ? {
                    ...h,
                    auth_status: auth.status,
                    auth_account: auth.account ?? null,
                    auth_detail: auth.detail ?? null,
                  }
                : h,
            )
          : s.harnesses,
      }));
      if (auth?.status === "authenticated") {
        useUiStore.getState().pushToast("info", "Вход в аккаунт выполнен");
        void get().fetchHarnessModels(id, { silent: true });
        void get().loadHarnessQuotas();
      }
      return;
    }

    if (ev.state === "error") {
      set((s) => ({
        harnessAuthState: {
          ...s.harnessAuthState,
          [id]: {
            running: false,
            message: null,
            url: null,
            error: ev.message ?? "Ошибка входа",
          },
        },
      }));
    }
  },

  fetchHarnessModels: async (id, opts) => {
    const silent = opts?.silent === true;
    set((s) => ({
      harnessModelsLoading: { ...s.harnessModelsLoading, [id]: true },
      harnessModelsError: { ...s.harnessModelsError, [id]: null },
    }));
    try {
      const models = await api.retrHarnessListModels(id);
      set((s) => ({
        harnessModels: { ...s.harnessModels, [id]: models },
        harnessModelsLoading: { ...s.harnessModelsLoading, [id]: false },
        harnessModelsError: { ...s.harnessModelsError, [id]: null },
      }));
      if (!silent) {
        useUiStore.getState().pushToast("info", `Загружено моделей CLI: ${models.length}`);
      }
      return models;
    } catch (e) {
      const msg = errMsg(e);
      set((s) => ({
        harnessModelsLoading: { ...s.harnessModelsLoading, [id]: false },
        harnessModelsError: { ...s.harnessModelsError, [id]: msg },
      }));
      if (!silent) {
        useUiStore.getState().pushToast("error", msg);
      }
      return [];
    }
  },

  loadHarnessQuotas: async () => {
    set({ harnessQuotasLoading: true });
    try {
      const quotas = await api.retrHarnessQuotas();
      set({ harnessQuotas: quotas, harnessQuotasLoading: false });
    } catch {
      set({ harnessQuotasLoading: false });
    }
  },

  setHarnessDefaultModel: async (id, model) => {
    const trimmed = model.trim();
    const h = get().harnesses.find((x) => x.id === id);
    if (!h) return false;
    set((s) => ({
      selectedModel: s.activeHarnessId === id ? trimmed : s.selectedModel,
      harnesses: s.harnesses.map((x) => (x.id === id ? { ...x, default_model: trimmed } : x)),
    }));
    return get().upsertHarness(
      {
        id: h.id,
        name: h.name,
        kind: h.kind ?? null,
        driver_kind: h.driver_kind,
        binary_override: h.binary_override,
        default_model: trimmed,
        reasoning: h.reasoning,
        extra_args: h.extra_args,
        strict_isolation: h.strict_isolation,
      },
      { silent: true },
    );
  },

  setHarnessReasoning: async (id, reasoning) => {
    const h = get().harnesses.find((x) => x.id === id);
    if (!h) return false;
    set((s) => ({
      selectedReasoning: s.activeHarnessId === id ? reasoning : s.selectedReasoning,
      harnesses: s.harnesses.map((x) => (x.id === id ? { ...x, reasoning } : x)),
    }));
    return get().upsertHarness(
      {
        id: h.id,
        name: h.name,
        kind: h.kind ?? null,
        driver_kind: h.driver_kind,
        binary_override: h.binary_override,
        default_model: h.default_model,
        reasoning,
        extra_args: h.extra_args,
        strict_isolation: h.strict_isolation,
      },
      { silent: true },
    );
  },

  setHarnessModelAndReasoning: async (id, model, reasoning) => {
    const trimmed = model.trim();
    const h = get().harnesses.find((x) => x.id === id);
    if (!h) return false;
    set((s) => ({
      selectedModel: s.activeHarnessId === id ? trimmed : s.selectedModel,
      selectedReasoning: s.activeHarnessId === id ? reasoning : s.selectedReasoning,
      harnesses: s.harnesses.map((x) =>
        x.id === id ? { ...x, default_model: trimmed, reasoning } : x,
      ),
    }));
    return get().upsertHarness(
      {
        id: h.id,
        name: h.name,
        kind: h.kind ?? null,
        driver_kind: h.driver_kind,
        binary_override: h.binary_override,
        default_model: trimmed,
        reasoning,
        extra_args: h.extra_args,
        strict_isolation: h.strict_isolation,
      },
      { silent: true },
    );
  },

  setSelectedModel: (model) => set({ selectedModel: model }),

  setSelectedReasoning: async (reasoning) => {
    set({ selectedReasoning: reasoning });
    const harnessId = get().activeHarnessId;
    if (harnessId) {
      await get().setHarnessReasoning(harnessId, reasoning);
      return;
    }
    const activeId = get().activeEndpointId ?? get().endpoints[0]?.id ?? null;
    if (activeId) {
      await get().setEndpointReasoning(activeId, reasoning);
    }
  },

  loadSessions: async () => {
    if (!get().project) {
      set({ sessions: [], activeSessionId: null, messages: [] });
      return;
    }
    try {
      let sessions = await api.retrListSessions();
      if (sessions.length === 0) {
        const activeH = get().harnesses.find((h) => h.id === get().activeHarnessId) ?? null;
        const created = await api.retrCreateSession("Основная сессия", {
          driverKind: activeH ? activeH.driver_kind : "builtin_api",
          profileId: activeH ? activeH.id : get().activeEndpointId,
          model: get().selectedModel || null,
        });
        sessions = [created];
      }
      const curId = get().activeSessionId;
      const validCur = sessions.some((s) => s.id === curId);
      const nextActive = validCur ? curId : (sessions.find((s) => s.kind === "main")?.id ?? sessions[0]?.id ?? null);
      set({ sessions, activeSessionId: nextActive });
      if (nextActive !== null) {
        const msgs = await api.retrListMessages(nextActive);
        set({ messages: msgs });
      }
    } catch {
      // ignore if project not open or mock omits retrListSessions
    }
  },

  createSession: async (title) => {
    if (!get().project) return null;
    try {
      const count = get().sessions.filter((s) => s.kind === "main").length + 1;
      const activeH = get().harnesses.find((h) => h.id === get().activeHarnessId) ?? null;
      const row = await api.retrCreateSession(title?.trim() || `Сессия #${count}`, {
        driverKind: activeH ? activeH.driver_kind : "builtin_api",
        profileId: activeH ? activeH.id : get().activeEndpointId,
        model: get().selectedModel || null,
      });
      set((s) => ({
        sessions: [row, ...s.sessions],
        activeSessionId: row.id,
        messages: [],
      }));
      return row;
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
      return null;
    }
  },

  selectSession: async (sessionId) => {
    set({ activeSessionId: sessionId });
    try {
      const msgs = await api.retrListMessages(sessionId);
      set({ messages: msgs });
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
    }
  },

  renameSession: async (sessionId, title) => {
    const trimmed = title.trim();
    if (!trimmed) return false;
    try {
      const updated = await api.retrRenameSession(sessionId, trimmed);
      set((s) => ({
        sessions: s.sessions.map((sess) => (sess.id === sessionId ? updated : sess)),
      }));
      return true;
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  deleteSession: async (sessionId) => {
    try {
      await api.retrDeleteSession(sessionId);
      const next = get().sessions.filter((s) => s.id !== sessionId && s.parent_session_id !== sessionId);
      const active =
        get().activeSessionId === sessionId
          ? (next.find((s) => s.kind === "main")?.id ?? next[0]?.id ?? null)
          : get().activeSessionId;
      set({ sessions: next, activeSessionId: active });
      if (active !== null) {
        const msgs = await api.retrListMessages(active);
        set({ messages: msgs });
      } else {
        set({ messages: [] });
      }
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
    }
  },

  sendAgentPrompt: async (prompt, attachments = []) => {
    const trimmed = prompt.trim();
    if (!trimmed || !get().project) return;
    const activeHarnessId = get().activeHarnessId;
    const activeHarness = activeHarnessId
      ? (get().harnesses.find((h) => h.id === activeHarnessId) ?? null)
      : null;

    if (!activeHarnessId && get().endpoints.length === 0) {
      useUiStore
        .getState()
        .pushToast(
          "warning",
          "Добавьте API Endpoint или выберите внешний CLI Harness в Настройках (⚙).",
        );
      set({ settingsOpen: true });
      return;
    }
    if (activeHarness && !activeHarness.installed) {
      useUiStore
        .getState()
        .pushToast(
          "warning",
          `CLI «${activeHarness.name}» не найден в PATH. Установите его или укажите путь в Настройках.`,
        );
      set({ settingsOpen: true });
      return;
    }
    let sessionId = get().activeSessionId;
    if (sessionId === null) {
      const created = await get().createSession("Основная сессия");
      sessionId = created?.id ?? null;
    }
    if (sessionId === null) return;

    // Оптимистично добавляем user-сообщение и запускаем стриминг
    const optimistic: ChatMessageRow = {
      id: -Date.now(),
      session_id: sessionId,
      run_id: null,
      role: "user",
      content: trimmed,
      tool_calls_json: null,
      attachments_json: attachments.length > 0 ? JSON.stringify(attachments) : null,
      created_at: Math.floor(Date.now() / 1000),
    };
    set((s) => ({
      messages: [...s.messages, optimistic],
      lastErrorBySession: { ...s.lastErrorBySession, [sessionId]: null },
      streamingBySession: {
        ...s.streamingBySession,
        [sessionId]: { text: "", tools: [], blocks: [] },
      },
    }));

    const activeId = activeHarnessId
      ? null
      : (get().activeEndpointId ?? get().endpoints[0]?.id ?? null);
    const activeEp = activeId ? get().endpoints.find((e) => e.id === activeId) : null;
    const chosenModel = activeHarnessId
      ? (get().selectedModel || activeHarness?.default_model || "").trim()
      : get().selectedModel || activeEp?.default_model || "";
    const matchedHarnessModel = activeHarnessId
      ? (get().harnessModels[activeHarnessId] ?? []).find(
          (m) =>
            m.id === chosenModel ||
            (m.reasoning_levels?.some((r) => r.model_id_override === chosenModel) ?? false),
        )
      : null;
    const resolvedLimit = activeHarnessId
      ? (matchedHarnessModel?.context_limit ?? null)
      : (activeEp?.context_limit ??
        (activeId ? get().endpointModelLimits[activeId]?.[chosenModel] ?? null : null));

    try {
      await api.retrAgentSend(sessionId, trimmed, {
        endpointId: activeId,
        harnessId: activeHarnessId,
        model: chosenModel || null,
        attachments,
        contextLimit: resolvedLimit,
        reasoning: get().selectedReasoning,
      });
    } catch (e) {
      const msg = errMsg(e);
      set((s) => {
        const next = { ...s.streamingBySession };
        delete next[sessionId];
        return {
          streamingBySession: next,
          lastErrorBySession: { ...s.lastErrorBySession, [sessionId]: msg },
        };
      });
      useUiStore.getState().pushToast("error", msg);
    }
  },

  retryLastPrompt: async (sessionId) => {
    const sid = sessionId ?? get().activeSessionId;
    if (sid === null || !get().project) return;
    const activeHarnessId = get().activeHarnessId;
    const activeHarness = activeHarnessId
      ? (get().harnesses.find((h) => h.id === activeHarnessId) ?? null)
      : null;

    if (!activeHarnessId && get().endpoints.length === 0) {
      useUiStore
        .getState()
        .pushToast(
          "warning",
          "Добавьте API Endpoint или выберите внешний CLI Harness в Настройках (⚙).",
        );
      set({ settingsOpen: true });
      return;
    }
    set((s) => ({
      lastErrorBySession: { ...s.lastErrorBySession, [sid]: null },
      streamingBySession: {
        ...s.streamingBySession,
        [sid]: { text: "", tools: [], blocks: [] },
      },
    }));
    const activeId = activeHarnessId
      ? null
      : (get().activeEndpointId ?? get().endpoints[0]?.id ?? null);
    const activeEp = activeId ? get().endpoints.find((e) => e.id === activeId) : null;
    const chosenModel = activeHarnessId
      ? (get().selectedModel || activeHarness?.default_model || "").trim()
      : get().selectedModel || activeEp?.default_model || "";
    const matchedHarnessModel = activeHarnessId
      ? (get().harnessModels[activeHarnessId] ?? []).find(
          (m) =>
            m.id === chosenModel ||
            (m.reasoning_levels?.some((r) => r.model_id_override === chosenModel) ?? false),
        )
      : null;
    const resolvedLimit = activeHarnessId
      ? (matchedHarnessModel?.context_limit ?? null)
      : (activeEp?.context_limit ??
        (activeId ? get().endpointModelLimits[activeId]?.[chosenModel] ?? null : null));
    try {
      await api.retrAgentRetry(sid, {
        endpointId: activeId,
        harnessId: activeHarnessId,
        model: chosenModel || null,
        contextLimit: resolvedLimit,
        reasoning: get().selectedReasoning,
      });
    } catch (e) {
      const msg = errMsg(e);
      set((s) => {
        const next = { ...s.streamingBySession };
        delete next[sid];
        return {
          streamingBySession: next,
          lastErrorBySession: { ...s.lastErrorBySession, [sid]: msg },
        };
      });
      useUiStore.getState().pushToast("error", msg);
    }
  },

  compactSession: async (sessionId) => {
    const sid = sessionId ?? get().activeSessionId;
    if (sid === null || !get().project) return false;
    if (get().endpoints.length === 0) {
      useUiStore.getState().pushToast("warning", "Сначала настройте API Endpoint в Настройках.");
      return false;
    }
    set({ compactingSessionId: sid });
    try {
      await api.retrAgentCompactSession(sid, {
        endpointId: get().activeEndpointId,
        model: get().selectedModel || null,
      });
      set({ compactingSessionId: null });
      await get().loadSessions();
      useUiStore.getState().pushToast("info", "Контекст сессии сжат — история сохранена в ленте.");
      return true;
    } catch (e) {
      set({ compactingSessionId: null });
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  clearSessionError: (sessionId) =>
    set((s) => ({
      lastErrorBySession: { ...s.lastErrorBySession, [sessionId]: null },
    })),

  previewMessageRewind: async (sessionId, messageId, mode) => {
    try {
      return await api.retrPreviewMessageRewind(sessionId, messageId, mode);
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
      return null;
    }
  },

  deleteChatMessage: async (sessionId, messageId, discardStaged) => {
    try {
      const res = await api.retrDeleteChatMessage(sessionId, messageId, discardStaged);
      set((s) => {
        const nextStream = { ...s.streamingBySession };
        delete nextStream[sessionId];
        return {
          messages: s.activeSessionId === sessionId ? res.messages : s.messages,
          streamingBySession: nextStream,
          lastErrorBySession: { ...s.lastErrorBySession, [sessionId]: null },
          project: s.project ? { ...s.project, overview: res.overview } : null,
        };
      });
      if (res.discarded_staged > 0) {
        await Promise.all([
          get().loadStagedPreview(),
          get().reloadEntries(),
          get().refreshProjectState(),
        ]);
      }
      return true;
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  editChatMessage: async (sessionId, messageId, newContent, discardStaged) => {
    const trimmed = newContent.trim();
    if (!trimmed) return false;
    const activeHarnessId = get().activeHarnessId;
    const canResend = Boolean(activeHarnessId) || get().endpoints.length > 0;
    try {
      const res = await api.retrEditChatMessage(sessionId, messageId, trimmed, discardStaged, {
        resend: canResend,
        endpointId: activeHarnessId ? null : get().activeEndpointId,
        harnessId: activeHarnessId,
        model: get().selectedModel || null,
        reasoning: get().selectedReasoning,
      });
      set((s) => ({
        messages: s.activeSessionId === sessionId ? res.messages : s.messages,
        lastErrorBySession: { ...s.lastErrorBySession, [sessionId]: null },
        streamingBySession: canResend
          ? { ...s.streamingBySession, [sessionId]: { text: "", tools: [], blocks: [] } }
          : s.streamingBySession,
        project: s.project ? { ...s.project, overview: res.overview } : null,
      }));
      if (res.discarded_staged > 0) {
        await Promise.all([
          get().loadStagedPreview(),
          get().reloadEntries(),
          get().refreshProjectState(),
        ]);
      }
      if (!canResend) {
        useUiStore
          .getState()
          .pushToast("warning", "Сообщение обновлено. Настройте API Endpoint, чтобы отправить его.");
      }
      return true;
    } catch (e) {
      const msg = errMsg(e);
      set((s) => {
        const next = { ...s.streamingBySession };
        delete next[sessionId];
        return {
          streamingBySession: next,
          lastErrorBySession: { ...s.lastErrorBySession, [sessionId]: msg },
        };
      });
      useUiStore.getState().pushToast("error", msg);
      return false;
    }
  },

  cancelAgentTurn: async (sessionId) => {
    const sid = sessionId ?? get().activeSessionId;
    if (sid === null) return;
    try {
      await api.retrAgentCancel(sid);
      set((s) => {
        const next = { ...s.streamingBySession };
        delete next[sid];
        return { streamingBySession: next };
      });
      await get().loadSessions();
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
    }
  },

  buildBibleWithAgent: async () => {
    if (!get().project) return;
    const activeHarnessId = get().activeHarnessId;
    if (!activeHarnessId && get().endpoints.length === 0) {
      useUiStore
        .getState()
        .pushToast(
          "warning",
          "Сначала настройте API Endpoint или выберите CLI Harness в Настройках (⚙).",
        );
      set({ settingsOpen: true });
      return;
    }
    const created = await get().createSession("Сборка Библии");
    if (!created) return;
    set((s) => ({
      streamingBySession: {
        ...s.streamingBySession,
        [created.id]: { text: "", tools: [], blocks: [] },
      },
    }));
    try {
      await api.retrAgentBuildBible(created.id, {
        endpointId: activeHarnessId ? null : get().activeEndpointId,
        harnessId: activeHarnessId,
        model: get().selectedModel || null,
        reasoning: get().selectedReasoning,
      });
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
    }
  },

  setInlineEditEntryId: (entryId) => set({ inlineEditEntryId: entryId }),

  runInlineEdit: async (entryIds, instruction) => {
    if (entryIds.length === 0 || !instruction.trim()) return false;
    if (get().endpoints.length === 0) {
      useUiStore
        .getState()
        .pushToast("warning", "Добавьте API Endpoint в Настройках (⚙) для Ctrl+K.");
      set({ settingsOpen: true });
      return false;
    }
    set({ inlineEditBusy: true });
    try {
      const res = await api.retrAgentInlineEdit(entryIds, instruction.trim(), {
        endpointId: get().activeEndpointId,
        model: get().selectedModel || null,
        reasoning: get().selectedReasoning,
      });
      set((s) => ({
        inlineEditBusy: false,
        inlineEditEntryId: null,
        project: s.project ? { ...s.project, overview: res.overview } : null,
      }));
      await Promise.all([get().reloadEntries(), get().refreshProjectState()]);
      useUiStore
        .getState()
        .pushToast("info", `Ctrl+K: предложено правок ${res.report.outcomes.length}`);
      return true;
    } catch (e) {
      set({ inlineEditBusy: false });
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  loadBatchJobs: async () => {
    if (!get().project) {
      set({ batchJobs: [] });
      return;
    }
    try {
      const jobs = await api.retrBatchList();
      set({ batchJobs: jobs });
    } catch {
      // ignore in mocks
    }
  },

  startBatch: async (config) => {
    if (!get().project) return false;
    const activeHarnessId = get().activeHarnessId;
    if (!activeHarnessId && get().endpoints.length === 0) {
      useUiStore
        .getState()
        .pushToast(
          "warning",
          "Добавьте API Endpoint или выберите CLI Harness в Настройках (⚙) для запуска батча.",
        );
      set({ settingsOpen: true });
      return false;
    }
    const fullCfg: BatchConfig = {
      file_ids: config?.file_ids ?? [],
      scene_labels: config?.scene_labels ?? [],
      only_untranslated: config?.only_untranslated ?? true,
      chunk_size: config?.chunk_size ?? 70,
      max_qa_retries: config?.max_qa_retries ?? 2,
      mode: config?.mode ?? "auto",
      concurrency: config?.concurrency ?? 0,
      prefill_tm: config?.prefill_tm ?? true,
    };
    try {
      const job = await api.retrBatchStart(fullCfg, {
        endpointId: activeHarnessId ? null : get().activeEndpointId,
        harnessId: activeHarnessId,
        model: get().selectedModel || null,
        parentSessionId: get().activeSessionId,
        reasoning: get().selectedReasoning,
      });
      set((s) => ({ batchJobs: [job, ...s.batchJobs] }));
      useUiStore
        .getState()
        .pushToast("info", `Запущен батч #${job.id} (${job.total_chunks} этапов)`);
      return true;
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  pauseBatch: async (jobId) => {
    try {
      const updated = await api.retrBatchPause(jobId);
      set((s) => ({
        batchJobs: s.batchJobs.map((j) => (j.id === jobId ? updated : j)),
      }));
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
    }
  },

  resumeBatch: async (jobId) => {
    try {
      const activeHarnessId = get().activeHarnessId;
      const updated = await api.retrBatchResume(jobId, {
        endpointId: activeHarnessId ? null : get().activeEndpointId,
        harnessId: activeHarnessId,
        model: get().selectedModel || null,
        parentSessionId: get().activeSessionId,
        reasoning: get().selectedReasoning,
      });
      set((s) => ({
        batchJobs: s.batchJobs.map((j) => (j.id === jobId ? updated : j)),
      }));
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
    }
  },

  cancelBatch: async (jobId) => {
    try {
      const updated = await api.retrBatchCancel(jobId);
      set((s) => ({
        batchJobs: s.batchJobs.map((j) => (j.id === jobId ? updated : j)),
      }));
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
    }
  },

  loadQaRules: async () => {
    if (!get().project) {
      set({ qaRules: [] });
      return;
    }
    try {
      const rules = await api.retrListQaRules();
      set({ qaRules: rules });
    } catch {
      // ignore in mocks
    }
  },

  resolveQaIssue: async (entryId, qaCode, action, reason) => {
    try {
      const res = await api.retrResolveQaIssue(entryId, qaCode, action, reason);
      set((s) => ({
        entries: s.entries.map((e) => (e.id === entryId ? res.entry : e)),
        project: s.project ? { ...s.project, overview: res.overview } : null,
      }));
      await get().loadQaEntries();
      useUiStore.getState().pushToast("info", `QA ${qaCode}: ${action}`);
      return true;
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  upsertQaRule: async (rule) => {
    try {
      const res = await api.retrUpsertQaRule(rule);
      set((s) => ({
        qaRules: res.rules,
        project: s.project
          ? { ...s.project, overview: res.overview, checkpoints: res.checkpoints }
          : null,
      }));
      await Promise.all([get().reloadEntries(), get().loadQaEntries()]);
      useUiStore.getState().pushToast("info", `Правило QA «${rule.qa_code}» сохранено`);
      return true;
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  deleteQaRule: async (ruleId) => {
    try {
      const res = await api.retrDeleteQaRule(ruleId);
      set((s) => ({
        qaRules: res.rules,
        project: s.project
          ? { ...s.project, overview: res.overview, checkpoints: res.checkpoints }
          : null,
      }));
      await Promise.all([get().reloadEntries(), get().loadQaEntries()]);
      useUiStore.getState().pushToast("info", "Правило QA удалено (можно откатить в чекпоинтах)");
      return true;
    } catch (e) {
      useUiStore.getState().pushToast("error", errMsg(e));
      return false;
    }
  },

  handleAgentEvent: (ev) => {
    switch (ev.type) {
      case "text_delta":
        set((s) => {
          const cur = s.streamingBySession[ev.session_id] ?? { text: "", tools: [], blocks: [] };
          const blocks = [...cur.blocks];
          const last = blocks[blocks.length - 1];
          if (last && last.type === "text") {
            blocks[blocks.length - 1] = { type: "text", text: last.text + ev.delta };
          } else {
            blocks.push({ type: "text", text: ev.delta });
          }
          return {
            streamingBySession: {
              ...s.streamingBySession,
              [ev.session_id]: { ...cur, text: cur.text + ev.delta, blocks },
            },
          };
        });
        break;
      case "reasoning_delta":
        set((s) => {
          const cur = s.streamingBySession[ev.session_id] ?? { text: "", tools: [], blocks: [] };
          const blocks = [...cur.blocks];
          const last = blocks[blocks.length - 1];
          if (last && last.type === "reasoning") {
            blocks[blocks.length - 1] = { type: "reasoning", text: last.text + ev.delta };
          } else {
            blocks.push({ type: "reasoning", text: ev.delta });
          }
          return {
            streamingBySession: {
              ...s.streamingBySession,
              [ev.session_id]: { ...cur, blocks },
            },
          };
        });
        break;
      case "tool_call_start":
        set((s) => {
          const cur = s.streamingBySession[ev.session_id] ?? { text: "", tools: [], blocks: [] };
          return {
            streamingBySession: {
              ...s.streamingBySession,
              [ev.session_id]: {
                ...cur,
                tools: [...cur.tools, { id: ev.call_id, name: ev.name }],
                blocks: [...cur.blocks, { type: "tool", id: ev.call_id, name: ev.name }],
              },
            },
          };
        });
        break;
      case "tool_call_result":
        set((s) => {
          const cur = s.streamingBySession[ev.session_id] ?? { text: "", tools: [], blocks: [] };
          return {
            streamingBySession: {
              ...s.streamingBySession,
              [ev.session_id]: {
                ...cur,
                tools: cur.tools.map((t) =>
                  t.id === ev.call_id ? { ...t, ok: ev.ok, summary: ev.summary } : t,
                ),
                blocks: cur.blocks.map((b) =>
                  b.type === "tool" && b.id === ev.call_id
                    ? { ...b, ok: ev.ok, summary: ev.summary }
                    : b,
                ),
              },
            },
          };
        });
        break;
      case "usage_update":
        set((s) => ({
          sessions: s.sessions.map((sess) =>
            sess.id === ev.session_id
              ? {
                  ...sess,
                  tokens_in: ev.tokens_in,
                  tokens_out: ev.tokens_out,
                  context_used: ev.context_used,
                  context_limit:
                    ev.context_limit && ev.context_limit > 0
                      ? ev.context_limit
                      : sess.context_limit,
                  cache_read_tokens:
                    ev.cache_read_tokens !== undefined
                      ? ev.cache_read_tokens
                      : sess.cache_read_tokens,
                }
              : sess,
          ),
        }));
        break;
      case "compacted":
        void get().loadSessions();
        useUiStore.getState().pushToast("info", "Контекст сессии автоматически сжат.");
        break;
      case "subagent_created":
        void get().loadSessions();
        break;
      case "subagent_cancelled":
        set((s) => {
          const next = { ...s.streamingBySession };
          delete next[ev.session_id];
          return { streamingBySession: next };
        });
        useUiStore.getState().pushToast("info", `Субагент «${ev.title}» остановлен`);
        void get().loadSessions();
        break;
      case "batch_progress":
        void get().loadBatchJobs();
        void get().refreshProjectState();
        void get().reloadEntries();
        break;
      case "done": {
        const finishedSess = get().sessions.find((sess) => sess.id === ev.session_id);
        set((s) => {
          const next = { ...s.streamingBySession };
          delete next[ev.session_id];
          return {
            streamingBySession: next,
            lastErrorBySession: { ...s.lastErrorBySession, [ev.session_id]: null },
          };
        });
        if (
          finishedSess &&
          finishedSess.kind === "subagent" &&
          get().activeSessionId !== ev.session_id
        ) {
          useUiStore
            .getState()
            .pushToast("info", `Субагент «${finishedSess.title}» завершил работу`);
        }
        void get().loadSessions();
        void get().refreshProjectState();
        void get().reloadEntries();
        void get().loadBible();
        void get().loadQaRules();
        if (get().activeHarnessId) {
          void get().loadHarnessQuotas();
        }
        break;
      }
      case "error":
        set((s) => {
          const next = { ...s.streamingBySession };
          delete next[ev.session_id];
          return {
            streamingBySession: next,
            lastErrorBySession: { ...s.lastErrorBySession, [ev.session_id]: ev.message },
          };
        });
        useUiStore.getState().pushToast("error", ev.message);
        void get().loadSessions();
        break;
    }
  },
}));
