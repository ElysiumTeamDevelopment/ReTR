/** Темы: dark/light/system на CSS-переменных (Фаза 5). */

export const THEMES = ["system", "dark", "light"] as const;
export type Theme = (typeof THEMES)[number];

let media: MediaQueryList | null = null;
let mediaListener: (() => void) | null = null;

function apply(resolved: "dark" | "light"): void {
  document.documentElement.dataset.theme = resolved;
}

/** Применить настройку `theme`; для "system" следит за схемой ОС. */
export function applyTheme(theme: string | null | undefined): void {
  const pref: Theme = THEMES.includes(theme as Theme) ? (theme as Theme) : "system";
  if (media && mediaListener) {
    media.removeEventListener("change", mediaListener);
    mediaListener = null;
  }
  if (pref === "system") {
    media = window.matchMedia("(prefers-color-scheme: light)");
    apply(media.matches ? "light" : "dark");
    mediaListener = () => {
      if (document.documentElement.dataset.theme) {
        apply(media && media.matches ? "light" : "dark");
      }
    };
    media.addEventListener("change", mediaListener);
  } else {
    apply(pref);
  }
}
