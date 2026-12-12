import { useCallback, useEffect, useMemo, useRef } from "react";
import { useRetrStore } from "../../store/retr";
import { IconClose } from "../common/Icons";
import { partitionSubagents, SubagentsList } from "./SubagentsList";

const OVERLAY_MEDIA_QUERY = "(max-width: 1020px)";

function isOverlayPanel(panel: HTMLElement | null): boolean {
  if (typeof window === "undefined") return false;
  if (panel) {
    const pos = window.getComputedStyle(panel).position;
    if (pos === "absolute" || pos === "fixed") return true;
  }
  if (typeof window.matchMedia === "function" && window.matchMedia(OVERLAY_MEDIA_QUERY).matches) {
    return true;
  }
  return window.innerWidth > 0 && window.innerWidth <= 1020;
}

function focusTriggerFallback(): void {
  const trigger = document.querySelector<HTMLElement>('[data-testid="sidebar-subagents-btn"]');
  if (trigger && trigger.isConnected) {
    trigger.focus();
    return;
  }
  const collapseBtn = document.querySelector<HTMLElement>('[data-testid="sidebar-collapse-btn"]');
  if (collapseBtn && collapseBtn.isConnected) {
    collapseBtn.focus();
    return;
  }
  const composer = document.querySelector<HTMLElement>('[data-testid="agent-composer-input"]');
  composer?.focus();
}

export function AgentSubagentsPanel() {
  const project = useRetrStore((s) => s.project);
  const sessions = useRetrStore((s) => s.sessions);
  const streamingBySession = useRetrStore((s) => s.streamingBySession);
  const setSubagentsPanelOpen = useRetrStore((s) => s.setSubagentsPanelOpen);
  const selectSession = useRetrStore((s) => s.selectSession);

  const panelRef = useRef<HTMLElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const { running, all } = useMemo(
    () => partitionSubagents(sessions, streamingBySession),
    [sessions, streamingBySession],
  );

  const closeAndReturnFocus = useCallback(() => {
    setSubagentsPanelOpen(false);
    const prev = previousFocusRef.current;
    queueMicrotask(() => {
      if (prev && prev.isConnected) {
        prev.focus();
      } else {
        focusTriggerFallback();
      }
    });
  }, [setSubagentsPanelOpen]);

  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeBtnRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      closeAndReturnFocus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [closeAndReturnFocus]);

  if (!project) return null;

  return (
    <aside
      ref={panelRef}
      id="agent-subagents-panel"
      className="agent-subagents-panel"
      aria-label="Субагенты проекта"
      data-testid="agent-subagents-panel"
    >
      <div className="subagents-panel-head">
        <div className="subagents-panel-title-wrap">
          <span className="sb-title">Субагенты</span>
          <span className="subagents-panel-meta" data-testid="agent-subagents-summary">
            {running.length > 0 ? `Работают: ${running.length}` : `Всего: ${all.length}`}
          </span>
        </div>
        <button
          ref={closeBtnRef}
          type="button"
          className="icon-btn"
          onClick={closeAndReturnFocus}
          title="Закрыть панель субагентов (Esc)"
          aria-label="Закрыть панель субагентов"
          data-testid="agent-subagents-close-btn"
        >
          <IconClose size={13} />
        </button>
      </div>
      <div className="subagents-panel-body">
        <SubagentsList
          testIdPrefix="agent-subagents"
          onSelectSubagent={(sid) => {
            void selectSession(sid);
            if (isOverlayPanel(panelRef.current)) {
              setSubagentsPanelOpen(false);
            }
          }}
        />
      </div>
    </aside>
  );
}
