import { useEffect } from "react";
import {
  onDocMeta,
  onExitRequested,
  onJobFinished,
  onJobItemUpdated,
  onJobProgress,
  onNetStatus,
} from "./api/events";
import { Toasts } from "./components/common/Toasts";
import { AboutDialog } from "./components/dialogs/AboutDialog";
import { AiEditDialog } from "./components/dialogs/AiEditDialog";
import { ApiKeyDialog } from "./components/dialogs/ApiKeyDialog";
import { BatchProgressDialog } from "./components/dialogs/BatchProgressDialog";
import { ConfirmDialog } from "./components/dialogs/ConfirmDialog";
import { ExitDialog } from "./components/dialogs/ExitDialog";
import { InsertLineDialog } from "./components/dialogs/InsertLineDialog";
import { ModeSelectDialog } from "./components/dialogs/ModeSelectDialog";
import { PrepareReportDialog } from "./components/dialogs/PrepareReportDialog";
import { SettingsDialog } from "./components/dialogs/SettingsDialog";
import { TranslateDialog } from "./components/dialogs/TranslateDialog";
import { WelcomeDialog } from "./components/dialogs/WelcomeDialog";
import { AppShell } from "./components/shell/AppShell";
import { useHotkeys } from "./hooks/useHotkeys";
import { useAiStore } from "./store/ai";
import { useJobsStore } from "./store/jobs";
import { useProjectStore } from "./store/project";
import { useSessionStore } from "./store/session";
import { settingsRef, useSettingsStore } from "./store/settings";
import { useUiStore } from "./store/ui";
import { checkForUpdatesOnStart } from "./updates";

export default function App() {
  useHotkeys();

  useEffect(() => {
    void useSettingsStore
      .getState()
      .load()
      .then(() => {
        void useAiStore.getState().init();
        if (settingsRef()?.check_updates_on_start) void checkForUpdatesOnStart();
      });
    void useSessionStore.getState().syncFromBackend();

    let alive = true;
    const unlistens: Array<() => void> = [];
    const register = (p: Promise<() => void>) => {
      void p.then((off) => {
        if (alive) unlistens.push(off);
        else off();
      });
    };
    register(
      onDocMeta((payload) => useSessionStore.getState().applyMeta(payload.doc_id, payload.meta)),
    );
    register(onExitRequested(() => useUiStore.getState().setExitPromptOpen(true)));
    register(
      onJobProgress((payload) => {
        useProjectStore.getState().handleProgress(payload);
        useJobsStore.getState().handleProgress(payload);
      }),
    );
    register(
      onJobFinished((payload) => {
        useProjectStore.getState().handleFinished(payload);
        useJobsStore.getState().handleFinished(payload);
      }),
    );
    register(onJobItemUpdated((payload) => useJobsStore.getState().handleItemUpdated(payload)));
    register(onNetStatus((payload) => useAiStore.getState().setNetStatus(payload.online)));
    return () => {
      alive = false;
      for (const off of unlistens) off();
    };
  }, []);

  return (
    <>
      <AppShell />
      <ConfirmDialog />
      <ModeSelectDialog />
      <InsertLineDialog />
      <SettingsDialog />
      <ApiKeyDialog />
      <AiEditDialog />
      <TranslateDialog />
      <BatchProgressDialog />
      <WelcomeDialog />
      <ExitDialog />
      <PrepareReportDialog />
      <AboutDialog />
      <Toasts />
    </>
  );
}
