/**
 * A small subset of the Unicode Bidirectional Algorithm (UAX #9), enough for one line of Hebrew
 * form text: Hebrew runs right to left, Latin words and numbers left to right, brackets mirrored.
 *
 * PDF has no notion of text direction: glyphs are drawn left to right in the order given. So text
 * is converted from logical order (as typed and stored) to visual order (left to right on the
 * page) before it is drawn.
 *
 * Implemented: paragraph level (explicit or first strong character), weak types W1 and W4–W7,
 * neutrals N1–N2, implicit levels I1–I2, trailing whitespace (L1), reordering (L2) and mirroring
 * (L4). Not implemented: explicit embeddings and isolates (LRE, RLI, …), Arabic letters and
 * numbers as separate classes (treated as R and EN), and line breaking (callers wrap first).
 *
 * One deliberate deviation: a `-` or `+` directly before a digit, and not after one, is read as
 * the number's sign, so `-1,234.56` stays together. Plain UAX #9 would show it as `1,234.56-`.
 */

export type TextDirection = 'rtl' | 'ltr' | 'auto';

type BidiClass = 'L' | 'R' | 'EN' | 'ES' | 'ET' | 'CS' | 'NSM' | 'WS' | 'ON';

const MIRRORS: Record<string, string> = {
  '(': ')',
  ')': '(',
  '[': ']',
  ']': '[',
  '{': '}',
  '}': '{',
  '<': '>',
  '>': '<',
  '«': '»',
  '»': '«',
  '‹': '›',
  '›': '‹',
};

const LETTER = /\p{L}/u;
const MARK = /\p{M}/u;
const WHITESPACE = /\s/u;

/** Hebrew letters and Hebrew punctuation that is strong RTL (maqaf, paseq, sof pasuq, geresh…). */
function isStrongRtl(cp: number): boolean {
  return (
    (cp >= 0x05_d0 && cp <= 0x05_ea) ||
    (cp >= 0x05_ef && cp <= 0x05_f4) ||
    cp === 0x05_be ||
    cp === 0x05_c0 ||
    cp === 0x05_c3 ||
    cp === 0x05_c6 ||
    (cp >= 0xfb_1d && cp <= 0xfb_4f && cp !== 0xfb_1e && cp !== 0xfb_29) ||
    // Arabic, Syriac, Thaana, NKo: not needed for Hebrew forms, but at least ordered RTL.
    (cp >= 0x06_00 && cp <= 0x07_ff && !(cp >= 0x06_60 && cp <= 0x06_69))
  );
}

function classify(char: string): BidiClass {
  const cp = char.codePointAt(0)!;
  if (isStrongRtl(cp)) return 'R';
  if ((cp >= 0x05_91 && cp <= 0x05_c7) || MARK.test(char)) return 'NSM';
  if (cp >= 0x30 && cp <= 0x39) return 'EN';
  if ((cp >= 0x06_60 && cp <= 0x06_69) || (cp >= 0x06_f0 && cp <= 0x06_f9)) return 'EN';
  if (char === '+' || char === '-' || char === '−') return 'ES';
  if ('#$%°‰₪€£¥¢±‰‱'.includes(char)) return 'ET';
  if (',./: ، '.includes(char)) return 'CS';
  if (WHITESPACE.test(char)) return 'WS';
  if (LETTER.test(char)) return 'L';
  return 'ON';
}

/** Whether the text holds any right-to-left character. */
export function hasRtl(text: string): boolean {
  for (const char of text) {
    if (isStrongRtl(char.codePointAt(0)!)) return true;
  }
  return false;
}

/** The paragraph direction of a text by its first strong character (P2–P3). */
export function detectDirection(text: string, fallback: 'rtl' | 'ltr' = 'rtl'): 'rtl' | 'ltr' {
  for (const char of text) {
    const type = classify(char);
    if (type === 'R') return 'rtl';
    if (type === 'L') return 'ltr';
  }
  return fallback;
}

/** Bidi embedding level of every character of `text` (by code point), in logical order. */
export function resolveLevels(text: string, direction: TextDirection = 'auto'): number[] {
  const chars = Array.from(text);
  const paragraph = direction === 'auto' ? detectDirection(text) : direction;
  const baseLevel = paragraph === 'rtl' ? 1 : 0;
  const sos: BidiClass = baseLevel === 1 ? 'R' : 'L';
  const types = chars.map(classify);

  // W1: a non-spacing mark takes the type of the character before it.
  for (let i = 0; i < types.length; i++) {
    if (types[i] === 'NSM') types[i] = i === 0 ? sos : types[i - 1];
  }

  // Sign before a number (see the file comment): `-5`, `(-5)`, `+972`, but not `5-3` and not a
  // Hebrew prefix such as `ו-40` or `ב-2026`.
  for (let i = 0; i < types.length - 1; i++) {
    if (types[i] !== 'ES' || types[i + 1] !== 'EN') continue;
    const before = i === 0 ? undefined : chars[i - 1];
    if (before === undefined || WHITESPACE.test(before) || '([{'.includes(before)) types[i] = 'EN';
  }

  // W4: one separator between two European numbers joins them.
  for (let i = 1; i < types.length - 1; i++) {
    if (
      (types[i] === 'ES' || types[i] === 'CS') &&
      types[i - 1] === 'EN' &&
      types[i + 1] === 'EN'
    ) {
      types[i] = 'EN';
    }
  }

  // W5: terminators (%, ₪, $…) next to a number belong to it.
  for (let i = 0; i < types.length; i++) {
    if (types[i] !== 'ET') continue;
    let end = i;
    while (end < types.length && types[end] === 'ET') end++;
    const touchesNumber = (i > 0 && types[i - 1] === 'EN') || types[end] === 'EN';
    if (touchesNumber) {
      for (let j = i; j < end; j++) types[j] = 'EN';
    }
    i = end - 1;
  }

  // W6: remaining separators and terminators are neutral.
  for (let i = 0; i < types.length; i++) {
    if (types[i] === 'ES' || types[i] === 'ET' || types[i] === 'CS') types[i] = 'ON';
  }

  // W7: a number after strong L (or at the start of an LTR paragraph) is L.
  let lastStrong: BidiClass = sos;
  for (let i = 0; i < types.length; i++) {
    if (types[i] === 'L' || types[i] === 'R') lastStrong = types[i];
    else if (types[i] === 'EN' && lastStrong === 'L') types[i] = 'L';
  }

  // N1–N2: neutrals between two strong types of the same direction take it (numbers count as R);
  // otherwise they take the paragraph direction.
  const strongOf = (type: BidiClass): 'L' | 'R' | null =>
    type === 'L' ? 'L' : type === 'R' || type === 'EN' ? 'R' : null;
  for (let i = 0; i < types.length; i++) {
    if (strongOf(types[i]) !== null) continue;
    let end = i;
    while (end < types.length && strongOf(types[end]) === null) end++;
    const before = i === 0 ? sos : strongOf(types[i - 1])!;
    const after = end === types.length ? sos : strongOf(types[end])!;
    const resolved: BidiClass = before === after ? before : sos;
    for (let j = i; j < end; j++) types[j] = resolved;
    i = end - 1;
  }

  // I1–I2: implicit levels.
  const levels = types.map(type => {
    if (baseLevel === 0) return type === 'R' ? 1 : type === 'EN' ? 2 : 0;
    return type === 'L' || type === 'EN' ? 2 : 1;
  });

  // L1: trailing whitespace goes back to the paragraph level.
  for (let i = chars.length - 1; i >= 0 && WHITESPACE.test(chars[i]); i--) {
    levels[i] = baseLevel;
  }
  return levels;
}

/**
 * Converts one line of text from logical order to visual (left-to-right) order.
 *
 * `direction` is the paragraph direction: `rtl` for Hebrew form text, `ltr` for a Latin value,
 * `auto` (the default) to decide by the first strong character.
 */
export function toVisual(text: string, direction: TextDirection = 'auto'): string {
  if (!hasRtl(text) && direction !== 'rtl') return text;
  const chars = Array.from(text);
  if (chars.length === 0) return text;
  const levels = resolveLevels(text, direction);

  // L4: mirror brackets that end up right to left.
  const glyphs = chars.map((char, i) => (levels[i] % 2 === 1 ? (MIRRORS[char] ?? char) : char));

  // L2: from the highest level down to the lowest odd one, reverse every run at that level or above.
  const order = chars.map((_, i) => i);
  const highest = Math.max(...levels);
  const lowestOdd = Math.min(...levels.map(level => (level % 2 === 1 ? level : level + 1)));
  for (let level = highest; level >= lowestOdd; level--) {
    let i = 0;
    while (i < order.length) {
      if (levels[order[i]] >= level) {
        let end = i;
        while (end < order.length && levels[order[end]] >= level) end++;
        const run = order.slice(i, end).reverse();
        order.splice(i, run.length, ...run);
        i = end;
      } else {
        i++;
      }
    }
  }
  return order.map(index => glyphs[index]).join('');
}
