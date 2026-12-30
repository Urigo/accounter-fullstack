const HEBREW_LETTER = /[\u05D0-\u05EA]/;
const LATIN_LETTER = /\p{Script=Latin}/u;

/**
 * The direction of a text a person typed, by the letters in all of it: right to left with any
 * Hebrew letter, left to right when its only letters are Latin, and `fallback` for a text with
 * neither (empty, a number).
 *
 * `dir="auto"` goes by the first letter alone, so a Hebrew sentence that opens with a company's
 * English name would turn left to right. Fixed `dir="rtl"` moves the punctuation of an English
 * sentence: "Example (UK) Ltd." reads ".Example (UK) Ltd".
 */
export function textDirection<T extends 'rtl' | undefined>(
  text: string | null | undefined,
  fallback: T,
): 'rtl' | 'ltr' | T {
  if (!text) {
    return fallback;
  }
  if (HEBREW_LETTER.test(text)) {
    return 'rtl';
  }
  return LATIN_LETTER.test(text) ? 'ltr' : fallback;
}
