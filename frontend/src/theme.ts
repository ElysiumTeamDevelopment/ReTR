/** Темы ReTR: Graphite (по умолчанию), Obsidian, Paper (light), System. */

export const THEMES = ["graphite", "obsidian", "light", "system"] as const;
export type Theme = (typeof THEMES)[number];
export type ResolvedTheme = "graphite" | "obsidian" | "light";

let media: MediaQueryList | null = null;
let mediaListener: (() => void) | null = null;

function apply(resolved: ResolvedTheme): void {
  document.documentElement.dataset.theme = resolved;
}

export function normalizeTheme(theme: string | null | undefined): Theme {
  if (theme === "dark") return "obsidian";
  if (THEMES.includes(theme as Theme)) return theme as Theme;
  return "graphite";
}

/** Применить настройку `theme`; для "system" следит за схемой ОС (light / graphite). */
export function applyTheme(theme: string | null | undefined): void {
  const pref = normalizeTheme(theme);
  if (media && mediaListener) {
    media.removeEventListener("change", mediaListener);
    mediaListener = null;
  }
  if (pref === "system") {
    media = window.matchMedia("(prefers-color-scheme: light)");
    apply(media.matches ? "light" : "graphite");
    mediaListener = () => {
      if (document.documentElement.dataset.theme) {
        apply(media && media.matches ? "light" : "graphite");
      }
    };
    media.addEventListener("change", mediaListener);
  } else {
    apply(pref);
  }
}
