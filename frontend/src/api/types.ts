/** Зеркало IPC-типов Rust (ARCH §5). Формат проводов — snake_case. */

export type Mode = "direct" | "translate";
export type ModeHint = "auto" | "direct" | "translate";

export type ItemKind =
  | "dialogue"
  | "narration"
  | "choice"
  | "screen_button"
  | "screen_label"
  | "screen_text_statement"
  | "screen_text_property"
  | "variable"
  | "translate_new";

export type VarKeyword = "dollar" | "define" | "default";
export type OriginalVia = "comment" | "old_string";

export interface Span {
  line: number;
  start: number;
  end: number;
  quoted: boolean;
}

export interface OriginalRef {
  line_idx: number;
  text: string;
  via: OriginalVia;
}

export interface ContextInfo {
  label: string | null;
  screen: string | null;
  translate_lang: string | null;
  translate_id: string | null;
}

export interface Item {
  id: number;
  kind: ItemKind;
  line_idx: number;
  text: string;
  initial_text: string;
  span: Span;
  char_tag: string | null;
  variable_name: string | null;
  var_keyword: VarKeyword | null;
  context: ContextInfo;
  original: OriginalRef | null;
  has_marker: boolean;
  modified: boolean;
}

export interface DocMeta {
  path: string;
  output_path: string;
  mode: Mode;
  modified: boolean;
  item_count: number;
  markers_count: number;
  detected_lang: string | null;
  target_lang: string | null;
  source_lang: string | null;
  can_undo: boolean;
  can_redo: boolean;
}

export interface DocMetaPayload {
  doc_id: number;
  meta: DocMeta;
}

export interface OpenOk {
  doc_id: number;
  mode: Mode;
  detected_mode: Mode;
  needs_mode_selection: boolean;
  meta: DocMeta;
}

export interface CloseOk {
  closed: boolean;
  was_modified: boolean;
}

export interface SnapshotOk {
  meta: DocMeta;
  items: Item[];
}

export interface SaveReport {
  changed_lines: number;
}

export interface SaveAllEntry {
  doc_id: number;
  ok: boolean;
  error: string | null;
}

export interface EditOk {
  warnings: string[];
  item: Item;
}

export interface RevertOk {
  reverted: number;
  items: Item[];
}

export interface MarkerOk {
  has_marker: boolean;
}

export interface ClearMarkersOk {
  removed: number;
}

export interface NextItemOk {
  item_id: number | null;
}

export interface ReplaceOneOk {
  replaced: number;
  next_item_id: number | null;
  item: Item;
}

export interface ReplaceAllOk {
  total: number;
  items_changed: number[];
}

export interface InsertOk {
  item_id: number;
  item: Item;
}

export interface DeleteLinesOk {
  deleted: number;
}

export interface SetMarkersOk {
  changed: number;
}

export interface UndoOk {
  applied: string | null;
  items_changed: number[];
}

export interface TabInfo {
  doc_id: number;
  title: string;
  path: string;
  modified: boolean;
}

export interface SessionStateOk {
  tabs: TabInfo[];
  active: number | null;
}

export type ModeMethod = "auto" | "manual";

export type ReasoningMode = "auto" | "off" | "low" | "medium" | "high";

export interface WindowSettings {
  w: number;
  h: number;
  maximized: boolean;
}

export interface Settings {
  schema_version: number;
  mode_selection_method: ModeMethod | null;
  default_source_language: string;
  default_target_language: string;
  default_provider: string | null;
  default_model: string;
  default_reasoning: ReasoningMode;
  openai_base_url: string | null;
  use_detected_target_lang: boolean;
  auto_prepare_project: boolean;
  context_lines: number;
  request_delay_ms: number;
  batch_delay_ms: number;
  allow_empty_strings: boolean;
  theme: string;
  ui_language: string;
  check_updates_on_start: boolean;
  crash_reports: boolean;
  window: WindowSettings;
}

export interface AboutOk {
  name: string;
  version: string;
  log_dir: string | null;
  config_dir: string | null;
  unrpyc_available: boolean;
}

export interface SettingsOk {
  settings: Settings;
}

export interface AppErrorPayload {
  code: string;
  message: string;
}

// --- Фаза 3: проект и декомпиляция (ARCH §5.3, §5.6) ---

export interface PrepReport {
  rpa_processed: number;
  rpa_skipped: number;
  rpa_errors: number;
  rpa_error_details: string[];
  rpyc_processed: number;
  rpyc_skipped: number;
  rpyc_errors: number;
  rpyc_error_details: string[];
  unrpa_available: boolean;
  unrpyc_available: boolean;
  duration_ms: number;
}

export interface ProjectOpenOk {
  tree_root: string;
  has_game_dir: boolean;
  job_id: number | null;
}

export interface ProjectPrepareOk {
  job_id: number;
}

export interface TreeEntry {
  name: string;
  path: string;
  is_dir: boolean;
}

export interface JobProgressPayload {
  job_id: number;
  done: number;
  total: number;
  message: string | null;
}

export interface JobFinishedPayload {
  job_id: number;
  cancelled: boolean;
  report: PrepReport | BatchReport | null;
}

// --- Фаза 4: ИИ и перевод (ARCH §5.4, §5.5, scope 0.99) ---

export type ProviderId = "gemini" | "openai_compat";

export interface ProviderInfo {
  id: ProviderId;
  configured: boolean;
  models_cached: string[] | null;
}

export interface ProvidersOk {
  providers: ProviderInfo[];
}

export interface ModelsOk {
  models: string[];
}

export interface RefineOk {
  suggestion: string;
  warnings: string[];
}

export interface Language {
  code: string;
  name_en: string;
  name_ru: string;
}

export interface LanguagesOk {
  languages: Language[];
}

export interface TranslateTextOk {
  translation: string;
}

export interface BatchOk {
  job_id: number;
}

export interface ApiKeyStatusOk {
  present: boolean;
  masked_tail: string | null;
}

export interface BatchDetail {
  item_id: number;
  error: string | null;
  warning: string | null;
}

export interface BatchReport {
  total: number;
  processed: number;
  success: number;
  errors: number;
  warnings: number;
  made_changes: boolean;
  cancelled: boolean;
  details: BatchDetail[];
}

export interface JobItemUpdatedPayload {
  job_id: number;
  doc_id: number;
  item_id: number;
  text: string;
}

export interface NetStatusPayload {
  online: boolean;
}
