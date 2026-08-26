/** Фаза 4: состояние ИИ/перевода — провайдеры, модели, языки, статус сети. */

import { create } from "zustand";
import { api, IpcError } from "../api/ipc";
import type { Language, ProviderId, ProviderInfo } from "../api/types";
import { useSettingsStore, settingsRef } from "./settings";
import { useUiStore } from "./ui";

export const PROVIDERS: { id: ProviderId; label: string }[] = [
  { id: "gemini", label: "Google Gemini" },
  { id: "openai_compat", label: "OpenAI-compatible" },
  { id: "ollama", label: "Ollama (local)" },
];

export function providerLabel(id: ProviderId): string {
  return PROVIDERS.find((p) => p.id === id)?.label ?? id;
}

interface AiState {
  languages: Language[];
  providers: ProviderInfo[];
  provider: ProviderId;
  model: string;
  models: string[];
  modelsLoading: boolean;
  sourceLang: string;
  targetLang: string;
  netOnline: boolean | null;

  init: () => Promise<void>;
  loadLanguages: () => Promise<void>;
  refreshProviders: () => Promise<void>;
  loadModels: (provider?: ProviderId) => Promise<void>;
  setProvider: (provider: ProviderId) => Promise<void>;
  setModel: (model: string) => Promise<void>;
  setSourceLang: (code: string) => Promise<void>;
  setTargetLang: (code: string) => Promise<void>;
  setNetStatus: (online: boolean) => void;
  isConfigured: (provider?: ProviderId) => boolean;
}

function reportError(e: unknown): void {
  const ui = useUiStore.getState();
  if (e instanceof IpcError) {
    ui.pushToast("error", `[${e.code}] ${e.message}`);
  } else {
    ui.pushToast("error", e instanceof Error ? e.message : String(e));
  }
}

export const useAiStore = create<AiState>()((set, get) => ({
  languages: [],
  providers: [],
  provider: "gemini",
  model: "",
  models: [],
  modelsLoading: false,
  sourceLang: "en",
  targetLang: "ru",
  netOnline: null,

  init: async () => {
    const settings = settingsRef();
    const provider = (settings?.default_provider as ProviderId | null) ?? "gemini";
    set({
      provider,
      model: settings?.default_model ?? "",
      sourceLang: settings?.default_source_language ?? "en",
      targetLang: settings?.default_target_language ?? "ru",
    });
    await Promise.all([
      get().loadLanguages(),
      get().refreshProviders(),
      get().loadModels(provider),
    ]);
  },

  loadLanguages: async () => {
    try {
      const res = await api.translateLanguages();
      set({ languages: res.languages });
    } catch (e) {
      reportError(e);
    }
  },

  refreshProviders: async () => {
    try {
      const res = await api.aiProviders();
      set({ providers: res.providers });
    } catch (e) {
      reportError(e);
    }
  },

  loadModels: async (provider) => {
    const id = provider ?? get().provider;
    set({ modelsLoading: true });
    try {
      const res = await api.aiListModels(id);
      // Список мог прийти для уже неактивного провайдера — не затираем чужой.
      if (get().provider === id) set({ models: res.models });
    } catch (e) {
      if (get().provider === id) set({ models: [] });
      reportError(e);
    } finally {
      if (get().provider === id) set({ modelsLoading: false });
    }
  },

  setProvider: async (provider) => {
    set({ provider, models: [], model: "" });
    await useSettingsStore.getState().setPatch({ default_provider: provider });
    const cached = get().providers.find((p) => p.id === provider)?.models_cached;
    if (cached && cached.length > 0) {
      set({ models: cached });
    } else {
      await get().loadModels(provider);
    }
    // Модель по умолчанию после смены провайдера — из settings.default_model.
    const model = settingsRef()?.default_model ?? "";
    set({ model });
  },

  setModel: async (model) => {
    set({ model });
    await useSettingsStore.getState().setPatch({ default_model: model });
  },

  setSourceLang: async (code) => {
    set({ sourceLang: code });
    await useSettingsStore.getState().setPatch({ default_source_language: code });
  },

  setTargetLang: async (code) => {
    set({ targetLang: code });
    await useSettingsStore.getState().setPatch({ default_target_language: code });
  },

  setNetStatus: (online) => set({ netOnline: online }),

  isConfigured: (provider) => {
    const id = provider ?? get().provider;
    // Ollama не требует ключа; остальные — по флагу из ai_providers.
    if (id === "ollama") return true;
    return get().providers.find((p) => p.id === id)?.configured ?? false;
  },
}));
