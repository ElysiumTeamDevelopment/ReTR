import { create } from "zustand";
import { api, IpcError } from "../api/ipc";
import type { Settings } from "../api/types";
import { applyUiLanguage } from "../i18n";
import { applyTheme } from "../theme";
import { useUiStore } from "./ui";

interface SettingsState {
  settings: Settings | null;
  loading: boolean;
  load: () => Promise<void>;
  setPatch: (patch: Partial<Settings>) => Promise<boolean>;
}

function applyDensity(density: string | undefined): void {
  document.documentElement.dataset.density = density === "compact" ? "compact" : "comfortable";
}

export const useSettingsStore = create<SettingsState>()((set) => ({
  settings: null,
  loading: false,

  load: async () => {
    set({ loading: true });
    try {
      const res = await api.settingsGet();
      set({ settings: res.settings });
      applyUiLanguage(res.settings.ui_language);
      applyTheme(res.settings.theme);
      applyDensity(res.settings.ui_density);
    } catch (e) {
      const msg = e instanceof IpcError ? e.message : String(e);
      useUiStore.getState().pushToast("error", msg);
    } finally {
      set({ loading: false });
    }
  },

  setPatch: async (patch) => {
    try {
      const res = await api.settingsSet(patch);
      set({ settings: res.settings });
      if (patch.theme !== undefined) {
        applyTheme(res.settings.theme);
      }
      if (patch.ui_density !== undefined) {
        applyDensity(res.settings.ui_density);
      }
      if (patch.ui_language !== undefined) {
        applyUiLanguage(res.settings.ui_language);
      }
      return true;
    } catch (e) {
      const msg = e instanceof IpcError ? e.message : String(e);
      useUiStore.getState().pushToast("error", msg);
      return false;
    }
  },
}));

export function settingsRef(): Settings | null {
  return useSettingsStore.getState().settings;
}
