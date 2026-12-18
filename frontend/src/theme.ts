export const THEMES = ["carbon", "index", "obsidian", "elysium", "system"] as const;
export type Theme = (typeof THEMES)[number];
export type ResolvedTheme = Exclude<Theme, "system">;

let media: MediaQueryList | null = null;
let mediaListener: (() => void) | null = null;

function apply(resolved: ResolvedTheme): void {
  document.documentElement.dataset.theme = resolved;
}

export function normalizeTheme(theme: string | null | undefined): Theme {
  if (theme === "dark") return "obsidian";
  if (theme === "light") return "index";
  if (THEMES.includes(theme as Theme)) return theme as Theme;
  return "carbon";
}

export function resolveTheme(theme: string | null | undefined): ResolvedTheme {
  const pref = normalizeTheme(theme);
  if (pref === "system") {
    if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
      return window.matchMedia("(prefers-color-scheme: light)").matches ? "index" : "carbon";
    }
    return "carbon";
  }
  return pref;
}

/** В системном режиме отслеживаем смену схемы ОС и уведомляем подписчика. */
export function applyTheme(
  theme: string | null | undefined,
  onResolved?: (resolved: ResolvedTheme) => void,
): ResolvedTheme {
  const pref = normalizeTheme(theme);
  if (media && mediaListener) {
    media.removeEventListener("change", mediaListener);
    mediaListener = null;
  }
  if (pref === "system" && typeof window !== "undefined" && typeof window.matchMedia === "function") {
    media = window.matchMedia("(prefers-color-scheme: light)");
    const initial: ResolvedTheme = media.matches ? "index" : "carbon";
    apply(initial);
    onResolved?.(initial);
    mediaListener = () => {
      const next: ResolvedTheme = media?.matches ? "index" : "carbon";
      apply(next);
      onResolved?.(next);
    };
    media.addEventListener("change", mediaListener);
    return initial;
  }
  const resolved: ResolvedTheme = pref === "system" ? "carbon" : pref;
  apply(resolved);
  onResolved?.(resolved);
  return resolved;
}
