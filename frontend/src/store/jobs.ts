/** Фаза 4: batch-перевод Google Translate — job с прогрессом, отменой, отчётом. */

import { create } from "zustand";
import { api, IpcError } from "../api/ipc";
import type {
  BatchReport,
  JobFinishedPayload,
  JobItemUpdatedPayload,
  JobProgressPayload,
} from "../api/types";
import i18n from "../i18n";
import { useAiStore } from "./ai";
import { useSessionStore } from "./session";
import { useUiStore } from "./ui";

interface JobsState {
  batchJobId: number | null;
  batchDocId: number | null;
  batchRunning: boolean;
  batchProgress: { done: number; total: number } | null;
  batchReport: BatchReport | null;
  batchReportOpen: boolean;

  startBatch: () => Promise<void>;
  cancelBatch: () => Promise<void>;
  handleProgress: (p: JobProgressPayload) => void;
  handleItemUpdated: (p: JobItemUpdatedPayload) => void;
  handleFinished: (p: JobFinishedPayload) => void;
  setBatchReportOpen: (open: boolean) => void;
}

function reportError(e: unknown): void {
  const ui = useUiStore.getState();
  if (e instanceof IpcError) {
    ui.pushToast("error", `[${e.code}] ${e.message}`);
  } else {
    ui.pushToast("error", e instanceof Error ? e.message : String(e));
  }
}

export const useJobsStore = create<JobsState>()((set, get) => ({
  batchJobId: null,
  batchDocId: null,
  batchRunning: false,
  batchProgress: null,
  batchReport: null,
  batchReportOpen: false,

  startBatch: async () => {
    const ui = useUiStore.getState();
    const session = useSessionStore.getState();
    const ai = useAiStore.getState();
    const docId = session.activeDocId;
    const itemIds = session.selectedIds;
    if (docId === null || itemIds.length === 0) return;
    if (ai.netOnline === false) {
      ui.pushToast("error", i18n.t("dialogs.batch.unavailable"));
      return;
    }
    const target = ai.targetLang;
    if (!target) {
      ui.pushToast("error", i18n.t("dialogs.batch.targetNotSpecified"));
      return;
    }
    if (get().batchRunning) return;
    const choice = await ui.confirm({
      title: i18n.t("dialogs.batch.confirmTitle"),
      message: i18n.t("dialogs.batch.confirmMessage", {
        count: itemIds.length,
        source: ai.sourceLang || i18n.t("common.auto").toLowerCase(),
        target,
      }),
      buttons: [
        { id: "start", label: i18n.t("dialogs.translate.translate"), variant: "primary" },
        { id: "cancel", label: i18n.t("common.cancel") },
      ],
    });
    if (choice !== "start") return;
    try {
      const res = await api.translateBatch(docId, itemIds, ai.sourceLang, target);
      set({
        batchJobId: res.job_id,
        batchDocId: docId,
        batchRunning: true,
        batchProgress: { done: 0, total: itemIds.length },
        batchReport: null,
        batchReportOpen: true,
      });
    } catch (e) {
      reportError(e);
    }
  },

  cancelBatch: async () => {
    const jobId = get().batchJobId;
    if (jobId === null) return;
    try {
      await api.translateBatchCancel(jobId);
    } catch (e) {
      reportError(e);
    }
  },

  handleProgress: (p) => {
    if (p.job_id !== get().batchJobId) return;
    set({ batchProgress: { done: p.done, total: p.total } });
  },

  handleItemUpdated: (p) => {
    if (p.job_id !== get().batchJobId) return;
    useSessionStore.getState().applyItemText(p.doc_id, p.item_id, p.text);
  },

  handleFinished: (p) => {
    if (p.job_id !== get().batchJobId) return;
    set({
      batchRunning: false,
      batchProgress: null,
      batchReport: (p.report as BatchReport | null) ?? null,
      batchReportOpen: true,
    });
  },

  setBatchReportOpen: (open) => set({ batchReportOpen: open }),
}));
