/** Обёртки нативных диалогов выбора файлов (@tauri-apps/plugin-dialog). */

import { open, save } from "@tauri-apps/plugin-dialog";

const RPY_FILTER = [{ name: "Ren'Py scripts", extensions: ["rpy"] }];

/** Мультивыбор `.rpy` (дедупликация уже открытых — на бэкенде). */
export async function pickRpyFiles(): Promise<string[]> {
  const res = await open({ multiple: true, filters: RPY_FILTER });
  if (res === null) return [];
  return Array.isArray(res) ? res : [res];
}

/** Путь для Save As (null — отмена). */
export async function pickSavePath(defaultPath?: string): Promise<string | null> {
  return await save({ filters: RPY_FILTER, defaultPath });
}

/** Выбор папки проекта Ren'Py (null — отмена). */
export async function pickProjectFolder(): Promise<string | null> {
  const res = await open({ directory: true, multiple: false });
  if (res === null || Array.isArray(res)) return null;
  return res;
}
