import { english } from "./messages-en.js";

export let language = "zh-CN";

export function preferredLanguage(preference, languages) {
  if (preference === "zh-CN" || preference === "en") return preference;
  for (const locale of languages) {
    if (/^zh(?:-|$)/i.test(locale)) return "zh-CN";
    if (/^en(?:-|$)/i.test(locale)) return "en";
  }
  return "en";
}

export function setLanguage(locale) {
  language = locale;
}

export function hasTranslation(message) {
  return Object.prototype.hasOwnProperty.call(english, message);
}

export function t(message, values) {
  const text =
    language === "en" && hasTranslation(message) ? english[message] : message;
  return values
    ? text.replace(/\{(\w+)\}/g, (_, key) => String(values[key]))
    : text;
}

export class LocalizedError extends Error {
  constructor(key, values) {
    super(t(key, values));
    this.key = key;
    this.values = values;
  }
}

export function errorText(error) {
  return error instanceof LocalizedError
    ? t(error.key, error.values)
    : (error?.message ?? String(error ?? ""));
}
