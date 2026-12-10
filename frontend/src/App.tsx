import { useEffect } from "react";
import {
  onAgentEvent,
  onExitRequested,
  onHarnessAuthEvent,
  onJobFinished,
  onJobProgress,
} from "./api/events";
import { api } from "./api/ipc";
import { AgentView } from "./components/agent/AgentView";
import { ProjectsSidebar } from "./components/agent/ProjectsSidebar";
import { BibleDrawer } from "./components/bible/BibleEditor";
import { ConfirmDialog } from "./components/common/ConfirmDialog";
import { Toasts } from "./components/common/Toasts";
import { UpdateModal } from "./components/common/UpdateModal";
import { FloatingHud } from "./components/hud/FloatingHud";
import { QuotasModal } from "./components/hud/QuotasModal";
import { OnboardingWizard } from "./components/onboarding/OnboardingWizard";
import { SettingsDrawer } from "./components/settings/SettingsDrawer";
import { TitleBar } from "./components/shell/TitleBar";
import { WorkbenchView } from "./components/workbench/WorkbenchView";
import { useHotkeys } from "./hooks/useHotkeys";
import { useRetrStore } from "./store/retr";
import { settingsRef, useSettingsStore } from "./store/settings";
import { useUiStore } from "./store/ui";
import { checkForUpdatesOnStart } from "./updates";

export default function App() {
  useHotkeys();

  const uiMode = useRetrStore((s) => s.uiMode);

  useEffect(() => {
    void useSettingsStore
      .getState()
      .load()
      .then(() => {
        const s = settingsRef();
        if (s?.check_updates_on_start) void checkForUpdatesOnStart();
        if (s && s.onboarding_completed === false) {
          useRetrStore.getState().setOnboardingOpen(true);
        }
      });
    void useRetrStore.getState().loadEndpoints();
    void useRetrStore.getState().loadHarnesses();
    void useRetrStore.getState().loadRecentProjects();
    void useRetrStore.getState().refreshProjectState();

    let alive = true;
    const unlistens: Array<() => void> = [];
    const register = (p: Promise<() => void>) => {
      void p.then((off) => {
        if (alive) unlistens.push(off);
        else off();
      });
    };
    register(onJobProgress((payload) => useRetrStore.getState().handleJobProgress(payload)));
    register(onJobFinished((payload) => useRetrStore.getState().handleJobFinished(payload)));
    register(onAgentEvent((payload) => useRetrStore.getState().handleAgentEvent(payload)));
    if (typeof onHarnessAuthEvent === "function") {
      register(
        onHarnessAuthEvent((payload) => useRetrStore.getState().handleHarnessAuthEvent(payload)),
      );
    }
    if (typeof onExitRequested === "function") {
      register(
        onExitRequested((payload) => {
          void (async () => {
            const dirty = payload?.dirty_files ?? 0;
            const active = payload?.active_jobs ?? 0;
            const parts: string[] = [];
            if (dirty > 0) parts.push(`несинхронизированных файлов в tl/: ${dirty}`);
            if (active > 0) parts.push(`активных задач агента/батча: ${active}`);
            const buttons =
              dirty > 0
                ? [
                    { id: "sync_exit", label: "Синхронизировать и выйти", variant: "primary" as const },
                    { id: "exit", label: "Выйти без синхронизации", variant: "danger" as const },
                    { id: "cancel", label: "Отмена" },
                  ]
                : [
                    { id: "exit", label: "Остановить и выйти", variant: "danger" as const },
                    { id: "cancel", label: "Отмена" },
                  ];
            const choice = await useUiStore.getState().confirm({
              title: "Подтверждение выхода",
              message: `В ReTR остались ${parts.join(" и ")}. Выйти сейчас?`,
              buttons,
            });
            if (choice === "sync_exit") {
              await useRetrStore.getState().exportTl(false);
              await api.appExit();
            } else if (choice === "exit") {
              await api.appExit();
            }
          })();
        }),
      );
    }

    return () => {
      alive = false;
      for (const off of unlistens) off();
    };
  }, []);

  return (
    <div className="retr-shell">
      <TitleBar />
      <div className="retr-body">
        {uiMode === "agent" ? (
          <>
            <ProjectsSidebar />
            <AgentView />
          </>
        ) : (
          <WorkbenchView />
        )}
        <FloatingHud />
      </div>
      <BibleDrawer />
      <SettingsDrawer />
      <OnboardingWizard />
      <QuotasModal />
      <UpdateModal />
      <ConfirmDialog />
      <Toasts />
    </div>
  );
}
