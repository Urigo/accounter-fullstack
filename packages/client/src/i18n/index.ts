/**
 * The app's interface language: English or Hebrew.
 *
 * The English text stays in the source and is its own key: `t('Manage charges')` returns the
 * Hebrew for that sentence when the language is Hebrew, and the sentence itself otherwise. A
 * sentence with no Hebrew yet falls back to English, so a screen can be translated a piece at a
 * time. Values go in braces: `t('Showing {shown} of {total} charges', { shown, total })`.
 *
 * `t` is a plain function, not a hook, so it also works in column definitions, constants, toasts
 * and validation messages. That is possible because the language is fixed for the life of the
 * page: this module finishes loading (top-level `await`) only once the Hebrew dictionary is in, so
 * every module that imports `t` runs after it, and changing the language reloads the page.
 *
 * The Hebrew lives in `he/*.json`, one file per area of the app, loaded as one chunk and only when
 * the language is Hebrew. See README.md in this folder.
 */

export type Language = 'en' | 'he';

export const LANGUAGES: readonly { code: Language; name: string }[] = [
  { code: 'en', name: 'English' },
  { code: 'he', name: 'עברית' },
];

const STORAGE_KEY = 'accounter-lang';

function readStoredLanguage(): Language {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'he' ? 'he' : 'en';
  } catch {
    // Storage can be unavailable (private mode, blocked cookies, no DOM): English.
    return 'en';
  }
}

export const language: Language = readStoredLanguage();

export const direction: 'ltr' | 'rtl' = language === 'he' ? 'rtl' : 'ltr';

const dictionary: Readonly<Record<string, string>> =
  language === 'he' ? (await import('./he/index.js')).hebrew : {};

if (typeof document !== 'undefined') {
  document.documentElement.lang = language;
  document.documentElement.dir = direction;
}

const PLACEHOLDER = /\{(\w+)\}/g;

/** The text in the interface language. `source` is the English, word for word as in `he/*.json`. */
export function t(source: string, values?: Record<string, string | number>): string {
  return fill(dictionary[source] ?? source, values);
}

/**
 * `t` for an English word that needs more than one Hebrew word: "Open" is a status in one place
 * and a button in another. The dictionary key is `source [context]`; without one, it falls back to
 * the plain translation of `source`.
 */
export function tc(
  context: string,
  source: string,
  values?: Record<string, string | number>,
): string {
  return fill(dictionary[`${source} [${context}]`] ?? dictionary[source] ?? source, values);
}

function fill(text: string, values?: Record<string, string | number>): string {
  if (!values) {
    return text;
  }
  return text.replace(PLACEHOLDER, (placeholder, name: string) =>
    name in values ? String(values[name]) : placeholder,
  );
}

/** Keeps the choice in this browser and reloads, since the language is read once per page. */
export function setLanguage(next: Language): void {
  if (next === language) {
    return;
  }
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Without storage the choice cannot outlive the reload, so there is nothing to do.
    return;
  }
  window.location.reload();
}
