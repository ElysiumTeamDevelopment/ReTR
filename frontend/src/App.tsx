import { useEffect } from "react";
import { onDocMeta, onExitRequested, onJobFinished, onJobProgress } from "./api/events";
import { Toasts } from "./components/common/Toasts";
import { ConfirmDialog } from "./components/dialogs/ConfirmDialog";
import { ExitDialog } from "./components/dialogs/ExitDialog";
import { InsertLineDialog } from "./components/dialogs/InsertLineDialog";
import { ModeSelectDialog } from "./components/dialogs/ModeSelectDialog";
import { PrepareReportDialog } from "./components/dialogs/PrepareReportDialog";
import { SettingsDialog } from "./components/dialogs/SettingsDialog";
import { WelcomeDialog } from "./components/dialogs/WelcomeDialog";
import { AppShell } from "./components/shell/AppShell";
import { useHotkeys } from "./hooks/useHotkeys";
import { useProjectStore } from "./store/project";
import { useSessionStore } from "./store/session";
import { useSettingsStore } from "./store/settings";
import { useUiStore } from "./store/ui";

export default function App() {
  useHotkeys();

  useEffect(() => {
    void useSettingsStore.getState().load();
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
    register(onJobProgress((payload) => useProjectStore.getState().handleProgress(payload)));
    register(onJobFinished((payload) => useProjectStore.getState().handleFinished(payload)));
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
      <WelcomeDialog />
      <ExitDialog />
      <PrepareReportDialog />
      <Toasts />
    </>
  );
}
