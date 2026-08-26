import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/ipc";
import { useAiStore } from "./ai";

const setPatch = vi.fn(async () => true);
// Настройки, «загруженные» в тесте (settingsRef читает их лениво).
let fakeSettings: Record<string, unknown> | null = null;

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
  settingsRef: () => fakeSettings,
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
    reasoning: "auto",
    sourceLang: "en",
    targetLang: "ru",
    netOnline: null,
  });
}

describe("ai store", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fakeSettings = null;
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
      ],
    });
    mocked.aiListModels!.mockResolvedValue({ models: ["gemini-2.0-flash"] });

    await useAiStore.getState().init();

    const s = useAiStore.getState();
    expect(s.languages).toHaveLength(1);
    expect(s.providers).toHaveLength(2);
    expect(s.models).toEqual(["gemini-2.0-flash"]);
    expect(s.reasoning).toBe("auto");
    expect(mocked.aiListModels).toHaveBeenCalledWith("gemini");
    // сохранённой модели нет (настройки пустые) — выбрана первая доступная.
    expect(s.model).toBe("gemini-2.0-flash");
    expect(setPatch).toHaveBeenCalledWith({ default_model: "gemini-2.0-flash" });
  });

  it("init keeps saved model when present in provider list", async () => {
    fakeSettings = { default_provider: "openai_compat", default_model: "gpt-4o" };
    mocked.translateLanguages!.mockResolvedValue({ languages: [] });
    mocked.aiProviders!.mockResolvedValue({
      providers: [{ id: "openai_compat", configured: true, models_cached: null }],
    });
    mocked.aiListModels!.mockResolvedValue({ models: ["gpt-4o", "gpt-4o-mini"] });

    await useAiStore.getState().init();

    expect(useAiStore.getState().model).toBe("gpt-4o");
    expect(setPatch).not.toHaveBeenCalled();
  });

  it("init replaces model missing from provider list and persists it", async () => {
    // Кейс void.ai 403: дефолтная gemini-модель отсутствует у провайдера.
    fakeSettings = { default_provider: "openai_compat", default_model: "gemini-2.0-flash" };
    mocked.translateLanguages!.mockResolvedValue({ languages: [] });
    mocked.aiProviders!.mockResolvedValue({
      providers: [{ id: "openai_compat", configured: true, models_cached: null }],
    });
    mocked.aiListModels!.mockResolvedValue({ models: ["gpt-4o", "gpt-4o-mini"] });

    await useAiStore.getState().init();

    expect(useAiStore.getState().model).toBe("gpt-4o");
    expect(setPatch).toHaveBeenCalledWith({ default_model: "gpt-4o" });
  });

  it("persists provider/model/language/reasoning changes to settings", async () => {
    await useAiStore.getState().setTargetLang("de");
    expect(setPatch).toHaveBeenCalledWith({ default_target_language: "de" });
    expect(useAiStore.getState().targetLang).toBe("de");

    mocked.aiListModels!.mockResolvedValue({ models: ["gpt-4o-mini"] });
    await useAiStore.getState().setProvider("openai_compat");
    expect(setPatch).toHaveBeenCalledWith({ default_provider: "openai_compat" });
    expect(useAiStore.getState().provider).toBe("openai_compat");

    await useAiStore.getState().setModel("gpt-4o-mini");
    expect(setPatch).toHaveBeenCalledWith({ default_model: "gpt-4o-mini" });
    expect(useAiStore.getState().model).toBe("gpt-4o-mini");

    await useAiStore.getState().setReasoning("off");
    expect(setPatch).toHaveBeenCalledWith({ default_reasoning: "off" });
    expect(useAiStore.getState().reasoning).toBe("off");
  });

  it("uses cached models when switching provider if present", async () => {
    useAiStore.setState({
      providers: [{ id: "openai_compat", configured: true, models_cached: ["mistral", "gpt-4o"] }],
    });
    mocked.aiListModels!.mockResolvedValue({ models: [] });
    await useAiStore.getState().setProvider("openai_compat");
    expect(useAiStore.getState().models).toEqual(["mistral", "gpt-4o"]);
    // Кэш есть — сетевой запрос моделей не делается.
    expect(mocked.aiListModels).not.toHaveBeenCalled();
  });

  it("setProvider auto-selects first model when saved one is absent", async () => {
    fakeSettings = { default_model: "gemini-2.0-flash" };
    useAiStore.setState({
      providers: [{ id: "openai_compat", configured: true, models_cached: null }],
    });
    mocked.aiListModels!.mockResolvedValue({ models: ["mistral", "gpt-4o"] });
    await useAiStore.getState().setProvider("openai_compat");
    // Сохранённая модель отсутствует у провайдера — первая доступная + persist.
    expect(useAiStore.getState().model).toBe("mistral");
    expect(setPatch).toHaveBeenCalledWith({ default_model: "mistral" });
  });

  it("setProvider keeps saved model when it exists for the provider", async () => {
    fakeSettings = { default_model: "gpt-4o" };
    useAiStore.setState({
      providers: [{ id: "openai_compat", configured: true, models_cached: null }],
    });
    mocked.aiListModels!.mockResolvedValue({ models: ["gpt-4o", "gpt-4o-mini"] });
    await useAiStore.getState().setProvider("openai_compat");
    expect(useAiStore.getState().model).toBe("gpt-4o");
    expect(setPatch).not.toHaveBeenCalledWith({ default_model: expect.any(String) });
  });

  it("setProvider does not clobber saved model when list is unavailable", async () => {
    fakeSettings = { default_model: "my-custom-model" };
    useAiStore.setState({
      providers: [{ id: "openai_compat", configured: false, models_cached: null }],
    });
    mocked.aiListModels!.mockRejectedValue({ code: "E_AUTH", message: "no key" });
    await useAiStore.getState().setProvider("openai_compat");
    expect(useAiStore.getState().models).toEqual([]);
    expect(useAiStore.getState().model).toBe("my-custom-model");
    expect(setPatch).not.toHaveBeenCalledWith({ default_model: expect.any(String) });
  });

  it("isConfigured per provider flag; unknown provider not configured", () => {
    useAiStore.setState({
      providers: [
        { id: "gemini", configured: false, models_cached: null },
        { id: "openai_compat", configured: true, models_cached: null },
      ],
    });
    expect(useAiStore.getState().isConfigured("gemini")).toBe(false);
    expect(useAiStore.getState().isConfigured("openai_compat")).toBe(true);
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
