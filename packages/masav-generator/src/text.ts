/**
 * Text fields: which characters the file can hold, the visual order Hebrew is stored in, and the
 * CP862 bytes it is written as. See "Text fields" in the README for why.
 */

const ALEF = 0x05_d0;
const TAV = 0x05_ea;
/** CP862 puts the 27 Hebrew letters (finals included) at 0x80–0x9A, in Unicode order. */
const CP862_ALEF = 0x80;

const MAQAF = 0x05_be;
const GERESH = 0x05_f3;
const GERSHAYIM = 0x05_f4;
/** ASCII look-alikes of Hebrew punctuation. */
const PUNCTUATION: Record<number, string> = { [MAQAF]: '-', [GERESH]: "'", [GERSHAYIM]: '"' };

const isHebrewLetter = (code: number) => code >= ALEF && code <= TAV;
/** Hebrew points and cantillation marks (U+0591–U+05C7), apart from the maqaf. */
const isHebrewMark = (code: number) => code >= 0x05_91 && code <= 0x05_c7 && code !== MAQAF;

const MIRRORED: Record<string, string> = {
  '(': ')',
  ')': '(',
  '[': ']',
  ']': '[',
  '<': '>',
  '>': '<',
};

/**
 * Brings free text to the characters the file can hold: strips Hebrew points (and splits
 * presentation forms such as U+FB2A into letter + point first), turns geresh, gershayim and maqaf
 * into their ASCII look-alikes, and collapses whitespace.
 */
export function normalizeText(value: string): string {
  return [...value.normalize('NFD')]
    .map(char => {
      const code = char.codePointAt(0)!;
      return isHebrewMark(code) ? '' : (PUNCTUATION[code] ?? char);
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

function isEncodable(char: string): boolean {
  const code = char.codePointAt(0)!;
  return (code >= 0x20 && code <= 0x7e) || isHebrewLetter(code);
}

/** The characters of an already normalized string that the file cannot hold, each once. */
export function unencodableCharacters(value: string): string[] {
  return [...new Set([...value].filter(char => !isEncodable(char)))];
}

export function containsHebrew(value: string): boolean {
  return [...value].some(char => isHebrewLetter(char.codePointAt(0)!));
}

/**
 * Logical order to visual (left-to-right) order, for text that contains Hebrew: a right-to-left
 * paragraph in which runs of Latin letters and digits keep their own order. Latin-only text is
 * returned unchanged. This is enough for names; it is not the full Unicode bidi algorithm.
 */
export function toVisualOrder(value: string): string {
  if (!containsHebrew(value)) {
    return value;
  }
  const tokens = value.match(/[A-Za-z0-9]+|[^A-Za-z0-9]/g) ?? [];
  return tokens
    .reverse()
    .map(token => MIRRORED[token] ?? token)
    .join('');
}

/** CP862 bytes of a string that holds only encodable characters. */
export function encodeCp862(value: string): Uint8Array {
  const bytes = new Uint8Array(value.length);
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code >= 0x20 && code <= 0x7e) {
      bytes[i] = code;
    } else if (code >= ALEF && code <= TAV) {
      bytes[i] = CP862_ALEF + (code - ALEF);
    } else if (code === 0x0d || code === 0x0a) {
      bytes[i] = code;
    } else {
      throw new Error(
        `Cannot encode U+${code.toString(16).toUpperCase().padStart(4, '0')} in CP862`,
      );
    }
  }
  return bytes;
}
