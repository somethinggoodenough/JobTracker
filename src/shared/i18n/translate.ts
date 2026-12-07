export type Locale = "zh-CN" | "en-US";
export type Translate = (message: string, ...values: (string | number)[]) => string;
/** English text keyed by the original Chinese text; zh-CN renders the key itself. */
export type Messages = Record<string, string>;

/** Combine dictionaries; a key defined twice is a bug (two modules would fight over it). */
export function mergeMessages(...dictionaries: Messages[]): Messages {
  const merged: Messages = {};
  for (const dictionary of dictionaries) for (const [key, value] of Object.entries(dictionary)) {
    if (Object.hasOwn(merged, key)) throw new Error(`Duplicate UI message key: ${key}`);
    merged[key] = value;
  }
  return merged;
}

export function translate(messages: Messages, locale: Locale, message: string, ...values: (string | number)[]) {
  const localized = locale === "en-US" && Object.hasOwn(messages, message) ? messages[message] : message;
  return values.length ? localized.replace(/\{(\d+)\}/g, (placeholder, index: string) => String(values[Number(index)] ?? placeholder)) : localized;
}
