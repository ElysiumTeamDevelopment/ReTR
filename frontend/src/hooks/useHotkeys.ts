import { useEffect } from "react";
import { useRetrStore } from "../store/retr";

/** Глобальные горячие клавиши ReTR (Этап 2). */
export function useHotkeys(): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const ctrl = e.ctrlKey || e.metaKey;
      if (!ctrl) return;
      const key = e.key.toLowerCase();

      // Ctrl+Shift+E — переключить Agent ↔ Workbench
      if (e.shiftKey && key === "e") {
        e.preventDefault();
        useRetrStore.getState().toggleUiMode();
        return;
      }

      // Ctrl+S — Sync dirty-файлов в game/tl/
      if (!e.shiftKey && key === "s") {
        const st = useRetrStore.getState();
        if (st.project) {
          e.preventDefault();
          void st.exportTl(false);
        }
        return;
      }

      // Ctrl+B — открыть/закрыть Библию
      if (!e.shiftKey && key === "b") {
        const st = useRetrStore.getState();
        if (st.project) {
          e.preventDefault();
          st.setBibleDrawerOpen(!st.bibleDrawerOpen);
        }
        return;
      }

      // Ctrl+L — показать/скрыть правую панель чата агента в Workbench (как в Cursor)
      if (!e.shiftKey && key === "l") {
        const st = useRetrStore.getState();
        if (st.uiMode === "workbench") {
          e.preventDefault();
          if (st.inspectorOpen && st.rightPanelTab === "chat") {
            st.setInspectorOpen(false);
          } else {
            st.setRightPanelTab("chat");
          }
        }
        return;
      }

      // Ctrl+K — inline правка выделенной строки в Workbench (Stage 3)
      if (!e.shiftKey && key === "k") {
        const st = useRetrStore.getState();
        if (st.uiMode === "workbench" && st.selectedEntryId !== null) {
          e.preventDefault();
          st.setInlineEditEntryId(
            st.inlineEditEntryId === st.selectedEntryId ? null : st.selectedEntryId,
          );
        }
        return;
      }

      // Ctrl+, — открыть/закрыть Настройки
      if (!e.shiftKey && key === ",") {
        e.preventDefault();
        const st = useRetrStore.getState();
        st.setSettingsOpen(!st.settingsOpen);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
