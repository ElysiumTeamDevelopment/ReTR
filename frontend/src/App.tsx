import { useEffect, useRef } from "react";
import {
  onAgentEvent,
  onExitRequested,
  onHarnessAuthEvent,
  onJobFinished,
  onJobProgress,
} from "./api/events";
import { api } from "./api/ipc";
import { AgentSubagentsPanel } from "./components/agent/AgentSubagentsPanel";
import { AgentView } from "./components/agent/AgentView";
import { BatchModal } from "./components/agent/BatchModal";
import { ProjectsSidebar } from "./components/agent/ProjectsSidebar";
import { BibleDrawer } from "./components/bible/BibleEditor";
import { ConfirmDialog } from "./components/common/ConfirmDialog";
import { Toasts } from "./components/common/Toasts";
import { UpdateModal } from "./components/common/UpdateModal";
import { FloatingHud } from "./components/hud/FloatingHud";
import { QuotasModal } from "./components/hud/QuotasModal";
import { OnboardingWizard } from "./components/onboarding/OnboardingWizard";
import { SettingsDrawer } from "./components/settings/SettingsDrawer";
import { StartPage } from "./components/shell/StartPage";
import { TitleBar } from "./components/shell/TitleBar";
import { WorkbenchView } from "./components/workbench/WorkbenchView";
import { useHotkeys } from "./hooks/useHotkeys";
import { countDirtyManualDrafts, isStartScreenVisible, useRetrStore } from "./store/retr";
import { settingsRef, useSettingsStore } from "./store/settings";
import { useUiStore } from "./store/ui";
import { checkForUpdatesOnStart } from "./updates";

export default function App() {
  useHotkeys();

  const uiMode = useRetrStore((s) => s.uiMode);
  const project = useRetrStore((s) => s.project);
  const preparing = useRetrStore((s) => Boolean(s.preparePrompt || s.preparing));
  const subagentsPanelOpen = useRetrStore((s) => s.subagentsPanelOpen);
  const atStart = useRetrStore(isStartScreenVisible);
  const hasWorkspace = useRetrStore((s) =>
    Boolean(s.project || s.preparing || s.preparePrompt || s.startScreenMode === "closed"),
  );
  const workspaceRef = useRef<HTMLDivElement>(null);
  const exitDialogOpenRef = useRef(false);

  useEffect(() => {
    const el = workspaceRef.current as (HTMLDivElement & { inert?: boolean }) | null;
    if (!el) return;
    el.inert = atStart;
    if (atStart) {
      el.setAttribute("inert", "");
      if (document.activeElement instanceof HTMLElement && el.contains(document.activeElement)) {
        document.activeElement.blur();
      }
    } else {
      el.removeAttribute("inert");
    }
  }, [atStart, hasWorkspace]);

  useEffect(() => {
    void useSettingsStore
      .getState()
      .load()
      .then(() => {
        const s = settingsRef();
        if (s?.check_updates_on_start) void checkForUpdatesOnStart();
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
          if (exitDialogOpenRef.current) return;
          exitDialogOpenRef.current = true;
          void (async () => {
            try {
              const storeState = useRetrStore.getState();
              const dirty = Math.max(
                payload?.dirty_files ?? 0,
                storeState.project?.overview.dirty_files_count ?? 0,
              );
              const active = payload?.active_jobs ?? 0;
              const unsaved = Math.max(
                payload?.unsaved_drafts ?? 0,
                countDirtyManualDrafts(storeState),
              );
              const pendingSaves = Math.max(
                payload?.pending_saves ?? 0,
                storeState.pendingDraftSavesCount,
              );
              const needsSyncOrSave = dirty > 0 || unsaved > 0 || pendingSaves > 0;
              const parts: string[] = [];
              if (unsaved > 0) parts.push(`несохранённых правок в редакторе: ${unsaved}`);
              if (pendingSaves > 0) parts.push(`незавершённых записей в БД: ${pendingSaves}`);
              if (dirty > 0) parts.push(`несинхронизированных файлов в tl/: ${dirty}`);
              if (active > 0) parts.push(`активных задач агента/батча: ${active}`);
              const buttons = needsSyncOrSave
                ? [
                    {
                      id: "sync_exit",
                      label: "Синхронизировать и выйти",
                      variant: "primary" as const,
                    },
                    {
                      id: "exit",
                      label: "Выйти без синхронизации",
                      variant: "danger" as const,
                    },
                    { id: "cancel", label: "Отмена" },
                  ]
                : [
                    { id: "exit", label: "Остановить и выйти", variant: "danger" as const },
                    { id: "cancel", label: "Отмена" },
                  ];
              const choice = await useUiStore.getState().confirm({
                title: "Подтверждение выхода",
                message: `В ReTR остались ${parts.join(", ")}. Выйти сейчас?`,
                buttons,
              });
              if (choice === "exit") {
                await api.appExit();
                return;
              }
              if (choice !== "sync_exit") {
                return;
              }

              let forceOverwrite = false;
              while (true) {
                const outcome = await useRetrStore.getState().exportTlDetailed(forceOverwrite);
                if (outcome.status === "ok") {
                  await api.appExit();
                  return;
                }
                if (outcome.status === "conflict") {
                  const next = await useUiStore.getState().confirm({
                    title: "Конфликт синхронизации перед выходом",
                    message: `${outcome.message} Выход отменён, ваши правки сохранены в базе данных.`,
                    buttons: [
                      {
                        id: "force_sync_exit",
                        label: "Перезаписать и выйти",
                        variant: "primary" as const,
                      },
                      {
                        id: "exit_without_sync",
                        label: "Выйти без синхронизации",
                        variant: "danger" as const,
                      },
                      { id: "stay", label: "Остаться" },
                    ],
                  });
                  if (next === "force_sync_exit") {
                    forceOverwrite = true;
                    continue;
                  }
                  if (next === "exit_without_sync") {
                    await api.appExit();
                  }
                  return;
                }
                if (outcome.status === "skipped") {
                  const next = await useUiStore.getState().confirm({
                    title: "Не все реплики записаны на диск",
                    message: `${outcome.message} Выход отменён, чтобы вы могли проверить и разрешить пропуск.`,
                    buttons: [
                      { id: "stay", label: "Остаться и проверить", variant: "primary" as const },
                      {
                        id: "exit_without_sync",
                        label: "Выйти без синхронизации",
                        variant: "danger" as const,
                      },
                    ],
                  });
                  if (next === "exit_without_sync") {
                    await api.appExit();
                  }
                  return;
                }
                const next = await useUiStore.getState().confirm({
                  title: "Не удалось сохранить и синхронизировать",
                  message: `${outcome.message} Выход отменён, ввод сохранён.`,
                  buttons: [
                    { id: "retry", label: "Повторить", variant: "primary" as const },
                    {
                      id: "exit_without_sync",
                      label: "Выйти без синхронизации",
                      variant: "danger" as const,
                    },
                    { id: "stay", label: "Остаться" },
                  ],
                });
                if (next === "retry") {
                  continue;
                }
                if (next === "exit_without_sync") {
                  await api.appExit();
                }
                return;
              }
            } finally {
              exitDialogOpenRef.current = false;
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
        {hasWorkspace && (
          <div
            ref={workspaceRef}
            className={`retr-workspace ${atStart ? "is-hidden" : ""}`}
            aria-hidden={atStart || undefined}
            data-testid="retr-workspace"
          >
            {uiMode === "agent" || preparing || !project ? (
              <>
                <ProjectsSidebar />
                <AgentView />
                {project && subagentsPanelOpen && <AgentSubagentsPanel />}
              </>
            ) : (
              <WorkbenchView />
            )}
          </div>
        )}
        {atStart && <StartPage overlay={hasWorkspace} />}
      </div>
      <FloatingHud />
      <BibleDrawer />
      <BatchModal />
      <SettingsDrawer />
      <OnboardingWizard />
      <QuotasModal />
      <UpdateModal />
      <ConfirmDialog />
      <Toasts />
    </div>
  );
}
