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
  fallbackLng: false,
  interpolation: { escapeValue: false },
  initImmediate: false,
  returnEmptyString: false,
  // Natural-language keys (Russian source phrases) are flat strings, so dots/colons
  // inside phrases must not be interpreted as nested paths or namespaces.
  keySeparator: false,
  nsSeparator: false,
});

/** Применить настройку `ui_language` ("system" | "ru" | "en"). */
export function applyUiLanguage(pref: string | null | undefined): void {
  const lng = resolveUiLanguage(pref);
  document.documentElement.lang = lng;
  if (i18n.language !== lng) void i18n.changeLanguage(lng);
  applyDomLanguage(lng);
}

// ── DOM translation layer ───────────────────────────────────────────────────
// Legacy components still contain Russian UI literals; when the English locale is
// active we translate their rendered text/attributes via the flat en.json dictionary
// and restore the original Russian text when switching back. New components use
// `useTranslation()` directly; both mechanisms share the same dictionary.
type Lang = "ru" | "en";
const textOriginals = new WeakMap<Node, string>();
const attrOriginals = new WeakMap<Element, Map<string, string>>();
const ATTRS = ["title", "placeholder", "aria-label", "alt"] as const;
const SKIP_SELECTOR =
  ".md-content, code, pre, textarea, input, script, style, .entry-orig, .entry-read-box, .entry-edit-input, .staged-result-diff, .diff-box, .hud-mono";
// Inputs/textareas hold user data as text/value, but their placeholder/title/aria-label are UI.
const ATTR_SKIP_SELECTOR = ".md-content, code, pre, script, style";

let enDict: Record<string, string> | null = null;
let patternCache: Array<{ re: RegExp; key: string }> | null = null;

function getDict(): Record<string, string> {
  if (!enDict) {
    enDict = (i18n.getResourceBundle("en", "translation") as Record<string, string>) ?? {};
  }
  return enDict;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function translateCore(trimmed: string): string | null {
  const dict = getDict();
  if (typeof dict[trimmed] === "string") return dict[trimmed];
  if (!patternCache) {
    patternCache = [];
    for (const key of Object.keys(dict)) {
      if (!key.includes("{{")) continue;
      let re = "";
      let last = 0;
      const names: string[] = [];
      for (const m of key.matchAll(/\{\{(\w+)\}\}/g)) {
        re += escapeRe(key.slice(last, m.index));
        re += "(.*?)";
        names.push(m[1]);
        last = (m.index ?? 0) + m[0].length;
      }
      re += escapeRe(key.slice(last));
      patternCache.push({ re: new RegExp(`^${re}$`, "s"), key });
    }
  }
  for (const { re, key } of patternCache) {
    const m = trimmed.match(re);
    if (!m) continue;
    let out = dict[key];
    // Re-substitute placeholders in order of appearance.
    let idx = 1;
    out = out.replace(/\{\{(\w+)\}\}/g, () => m[idx++] ?? "");
    return out;
  }
  return null;
}

function translateString(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || !/[\u0400-\u04FF]/.test(trimmed)) return null;
  const translated = translateCore(trimmed);
  if (translated === null) return null;
  const lead = raw.match(/^\s*/)?.[0] ?? "";
  const trail = raw.match(/\s*$/)?.[0] ?? "";
  return `${lead}${translated}${trail}`;
}

function translateTextNode(node: Node) {
  const parent = node.parentElement;
  if (parent?.closest(SKIP_SELECTOR)) return;
  const current = node.nodeValue;
  if (!current) return;
  if (!/[\u0400-\u04FF]/.test(current)) return;
  const translated = translateString(current);
  if (translated === null) return;
  if (!textOriginals.has(node)) textOriginals.set(node, current);
  node.nodeValue = translated;
}

function translateElementAttrs(el: Element) {
  for (const attr of ATTRS) {
    const raw = el.getAttribute(attr);
    if (!raw || !/[\u0400-\u04FF]/.test(raw)) continue;
    const translated = translateString(raw);
    if (translated === null) continue;
    let map = attrOriginals.get(el);
    if (!map) {
      map = new Map();
      attrOriginals.set(el, map);
    }
    if (!map.has(attr)) map.set(attr, raw);
    el.setAttribute(attr, translated);
  }
}

function walkAndTranslate(root: Node, lang: Lang) {
  if (root.nodeType === Node.TEXT_NODE) {
    if (lang === "en") translateTextNode(root);
    else {
      const orig = textOriginals.get(root);
      if (orig !== undefined) root.nodeValue = orig;
    }
    return;
  }
  if (root.nodeType === Node.ELEMENT_NODE) {
    const el = root as Element;
    if (lang === "en") {
      if (!el.closest(ATTR_SKIP_SELECTOR)) translateElementAttrs(el);
    } else {
      const map = attrOriginals.get(el);
      if (map) {
        for (const attr of ATTRS) {
          const orig = map.get(attr);
          if (orig !== undefined) el.setAttribute(attr, orig);
        }
      }
    }
  }
  const children = root.childNodes;
  for (let i = 0; i < children.length; i += 1) walkAndTranslate(children[i], lang);
}

function translateNodeForLang(node: Node, lang: Lang) {
  if (lang === "en") {
    if (node.nodeType === Node.TEXT_NODE) translateTextNode(node);
    else if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as Element;
      if (!el.closest(ATTR_SKIP_SELECTOR)) translateElementAttrs(el);
      const nodes = el.childNodes;
      for (let i = 0; i < nodes.length; i += 1) translateNodeForLang(nodes[i], lang);
    }
  } else if (node.nodeType === Node.TEXT_NODE) {
    const orig = textOriginals.get(node);
    if (orig !== undefined) node.nodeValue = orig;
  } else if (node.nodeType === Node.ELEMENT_NODE) {
    const el = node as Element;
    const map = attrOriginals.get(el);
    if (map) {
      for (const attr of ATTRS) {
        const orig = map.get(attr);
        if (orig !== undefined) el.setAttribute(attr, orig);
      }
    }
    const nodes = el.childNodes;
    for (let i = 0; i < nodes.length; i += 1) translateNodeForLang(nodes[i], lang);
  }
}

let domLang: Lang | null = null;
let domObserver: MutationObserver | null = null;

function installObserver() {
  if (domObserver || typeof MutationObserver === "undefined" || !document.body) return;
  domObserver = new MutationObserver((mutations) => {
    if (domLang !== "en") return;
    for (const mut of mutations) {
      if (mut.type === "characterData") {
        translateTextNode(mut.target);
      } else if (mut.type === "attributes") {
        const el = mut.target as Element;
        if (!el.closest(ATTR_SKIP_SELECTOR)) translateElementAttrs(el);
      } else {
        mut.addedNodes.forEach((n) => translateNodeForLang(n, "en"));
      }
    }
  });
  domObserver.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: [...ATTRS],
  });
}

export function applyDomLanguage(lang: Lang): void {
  if (typeof document === "undefined") return;
  domLang = lang;
  if (!document.body) return;
  walkAndTranslate(document.body, lang);
  if (lang === "en") installObserver();
}

i18n.on("languageChanged", (lng) => {
  applyDomLanguage(lng === "ru" ? "ru" : "en");
});

if (typeof document !== "undefined") {
  document.documentElement.lang = i18n.language === "ru" ? "ru" : "en";
}

export default i18n;
