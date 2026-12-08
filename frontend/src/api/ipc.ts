/** Типизированные обёртки invoke (ARCH §5). Аргументы — snake_case, как в Rust. */

import { invoke } from "@tauri-apps/api/core";
import type {
  AboutOk,
  ApiKeyStatusOk,
  BibleMutationResult,
  BibleSnapshot,
  BibleWritePolicy,
  CharacterCard,
  CheckpointRow,
  ClearMarkersOk,
  CloseOk,
  DeleteLinesOk,
  DetectedLanguages,
  DocMeta,
  EditOk,
  EntryFilter,
  EntryRow,
  ExportTlResult,
  GlossaryTermInput,
  InsertOk,
  LanguagesOk,
  MarkerOk,
  MergeActionResult,
  MergeScope,
  ModeHint,
  ModelsOk,
  NextItemOk,
  OpenOk,
  PrepareJobStarted,
  ProjectOpenOk,
  ProjectOverview,
  ProjectPrepareOk,
  ProvidersOk,
  ProviderId,
  ReasoningMode,
  RecentProjectEntry,
  RecentProjectSummary,
  RefineOk,
  RejectTarget,
  ReplaceAllOk,
  ReplaceOneOk,
  RetrProjectState,
  ReviewStatus,
  RevertOk,
  RollbackResult,
  SaveAllEntry,
  SaveReport,
  SceneSummary,
  SessionStateOk,
  SetMarkersOk,
  Settings,
  SettingsOk,
  SnapshotOk,
  StageEditInput,
  StageEditsReport,
  TmMatch,
  TreeEntry,
  UndoOk,
  UpdateEntryResult,
} from "./types";

/** Ошибка бэкенда: `{ code, message }` (коды ARCH §5). */
export class IpcError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "IpcError";
    this.code = code;
  }
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    if (
      e !== null &&
      typeof e === "object" &&
      "code" in e &&
      "message" in e &&
      typeof (e as { code: unknown }).code === "string"
    ) {
      const err = e as { code: string; message: string };
      throw new IpcError(err.code, err.message);
    }
    throw new IpcError("E_INTERNAL", e instanceof Error ? e.message : String(e));
  }
}

export const api = {
  ping: () => call<string>("ping"),

  docOpen: (path: string, modeHint: ModeHint = "auto") =>
    call<OpenOk>("doc_open", { path, mode_hint: modeHint }),
  docClose: (docId: number) => call<CloseOk>("doc_close", { doc_id: docId }),
  docGet: (docId: number, offset?: number, limit?: number) =>
    call<SnapshotOk>("doc_get", { doc_id: docId, offset, limit }),
  docSave: (docId: number) => call<SaveReport>("doc_save", { doc_id: docId }),
  docSaveAs: (docId: number, path: string) =>
    call<SaveReport>("doc_save_as", { doc_id: docId, path }),
  docSaveAll: () => call<SaveAllEntry[]>("doc_save_all"),
  docEditItem: (docId: number, itemId: number, text: string) =>
    call<EditOk>("doc_edit_item", { doc_id: docId, item_id: itemId, text }),
  docRevertItems: (docId: number, itemIds: number[]) =>
    call<RevertOk>("doc_revert_items", { doc_id: docId, item_ids: itemIds }),
  docRevertAll: (docId: number) => call<RevertOk>("doc_revert_all", { doc_id: docId }),
  docToggleMarker: (docId: number, itemId: number) =>
    call<MarkerOk>("doc_toggle_marker", { doc_id: docId, item_id: itemId }),
  docClearMarkers: (docId: number) => call<ClearMarkersOk>("doc_clear_markers", { doc_id: docId }),
  docNextMarker: (docId: number, fromItemId?: number) =>
    call<NextItemOk>("doc_next_marker", { doc_id: docId, from_item_id: fromItemId }),
  docSearchNext: (
    docId: number,
    query: string,
    regex: boolean,
    caseSensitive: boolean,
    fromItemId?: number,
  ) =>
    call<NextItemOk>("doc_search_next", {
      doc_id: docId,
      query,
      regex,
      case_sensitive: caseSensitive,
      from_item_id: fromItemId,
    }),
  docReplace: (
    docId: number,
    itemId: number,
    query: string,
    replacement: string,
    regex: boolean,
    caseSensitive: boolean,
  ) =>
    call<ReplaceOneOk>("doc_replace", {
      doc_id: docId,
      item_id: itemId,
      query,
      replacement,
      regex,
      case_sensitive: caseSensitive,
    }),
  docReplaceAll: (
    docId: number,
    query: string,
    replacement: string,
    regex: boolean,
    caseSensitive: boolean,
  ) =>
    call<ReplaceAllOk>("doc_replace_all", {
      doc_id: docId,
      query,
      replacement,
      regex,
      case_sensitive: caseSensitive,
    }),
  docInsertLine: (docId: number, afterItemId: number | null, rawLine: string) =>
    call<InsertOk>("doc_insert_line", {
      doc_id: docId,
      after_item_id: afterItemId,
      raw_line: rawLine,
    }),
  docDeleteLine: (docId: number, itemId: number) =>
    call<Record<string, never>>("doc_delete_line", { doc_id: docId, item_id: itemId }),
  docDeleteLines: (docId: number, itemIds: number[]) =>
    call<DeleteLinesOk>("doc_delete_lines", { doc_id: docId, item_ids: itemIds }),
  docSetMarkers: (docId: number, itemIds: number[], set: boolean) =>
    call<SetMarkersOk>("doc_set_markers", { doc_id: docId, item_ids: itemIds, set }),
  docUndo: (docId: number) => call<UndoOk>("doc_undo", { doc_id: docId }),
  docRedo: (docId: number) => call<UndoOk>("doc_redo", { doc_id: docId }),

  sessionState: () => call<SessionStateOk>("session_state"),
  sessionSetActive: (docId: number) =>
    call<Record<string, never>>("session_set_active", { doc_id: docId }),
  sessionReorder: (docIds: number[]) =>
    call<Record<string, never>>("session_reorder", { doc_ids: docIds }),
  appExit: () => call<void>("app_exit"),

  settingsGet: () => call<SettingsOk>("settings_get"),
  settingsSet: (patch: Partial<Settings>) => call<SettingsOk>("settings_set", { patch }),

  projectOpen: (path: string, autoPrepare?: boolean) =>
    call<ProjectOpenOk>("project_open", { path, auto_prepare: autoPrepare }),
  projectPrepare: (path: string, force: boolean) =>
    call<ProjectPrepareOk>("project_prepare", { path, force }),
  projectTree: (path: string) => call<TreeEntry[]>("project_tree", { path }),

  aiProviders: () => call<ProvidersOk>("ai_providers"),
  aiLanguages: () => call<LanguagesOk>("ai_languages"),
  aiListModels: (provider: ProviderId, forceRefresh = false) =>
    call<ModelsOk>("ai_list_models", { provider, force_refresh: forceRefresh }),
  aiRefine: (
    docId: number,
    itemId: number,
    instruction: string,
    provider: ProviderId,
    model: string,
    reasoning: ReasoningMode,
  ) =>
    call<RefineOk>("ai_refine", {
      doc_id: docId,
      item_id: itemId,
      instruction,
      provider,
      model,
      reasoning,
    }),

  apiKeySet: (provider: ProviderId, key: string) =>
    call<Record<string, never>>("apikey_set", { provider, key }),
  apiKeyStatus: (provider: ProviderId) => call<ApiKeyStatusOk>("apikey_status", { provider }),
  apiKeyDelete: (provider: ProviderId) =>
    call<Record<string, never>>("apikey_delete", { provider }),

  appAbout: () => call<AboutOk>("app_about"),

  // --- Stage 2: ReTR Project DB, Review/Merge, Bible & QA ---
  retrListRecentProjects: () => call<RecentProjectSummary[]>("retr_list_recent_projects"),
  retrRemoveRecentProject: (gameRoot: string) =>
    call<RecentProjectEntry[]>("retr_remove_recent_project", { game_root: gameRoot }),
  retrDetectLanguages: (gameRoot: string) =>
    call<DetectedLanguages>("retr_detect_languages", { game_root: gameRoot }),
  retrOpenProject: (gameRoot: string, targetLang?: string | null) =>
    call<RetrProjectState>("retr_open_project", {
      game_root: gameRoot,
      target_lang: targetLang ?? null,
    }),
  retrPrepareProject: (gameRoot: string, targetLang?: string | null, force = false) =>
    call<PrepareJobStarted>("retr_prepare_project", {
      game_root: gameRoot,
      target_lang: targetLang ?? null,
      force,
    }),
  retrProjectState: () => call<RetrProjectState | null>("retr_project_state"),
  retrListScenes: (fileId?: number | null) =>
    call<SceneSummary[]>("retr_list_scenes", { file_id: fileId ?? null }),
  retrQueryEntries: (filter: EntryFilter) => call<EntryRow[]>("retr_query_entries", { filter }),
  retrSearchEntries: (query: string, limit = 200) =>
    call<EntryRow[]>("retr_search_entries", { query, limit }),
  retrUpdateEntry: (entryId: number, newText: string, reviewStatus?: ReviewStatus | null) =>
    call<UpdateEntryResult>("retr_update_entry", {
      entry_id: entryId,
      new_text: newText,
      review_status: reviewStatus ?? null,
    }),
  retrSetBookmarked: (entryId: number, bookmarked: boolean) =>
    call<EntryRow>("retr_set_bookmarked", { entry_id: entryId, bookmarked }),
  retrSetReviewStatus: (entryId: number, reviewStatus: ReviewStatus) =>
    call<UpdateEntryResult>("retr_set_review_status", {
      entry_id: entryId,
      review_status: reviewStatus,
    }),
  retrApproveEntries: (entryIds: number[]) =>
    call<ProjectOverview>("retr_approve_entries", { entry_ids: entryIds }),
  retrStageEdits: (
    edits: StageEditInput[],
    meta?: { driverKind?: string; model?: string; summary?: string },
  ) =>
    call<StageEditsReport>("retr_stage_edits", {
      edits,
      driver_kind: meta?.driverKind ?? null,
      model: meta?.model ?? null,
      summary: meta?.summary ?? null,
    }),
  retrAcceptSingle: (stagedId: number, overrideText?: string | null, markApproved = false) =>
    call<MergeActionResult>("retr_accept_single", {
      staged_id: stagedId,
      override_text: overrideText ?? null,
      mark_approved: markApproved,
    }),
  retrAcceptScope: (scope: MergeScope, cleanOnly: boolean) =>
    call<MergeActionResult>("retr_accept_scope", { scope, clean_only: cleanOnly }),
  retrRejectScope: (target: RejectTarget) => call<number>("retr_reject_scope", { target }),
  retrListCheckpoints: (limit = 40) => call<CheckpointRow[]>("retr_list_checkpoints", { limit }),
  retrRollbackCheckpoint: (checkpointId: number) =>
    call<RollbackResult>("retr_rollback_checkpoint", { checkpoint_id: checkpointId }),
  retrGetBible: () => call<BibleSnapshot>("retr_get_bible"),
  retrUpdateStyleRules: (rulesMd: string) =>
    call<BibleMutationResult>("retr_update_style_rules", { rules_md: rulesMd }),
  retrSetBibleWritePolicy: (policy: BibleWritePolicy) =>
    call<BibleSnapshot>("retr_set_bible_write_policy", { policy }),
  retrUpsertCharacter: (card: CharacterCard) =>
    call<BibleMutationResult>("retr_upsert_character", { card }),
  retrDeleteCharacter: (tag: string) =>
    call<BibleMutationResult>("retr_delete_character", { tag }),
  retrUpsertGlossaryTerm: (term: GlossaryTermInput) =>
    call<BibleMutationResult>("retr_upsert_glossary_term", { term }),
  retrDeleteGlossaryTerm: (sourceTerm: string) =>
    call<BibleMutationResult>("retr_delete_glossary_term", { source_term: sourceTerm }),
  retrRecomputeQa: () => call<ProjectOverview>("retr_recompute_qa"),
  retrExportTl: (forceOverwriteExternal = false) =>
    call<ExportTlResult>("retr_export_tl", {
      force_overwrite_external: forceOverwriteExternal,
    }),
  retrFindTmExact: (originalText: string) =>
    call<TmMatch | null>("retr_find_tm_exact", { original_text: originalText }),
  retrOpenInExplorer: (path?: string | null) =>
    call<void>("retr_open_in_explorer", { path: path ?? null }),
};

export type DocMetaEvent = { doc_id: number; meta: DocMeta };

/** Совместимость с фазой 0 (`App.tsx`, `App.test.tsx`). */
export const ping = api.ping;
