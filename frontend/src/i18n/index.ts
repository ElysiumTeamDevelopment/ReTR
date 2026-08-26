/** i18n: i18next, ru/en, язык из настройки `ui_language` (Фаза 5). */

import i18n from "i18next";
import { initReactI18next } from "react-i18next";

import en from "./en.json";
import ru from "./ru.json";

export const UI_LANGUAGES = ["system", "ru", "en"] as const;
export type UiLanguage = (typeof UI_LANGUAGES)[number];

/** Разрешение "system": ru-локали ОС → ru, иначе en. */
export function resolveUiLanguage(pref: string | null | undefined): "ru" | "en" {
  if (pref === "ru" || pref === "en") return pref;
  const nav = typeof navigator !== "undefined" ? navigator.language : "en";
  return nav.toLowerCase().startsWith("ru") ? "ru" : "en";
}

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    ru: { translation: ru },
  },
  lng: resolveUiLanguage("system"),
  fallbackLng: "en",
  interpolation: { escapeValue: false },
  initImmediate: false,
  returnEmptyString: false,
});

/** Применить настройку `ui_language` ("system" | "ru" | "en"). */
export function applyUiLanguage(pref: string | null | undefined): void {
  const lng = resolveUiLanguage(pref);
  if (i18n.language !== lng) void i18n.changeLanguage(lng);
}

export default i18n;
