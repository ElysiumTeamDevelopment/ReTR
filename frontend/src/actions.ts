/** Действия уровня приложения: меню, хоткеи, подтверждения (PLAN §5.2). */

import { api } from "./api/ipc";
import { pickProjectFolder, pickRpyFiles, pickSavePath } from "./api/dialogs";
import i18n from "./i18n";
import { useProjectStore } from "./store/project";
import { useSessionStore } from "./store/session";
import { useUiStore } from "./store/ui";

export async function openFilesDialog(): Promise<void> {
  const paths = await pickRpyFiles();
  if (paths.length > 0) {
    await useSessionStore.getState().openFiles(paths);
  }
}

/** Выбор папки проекта Ren'Py (Фаза 3). */
export async function openProjectDialog(): Promise<void> {
  const path = await pickProjectFolder();
  if (path) {
    await useProjectStore.getState().openProject(path);
  }
}

export async function saveActiveDoc(): Promise<void> {
  await useSessionStore.getState().saveActive();
}

export async function saveAllDocs(): Promise<void> {
  await useSessionStore.getState().saveAll();
}

export async function saveActiveAs(): Promise<void> {
  const s = useSessionStore.getState();
  if (s.activeDocId === null) return;
  const doc = s.docs[s.activeDocId];
  if (!doc) return;
  const path = await pickSavePath(doc.meta.output_path);
  if (path) {
    await s.saveAs(path);
  }
}

export async function requestCloseTab(docId: number): Promise<void> {
  const s = useSessionStore.getState();
  const tab = s.tabs.find((t) => t.doc_id === docId);
  if (!tab) return;
  if (!tab.modified) {
    await s.closeTab(docId, "discard");
    return;
  }
  const choice = await useUiStore.getState().confirm({
    title: i18n.t("dialogs.unsaved.title"),
    message: i18n.t("dialogs.unsaved.message", { title: tab.title }),
    buttons: [
      { id: "save", label: i18n.t("dialogs.unsaved.save"), variant: "primary" },
      { id: "discard", label: i18n.t("dialogs.unsaved.discard"), variant: "danger" },
      { id: "cancel", label: i18n.t("common.cancel") },
    ],
  });
  if (choice === "save" || choice === "discard") {
    await s.closeTab(docId, choice);
  }
}

export function closeActiveTab(): void {
  const { activeDocId } = useSessionStore.getState();
  if (activeDocId !== null) {
    void requestCloseTab(activeDocId);
  }
}

/** Выход: при несохранённых — диалог Save All / Exit / Cancel. */
export async function requestExit(): Promise<void> {
  const s = useSessionStore.getState();
  if (!s.tabs.some((t) => t.modified)) {
    await api.appExit();
    return;
  }
  useUiStore.getState().setExitPromptOpen(true);
}

export async function confirmExit(choice: "save_all" | "exit" | "cancel"): Promise<void> {
  useUiStore.getState().setExitPromptOpen(false);
  if (choice === "cancel") return;
  if (choice === "save_all") {
    const ok = await useSessionStore.getState().saveAll();
    if (!ok) return;
  }
  await api.appExit();
}

/** Ctrl+Up/Down: навигация по строкам таблицы (legacy navigate_prev/next). */
export function navigateRows(delta: 1 | -1): void {
  const s = useSessionStore.getState();
  if (s.activeDocId === null) return;
  const doc = s.docs[s.activeDocId];
  if (!doc || doc.items.length === 0) return;
  const lastId = s.selectedIds[s.selectedIds.length - 1];
  const cur = lastId !== undefined ? doc.items.findIndex((i) => i.id === lastId) : -1;
  let next: number;
  if (cur === -1) {
    next = delta === 1 ? 0 : doc.items.length - 1;
  } else {
    next = Math.max(0, Math.min(doc.items.length - 1, cur + delta));
  }
  const item = doc.items[next];
  s.selectOnly(item.id);
  useUiStore.getState().requestFocus(item.id);
}
