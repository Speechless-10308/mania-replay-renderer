import {
  hasTranslation,
  language,
  preferredLanguage,
  setLanguage,
  t,
} from "./i18n.js";

const storageKey = "mania-replay-language";
const listeners = new Set();

export function onLanguageChange(listener) {
  listeners.add(listener);
}

export function setupLanguage() {
  function readPreference(fallback = "auto") {
    try {
      const saved = localStorage.getItem(storageKey);
      return saved === "zh-CN" || saved === "en" ? saved : "auto";
    } catch {
      return fallback;
    }
  }
  let preference = readPreference();
  const pickers = document.querySelectorAll("[data-language-picker]");
  const documents = document.querySelectorAll("[data-document-lang]");
  const bindings = [];
  const walker = document.createTreeWalker(
    document.documentElement,
    NodeFilter.SHOW_TEXT,
  );
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement.closest("[data-document-lang], script, style"))
      continue;
    const source = node.data.trim().replace(/\s+/g, " ");
    if (!hasTranslation(source)) continue;
    const text = node;
    const original = text.data;
    bindings.push(() => {
      text.data =
        language === "zh-CN"
          ? original
          : original.replace(/\S[\s\S]*\S|\S/, () => t(source));
    });
  }
  for (const [selector, attribute] of [
    ["[aria-label]", "aria-label"],
    ["[title]", "title"],
    ["[placeholder]", "placeholder"],
    ['meta[name="description"]', "content"],
  ]) {
    for (const element of document.querySelectorAll(selector)) {
      if (element.closest("[data-document-lang]")) continue;
      const source = element.getAttribute(attribute);
      if (hasTranslation(source))
        bindings.push(() => element.setAttribute(attribute, t(source)));
    }
  }

  function apply() {
    const next = preferredLanguage(
      preference,
      navigator.languages || [navigator.language],
    );
    const changed = document.documentElement.lang !== next;
    setLanguage(next);
    document.documentElement.lang = language;
    for (const picker of pickers) picker.value = preference;
    if (!changed) return;
    for (const update of bindings) update();
    for (const article of documents)
      article.hidden = article.dataset.documentLang !== language;
    for (const listener of listeners) listener();
  }

  for (const picker of pickers) {
    picker.addEventListener("change", () => {
      preference = picker.value;
      try {
        if (preference === "auto") localStorage.removeItem(storageKey);
        else localStorage.setItem(storageKey, preference);
      } catch {
        // Keep using the in-page selection.
      }
      apply();
    });
  }
  window.addEventListener("languagechange", apply);
  const reloadPreference = () => {
    preference = readPreference(preference);
    apply();
  };
  window.addEventListener("storage", (event) => {
    if (event.key === storageKey || event.key === null) reloadPreference();
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) reloadPreference();
  });
  apply();
  for (const picker of pickers) picker.closest("label").hidden = false;
}
