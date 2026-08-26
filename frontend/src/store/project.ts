/** Проект: папка игры, ленивое дерево, подготовка (RPA/RPYC), отчёт (Фаза 3). */

import { create } from "zustand";
import { api, IpcError } from "../api/ipc";
import type { JobFinishedPayload, JobProgressPayload, PrepReport, TreeEntry } from "../api/types";
import i18n from "../i18n";
import { useSessionStore } from "./session";
import { useSettingsStore } from "./settings";
import { useUiStore } from "./ui";

export interface PrepareProgress {
  done: number;
  total: number;
  message: string | null;
}

interface ProjectState {
  root: string | null;
  hasGameDir: boolean;
  /** Ленивое дерево: путь папки -> её дети. */
  entries: Record<string, TreeEntry[]>;
  expanded: Record<string, boolean>;
  preparing: boolean;
  prepareJobId: number | null;
  progress: PrepareProgress | null;
  lastReport: PrepReport | null;
  reportOpen: boolean;

  openProject: (path: string) => Promise<void>;
  closeProject: () => void;
  loadChildren: (dir: string) => Promise<void>;
  refreshTree: () => Promise<void>;
  toggleDir: (dir: string) => Promise<void>;
  activateFile: (path: string) => Promise<void>;
  prepare: (force: boolean) => Promise<void>;
  handleProgress: (p: JobProgressPayload) => void;
  handleFinished: (p: JobFinishedPayload) => void;
  setReportOpen: (open: boolean) => void;
}

function reportError(e: unknown): void {
  const ui = useUiStore.getState();
  if (e instanceof IpcError) {
    ui.pushToast("error", `[${e.code}] ${e.message}`);
  } else {
    ui.pushToast("error", e instanceof Error ? e.message : String(e));
  }
}

export const useProjectStore = create<ProjectState>()((set, get) => ({
  root: null,
  hasGameDir: true,
  entries: {},
  expanded: {},
  preparing: false,
  prepareJobId: null,
  progress: null,
  lastReport: null,
  reportOpen: false,

  openProject: async (path) => {
    const ui = useUiStore.getState();
    try {
      // Открываем без авто-подготовки, чтобы сперва подтвердить отсутствие game/.
      const res = await api.projectOpen(path, false);
      if (!res.has_game_dir) {
        const choice = await ui.confirm({
          title: i18n.t("project.noGameTitle"),
          message: i18n.t("project.noGameMessage", { folder: res.tree_root }),
          buttons: [
            { id: "open", label: i18n.t("project.openAnyway"), variant: "primary" },
            { id: "cancel", label: i18n.t("common.cancel") },
          ],
        });
        if (choice !== "open") return;
      }
      set({
        root: res.tree_root,
        hasGameDir: res.has_game_dir,
        entries: {},
        expanded: {},
        lastReport: null,
      });
      ui.setLeftPanel("project");
      await get().loadChildren(res.tree_root);
      set((s) => ({ expanded: { ...s.expanded, [res.tree_root]: true } }));

      const autoPrepare = useSettingsStore.getState().settings?.auto_prepare_project ?? true;
      if (autoPrepare) {
        await get().prepare(false);
      }
    } catch (e) {
      reportError(e);
    }
  },

  closeProject: () =>
    set({
      root: null,
      entries: {},
      expanded: {},
      preparing: false,
      prepareJobId: null,
      progress: null,
      lastReport: null,
      reportOpen: false,
    }),

  loadChildren: async (dir) => {
    try {
      const entries = await api.projectTree(dir);
      set((s) => ({ entries: { ...s.entries, [dir]: entries } }));
    } catch (e) {
      reportError(e);
    }
  },

  // Перечитывает все уже загруженные папки дерева (корень + раскрытые уровни):
  // после извлечения .rpa и декомпиляции .rpyc новые .rpy могут появиться на
  // любом уровне, а не только в корне. Кэш не очищается заранее, чтобы дерево
  // не мигало — loadChildren перезаписывает записи по мере готовности.
  refreshTree: async () => {
    const dirs = Object.keys(get().entries);
    await Promise.all(dirs.map((d) => get().loadChildren(d)));
  },

  toggleDir: async (dir) => {
    const open = !get().expanded[dir];
    set((s) => ({ expanded: { ...s.expanded, [dir]: open } }));
    if (open && !get().entries[dir]) {
      await get().loadChildren(dir);
    }
  },

  activateFile: async (path) => {
    await useSessionStore.getState().openFiles([path]);
  },

  prepare: async (force) => {
    const { root, preparing } = get();
    if (root === null || preparing) return;
    try {
      const res = await api.projectPrepare(root, force);
      set({ preparing: true, prepareJobId: res.job_id, progress: null });
    } catch (e) {
      reportError(e);
    }
  },

  handleProgress: (p) => {
    if (p.job_id !== get().prepareJobId) return;
    set({
      progress: { done: p.done, total: p.total, message: p.message },
    });
  },

  handleFinished: (p) => {
    if (p.job_id !== get().prepareJobId) return;
    // Job подготовки всегда возвращает PrepReport (batch GT имеет свой job/store).
    const report = p.report as PrepReport | null;
    set({
      preparing: false,
      progress: null,
      lastReport: report,
      reportOpen: report !== null,
    });
    // После подготовки могли появиться новые .rpy — обновляем всё дерево.
    void get().refreshTree();
  },

  setReportOpen: (open) => set({ reportOpen: open }),
}));
