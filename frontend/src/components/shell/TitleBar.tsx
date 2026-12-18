import { getCurrentWindow } from "@tauri-apps/api/window";
import { useTranslation } from "react-i18next";
import { countDirtyManualDrafts, isStartScreenVisible, useRetrStore } from "../../store/retr";
import { useUpdateStore } from "../../updates";
import { Wordmark } from "../brand/Wordmark";
import {
  IconAlert,
  IconBook,
  IconClose,
  IconLayers,
  IconMaximize,
  IconMinimize,
  IconPanelLeft,
  IconSettings,
  IconSync,
} from "../common/Icons";

function safeWindowCall(fn: (win: ReturnType<typeof getCurrentWindow>) => Promise<unknown>): void {
  try {
    const win = getCurrentWindow();
    void fn(win);
  } catch {
    // В jsdom / браузерном превью Tauri Window API недоступен.
  }
}

export function TitleBar() {
  const { t } = useTranslation();
  const uiMode = useRetrStore((s) => s.uiMode);
  const sidebarCollapsed = useRetrStore((s) => s.sidebarCollapsed);
  const settingsOpen = useRetrStore((s) => s.settingsOpen);
  const bibleDrawerOpen = useRetrStore((s) => s.bibleDrawerOpen);
  const hudOpen = useRetrStore((s) => s.hudOpen);
  const project = useRetrStore((s) => s.project);
  const atStart = useRetrStore(isStartScreenVisible);
  const selectedEntryId = useRetrStore((s) => s.selectedEntryId);
  const entries = useRetrStore((s) => s.entries);
  const drafts = useRetrStore((s) => s.drafts);
  const pendingDraftSavesCount = useRetrStore((s) => s.pendingDraftSavesCount);

  const setUiMode = useRetrStore((s) => s.setUiMode);
  const openStartScreen = useRetrStore((s) => s.openStartScreen);
  const toggleSidebarCollapsed = useRetrStore((s) => s.toggleSidebarCollapsed);
  const setBibleDrawerOpen = useRetrStore((s) => s.setBibleDrawerOpen);
  const setSettingsOpen = useRetrStore((s) => s.setSettingsOpen);
  const setWorkbenchTab = useRetrStore((s) => s.setWorkbenchTab);
  const toggleHud = useRetrStore((s) => s.toggleHud);
  const exportTl = useRetrStore((s) => s.exportTl);

  const availableUpdate = useUpdateStore((s) => s.available);
  const setUpdateModalOpen = useUpdateStore((s) => s.setModalOpen);

  const dirtyCount = project?.overview.dirty_files_count ?? 0;
  const unsavedDraftsCount = countDirtyManualDrafts({ drafts, entries });
  const hasUnsyncedWork = dirtyCount > 0 || unsavedDraftsCount > 0 || pendingDraftSavesCount > 0;

  const handleOpenBible = () => {
    const speaker =
      uiMode === "workbench" && selectedEntryId !== null
        ? (entries.find((e) => e.id === selectedEntryId)?.speaker_tag ?? null)
        : null;
    setBibleDrawerOpen(!bibleDrawerOpen, speaker);
  };

  return (
    <header className="titlebar" data-tauri-drag-region>
      <div className="tb-left" data-tauri-drag-region>
        {!atStart && (
          <button
            type="button"
            className={`icon-btn tb-collapse-btn ${sidebarCollapsed ? "active" : ""}`}
            onClick={toggleSidebarCollapsed}
            aria-pressed={sidebarCollapsed}
            title={sidebarCollapsed ? t("Раскрыть левую панель") : t("Свернуть левую панель")}
            aria-label={sidebarCollapsed ? t("Раскрыть левую панель") : t("Свернуть левую панель")}
            data-testid="sidebar-collapse-btn"
          >
            <IconPanelLeft size={15} />
          </button>
        )}

        {atStart ? (
          <span
            className="tb-wordmark"
            data-tauri-drag-region
            data-testid="titlebar-wordmark-static"
          >
            <Wordmark />
          </span>
        ) : (
          <button
            type="button"
            className="tb-wordmark tb-wordmark-btn"
            onClick={openStartScreen}
            title={t("На начальный экран")}
            aria-label={t("На начальный экран")}
            data-testid="titlebar-wordmark-btn"
          >
            <Wordmark />
          </button>
        )}

        {!atStart && project && (
          <div className="tb-mode-switch" role="tablist" aria-label={t("Режим работы")}>
            <button
              type="button"
              role="tab"
              aria-selected={uiMode === "agent"}
              aria-pressed={uiMode === "agent"}
              className={`tb-mode-tab ${uiMode === "agent" ? "active" : ""}`}
              onClick={() => setUiMode("agent")}
              data-testid="mode-tab-agent"
            >
              Agent
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={uiMode === "workbench"}
              aria-pressed={uiMode === "workbench"}
              className={`tb-mode-tab ${uiMode === "workbench" ? "active" : ""}`}
              onClick={() => setUiMode("workbench")}
              data-testid="mode-tab-workbench"
            >
              Workbench
            </button>
          </div>
        )}
      </div>

      {/* Free drag region — shows active project name when left sidebar is collapsed */}
      <div className="tb-drag" data-tauri-drag-region>
        {!atStart && project && sidebarCollapsed && (
          <span className="tb-collapsed-proj" title={project.game_root} data-tauri-drag-region>
            {project.name}
          </span>
        )}
      </div>

      <div className="tb-right" data-tauri-drag-region>
        {!atStart && project && (
          <>
            <button
              type="button"
              className={`tb-tool-btn ${bibleDrawerOpen ? "active" : ""}`}
              onClick={handleOpenBible}
              title={t("Библия перевода (Ctrl+B)")}
              aria-label={t("Библия перевода")}
              data-testid="titlebar-bible-btn"
            >
              <IconBook size={14} />
              <span className="tb-tool-label">{t("Библия")}</span>
            </button>

            <button
              type="button"
              className={`tb-tool-btn ${hasUnsyncedWork ? "has-dirty" : ""}`}
              onClick={() => void exportTl(false)}
              title={t("Синхронизировать изменения из БД обратно в game/tl/ (Ctrl+S)")}
              aria-label={t("Синхронизировать с игрой")}
              data-testid="titlebar-sync-btn"
            >
              <IconSync size={13} />
              <span className="tb-tool-label">Sync</span>
              {dirtyCount > 0 && (
                <strong className="tb-sync-count" data-testid="titlebar-sync-count">
                  {dirtyCount}
                </strong>
              )}
            </button>

            <button
              type="button"
              className="tb-tool-btn"
              onClick={() => {
                setUiMode("workbench");
                setWorkbenchTab("qa");
              }}
              title={t("Открыть панель QA в Workbench")}
              aria-label={t("Проверка QA")}
              data-testid="titlebar-qa-btn"
            >
              <IconAlert size={13} />
              <span className="tb-tool-label">QA</span>
              {(project.overview.qa_error_count > 0 || project.overview.qa_warning_count > 0) && (
                <strong className="tb-sync-count">
                  {project.overview.qa_error_count + project.overview.qa_warning_count}
                </strong>
              )}
            </button>

            <button
              type="button"
              className={`tb-tool-btn ${hudOpen ? "active" : ""}`}
              onClick={toggleHud}
              aria-pressed={hudOpen}
              title={t("HUD: контекст, лимиты и активные задачи")}
              aria-label={t("Индикатор HUD")}
              data-testid="hud-toggle-btn"
            >
              <IconLayers size={13} />
              <span className="tb-tool-label">HUD</span>
            </button>
          </>
        )}

        {availableUpdate && (
          <button
            type="button"
            className="ctrl-btn tonal-primary"
            onClick={() => setUpdateModalOpen(true)}
            title={t("Доступно обновление ReTR v{{version}} — нажмите для просмотра изменений", {
              version: availableUpdate.version,
            })}
            data-testid="titlebar-update-badge"
          >
            <span>↑ v{availableUpdate.version}</span>
          </button>
        )}

        <button
          type="button"
          className={`icon-btn ${settingsOpen ? "active" : ""}`}
          onClick={() => setSettingsOpen(!settingsOpen)}
          title={t("Настройки (Ctrl+,)")}
          aria-label={t("Настройки")}
          data-testid="settings-toggle-btn"
        >
          <IconSettings size={15} />
        </button>

        <div className="win-sep" />

        <div className="win-controls">
          <button
            type="button"
            className="win-btn"
            title={t("Свернуть")}
            aria-label={t("Свернуть")}
            onClick={() => safeWindowCall((w) => w.minimize())}
          >
            <IconMinimize size={12} />
          </button>
          <button
            type="button"
            className="win-btn"
            title={t("Развернуть")}
            aria-label={t("Развернуть")}
            onClick={() => safeWindowCall((w) => w.toggleMaximize())}
          >
            <IconMaximize size={12} />
          </button>
          <button
            type="button"
            className="win-btn close"
            title={t("Закрыть")}
            aria-label={t("Закрыть")}
            onClick={() => safeWindowCall((w) => w.close())}
          >
            <IconClose size={12} />
          </button>
        </div>
      </div>
    </header>
  );
}
