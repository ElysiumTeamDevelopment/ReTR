/** Фаза 4: состояние ИИ/перевода — провайдеры, модели, языки, статус сети. */

import { create } from "zustand";
import { api, IpcError } from "../api/ipc";
import type { Language, ProviderId, ProviderInfo, ReasoningMode } from "../api/types";
import i18n from "../i18n";
import { useSettingsStore, settingsRef } from "./settings";
import { useUiStore } from "./ui";

export const PROVIDERS: { id: ProviderId }[] = [{ id: "gemini" }, { id: "openai_compat" }];

export const REASONING_MODES: { id: ReasoningMode }[] = [
  { id: "auto" },
  { id: "off" },
  { id: "low" },
  { id: "medium" },
  { id: "high" },
];

export function providerLabel(id: ProviderId): string {
  return i18n.t(`providers.${id}`, { defaultValue: id });
}

export function reasoningLabel(id: ReasoningMode): string {
  return i18n.t(`reasoning.${id}`, { defaultValue: id });
}

/** Имя языка в зависимости от языка интерфейса (бэкенд шлёт name_en/name_ru). */
export function langLabel(l: Language, lng: string): string {
  return lng === "ru" && l.name_ru ? l.name_ru : l.name_en;
}

function normalizeProvider(id: string | null | undefined): ProviderId {
  return PROVIDERS.some((p) => p.id === id) ? (id as ProviderId) : "gemini";
}

function normalizeReasoning(id: string | null | undefined): ReasoningMode {
  return REASONING_MODES.some((m) => m.id === id) ? (id as ReasoningMode) : "auto";
}

interface AiState {
  languages: Language[];
  providers: ProviderInfo[];
  provider: ProviderId;
  model: string;
  models: string[];
  modelsLoading: boolean;
  reasoning: ReasoningMode;
  sourceLang: string;
  targetLang: string;
  netOnline: boolean | null;

  init: () => Promise<void>;
  loadLanguages: () => Promise<void>;
  refreshProviders: () => Promise<void>;
  loadModels: (provider?: ProviderId) => Promise<void>;
  ensureValidModel: () => Promise<void>;
  setProvider: (provider: ProviderId) => Promise<void>;
  setModel: (model: string) => Promise<void>;
  setReasoning: (mode: ReasoningMode) => Promise<void>;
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
  reasoning: "auto",
  sourceLang: "en",
  targetLang: "ru",
  netOnline: null,

  init: async () => {
    const settings = settingsRef();
    // Провайдер из настроек может оказаться устаревшим (например, удалённый
    // ollama) — нормализуем к известному.
    const provider = normalizeProvider(settings?.default_provider);
    set({
      provider,
      model: settings?.default_model ?? "",
      reasoning: normalizeReasoning(settings?.default_reasoning),
      sourceLang: settings?.default_source_language ?? "en",
      targetLang: settings?.default_target_language ?? "ru",
    });
    // ensureValidModel вызывается внутри loadModels после загрузки списка.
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
      if (get().provider === id) {
        set({ models: res.models });
        await get().ensureValidModel();
      }
    } catch (e) {
      if (get().provider === id) {
        set({ models: [] });
        await get().ensureValidModel();
      }
      reportError(e);
    } finally {
      if (get().provider === id) set({ modelsLoading: false });
    }
  },

  /** Provider-aware выбор модели: сохранённая `default_model` может не
   *  существовать у текущего провайдера (запрос несуществующей модели —
   *  одна из причин 403). Если список моделей загружен и модели в нём нет —
   *  первая доступная, с сохранением в настройки (иначе `init` на старте
   *  снова поставит несуществующую). Список недоступен — не затираем
   *  сохранённую модель. */
  ensureValidModel: async () => {
    const { models } = get();
    const saved = settingsRef()?.default_model ?? "";
    if (models.length === 0) {
      set({ model: saved });
      return;
    }
    if (saved && models.includes(saved)) {
      set({ model: saved });
      return;
    }
    const model = models[0];
    set({ model });
    await useSettingsStore.getState().setPatch({ default_model: model });
  },

  setProvider: async (provider) => {
    set({ provider, models: [], model: "" });
    await useSettingsStore.getState().setPatch({ default_provider: provider });
    const cached = get().providers.find((p) => p.id === provider)?.models_cached;
    if (cached && cached.length > 0) {
      set({ models: cached });
      await get().ensureValidModel();
    } else {
      await get().loadModels(provider);
    }
  },

  setModel: async (model) => {
    set({ model });
    await useSettingsStore.getState().setPatch({ default_model: model });
  },

  setReasoning: async (mode) => {
    set({ reasoning: mode });
    await useSettingsStore.getState().setPatch({ default_reasoning: mode });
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
    return get().providers.find((p) => p.id === id)?.configured ?? false;
  },
}));
