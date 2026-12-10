import { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { pickProjectFolder } from "../../api/dialogs";
import { useRetrStore } from "../../store/retr";
import { useSettingsStore } from "../../store/settings";
import { useUpdateStore } from "../../updates";
import { DEFAULT_LOGO_VARIANT, RetrLogo } from "../brand/RetrLogo";
import {
  IconAlert,
  IconChevronDown,
  IconClose,
  IconMaximize,
  IconMinimize,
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
  const uiMode = useRetrStore((s) => s.uiMode);
  const hudOpen = useRetrStore((s) => s.hudOpen);
  const settingsOpen = useRetrStore((s) => s.settingsOpen);
  const project = useRetrStore((s) => s.project);
  const preparing = useRetrStore((s) => s.preparing);
  const toggleHud = useRetrStore((s) => s.toggleHud);
  const setSettingsOpen = useRetrStore((s) => s.setSettingsOpen);
  const exportTl = useRetrStore((s) => s.exportTl);
  const recomputeQa = useRetrStore((s) => s.recomputeQa);
  const openProject = useRetrStore((s) => s.openProject);
  const inspectFolderForOpen = useRetrStore((s) => s.inspectFolderForOpen);

  const logoVariant = useSettingsStore((s) => s.settings?.logo_variant ?? DEFAULT_LOGO_VARIANT);
  const availableUpdate = useUpdateStore((s) => s.available);
  const setUpdateModalOpen = useUpdateStore((s) => s.setModalOpen);

  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const langMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!langMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (langMenuRef.current && !langMenuRef.current.contains(e.target as Node)) {
        setLangMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [langMenuOpen]);

  const dirtyCount = project?.overview.dirty_files_count ?? 0;
  const stagedCount = project?.overview.pending_staged_count ?? 0;
  const total = project?.overview.total_entries ?? 0;
  const translated = total - (project?.overview.untranslated_count ?? 0);
  const pct = total > 0 ? Math.round((translated / total) * 100) : 0;

  const handleOpenFolder = async () => {
    const folder = await pickProjectFolder();
    if (folder) await inspectFolderForOpen(folder);
  };

  return (
    <header className="titlebar" data-tauri-drag-region>
      {/* Left: Brand Logo + Name + Active Mode */}
      <div className="tb-left" data-tauri-drag-region>
        <RetrLogo variant={logoVariant} size={20} />
        <span className="tb-brand">ReTR</span>
        <span className="tb-mode-tag">{uiMode === "agent" ? "Agent" : "Workbench"}</span>
      </div>

      {/* Center: Active Project & Language */}
      <div className="tb-center-wrap" ref={langMenuRef}>
        {project ? (
          <>
            <button
              type="button"
              className="tb-center"
              onClick={() => setLangMenuOpen((v) => !v)}
              title={project.game_root}
            >
              <span className="tb-proj">{project.name}</span>
              <span className="tb-sep">·</span>
              <span className="tb-lang">tl/{project.target_lang}</span>
              {project.available_langs.length > 1 && <IconChevronDown size={11} />}
            </button>

            {langMenuOpen && (
              <div className="tb-lang-menu" role="menu">
                {project.available_langs.map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    className={`tb-lang-opt ${lang === project.target_lang ? "active" : ""}`}
                    onClick={() => {
                      setLangMenuOpen(false);
                      if (lang !== project.target_lang) {
                        void openProject(project.game_root, lang);
                      }
                    }}
                  >
                    <span>tl/{lang}</span>
                    {lang === project.target_lang && <span>✓</span>}
                  </button>
                ))}
              </div>
            )}
          </>
        ) : (
          <button type="button" className="tb-center" onClick={() => void handleOpenFolder()}>
            <span className="tb-proj">Открыть проект…</span>
          </button>
        )}
      </div>

      {/* Right: Mode Controls + Floating HUD Toggle + Settings + Window Buttons */}
      <div className="tb-right" data-tauri-drag-region>
        {uiMode === "workbench" && project && (
          <>
            <button
              type="button"
              className={`ctrl-btn ${dirtyCount > 0 ? "tonal-primary" : ""}`}
              onClick={() => void exportTl(false)}
              title="Синхронизировать изменения из БД обратно в game/tl/"
            >
              <IconSync size={12} />
              <span>{dirtyCount > 0 ? `Sync ${dirtyCount}` : "Synced"}</span>
            </button>
            <button
              type="button"
              className="ctrl-btn"
              onClick={() => void recomputeQa()}
              title="Пересчитать детерминированный QA-линтер по всему проекту"
            >
              <IconAlert size={12} />
              <span>QA</span>
            </button>
          </>
        )}

        {availableUpdate && (
          <button
            type="button"
            className="ctrl-btn tonal-primary"
            onClick={() => setUpdateModalOpen(true)}
            title={`Доступно обновление ReTR v${availableUpdate.version} — нажмите для просмотра изменений`}
            data-testid="titlebar-update-badge"
          >
            <span>↑ v{availableUpdate.version}</span>
          </button>
        )}

        <button
          type="button"
          className={`ctrl-btn ${hudOpen ? "active-hud" : ""}`}
          onClick={toggleHud}
          aria-expanded={hudOpen}
          aria-label="Открыть панель HUD"
          data-testid="hud-toggle-btn"
        >
          <span
            className={`status-dot ${preparing ? "busy" : project ? "" : "idle"}`}
          />
          <span>
            {preparing
              ? `${preparing.done}/${Math.max(preparing.total, 1)}`
              : project
                ? stagedCount > 0
                  ? `${pct}% · +${stagedCount}`
                  : `${pct}%`
                : "HUD"}
          </span>
          <IconChevronDown size={11} />
        </button>

        <button
          type="button"
          className={`icon-btn ${settingsOpen ? "active" : ""}`}
          onClick={() => setSettingsOpen(!settingsOpen)}
          title="Настройки (Тема, расцветка лого, язык)"
          aria-label="Настройки"
          data-testid="settings-toggle-btn"
        >
          <IconSettings size={14} />
        </button>

        <div className="win-sep" />

        <div className="win-controls">
          <button
            type="button"
            className="win-btn"
            title="Свернуть"
            aria-label="Свернуть"
            onClick={() => safeWindowCall((w) => w.minimize())}
          >
            <IconMinimize size={12} />
          </button>
          <button
            type="button"
            className="win-btn"
            title="Развернуть"
            aria-label="Развернуть"
            onClick={() => safeWindowCall((w) => w.toggleMaximize())}
          >
            <IconMaximize size={12} />
          </button>
          <button
            type="button"
            className="win-btn close"
            title="Закрыть"
            aria-label="Закрыть"
            onClick={() => safeWindowCall((w) => w.close())}
          >
            <IconClose size={12} />
          </button>
        </div>
      </div>
    </header>
  );
}
