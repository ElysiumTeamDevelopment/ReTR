import { useEffect } from "react";
import {
  closeActiveTab,
  navigateRows,
  openFilesDialog,
  requestExit,
  saveActiveDoc,
  saveAllDocs,
} from "../actions";
import { useSessionStore } from "../store/session";

function isEditableTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

/** Совпадение по физической клавише (работает в любой раскладке) либо по e.key. */
function keyMatches(e: KeyboardEvent, code: string, key: string): boolean {
  return e.code === code || e.key.toLowerCase() === key;
}

/** Глобальные хоткеи (PLAN §5.2.16, маппинг legacy: F2 — next marker, F3 — toggle marker). */
export function useHotkeys(): void {
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent): void {
      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key;
      const inField = isEditableTarget(e.target);

      if (ctrl && !e.shiftKey && !e.altKey && keyMatches(e, "KeyO", "o")) {
        e.preventDefault();
        void openFilesDialog();
        return;
      }
      if (ctrl && e.shiftKey && keyMatches(e, "KeyS", "s")) {
        e.preventDefault();
        void saveAllDocs();
        return;
      }
      if (ctrl && !e.shiftKey && !e.altKey && keyMatches(e, "KeyS", "s")) {
        e.preventDefault();
        void saveActiveDoc();
        return;
      }
      if (ctrl && !e.shiftKey && !e.altKey && keyMatches(e, "KeyW", "w")) {
        e.preventDefault();
        closeActiveTab();
        return;
      }
      if (ctrl && !e.shiftKey && !e.altKey && keyMatches(e, "KeyQ", "q")) {
        e.preventDefault();
        void requestExit();
        return;
      }
      if (ctrl && key === "ArrowUp") {
        e.preventDefault();
        navigateRows(-1);
        return;
      }
      if (ctrl && key === "ArrowDown") {
        e.preventDefault();
        navigateRows(1);
        return;
      }
      if (key === "F2") {
        e.preventDefault();
        void useSessionStore.getState().nextMarker();
        return;
      }
      if (key === "F3" && !inField) {
        e.preventDefault();
        const s = useSessionStore.getState();
        if (s.selectedIds.length > 0) void s.toggleMarkers(s.selectedIds);
        return;
      }
      if (ctrl && e.shiftKey && keyMatches(e, "KeyZ", "z") && !inField) {
        e.preventDefault();
        void useSessionStore.getState().redo();
        return;
      }
      if (ctrl && !e.shiftKey && keyMatches(e, "KeyZ", "z") && !inField) {
        e.preventDefault();
        void useSessionStore.getState().undo();
        return;
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
