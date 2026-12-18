import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ApiEndpointInfo, Settings } from "../../api/types";
import { ApiConnections } from "./ApiConnections";
import { AgentSettings } from "./AgentSettings";
import { AboutSettings } from "./ProjectSettings";
import { useRetrStore } from "../../store/retr";
import { useSettingsStore } from "../../store/settings";
import { useUiStore } from "../../store/ui";

const mocks = vi.hoisted(() => ({
  retrEndpointUpsert: vi.fn(),
  retrEndpointKeyDelete: vi.fn(),
  settingsSet: vi.fn(),
  retrOpenInExplorer: vi.fn(),
}));

vi.mock("../../api/ipc", () => ({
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

const baseSettings = {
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
  theme: "carbon",
  logo_variant: "auto",
  ui_language: "ru",
  agent_max_tool_turns: 200,
  check_updates_on_start: false,
  crash_reports: false,
  recent_projects: [],
  window: { w: 1200, h: 800, maximized: false },
} as Settings;

function endpointInfo(overrides: Partial<ApiEndpointInfo> = {}): ApiEndpointInfo {
  return {
    id: "test",
    name: "Test API",
    protocol: "open_ai_compat",
    base_url: "https://example.org/v1",
    default_model: "model-a",
    reasoning: "auto",
    max_concurrency: 2,
    request_delay_ms: 0,
    context_limit: null,
    key_present: false,
    masked_tail: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  useRetrStore.setState({
    endpoints: [endpointInfo()],
    activeEndpointId: "test",
    activeHarnessId: null,
    endpointModels: {},
    endpointModelLimits: {},
    endpointModelsLoading: {},
    endpointModelsError: {},
    harnesses: [],
    harnessPresets: [],
  } as never);
  useSettingsStore.setState({ settings: baseSettings, loading: false });
});

describe("Settings bug regressions", () => {
  it("BUG-011: accepts 64000/200000 context window and rejects zero with a message", async () => {
    mocks.retrEndpointUpsert.mockImplementation(async (ep) => ({
      endpoints: [endpointInfo(ep)],
      active_endpoint_id: ep.id,
    }));
    render(<ApiConnections manage local={false} />);

    fireEvent.click(screen.getByLabelText("Изменить Test API"));
    const input = screen.getByTestId("endpoint-context-limit-input");
    fireEvent.change(input, { target: { value: "64000" } });
    fireEvent.click(screen.getByRole("button", { name: "Сохранить изменения" }));
    await waitFor(() =>
      expect(mocks.retrEndpointUpsert).toHaveBeenCalledWith(
        expect.objectContaining({ context_limit: 64000 }),
        null,
      ),
    );

    fireEvent.click(screen.getByLabelText("Изменить Test API"));
    fireEvent.change(screen.getByTestId("endpoint-context-limit-input"), {
      target: { value: "200000" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Сохранить изменения" }));
    await waitFor(() =>
      expect(mocks.retrEndpointUpsert).toHaveBeenCalledWith(
        expect.objectContaining({ context_limit: 200000 }),
        null,
      ),
    );

    mocks.retrEndpointUpsert.mockClear();
    fireEvent.click(screen.getByLabelText("Изменить Test API"));
    fireEvent.change(screen.getByTestId("endpoint-context-limit-input"), {
      target: { value: "0" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Сохранить изменения" }));
    expect(screen.getByTestId("endpoint-context-limit-error")).toBeInTheDocument();
    expect(mocks.retrEndpointUpsert).not.toHaveBeenCalled();
  });

  it("BUG-015: deletes API key separately from the endpoint after confirmation", async () => {
    useRetrStore.setState({
      endpoints: [endpointInfo({ key_present: true, masked_tail: "1234" })],
      activeEndpointId: "test",
    } as never);
    mocks.retrEndpointKeyDelete.mockResolvedValue({
      endpoints: [endpointInfo({ key_present: false })],
      active_endpoint_id: "test",
    });
    const prevConfirm = useUiStore.getState().confirm;
    useUiStore.setState({ confirm: vi.fn(async () => "delete") });
    try {
      render(<ApiConnections manage local={false} />);
      fireEvent.click(screen.getByTestId("endpoint-delete-key-test"));
      await waitFor(() => expect(mocks.retrEndpointKeyDelete).toHaveBeenCalledWith("test"));
      await waitFor(() =>
        expect(screen.getByTestId("endpoint-card-test")).toHaveTextContent("Без ключа"),
      );
      expect(screen.getByTestId("endpoint-card-test")).toBeInTheDocument();
    } finally {
      useUiStore.setState({ confirm: prevConfirm });
    }
  });

  it("BUG-019: clamps max tool turns and does not turn non-numeric input into unlimited", async () => {
    mocks.settingsSet.mockImplementation(async (patch) => ({
      settings: { ...baseSettings, ...patch },
    }));
    const { rerender } = render(<AgentSettings settings={baseSettings} />);
    const input = screen.getByTestId("agent-max-turns-input") as HTMLInputElement;

    fireEvent.change(input, { target: { value: "5000" } });
    fireEvent.blur(input);
    await waitFor(() =>
      expect(mocks.settingsSet).toHaveBeenCalledWith({ agent_max_tool_turns: 1000 }),
    );
    expect(input.value).toBe("1000");

    mocks.settingsSet.mockClear();
    rerender(<AgentSettings settings={baseSettings} />);
    const input2 = screen.getByTestId("agent-max-turns-input") as HTMLInputElement;
    fireEvent.change(input2, { target: { value: "abc" } });
    fireEvent.blur(input2);
    expect(input2.value).toBe("200");
    expect(mocks.settingsSet).not.toHaveBeenCalled();
  });

  it("BUG-020: shows log/config paths and sidecar status in About", () => {
    render(
      <AboutSettings
        settings={baseSettings}
        about={{
          name: "ReTR",
          version: "1.0.0-beta.2",
          log_dir: "C:/logs/retr",
          config_dir: "C:/config/retr",
          unrpyc_available: true,
        }}
      />,
    );
    expect(screen.getByTestId("about-log-dir")).toHaveTextContent("C:/logs/retr");
    expect(screen.getByTestId("about-config-dir")).toHaveTextContent("C:/config/retr");
    expect(screen.getByTestId("about-sidecar-status")).toHaveTextContent(
      "Sidecar декомпилятора доступен",
    );
  });
});
