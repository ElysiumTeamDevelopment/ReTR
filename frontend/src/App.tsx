import { useEffect } from "react";
import {
  onAgentEvent,
  onHarnessAuthEvent,
  onJobFinished,
  onJobProgress,
} from "./api/events";
import { AgentView } from "./components/agent/AgentView";
import { ProjectsSidebar } from "./components/agent/ProjectsSidebar";
import { BibleDrawer } from "./components/bible/BibleEditor";
import { Toasts } from "./components/common/Toasts";
import { FloatingHud } from "./components/hud/FloatingHud";
import { OnboardingWizard } from "./components/onboarding/OnboardingWizard";
import { SettingsDrawer } from "./components/settings/SettingsDrawer";
import { TitleBar } from "./components/shell/TitleBar";
import { WorkbenchView } from "./components/workbench/WorkbenchView";
import { useHotkeys } from "./hooks/useHotkeys";
import { useRetrStore } from "./store/retr";
import { settingsRef, useSettingsStore } from "./store/settings";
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
      <Toasts />
    </div>
  );
}
