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
 * page: in Hebrew, the page loads the dictionary before the app's code (`hebrew-dictionary.ts`, a
 * Vite plugin), and changing the language reloads the page.
 *
 * The Hebrew lives in `he/*.json`, one file per area of the app, loaded as one script and only
 * when the language is Hebrew. See README.md in this folder.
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

/** The Hebrew, as the page's own script left it: see `hebrew-dictionary.ts`. Unset in English. */
const hebrew = (globalThis as { __accounterHebrew?: Readonly<Record<string, string>> })
  .__accounterHebrew;

/** Hebrew only with its dictionary: if that failed to load, a readable English page. */
export const language: Language = hebrew && readStoredLanguage() === 'he' ? 'he' : 'en';

export const direction: 'ltr' | 'rtl' = language === 'he' ? 'rtl' : 'ltr';

const dictionary: Readonly<Record<string, string>> = language === 'he' && hebrew ? hebrew : {};

if (typeof document !== 'undefined') {
  document.documentElement.lang = language;
  document.documentElement.dir = direction;
}

/**
 * The locale for dates that spell out a month or a weekday, so the words are in the interface's
 * language: `toLocaleDateString(dateLocale, { month: 'short', … })`. In English it is the browser's
 * own when that is an English one, which keeps the reader's regional order.
 */
export const dateLocale: string | undefined =
  language === 'he'
    ? 'he-IL'
    : typeof navigator === 'undefined' || navigator.language.startsWith('en')
      ? undefined
      : 'en-GB';

/**
 * The locale for dates in digits. Hebrew takes the `dd/MM/yyyy` of the app's tables, where `he-IL`
 * would write `15.1.2026`; English follows the browser.
 */
export const numericDateLocale: string | undefined = language === 'he' ? 'en-GB' : undefined;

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

/**
 * Keeps an amount left-to-right inside a Hebrew sentence, for a value that goes into `t`:
 * `t('VAT {amount}', { amount: ltr(formatted) })`. Without it the minus sign and the currency
 * symbol move to the other side of the digits. In JSX, use `<bdi dir="ltr">` instead: it leaves no
 * invisible characters in copied text.
 */
export function ltr(text: string): string {
  // Unicode's left-to-right isolate, and the end of it.
  return language === 'he' ? `\u2066${text}\u2069` : text;
}

/** Unicode's isolate that takes its direction from its first letter, and the end of it. */
const ISOLATE = '\u2068';
const END_OF_ISOLATE = '\u2069';

/**
 * Keeps a text in the direction of its own first letter inside a Hebrew line. Without it the number
 * of `2010 Accounts payable` moves to the other end. In JSX, use `<bdi>` instead.
 */
export function isolated(text: string): string {
  // isolated as a whole, a text of isolated parts would run from left to right
  return language === 'he' && !text.startsWith(ISOLATE)
    ? `${ISOLATE}${text}${END_OF_ISOLATE}`
    : text;
}

/**
 * Facts side by side in one line, without the empty ones: `Hotel · Japan · 5 nights`. In Hebrew each
 * keeps to itself, or a number would change places with the Latin word before it. A fact can be such
 * a line itself.
 */
export function inOneLine(parts: readonly (string | false | null | undefined)[]): string {
  return parts
    .filter((part): part is string => !!part)
    .map(isolated)
    .join(' · ');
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
