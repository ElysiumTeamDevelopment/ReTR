/** Обёртки нативных диалогов выбора папок (@tauri-apps/plugin-dialog). */

import { open } from "@tauri-apps/plugin-dialog";

/** Выбор папки проекта Ren'Py (null — отмена). */
export async function pickProjectFolder(): Promise<string | null> {
  const res = await open({ directory: true, multiple: false });
  if (res === null || Array.isArray(res)) return null;
  return res;
}
