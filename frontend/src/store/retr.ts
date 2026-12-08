import { create } from "zustand";
import { api, IpcError } from "../api/ipc";
import type {
  BibleSnapshot,
  BibleWritePolicy,
  CharacterCard,
  DetectedLanguages,
  EntryFilter,
  EntryRow,
  GlossaryTermInput,
  JobFinishedPayload,
  JobProgressPayload,
  MergeScope,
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

  setUiMode: (mode: UiMode) => void;
  toggleUiMode: () => void;
  setHudOpen: (open: boolean) => void;
  toggleHud: () => void;
  setBibleDrawerOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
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
}

export const useRetrStore = create<RetrState>()((set, get) => ({
  uiMode: "agent",
  hudOpen: false,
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

  setBibleDrawerOpen: (open) => {
    set({ bibleDrawerOpen: open, hudOpen: false });
    if (open && get().project) {
      void get().loadBible();
    }
  },

  setSettingsOpen: (open) => set({ settingsOpen: open, hudOpen: false }),

  setWorkbenchTab: (tab) => {
    set({ workbenchTab: tab });
    if (tab === "bible" && get().project) void get().loadBible();
    if (tab === "qa" && get().project) void get().loadQaEntries();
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
      await Promise.all([get().loadRecentProjects(), get().loadStagedPreview()]);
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
    if (lower.startsWith("/search ")) {
      const q = trimmed.slice(8).trim();
      set({ uiMode: "workbench", searchQuery: q });
      await get().reloadEntries();
      return;
    }

    set((s) => ({
      activityFeed: [
        ...s.activityFeed,
        mkActivity(
          "system",
          "Интерактивные LLM-драйверы (API Endpoint / Antigravity / Claude Code / Codex / OpenCode / pi) подключаются на Этапе 3–4. Сейчас в этом поле доступны локальные команды: `/qa`, `/sync`, `/bible`, `/search <текст>`.",
        ),
      ],
    }));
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
}));
