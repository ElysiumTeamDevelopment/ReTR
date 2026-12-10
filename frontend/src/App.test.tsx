import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import App from "./App";
import type { RetrProjectState, Settings } from "./api/types";
import { useRetrStore } from "./store/retr";
import { useSettingsStore } from "./store/settings";
import { useUiStore } from "./store/ui";
import { setPendingUpdateForTest, useUpdateStore } from "./updates";

const defaultSettings: Settings = {
  schema_version: 4,
  mode_selection_method: "auto",
  default_source_language: "en",
  default_target_language: "ru",
  default_tl_language: "russian",
  default_provider: null,
  default_model: "",
  default_reasoning: "auto",
  openai_base_url: null,
  use_detected_target_lang: true,
  auto_prepare_project: true,
  auto_export_on_merge: false,
  context_lines: 15,
  request_delay_ms: 1000,
  batch_delay_ms: 100,
  allow_empty_strings: true,
  theme: "graphite",
  logo_variant: "d6",
  ui_language: "ru",
  check_updates_on_start: false,
  crash_reports: false,
  recent_projects: [],
  window: { w: 1240, h: 820, maximized: false },
};

const sampleProject: RetrProjectState = {
  game_root: "C:/games/DDU-dev",
  name: "DDU-dev",
  target_lang: "Russian",
  available_langs: ["Russian"],
  has_game_dir: true,
  needs_prepare: false,
  overview: {
    source_lang: "english",
    target_lang: "Russian",
    files_count: 1,
    dirty_files_count: 1,
    total_entries: 10,
    untranslated_count: 4,
    draft_count: 5,
    ai_reviewed_count: 0,
    approved_count: 1,
    pending_staged_count: 2,
    conflict_staged_count: 0,
    qa_warning_count: 1,
    qa_error_count: 0,
    characters_count: 3,
    glossary_count: 1,
  },
  files: [
    {
      id: 1,
      rel_tl_path: "script.rpy",
      source_rpy_path: "script.rpy",
      disk_sha256: "abc",
      dirty_export: true,
      total_entries: 10,
      untranslated_count: 4,
      pending_staged_count: 2,
      qa_issue_count: 1,
    },
  ],
  checkpoints: [],
  external_modified: [],
};

const apiMocks = vi.hoisted(() => ({
  settingsGet: vi.fn(),
  settingsSet: vi.fn(),
  retrListRecentProjects: vi.fn(),
  retrProjectState: vi.fn(),
  retrListScenes: vi.fn(),
  retrQueryEntries: vi.fn(),
  retrGetBible: vi.fn(),
  retrEndpointsList: vi.fn(),
  retrEndpointUpsert: vi.fn(),
  retrEndpointSetActive: vi.fn(),
  retrEndpointListModels: vi.fn(),
  retrEndpointProbeModels: vi.fn(),
  retrHarnessesDetect: vi.fn(),
  retrHarnessUpsert: vi.fn(),
  retrHarnessDelete: vi.fn(),
  retrHarnessSetActive: vi.fn(),
  retrHarnessListModels: vi.fn(),
  retrHarnessQuotas: vi.fn(),
  retrHarnessAuthCheck: vi.fn(),
  retrHarnessAuthLogin: vi.fn(),
  retrHarnessAuthCancel: vi.fn(),
  retrHarnessAuthLogout: vi.fn(),
  retrListSessions: vi.fn(),
  retrCreateSession: vi.fn(),
  retrRenameSession: vi.fn(),
  retrListMessages: vi.fn(),
  retrPreviewMessageRewind: vi.fn(),
  retrDeleteChatMessage: vi.fn(),
  retrEditChatMessage: vi.fn(),
  retrAgentSend: vi.fn(),
  retrAgentRetry: vi.fn(),
  retrListQaRules: vi.fn(),
  retrBatchList: vi.fn(),
  retrBatchStart: vi.fn(),
  appAbout: vi.fn(),
}));

vi.mock("./api/ipc", () => ({
  IpcError: class IpcError extends Error {
    readonly code: string;
    constructor(code: string, message: string) {
      super(message);
      this.name = "IpcError";
      this.code = code;
    }
  },
  api: apiMocks,
}));

vi.mock("./api/events", () => ({
  onExitRequested: vi.fn(async () => () => undefined),
  onJobProgress: vi.fn(async () => () => undefined),
  onJobFinished: vi.fn(async () => () => undefined),
  onAgentEvent: vi.fn(async () => () => undefined),
  onHarnessAuthEvent: vi.fn(async () => () => undefined),
}));

vi.mock("./api/dialogs", () => ({
  pickProjectFolder: vi.fn(async () => null),
}));

beforeEach(() => {
  vi.clearAllMocks();
  let liveSettings = { ...defaultSettings };
  apiMocks.settingsGet.mockImplementation(async () => ({ settings: liveSettings }));
  apiMocks.settingsSet.mockImplementation(async (patch: Partial<Settings>) => {
    liveSettings = { ...liveSettings, ...patch };
    return { settings: liveSettings };
  });
  apiMocks.retrListRecentProjects.mockResolvedValue([
    {
      game_root: sampleProject.game_root,
      name: sampleProject.name,
      target_lang: sampleProject.target_lang,
      last_opened_at: 1000,
      exists: true,
      overview: sampleProject.overview,
    },
  ]);
  apiMocks.retrProjectState.mockResolvedValue(sampleProject);
  apiMocks.retrListScenes.mockResolvedValue([]);
  apiMocks.retrQueryEntries.mockResolvedValue([]);
  apiMocks.retrGetBible.mockResolvedValue({
    style_rules_md: "",
    write_policy: "checkpoint",
    characters: [],
    glossary: [],
  });
  apiMocks.retrEndpointsList.mockResolvedValue({
    endpoints: [],
    active_endpoint_id: null,
  });
  apiMocks.retrEndpointUpsert.mockResolvedValue({
    endpoints: [],
    active_endpoint_id: null,
  });
  apiMocks.retrEndpointSetActive.mockResolvedValue({
    endpoints: [],
    active_endpoint_id: null,
  });
  apiMocks.retrEndpointListModels.mockResolvedValue([]);
  apiMocks.retrEndpointProbeModels.mockResolvedValue([]);
  apiMocks.retrHarnessesDetect.mockResolvedValue({
    harnesses: [],
    presets: [],
    active_harness_id: null,
  });
  apiMocks.retrHarnessUpsert.mockResolvedValue({
    harnesses: [],
    presets: [],
    active_harness_id: null,
  });
  apiMocks.retrHarnessDelete.mockResolvedValue({
    harnesses: [],
    presets: [],
    active_harness_id: null,
  });
  apiMocks.retrHarnessSetActive.mockResolvedValue({
    harnesses: [],
    presets: [],
    active_harness_id: null,
  });
  apiMocks.retrHarnessListModels.mockResolvedValue([]);
  apiMocks.retrHarnessQuotas.mockResolvedValue([]);
  apiMocks.retrHarnessAuthCheck.mockResolvedValue({ status: "unauthenticated" });
  apiMocks.retrHarnessAuthLogin.mockResolvedValue(undefined);
  apiMocks.retrHarnessAuthCancel.mockResolvedValue(true);
  apiMocks.retrHarnessAuthLogout.mockResolvedValue({ status: "unauthenticated" });
  apiMocks.retrAgentSend.mockResolvedValue(undefined);
  apiMocks.retrListSessions.mockResolvedValue([
    {
      id: 1,
      title: "Основная сессия",
      kind: "main",
      parent_session_id: null,
      batch_job_id: null,
      batch_chunk_id: null,
      driver_kind: "builtin_api",
      profile_id: null,
      model: "gpt-4o-mini",
      external_session_id: null,
      status: "idle",
      tokens_in: 0,
      tokens_out: 0,
      context_used: 0,
      context_limit: 128000,
      created_at: 1000,
      updated_at: 1000,
    },
  ]);
  apiMocks.retrCreateSession.mockResolvedValue({
    id: 2,
    title: "Сессия #2",
    kind: "main",
    parent_session_id: null,
    batch_job_id: null,
    batch_chunk_id: null,
    driver_kind: "builtin_api",
    profile_id: null,
    model: "gpt-4o-mini",
    external_session_id: null,
    status: "idle",
    tokens_in: 0,
    tokens_out: 0,
    context_used: 0,
    context_limit: 128000,
    created_at: 1001,
    updated_at: 1001,
  });
  apiMocks.retrListMessages.mockResolvedValue([]);
  apiMocks.retrRenameSession.mockImplementation(async (id: number, title: string) => ({
    id,
    title,
    kind: "main",
    parent_session_id: null,
    batch_job_id: null,
    batch_chunk_id: null,
    driver_kind: "builtin_api",
    profile_id: null,
    model: "gpt-4o-mini",
    external_session_id: null,
    status: "idle",
    tokens_in: 0,
    tokens_out: 0,
    context_used: 0,
    context_limit: 128000,
    created_at: 1000,
    updated_at: 1002,
  }));
  apiMocks.retrPreviewMessageRewind.mockResolvedValue({
    deleted_messages_count: 1,
    pending_staged_count: 0,
    affected_run_ids: [],
  });
  apiMocks.retrDeleteChatMessage.mockResolvedValue({
    deleted_messages: 1,
    discarded_staged: 0,
    messages: [],
    overview: sampleProject.overview,
  });
  apiMocks.retrEditChatMessage.mockResolvedValue({
    deleted_messages: 1,
    discarded_staged: 0,
    messages: [],
    overview: sampleProject.overview,
  });
  apiMocks.retrAgentRetry.mockResolvedValue(undefined);
  apiMocks.retrListQaRules.mockResolvedValue([]);
  apiMocks.retrBatchList.mockResolvedValue([]);
  apiMocks.appAbout.mockResolvedValue({
    name: "ReTR",
    version: "0.99.0",
    log_dir: null,
    config_dir: null,
    unrpyc_available: true,
  });

  useSettingsStore.setState({ settings: null, loading: false });
  useUpdateStore.getState().reset();
  useRetrStore.setState({
    uiMode: "agent",
    hudOpen: false,
    quotasModalOpen: false,
    bibleDrawerOpen: false,
    settingsOpen: false,
    project: null,
    recentProjects: [],
    entries: [],
    stagedPreview: [],
    activityFeed: [],
    endpoints: [],
    activeEndpointId: null,
    endpointModels: {},
    endpointModelsLoading: {},
    endpointModelsError: {},
    harnesses: [],
    activeHarnessId: null,
    harnessesLoading: false,
    harnessModels: {},
    harnessModelsLoading: {},
    harnessModelsError: {},
    harnessQuotas: [],
    harnessQuotasLoading: false,
    selectedModel: "",
    selectedReasoning: "auto",
    sessions: [],
    activeSessionId: null,
    messages: [],
    streamingBySession: {},
    lastErrorBySession: {},
    qaRules: [],
    batchJobs: [],
    inlineEditEntryId: null,
  });
});

describe("App (Stage 2 Compact M3)", () => {
  it("applies Graphite theme & D6 logo by default and switches Agent <-> Workbench via Floating HUD", async () => {
    const { container } = render(<App />);

    await waitFor(() => expect(screen.getByTestId("agent-staged-card")).toBeInTheDocument());
    expect(document.documentElement.dataset.theme).toBe("graphite");
    expect(container.querySelector('[data-logo-variant="d6"]')).not.toBeNull();

    // Open Floating HUD and switch to Workbench
    fireEvent.click(screen.getByTestId("hud-toggle-btn"));
    expect(screen.getByTestId("floating-hud")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Workbench" }));
    await waitFor(() => expect(screen.getByTestId("workbench-view")).toBeInTheDocument());
    expect(screen.getByTestId("workbench-right-panel")).toBeInTheDocument();
    expect(screen.getByTestId("workbench-chat-tab")).toBeInTheDocument();

    // Switch right panel to Inspector tab and back
    fireEvent.click(screen.getByRole("tab", { name: "Инспектор" }));
    expect(screen.getByTestId("workbench-inspector-tab")).toBeInTheDocument();
  });

  it("lets the user pick logo colorway D1-D6, density, and theme Obsidian in tabbed Settings", async () => {
    const { container } = render(<App />);
    await waitFor(() => expect(useSettingsStore.getState().settings).not.toBeNull());

    fireEvent.click(screen.getByTestId("settings-toggle-btn"));
    expect(screen.getByTestId("settings-drawer")).toBeInTheDocument();

    // Switch to Appearance tab
    fireEvent.click(screen.getByTestId("settings-tab-appearance"));

    fireEvent.click(screen.getByTestId("logo-opt-d3"));
    await waitFor(() =>
      expect(container.querySelector('header [data-logo-variant="d3"]')).not.toBeNull(),
    );

    fireEvent.click(screen.getByTestId("theme-opt-obsidian"));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("obsidian"));

    fireEvent.click(screen.getByTestId("density-opt-compact"));
    await waitFor(() => expect(document.documentElement.dataset.density).toBe("compact"));
  });

  it("supports creating a new agent session from ProjectsSidebar", async () => {
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("new-session-btn")).toBeInTheDocument());

    fireEvent.click(screen.getByTestId("new-session-btn"));
    await waitFor(() => expect(apiMocks.retrCreateSession).toHaveBeenCalledTimes(1));
  });

  it("loads and displays Google Gemini models in unified 3-column model/reasoning picker and SettingsDrawer", async () => {
    const geminiEp = {
      id: "google-gemini",
      name: "Google Gemini",
      protocol: "gemini_native" as const,
      base_url: "https://generativelanguage.googleapis.com/v1beta",
      default_model: "gemini-2.5-flash",
      reasoning: "auto" as const,
      max_concurrency: 2,
      request_delay_ms: 150,
      key_present: true,
      masked_tail: "...1234",
    };
    const orEp = {
      id: "openrouter",
      name: "OpenRouter",
      protocol: "open_ai_compat" as const,
      base_url: "https://openrouter.ai/api/v1",
      default_model: "google/gemma-4-31b",
      reasoning: "medium" as const,
      max_concurrency: 2,
      request_delay_ms: 150,
      key_present: true,
      masked_tail: "...9999",
    };
    apiMocks.retrEndpointsList.mockResolvedValue({
      endpoints: [geminiEp, orEp],
      active_endpoint_id: "google-gemini",
    });
    apiMocks.retrEndpointSetActive.mockImplementation(async (id: string | null) => ({
      endpoints: [geminiEp, orEp],
      active_endpoint_id: id,
    }));
    apiMocks.retrEndpointListModels.mockResolvedValue([
      "gemini-2.5-pro",
      "gemini-2.5-flash",
      "gemini-2.0-flash",
    ]);
    apiMocks.retrEndpointUpsert.mockImplementation(async (ep) => ({
      endpoints: [
        ep.id === geminiEp.id ? { ...geminiEp, ...ep } : geminiEp,
        ep.id === orEp.id ? { ...orEp, ...ep } : orEp,
      ],
      active_endpoint_id: ep.id,
    }));

    render(<App />);
    // Empty chat centers the composer inside agent-empty-stage
    await waitFor(() => expect(screen.getByTestId("agent-empty-stage")).toBeInTheDocument());
    expect(screen.getByTestId("agent-centered-composer")).toBeInTheDocument();
    expect(screen.queryByTestId("agent-bottom-composer")).toBeNull();

    // Open unified 3-column model/endpoint/reasoning popover
    const trigger = screen.getByTestId("agent-model-picker-trigger");
    fireEvent.click(trigger);
    await waitFor(() =>
      expect(screen.getByTestId("agent-model-picker-popover")).toBeInTheDocument(),
    );

    // Left: endpoints, Center: live models, Right: reasoning levels
    expect(screen.getByTestId("mp-endpoint-google-gemini")).toBeInTheDocument();
    expect(screen.getByTestId("mp-endpoint-openrouter")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("mp-model-gemini-2.5-pro")).toBeInTheDocument());

    // Select model + reasoning level "high"
    fireEvent.click(screen.getByTestId("mp-model-gemini-2.5-pro"));
    fireEvent.click(screen.getByTestId("mp-reasoning-high"));
    await waitFor(() =>
      expect(screen.getByTestId("agent-model-picker-reasoning-badge").textContent).toBe("Высок."),
    );
    expect(apiMocks.retrEndpointUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ id: "google-gemini", reasoning: "high" }),
      null,
    );

    // Open Settings -> click "Модели" -> searchable models panel opens & selects a model
    fireEvent.click(screen.getByTestId("settings-toggle-btn"));
    await waitFor(() =>
      expect(screen.getByTestId("endpoint-models-btn-google-gemini")).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByTestId("endpoint-models-btn-google-gemini"));
    await waitFor(() =>
      expect(screen.getByTestId("endpoint-models-panel-google-gemini")).toBeInTheDocument(),
    );
    expect(screen.getByRole("button", { name: /gemini-2\.5-pro/i })).toBeInTheDocument();
  });

  it("supports session rename, retry-on-error button, and edit message staged-edits confirmation popup", async () => {
    const ep = {
      id: "or",
      name: "OpenRouter",
      protocol: "open_ai_compat" as const,
      base_url: "https://openrouter.ai/api/v1",
      default_model: "google/gemma-4-31b",
      reasoning: "auto",
      max_concurrency: 2,
      request_delay_ms: 100,
      key_present: true,
      masked_tail: "...9999",
    };
    apiMocks.retrEndpointsList.mockResolvedValue({
      endpoints: [ep],
      active_endpoint_id: "or",
    });
    apiMocks.retrListMessages.mockResolvedValue([
      {
        id: 10,
        session_id: 1,
        run_id: 5,
        role: "user",
        content: "Переведи интерфейс",
        tool_calls_json: null,
        attachments_json: null,
        created_at: 1000,
      },
    ]);

    render(<App />);
    await waitFor(() => expect(screen.getByTestId("rename-session-btn-1")).toBeInTheDocument());

    // 1. Rename session inline
    fireEvent.click(screen.getByTestId("rename-session-btn-1"));
    const renameInput = screen.getByTestId("rename-session-input-1") as HTMLInputElement;
    fireEvent.change(renameInput, { target: { value: "Перевод UI" } });
    fireEvent.keyDown(renameInput, { key: "Enter" });
    await waitFor(() => expect(apiMocks.retrRenameSession).toHaveBeenCalledWith(1, "Перевод UI"));

    // 2. Simulate provider error -> primary action becomes enabled "Повторить ↻" and calls retrAgentRetry
    useRetrStore.getState().handleAgentEvent({
      type: "error",
      session_id: 1,
      code: "E_RATE_LIMIT",
      message: "High demand on Google API",
    });
    await waitFor(() => expect(screen.getByTestId("retry-last-btn")).toBeInTheDocument());
    expect(screen.getByTestId("retry-last-btn")).not.toBeDisabled();
    fireEvent.click(screen.getByTestId("retry-last-btn"));
    await waitFor(() => expect(apiMocks.retrAgentRetry).toHaveBeenCalledTimes(1));

    // Clear streaming state so user message action buttons are visible
    useRetrStore.setState({ streamingBySession: {} });
    await waitFor(() => expect(screen.getByTestId("msg-edit-btn-10")).toBeInTheDocument());

    // 3. Edit user message when unaccepted staged edits exist -> popup asks keep vs discard
    apiMocks.retrPreviewMessageRewind.mockResolvedValue({
      deleted_messages_count: 1,
      pending_staged_count: 2,
      affected_run_ids: [5],
    });
    fireEvent.click(screen.getByTestId("msg-edit-btn-10"));
    const editBox = screen.getByTestId("msg-edit-box-10");
    const textarea = editBox.querySelector("textarea")!;
    fireEvent.change(textarea, { target: { value: "Переведи интерфейс аккуратнее" } });
    fireEvent.click(screen.getByTestId("msg-edit-save-10"));

    await waitFor(() => expect(screen.getByTestId("rewind-staged-dialog")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("rewind-discard-staged-btn"));
    await waitFor(() =>
      expect(apiMocks.retrEditChatMessage).toHaveBeenCalledWith(
        1,
        10,
        "Переведи интерфейс аккуратнее",
        true,
        expect.objectContaining({ resend: true }),
      ),
    );
  });

  it("renders collapsible reasoning/tool steps, final Markdown+HTML reply, copy button, duration, and '/' menu", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    apiMocks.retrListMessages.mockResolvedValue([
      {
        id: 20,
        session_id: 1,
        run_id: 8,
        role: "assistant",
        content: "Сначала читаю сцену.\nГотово!",
        tool_calls_json: JSON.stringify({
          version: 2,
          duration_ms: 2400,
          model: "google/gemma-4-31b",
          blocks: [
            { type: "reasoning", text: "Проверяю контекст сцены и глоссарий..." },
            { type: "text", text: "**Шаг 1**: читаю сцену <script>alert(1)</script>" },
            { type: "tool", id: "t1", name: "read_scene", ok: true, summary: "20 строк" },
            { type: "text", text: "<details open><summary>Итог</summary>Готово!</details>" },
          ],
        }),
        attachments_json: null,
        created_at: 1733680000,
      },
    ]);

    const { container } = render(<App />);
    await waitFor(() => expect(screen.getByTestId("agent-steps-collapse")).toBeInTheDocument());

    // Active chat pins composer to the bottom below agent-active-feed
    expect(screen.getByTestId("agent-active-feed")).toBeInTheDocument();
    expect(screen.getByTestId("agent-bottom-composer")).toBeInTheDocument();
    expect(screen.queryByTestId("agent-empty-stage")).toBeNull();

    // Intermediate reasoning + tool + intermediate text are grouped inside collapsible row
    const stepsDetails = screen.getByTestId("agent-steps-collapse") as HTMLDetailsElement;
    expect(stepsDetails.open).toBe(false);
    expect(screen.getByTestId("agent-steps-summary").textContent).toContain("Рассуждение");
    expect(screen.getByTestId("agent-steps-summary").textContent).toContain("1 действие");
    expect(screen.getByTestId("agent-reasoning-block").textContent).toContain(
      "Проверяю контекст сцены",
    );
    expect(screen.getByText("read_scene")).toBeInTheDocument();

    // Final reply Markdown & safe <details> rendered, <script> stripped
    expect(container.querySelector("strong")).toBeInTheDocument();
    expect(container.querySelector(".agent-text details summary")?.textContent).toBe("Итог");
    expect(container.querySelector("script")).toBeNull();

    // Reply footer shows duration & copy button copies final reply
    expect(screen.getByTestId("msg-duration").textContent).toContain("2.4 с");
    fireEvent.click(screen.getByTestId("msg-copy-btn"));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        "<details open><summary>Итог</summary>Готово!</details>",
      ),
    );

    // Typing "/" opens slash-command autocomplete popup
    const composer = screen.getByTestId("agent-composer-input");
    fireEvent.change(composer, { target: { value: "/" } });
    expect(screen.getByTestId("slash-command-menu")).toBeInTheDocument();
    expect(screen.getByTestId("slash-opt-compact")).toBeInTheDocument();
    expect(screen.getByTestId("slash-opt-qa")).toBeInTheDocument();
  });

  it("auto-detects external CLI harnesses in 3-column picker and SettingsDrawer, routes prompts via harnessId", async () => {
    let harnesses = [
      {
        id: "claude_code",
        name: "Claude Code",
        driver_kind: "claude_code" as const,
        installed: true,
        binary_path: "C:/Users/dev/.local/bin/claude.exe",
        version: "2.1.339",
        default_model: "sonnet",
        reasoning: "auto" as const,
        extra_args: [],
        strict_isolation: true,
        binary_override: null,
        supports_model_listing: true,
      },
      {
        id: "opencode",
        name: "OpenCode (ACP)",
        driver_kind: "acp" as const,
        installed: true,
        binary_path: "C:/scoop/shims/opencode.exe",
        version: "2.3.2",
        default_model: "",
        reasoning: "auto" as const,
        extra_args: [],
        strict_isolation: true,
        binary_override: null,
        supports_model_listing: true,
      },
    ];
    let activeHarnessId: string | null = null;

    apiMocks.retrHarnessesDetect.mockImplementation(async () => ({
      harnesses,
      active_harness_id: activeHarnessId,
    }));
    apiMocks.retrHarnessSetActive.mockImplementation(async (id: string | null) => {
      activeHarnessId = id;
      return { harnesses, active_harness_id: activeHarnessId };
    });
    apiMocks.retrHarnessUpsert.mockImplementation(async (profile) => {
      harnesses = harnesses.map((h) =>
        h.id === profile.id
          ? {
              ...h,
              default_model: profile.default_model,
              reasoning: profile.reasoning,
              strict_isolation: profile.strict_isolation,
              extra_args: profile.extra_args,
              binary_override: profile.binary_override ?? null,
            }
          : h,
      );
      return { harnesses, active_harness_id: activeHarnessId };
    });
    apiMocks.retrHarnessListModels.mockResolvedValue([
      {
        id: "claude-sonnet-5-5",
        display_name: "Sonnet 5.5",
        context_limit: 1_000_000,
        disabled: false,
        supports_reasoning: true,
        reasoning_levels: [
          { value: "low" },
          { value: "medium" },
          { value: "high" },
          { value: "xhigh" },
          { value: "max" },
        ],
        default_reasoning: "medium",
      },
      {
        id: "claude-opus-5-5",
        display_name: "Opus 5.5",
        context_limit: 1_000_000,
        disabled: true,
        badge: "Pro",
        supports_reasoning: true,
        reasoning_levels: [{ value: "low" }, { value: "high" }],
        default_reasoning: "high",
      },
    ]);

    render(<App />);

    // Even with 0 API endpoints, installed external harnesses reveal the 3-column model picker trigger
    await waitFor(() =>
      expect(screen.getByTestId("agent-model-picker-trigger")).toBeInTheDocument(),
    );

    // Open picker and activate Claude Code harness
    fireEvent.click(screen.getByTestId("agent-model-picker-trigger"));
    expect(screen.getByTestId("mp-harness-claude_code")).toBeInTheDocument();
    expect(screen.getByTestId("mp-harness-opencode")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("mp-harness-claude_code"));
    await waitFor(() =>
      expect(apiMocks.retrHarnessSetActive).toHaveBeenCalledWith("claude_code"),
    );

    // Structured models render: enabled Sonnet 5.5 + dimmed disabled Opus 5.5 with Pro badge
    await waitFor(() =>
      expect(screen.getByTestId("mp-model-claude-sonnet-5-5")).toBeInTheDocument(),
    );
    const disabledOpus = screen.getByTestId("mp-model-claude-opus-5-5") as HTMLButtonElement;
    expect(disabledOpus.disabled).toBe(true);
    expect(disabledOpus.textContent).toContain("Pro");

    // Select Sonnet 5.5 and verify dynamic per-model reasoning levels (no "off", has "xhigh" & "max")
    fireEvent.click(screen.getByTestId("mp-model-claude-sonnet-5-5"));
    await waitFor(() =>
      expect(screen.getByTestId("mp-reasoning-max")).toBeInTheDocument(),
    );
    expect(screen.queryByTestId("mp-reasoning-off")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("mp-reasoning-xhigh"));

    // Trigger now displays CLI badge + Claude Code + Sonnet 5.5 + XHigh
    await waitFor(() =>
      expect(screen.getByTestId("agent-model-picker-trigger").textContent).toContain("Sonnet 5.5"),
    );
    expect(screen.getByTestId("agent-model-picker-trigger").textContent).toContain("CLI");
    expect(screen.getByTestId("agent-model-picker-reasoning-badge").textContent).toBe("XHigh");

    // Sending a prompt routes via harnessId (not endpointId) with selected model & reasoning
    const composer = screen.getByTestId("agent-composer-input");
    fireEvent.change(composer, { target: { value: "Проверь сцену intro" } });
    fireEvent.keyDown(composer, { key: "Enter", shiftKey: false });
    await waitFor(() => expect(apiMocks.retrAgentSend).toHaveBeenCalled());
    expect(apiMocks.retrAgentSend.mock.calls[0]?.[2]).toMatchObject({
      endpointId: null,
      harnessId: "claude_code",
      model: "claude-sonnet-5-5",
      reasoning: "xhigh",
    });

    // Open Settings -> External Harnesses tab, toggle strict isolation and save
    fireEvent.click(screen.getByTestId("settings-toggle-btn"));
    fireEvent.click(screen.getByTestId("settings-tab-harnesses"));
    await waitFor(() => expect(screen.getByTestId("harness-card-claude_code")).toBeInTheDocument());
    expect(screen.getByTestId("harness-card-opencode")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("harness-edit-btn-claude_code"));
    const strictCheckbox = screen.getByTestId("harness-strict-claude_code") as HTMLInputElement;
    expect(strictCheckbox.checked).toBe(true);
    fireEvent.click(strictCheckbox);
    fireEvent.submit(screen.getByTestId("harness-form-claude_code"));

    await waitFor(() => expect(apiMocks.retrHarnessUpsert).toHaveBeenCalled());
    const savedProfile = apiMocks.retrHarnessUpsert.mock.calls.at(-1)?.[0];
    expect(savedProfile?.strict_isolation).toBe(false);
  });

  it("opens Batch v2 popover with mode selection and groups file workers under one sidebar batch card", async () => {
    apiMocks.retrEndpointsList.mockResolvedValue({
      endpoints: [
        {
          id: "ep1",
          name: "OpenAI",
          protocol: "open_ai_compat",
          base_url: "https://api.openai.com/v1",
          default_model: "gpt-4o-mini",
          reasoning: "auto",
          max_concurrency: 2,
          request_delay_ms: 0,
          key_present: true,
          masked_tail: "...1234",
        },
      ],
      active_endpoint_id: "ep1",
    });
    apiMocks.retrListSessions.mockResolvedValue([
      {
        id: 1,
        title: "Основная сессия",
        kind: "main",
        parent_session_id: null,
        batch_job_id: null,
        batch_chunk_id: null,
        driver_kind: "builtin_api",
        profile_id: "ep1",
        model: "gpt-4o-mini",
        external_session_id: null,
        status: "idle",
        tokens_in: 0,
        tokens_out: 0,
        context_used: 0,
        context_limit: 128000,
        created_at: 1,
        updated_at: 1,
      },
      {
        id: 20,
        title: "day1.rpy",
        kind: "batch_worker",
        parent_session_id: 1,
        batch_job_id: 7,
        batch_chunk_id: 100,
        driver_kind: "builtin_api",
        profile_id: "ep1",
        model: "gpt-4o-mini",
        external_session_id: null,
        status: "running",
        tokens_in: 120,
        tokens_out: 40,
        context_used: 160,
        context_limit: 128000,
        created_at: 2,
        updated_at: 2,
      },
    ]);
    apiMocks.retrBatchStart.mockResolvedValue({
      id: 7,
      driver_kind: "builtin_api",
      profile_id: "ep1",
      model: "gpt-4o-mini",
      status: "running",
      config_json: JSON.stringify({ mode: "autonomous_agent", chunk_size: 70, prefill_tm: true }),
      total_chunks: 3,
      done_chunks: 1,
      running_chunks: 1,
      failed_chunks: 0,
      created_at: 2,
      updated_at: 2,
    });

    render(<App />);

    await waitFor(() => expect(screen.getByTestId("batch-menu-btn")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("batch-menu-btn"));
    expect(screen.getByTestId("batch-launch-popover")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("batch-mode-autonomous_agent"));
    fireEvent.click(screen.getByTestId("batch-launch-submit-btn"));

    await waitFor(() => expect(apiMocks.retrBatchStart).toHaveBeenCalled());
    expect(apiMocks.retrBatchStart.mock.calls[0]?.[0]).toMatchObject({
      mode: "autonomous_agent",
      chunk_size: 70,
      prefill_tm: true,
    });

    // Grouped batch card appears in sidebar with file-level worker `day1.rpy` nested inside it
    await waitFor(() => expect(screen.getByTestId("sidebar-batch-job-7")).toBeInTheDocument());
    expect(screen.getByTestId("sidebar-batch-job-7").textContent).toContain("Агент");
    expect(screen.getByTestId("sidebar-batch-worker-20").textContent).toContain("day1.rpy");
  });

  it("Floating HUD adapts context window to active harness model, shows active CLI source and account quotas", async () => {
    apiMocks.retrHarnessesDetect.mockResolvedValue({
      harnesses: [
        {
          id: "codex",
          name: "OpenAI Codex",
          driver_kind: "codex",
          installed: true,
          binary_path: "C:/scoop/shims/codex.exe",
          version: "0.174.0",
          default_model: "gpt-6.2-sol",
          reasoning: "low",
          extra_args: [],
          strict_isolation: true,
          binary_override: null,
          supports_model_listing: true,
        },
      ],
      active_harness_id: "codex",
    });
    apiMocks.retrHarnessListModels.mockResolvedValue([
      {
        id: "gpt-6.2-sol",
        display_name: "GPT-6.2-Sol",
        context_limit: 500_000,
        disabled: false,
        supports_reasoning: true,
        reasoning_levels: [{ value: "low" }, { value: "high" }],
        default_reasoning: "low",
      },
    ]);
    apiMocks.retrHarnessQuotas.mockResolvedValue([
      {
        harness_id: "codex",
        harness_name: "OpenAI Codex",
        plan: "Plus",
        windows: [
          { label: "5ч лимит", used_percent: 3, resets_at: Math.floor(Date.now() / 1000) + 7200 },
          { label: "7д лимит", used_percent: 12, resets_at: Math.floor(Date.now() / 1000) + 86400 },
        ],
      },
    ]);

    render(<App />);
    await waitFor(() => expect(screen.getByTestId("hud-toggle-btn")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("hud-toggle-btn"));

    await waitFor(() => expect(screen.getByTestId("hud-quota-codex")).toBeInTheDocument());
    expect(screen.getByTestId("hud-active-source").textContent).toContain("OpenAI Codex");
    expect(screen.getByTestId("hud-active-source").textContent).toContain("GPT-6.2-Sol");
    expect(screen.getByTestId("hud-ctx-value").textContent).toContain("500k");
    expect(screen.getByTestId("hud-quota-codex").textContent).toContain("Plus");
    expect(screen.getByTestId("hud-quota-codex").textContent).toContain("5ч лимит");
    expect(screen.getByTestId("hud-quota-codex").textContent).toContain("3%");
  });

  it("allows routing subagent fast/strong slots to external CLI harnesses or API endpoints in SettingsDrawer", async () => {
    apiMocks.retrHarnessesDetect.mockResolvedValue({
      harnesses: [
        {
          id: "codex",
          name: "OpenAI Codex",
          driver_kind: "codex",
          installed: true,
          binary_path: "C:/scoop/shims/codex.exe",
          version: "0.174.0",
          default_model: "gpt-6.2-sol",
          reasoning: "low",
          extra_args: [],
          strict_isolation: true,
          binary_override: null,
          supports_model_listing: true,
        },
      ],
      active_harness_id: null,
    });
    apiMocks.retrHarnessListModels.mockResolvedValue([
      {
        id: "gpt-6.2-sol",
        display_name: "GPT-6.2-Sol",
        context_limit: 500_000,
        disabled: false,
        supports_reasoning: true,
        reasoning_levels: [{ value: "low" }, { value: "high" }],
        default_reasoning: "low",
      },
    ]);

    render(<App />);
    await waitFor(() => expect(screen.getByTestId("batch-menu-btn")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("batch-menu-btn"));
    const seg = screen.getByRole("radiogroup", { name: "Режим батча" });
    expect(seg.className).toContain("cols-3");

    fireEvent.click(screen.getByTestId("settings-toggle-btn"));
    await waitFor(() => expect(screen.getByTestId("settings-tab-agent")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("settings-tab-agent"));

    await waitFor(() =>
      expect(screen.getByTestId("subagent_strong_slot-provider-select")).toBeInTheDocument(),
    );
    fireEvent.change(screen.getByTestId("subagent_strong_slot-provider-select"), {
      target: { value: "harness:codex" },
    });

    await waitFor(() => expect(apiMocks.settingsSet).toHaveBeenCalled());
    const lastPatch = apiMocks.settingsSet.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(lastPatch.subagent_strong_slot).toMatchObject({
      harness_id: "codex",
      endpoint_id: null,
      model: "gpt-6.2-sol",
    });
  });

  it("supports custom-named harness CRUD, unavailable uninstalled cards, and account login", async () => {
    const installedCodex = {
      id: "codex-work",
      name: "Codex Рабочий",
      kind: "codex" as const,
      driver_kind: "codex" as const,
      installed: true,
      binary_path: "C:/scoop/shims/codex.exe",
      version: "0.174.0",
      auth_status: "unauthenticated" as const,
      default_model: "",
      reasoning: "auto" as const,
      extra_args: [],
      strict_isolation: true,
      binary_override: null,
      supports_model_listing: true,
    };
    const missingClaude = {
      id: "claude-missing",
      name: "Claude Личный",
      kind: "claude_code" as const,
      driver_kind: "claude_code" as const,
      installed: false,
      binary_path: null,
      version: null,
      auth_status: "not_installed" as const,
      default_model: "",
      reasoning: "auto" as const,
      extra_args: [],
      strict_isolation: true,
      binary_override: null,
      supports_model_listing: true,
    };

    apiMocks.retrHarnessesDetect.mockResolvedValue({
      harnesses: [installedCodex, missingClaude],
      presets: [],
      active_harness_id: null,
    });
    apiMocks.retrHarnessUpsert.mockImplementation(async (profile) => ({
      harnesses: [
        installedCodex,
        missingClaude,
        {
          ...installedCodex,
          id: profile.id,
          name: profile.name,
          kind: profile.kind ?? "codex",
        },
      ],
      presets: [],
      active_harness_id: null,
    }));
    apiMocks.retrHarnessDelete.mockResolvedValue({
      harnesses: [installedCodex],
      presets: [],
      active_harness_id: null,
    });

    render(<App />);
    await waitFor(() => expect(screen.getByTestId("settings-toggle-btn")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("settings-toggle-btn"));
    await waitFor(() => expect(screen.getByTestId("settings-tab-harnesses")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("settings-tab-harnesses"));

    // Uninstalled harness remains visible as unavailable & activate button is disabled
    await waitFor(() => expect(screen.getByTestId("harness-card-claude-missing")).toBeInTheDocument());
    expect(screen.getByTestId("harness-card-claude-missing").className).toContain("unavailable");
    expect(screen.getByTestId("harness-activate-claude-missing")).toBeDisabled();

    // Add a new custom-named connection
    fireEvent.click(screen.getByTestId("add-harness-preset-codex"));
    const nameInput = screen.getByTestId("new-harness-name-input");
    fireEvent.change(nameInput, { target: { value: "Codex Запасной" } });
    fireEvent.click(screen.getByTestId("new-harness-submit-btn"));
    await waitFor(() => expect(apiMocks.retrHarnessUpsert).toHaveBeenCalled());
    expect(apiMocks.retrHarnessUpsert.mock.calls[0]?.[0]).toMatchObject({
      name: "Codex Запасной",
      kind: "codex",
    });

    // Trigger account login on installed connection
    fireEvent.click(screen.getByTestId("harness-login-btn-codex-work"));
    await waitFor(() => expect(apiMocks.retrHarnessAuthLogin).toHaveBeenCalledWith("codex-work", undefined));

    // Delete unavailable connection
    fireEvent.click(screen.getByTestId("harness-delete-btn-claude-missing"));
    await waitFor(() => expect(apiMocks.retrHarnessDelete).toHaveBeenCalledWith("claude-missing", true));
  });

  it("opens OnboardingWizard on first launch (onboarding_completed=false) and saves completion", async () => {
    useRetrStore.setState({ onboardingOpen: false });
    apiMocks.settingsGet.mockResolvedValue({
      settings: { ...defaultSettings, onboarding_completed: false },
    });

    render(<App />);
    await waitFor(() => expect(screen.getByTestId("onboarding-wizard")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("onboarding-next-btn"));
    fireEvent.click(screen.getByTestId("onboarding-finish-btn"));

    await waitFor(() => expect(apiMocks.settingsSet).toHaveBeenCalled());
    expect(apiMocks.settingsSet).toHaveBeenCalledWith({ onboarding_completed: true });
    await waitFor(() => expect(screen.queryByTestId("onboarding-wizard")).not.toBeInTheDocument());
  });

  it("displays the subagent's actual running model and provider in ModelPickerPopover", async () => {
    apiMocks.retrHarnessesDetect.mockResolvedValue({
      harnesses: [
        {
          id: "codex-work",
          name: "Codex Рабочий",
          kind: "codex",
          driver_kind: "codex",
          installed: true,
          binary_path: "C:/scoop/shims/codex.exe",
          version: "0.174.0",
          auth_status: "authenticated",
          default_model: "gpt-6.2-sol",
          reasoning: "low",
          extra_args: [],
          strict_isolation: true,
          binary_override: null,
          supports_model_listing: true,
        },
      ],
      presets: [],
      active_harness_id: null,
    });
    apiMocks.retrListSessions.mockResolvedValue([
      {
        id: 1,
        title: "Основная сессия",
        kind: "main",
        parent_session_id: null,
        batch_job_id: null,
        batch_chunk_id: null,
        driver_kind: "builtin_api",
        profile_id: "ep1",
        model: "gemini-2.5-flash",
        external_session_id: null,
        status: "idle",
        tokens_in: 0,
        tokens_out: 0,
        context_used: 0,
        context_limit: 128000,
        created_at: 1000,
        updated_at: 1000,
      },
      {
        id: 42,
        title: "Вычитка сцены 1",
        kind: "subagent",
        parent_session_id: 1,
        batch_job_id: null,
        batch_chunk_id: null,
        driver_kind: "codex",
        profile_id: "codex-work",
        model: "gpt-6.2-sol",
        external_session_id: null,
        status: "running",
        tokens_in: 0,
        tokens_out: 0,
        context_used: 0,
        context_limit: 500000,
        created_at: 1001,
        updated_at: 1001,
      },
    ]);

    render(<App />);
    await waitFor(() => expect(screen.getByText(/Вычитка сцены 1/)).toBeInTheDocument());
    fireEvent.click(screen.getByText(/Вычитка сцены 1/));

    await waitFor(() =>
      expect(screen.getByTestId("agent-model-picker-subagent-display")).toBeInTheDocument(),
    );
    const badge = screen.getByTestId("agent-model-picker-subagent-display");
    expect(badge).toBeDisabled();
    expect(badge.textContent).toContain("Codex Рабочий");
    expect(badge.textContent).toContain("gpt-6.2-sol");
  });

  it("renders ConfirmDialog from useUiStore.confirm() and resolves user choice", async () => {
    render(<App />);
    const pending = useUiStore.getState().confirm({
      title: "Доступно обновление",
      message: "Установить ReTR v1.0.0?",
      buttons: [
        { id: "install", label: "Установить", variant: "primary" },
        { id: "later", label: "Позже" },
      ],
    });
    await waitFor(() => expect(screen.getByText("Доступно обновление")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Установить" }));
    await expect(pending).resolves.toBe("install");
    await waitFor(() =>
      expect(screen.queryByText("Доступно обновление")).not.toBeInTheDocument(),
    );
  });

  it("hides OpenCode/pi from OnboardingWizard and groups them under Experimental in SettingsDrawer", async () => {
    apiMocks.settingsGet.mockResolvedValue({
      settings: { ...defaultSettings, onboarding_completed: false },
    });
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("onboarding-wizard")).toBeInTheDocument());

    // Onboarding shows only primary harnesses (Antigravity, Codex, Claude Code)
    expect(screen.getByTestId("onboarding-preset-antigravity")).toBeInTheDocument();
    expect(screen.getByTestId("onboarding-preset-codex")).toBeInTheDocument();
    expect(screen.getByTestId("onboarding-preset-claude_code")).toBeInTheDocument();
    expect(screen.queryByTestId("onboarding-preset-opencode")).toBeNull();
    expect(screen.queryByTestId("onboarding-preset-pi")).toBeNull();

    fireEvent.click(screen.getByTestId("onboarding-skip-btn"));
    await waitFor(() => expect(screen.queryByTestId("onboarding-wizard")).toBeNull());

    // SettingsDrawer places OpenCode and pi in the Experimental section
    fireEvent.click(screen.getByTestId("settings-toggle-btn"));
    fireEvent.click(screen.getByTestId("settings-tab-harnesses"));
    const expSection = await screen.findByTestId("harnesses-experimental-section");
    expect(expSection.textContent).toContain("Экспериментальные");
    expect(expSection.querySelector('[data-testid="add-harness-preset-opencode"]')).not.toBeNull();
    expect(expSection.querySelector('[data-testid="add-harness-preset-pi"]')).not.toBeNull();
  });

  it("shows only active harness quota in FloatingHud and all accounts in QuotasModal", async () => {
    apiMocks.retrHarnessesDetect.mockResolvedValue({
      harnesses: [
        {
          id: "codex",
          name: "OpenAI Codex",
          kind: "codex",
          driver_kind: "codex",
          installed: true,
          binary_path: "C:/scoop/shims/codex.exe",
          version: "0.174.0",
          default_model: "gpt-6.2-sol",
          reasoning: "low",
          extra_args: [],
          strict_isolation: true,
          binary_override: null,
          supports_model_listing: true,
        },
        {
          id: "claude_code",
          name: "Claude Code",
          kind: "claude_code",
          driver_kind: "claude_code",
          installed: true,
          binary_path: "C:/Users/dev/.local/bin/claude.exe",
          version: "2.1.0",
          default_model: "sonnet",
          reasoning: "auto",
          extra_args: [],
          strict_isolation: true,
          binary_override: null,
          supports_model_listing: true,
        },
      ],
      presets: [],
      active_harness_id: "codex",
    });
    apiMocks.retrHarnessQuotas.mockResolvedValue([
      {
        harness_id: "codex",
        harness_name: "OpenAI Codex",
        plan: "Plus",
        windows: [{ label: "5ч лимит", used_percent: 15, resets_at: null }],
      },
      {
        harness_id: "claude_code",
        harness_name: "Claude Code",
        plan: "Max",
        windows: [{ label: "5ч лимит", used_percent: 42, resets_at: null }],
      },
    ]);

    render(<App />);
    await waitFor(() => expect(screen.getByTestId("hud-toggle-btn")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("hud-toggle-btn"));

    // FloatingHud shows ONLY the active harness (codex), NOT claude_code
    await waitFor(() => expect(screen.getByTestId("hud-quota-codex")).toBeInTheDocument());
    expect(screen.queryByTestId("hud-quota-claude_code")).toBeNull();

    // Clicking "Все аккаунты" opens QuotasModal with both accounts
    fireEvent.click(screen.getByTestId("hud-quotas-all-btn"));
    await waitFor(() => expect(screen.getByTestId("quotas-modal")).toBeInTheDocument());
    expect(screen.getByTestId("modal-quota-codex")).toBeInTheDocument();
    expect(screen.getByTestId("modal-quota-claude_code")).toBeInTheDocument();
  });

  it("shows non-intrusive update badge in TitleBar, changelog + skip + toggle in Settings", async () => {
    render(<App />);
    await waitFor(() => expect(useSettingsStore.getState().settings).not.toBeNull());

    // Simulate quiet background update found on start (modal stays closed, badge appears)
    setPendingUpdateForTest(
      {
        version: "1.0.0",
        currentVersion: "0.99.0",
        body: "- Новый MCP-инструмент cancel_subagent\n- Живые лимиты Codex",
        date: "2026-12-10T10:00:00Z",
        downloadAndInstall: vi.fn(async (onEvent) => {
          onEvent?.({ event: "Started", data: { contentLength: 1000 } });
          onEvent?.({ event: "Progress", data: { chunkLength: 500 } });
          onEvent?.({ event: "Finished" });
        }),
      },
      false,
    );

    const badge = await screen.findByTestId("titlebar-update-badge");
    expect(badge.textContent).toContain("↑ v1.0.0");
    expect(screen.queryByTestId("update-modal")).toBeNull();

    // Click badge -> opens UpdateModal with Changelog
    fireEvent.click(badge);
    await waitFor(() => expect(screen.getByTestId("update-modal")).toBeInTheDocument());
    expect(screen.getByTestId("update-changelog").textContent).toContain("cancel_subagent");

    // Click "Пропустить эту версию" -> saves skipped_update_version and hides badge & modal
    fireEvent.click(screen.getByTestId("update-skip-btn"));
    await waitFor(() =>
      expect(apiMocks.settingsSet).toHaveBeenCalledWith({ skipped_update_version: "1.0.0" }),
    );
    await waitFor(() => expect(screen.queryByTestId("update-modal")).toBeNull());
    expect(screen.queryByTestId("titlebar-update-badge")).toBeNull();

    // SettingsDrawer Project tab has check_updates_on_start toggle and skipped version indicator
    fireEvent.click(screen.getByTestId("settings-toggle-btn"));
    fireEvent.click(screen.getByTestId("settings-tab-project"));
    const toggle = (await screen.findByTestId(
      "settings-check-updates-toggle",
    )) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(apiMocks.settingsSet).toHaveBeenCalledWith({ check_updates_on_start: true }),
    );
  });
});
