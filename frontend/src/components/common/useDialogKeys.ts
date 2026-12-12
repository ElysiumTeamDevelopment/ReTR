import { type RefObject, useEffect, useRef } from "react";

// Only the topmost dialog owns Tab and Escape. Restore focus when it unmounts.
export function useDialogKeys(ref: RefObject<HTMLElement>, close?: () => void, enabled = true) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const root = ref.current;
    if (!root || !enabled) return;
    const previous = document.activeElement;
    const targets = () =>
      Array.from(
        root.querySelectorAll<HTMLElement>(
          'button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),a[href],[tabindex="0"]',
        ),
      ).filter((el) => !el.closest("[hidden]") && getComputedStyle(el).display !== "none");
    (targets().find((el) => el.hasAttribute("aria-current")) ?? targets()[0])?.focus();
    function key(e: KeyboardEvent) {
      const dialogs = document.querySelectorAll('[aria-modal="true"]');
      if (dialogs[dialogs.length - 1] !== root) return;
      if (e.key === "Escape") {
        e.preventDefault();
        closeRef.current?.();
        return;
      }
      if (e.key !== "Tab") return;
      const list = targets();
      if (!list.length) return;
      const first = list[0],
        last = list[list.length - 1];
      if (
        !root?.contains(document.activeElement) ||
        document.activeElement === (e.shiftKey ? first : last)
      ) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    }
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, [ref, enabled]);
}
