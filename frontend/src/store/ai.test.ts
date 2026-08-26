import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/ipc";
import { useAiStore } from "./ai";

const setPatch = vi.fn(async () => true);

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
    translateLanguages: vi.fn(),
    aiProviders: vi.fn(),
    aiListModels: vi.fn(),
  },
}));

vi.mock("./settings", () => ({
  useSettingsStore: { getState: () => ({ setPatch }) },
  settingsRef: () => null,
}));

const mocked = vi.mocked(api);

function reset(): void {
  useAiStore.setState({
    languages: [],
    providers: [],
    provider: "gemini",
    model: "",
    models: [],
    modelsLoading: false,
    sourceLang: "en",
    targetLang: "ru",
    netOnline: null,
  });
}

describe("ai store", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    reset();
  });

  it("loads languages, providers and models on init", async () => {
    mocked.translateLanguages!.mockResolvedValue({
      languages: [{ code: "ru", name_en: "Russian", name_ru: "Русский" }],
    });
    mocked.aiProviders!.mockResolvedValue({
      providers: [
        { id: "gemini", configured: true, models_cached: null },
        { id: "openai_compat", configured: false, models_cached: null },
        { id: "ollama", configured: true, models_cached: null },
      ],
    });
    mocked.aiListModels!.mockResolvedValue({ models: ["gemini-2.0-flash"] });

    await useAiStore.getState().init();

    const s = useAiStore.getState();
    expect(s.languages).toHaveLength(1);
    expect(s.providers).toHaveLength(3);
    expect(s.models).toEqual(["gemini-2.0-flash"]);
    expect(mocked.aiListModels).toHaveBeenCalledWith("gemini");
  });

  it("persists provider/model/language changes to settings", async () => {
    await useAiStore.getState().setTargetLang("de");
    expect(setPatch).toHaveBeenCalledWith({ default_target_language: "de" });
    expect(useAiStore.getState().targetLang).toBe("de");

    mocked.aiListModels!.mockResolvedValue({ models: ["llama3"] });
    await useAiStore.getState().setProvider("ollama");
    expect(setPatch).toHaveBeenCalledWith({ default_provider: "ollama" });
    expect(useAiStore.getState().provider).toBe("ollama");

    await useAiStore.getState().setModel("llama3");
    expect(setPatch).toHaveBeenCalledWith({ default_model: "llama3" });
    expect(useAiStore.getState().model).toBe("llama3");
  });

  it("uses cached models when switching provider if present", async () => {
    useAiStore.setState({
      providers: [{ id: "ollama", configured: true, models_cached: ["mistral", "llama3"] }],
    });
    mocked.aiListModels!.mockResolvedValue({ models: [] });
    await useAiStore.getState().setProvider("ollama");
    expect(useAiStore.getState().models).toEqual(["mistral", "llama3"]);
    // Кэш есть — сетевой запрос моделей не делается.
    expect(mocked.aiListModels).not.toHaveBeenCalled();
  });

  it("isConfigured: ollama always, others per provider flag", () => {
    useAiStore.setState({
      providers: [
        { id: "gemini", configured: false, models_cached: null },
        { id: "openai_compat", configured: true, models_cached: null },
      ],
    });
    expect(useAiStore.getState().isConfigured("ollama")).toBe(true);
    expect(useAiStore.getState().isConfigured("gemini")).toBe(false);
    expect(useAiStore.getState().isConfigured("openai_compat")).toBe(true);
    // Неизвестный/незагруженный провайдер — не сконфигурирован.
    expect(useAiStore.getState().isConfigured("gemini")).toBe(false);
  });

  it("setNetStatus updates online flag", () => {
    useAiStore.getState().setNetStatus(false);
    expect(useAiStore.getState().netOnline).toBe(false);
    useAiStore.getState().setNetStatus(true);
    expect(useAiStore.getState().netOnline).toBe(true);
  });

  it("loadModels clears models and reports on error", async () => {
    mocked.aiListModels!.mockRejectedValue({ code: "E_AUTH", message: "no key" });
    useAiStore.setState({ models: ["old"] });
    await useAiStore.getState().loadModels("gemini");
    expect(useAiStore.getState().models).toEqual([]);
    expect(useAiStore.getState().modelsLoading).toBe(false);
  });
});
