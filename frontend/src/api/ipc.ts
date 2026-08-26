/** Типизированные обёртки invoke (ARCH §5). Аргументы — snake_case, как в Rust. */

import { invoke } from "@tauri-apps/api/core";
import type {
  AboutOk,
  ApiKeyStatusOk,
  BatchOk,
  ClearMarkersOk,
  CloseOk,
  DeleteLinesOk,
  DocMeta,
  EditOk,
  InsertOk,
  LanguagesOk,
  MarkerOk,
  ModeHint,
  ModelsOk,
  NextItemOk,
  OpenOk,
  ProjectOpenOk,
  ProjectPrepareOk,
  ProvidersOk,
  ProviderId,
  ReasoningMode,
  RefineOk,
  ReplaceAllOk,
  ReplaceOneOk,
  RevertOk,
  SaveAllEntry,
  SaveReport,
  SessionStateOk,
  SetMarkersOk,
  Settings,
  SettingsOk,
  SnapshotOk,
  TranslateTextOk,
  TreeEntry,
  UndoOk,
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
  aiListModels: (provider: ProviderId) => call<ModelsOk>("ai_list_models", { provider }),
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

  translateLanguages: () => call<LanguagesOk>("translate_languages"),
  translateText: (text: string, source: string, target: string) =>
    call<TranslateTextOk>("translate_text", { text, source, target }),
  translateBatch: (docId: number, itemIds: number[], source: string, target: string) =>
    call<BatchOk>("translate_batch", { doc_id: docId, item_ids: itemIds, source, target }),
  translateBatchCancel: (jobId: number) =>
    call<Record<string, never>>("translate_batch_cancel", { job_id: jobId }),

  apiKeySet: (provider: ProviderId, key: string) =>
    call<Record<string, never>>("apikey_set", { provider, key }),
  apiKeyStatus: (provider: ProviderId) => call<ApiKeyStatusOk>("apikey_status", { provider }),
  apiKeyDelete: (provider: ProviderId) =>
    call<Record<string, never>>("apikey_delete", { provider }),

  appAbout: () => call<AboutOk>("app_about"),
};

export type DocMetaEvent = { doc_id: number; meta: DocMeta };

/** Совместимость с фазой 0 (`App.tsx`, `App.test.tsx`). */
export const ping = api.ping;
