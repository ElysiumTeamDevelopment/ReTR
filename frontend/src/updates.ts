/** Tauri updater: тихая проверка при старте, бейдж `↑ vX.Y.Z`, модалка с Changelog и прогрессом скачивания. */

import { isTauri } from "@tauri-apps/api/core";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type DownloadEvent } from "@tauri-apps/plugin-updater";
import { create } from "zustand";

import i18n from "./i18n";
import { settingsRef, useSettingsStore } from "./store/settings";
import { useUiStore } from "./store/ui";

export type UpdateDownloadPhase = "idle" | "downloading" | "installing" | "error";

export interface AvailableUpdateInfo {
  version: string;
  currentVersion: string;
  body: string | null;
  date: string | null;
}

export interface UpdateHandle {
  version: string;
  currentVersion: string;
  body?: string;
  date?: string;
  downloadAndInstall: (onEvent?: (event: DownloadEvent) => void) => Promise<void>;
}

interface UpdateStoreState {
  checking: boolean;
  available: AvailableUpdateInfo | null;
  modalOpen: boolean;
  phase: UpdateDownloadPhase;
  downloadedBytes: number;
  totalBytes: number | null;
  error: string | null;

  setModalOpen: (open: boolean) => void;
  reset: () => void;
}

let pendingUpdateHandle: UpdateHandle | null = null;

export const useUpdateStore = create<UpdateStoreState>()((set) => ({
  checking: false,
  available: null,
  modalOpen: false,
  phase: "idle",
  downloadedBytes: 0,
  totalBytes: null,
  error: null,

  setModalOpen: (open) => set({ modalOpen: open }),
  reset: () => {
    pendingUpdateHandle = null;
    set({
      checking: false,
      available: null,
      modalOpen: false,
      phase: "idle",
      downloadedBytes: 0,
      totalBytes: null,
      error: null,
    });
  },
}));

/** Вспомогательный setter для тестов (установка найденного обновления с mock-хендлом). */
export function setPendingUpdateForTest(handle: UpdateHandle | null, openModal = false): void {
  pendingUpdateHandle = handle;
  if (!handle) {
    useUpdateStore.getState().reset();
    return;
  }
  useUpdateStore.setState({
    checking: false,
    available: {
      version: handle.version,
      currentVersion: handle.currentVersion,
      body: handle.body ?? null,
      date: handle.date ?? null,
    },
    modalOpen: openModal,
    phase: "idle",
    downloadedBytes: 0,
    totalBytes: null,
    error: null,
  });
}

function toAvailableInfo(update: UpdateHandle): AvailableUpdateInfo {
  return {
    version: update.version,
    currentVersion: update.currentVersion,
    body: update.body ?? null,
    date: update.date ?? null,
  };
}

/**
 * Тихая проверка при старте (по настройке `check_updates_on_start`).
 * Не открывает модалку сразу — только зажигает ненавязчивый бейдж `↑ vX.Y.Z` в TitleBar / HUD,
 * если пользователь не пропустил эту версию (`skipped_update_version`).
 */
export async function checkForUpdatesOnStart(): Promise<void> {
  if (!isTauri()) return;
  try {
    const update = await check();
    if (!update) return;
    const skipped = settingsRef()?.skipped_update_version?.trim();
    if (skipped && skipped === update.version) {
      return;
    }
    pendingUpdateHandle = update;
    useUpdateStore.setState({
      available: toAvailableInfo(update),
      modalOpen: false,
      phase: "idle",
      downloadedBytes: 0,
      totalBytes: null,
      error: null,
    });
  } catch (e) {
    // Фоновая проверка: ошибки (нет сети/релиза) только логируем.
    console.warn("update check failed:", e);
  }
}

/** Интерактивная проверка (Настройки → Проверить обновления). Открывает модалку сразу при наличии релиза. */
export async function checkForUpdatesInteractive(): Promise<void> {
  const ui = useUiStore.getState();
  if (!isTauri()) {
    ui.pushToast("info", i18n.t("updates.checkFailed", { error: "not running in Tauri" }));
    return;
  }
  useUpdateStore.setState({ checking: true, error: null });
  try {
    const update = await check();
    if (!update) {
      useUpdateStore.setState({ checking: false, available: null });
      const { getVersion } = await import("@tauri-apps/api/app");
      const version = await getVersion().catch(() => "?");
      ui.pushToast("info", i18n.t("updates.upToDate", { version }));
      return;
    }
    pendingUpdateHandle = update;
    useUpdateStore.setState({
      checking: false,
      available: toAvailableInfo(update),
      modalOpen: true,
      phase: "idle",
      downloadedBytes: 0,
      totalBytes: null,
      error: null,
    });
  } catch (e) {
    useUpdateStore.setState({ checking: false });
    ui.pushToast(
      "error",
      i18n.t("updates.checkFailed", { error: e instanceof Error ? e.message : String(e) }),
    );
  }
}

/** Пропускает текущую доступную версию (`skipped_update_version`) и скрывает бейдж/модалку. */
export async function skipAvailableUpdate(): Promise<void> {
  const avail = useUpdateStore.getState().available;
  if (!avail) return;
  const ver = avail.version;
  await useSettingsStore.getState().setPatch({ skipped_update_version: ver });
  pendingUpdateHandle = null;
  useUpdateStore.setState({
    available: null,
    modalOpen: false,
    phase: "idle",
    downloadedBytes: 0,
    totalBytes: null,
    error: null,
  });
  useUiStore.getState().pushToast("info", `Версия v${ver} пропущена`);
}

/** Скачивает и устанавливает доступное обновление с живым прогрессом (`Started` / `Progress` / `Finished`). */
export async function installAvailableUpdate(): Promise<void> {
  const handle = pendingUpdateHandle;
  if (!handle) {
    useUpdateStore.setState({
      phase: "error",
      error: "Нет активного дескриптора обновления — повторите проверку.",
    });
    return;
  }
  useUpdateStore.setState({
    phase: "downloading",
    downloadedBytes: 0,
    totalBytes: null,
    error: null,
  });
  try {
    await handle.downloadAndInstall((event: DownloadEvent) => {
      if (event.event === "Started") {
        useUpdateStore.setState({
          phase: "downloading",
          downloadedBytes: 0,
          totalBytes: event.data.contentLength ?? null,
        });
      } else if (event.event === "Progress") {
        useUpdateStore.setState((s) => ({
          downloadedBytes: s.downloadedBytes + event.data.chunkLength,
        }));
      } else if (event.event === "Finished") {
        useUpdateStore.setState({ phase: "installing" });
      }
    });
    useUpdateStore.setState({ phase: "installing" });
    await relaunch();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    useUpdateStore.setState({ phase: "error", error: msg });
    useUiStore.getState().pushToast("error", `Не удалось установить обновление: ${msg}`);
  }
}
