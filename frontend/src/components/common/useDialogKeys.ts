import { type RefObject, useEffect, useRef } from "react";

// Only the topmost dialog owns Tab and Escape. Restore focus when it unmounts.
// `active` must be true only while the dialog is mounted/visible so dialogs that
// stay mounted but render `null` re-arm their listeners when they open.
export function useDialogKeys(
  ref: RefObject<HTMLElement>,
  close?: () => void,
  enabled = true,
  active = true,
) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const root = ref.current;
    if (!root || !enabled || !active) return;
    const previous = document.activeElement;

    // Make background content inert while this dialog is open so Tab and clicks
    // cannot reach the editor underneath.
    const overlay = root.parentElement;
    const inertNodes: HTMLElement[] = [];
    if (overlay && overlay.parentElement) {
      for (const sibling of Array.from(overlay.parentElement.children)) {
        if (sibling === overlay || !(sibling instanceof HTMLElement)) continue;
        if (!sibling.inert) {
          sibling.inert = true;
          sibling.setAttribute("aria-hidden", "true");
          inertNodes.push(sibling);
        }
      }
    }

    const targets = () =>
      Array.from(
        root.querySelectorAll<HTMLElement>(
          'button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),a[href],[tabindex="0"]',
        ),
      ).filter(
        (el) =>
          !el.closest("[hidden]") &&
          !el.closest("[inert]") &&
          getComputedStyle(el).display !== "none",
      );
    const focusFirst = () => {
      const list = targets();
      const next = list.find((el) => el.hasAttribute("aria-current")) ?? list[0];
      if (next) {
        next.focus();
      } else {
        // Контент модалки может догружаться асинхронно — фокусируем сам диалог,
        // чтобы фокус гарантированно оказался внутри него.
        if (!root.hasAttribute("tabindex")) root.setAttribute("tabindex", "-1");
        root.focus();
      }
    };
    focusFirst();

    function key(e: KeyboardEvent) {
      const dialogs = document.querySelectorAll('[aria-modal="true"]');
      if (dialogs[dialogs.length - 1] !== root) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeRef.current?.();
        return;
      }
      if (e.key !== "Tab") return;
      const list = targets();
      if (!list.length) {
        e.preventDefault();
        root.focus();
        return;
      }
      const first = list[0],
        last = list[list.length - 1];
      if (
        !root.contains(document.activeElement) ||
        document.activeElement === (e.shiftKey ? first : last)
      ) {
        e.preventDefault();
        e.stopPropagation();
        (e.shiftKey ? last : first).focus();
      }
    }
    // Capture phase ensures background editors never see Escape/Tab first.
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      for (const node of inertNodes) {
        node.inert = false;
        node.removeAttribute("aria-hidden");
      }
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, [ref, enabled, active]);
}
