/** Текущий активный ключ `(game_root, target_lang)` для защиты write-команд IPC (R1). */

let activeProjectKeyForIpc: string | null = null;

export function setActiveProjectKeyForIpc(key: string | null): void {
  activeProjectKeyForIpc = key;
}

export function getActiveProjectKeyForIpc(): string | null {
  return activeProjectKeyForIpc;
}
