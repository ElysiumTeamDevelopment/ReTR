/** Tauri updater: проверка/установка обновлений (Фаза 5). */

import { isTauri } from "@tauri-apps/api/core";
import { relaunch } from "@tauri-apps/plugin-process";
import { check } from "@tauri-apps/plugin-updater";

import i18n from "./i18n";
import { useUiStore } from "./store/ui";

/** Тихая проверка при старте (по настройке `check_updates_on_start`). */
export async function checkForUpdatesOnStart(): Promise<void> {
  if (!isTauri()) return;
  try {
    const update = await check();
    if (update) await offerUpdate(update.version, update);
  } catch (e) {
    // Фоновая проверка: ошибки (нет сети/релиза) только логируем.
    console.warn("update check failed:", e);
  }
}

/** Интерактивная проверка (Справка → Проверить обновления…). */
export async function checkForUpdatesInteractive(): Promise<void> {
  const ui = useUiStore.getState();
  if (!isTauri()) {
    ui.pushToast("info", i18n.t("updates.checkFailed", { error: "not running in Tauri" }));
    return;
  }
  try {
    const update = await check();
    if (!update) {
      const { getVersion } = await import("@tauri-apps/api/app");
      const version = await getVersion().catch(() => "?");
      ui.pushToast("info", i18n.t("updates.upToDate", { version }));
      return;
    }
    await offerUpdate(update.version, update);
  } catch (e) {
    ui.pushToast(
      "error",
      i18n.t("updates.checkFailed", { error: e instanceof Error ? e.message : String(e) }),
    );
  }
}

async function offerUpdate(
  version: string,
  update: NonNullable<Awaited<ReturnType<typeof check>>>,
): Promise<void> {
  const ui = useUiStore.getState();
  const choice = await ui.confirm({
    title: i18n.t("updates.availableTitle"),
    message: i18n.t("updates.availableMessage", { version }),
    buttons: [
      { id: "install", label: i18n.t("updates.install"), variant: "primary" },
      { id: "later", label: i18n.t("updates.later") },
    ],
  });
  if (choice !== "install") return;
  ui.pushToast("info", i18n.t("updates.installing"));
  await update.downloadAndInstall();
  await relaunch();
}
