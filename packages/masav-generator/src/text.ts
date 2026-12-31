/**
 * Text fields: which characters the file can hold, the order Hebrew is stored in, and the bytes it
 * is written as. See "Text fields" in the README for why.
 */
import type { MasavTextEncoding } from './types.js';

const ALEF = 0x05_d0;
const TAV = 0x05_ea;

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

/**
 * Bytes of a string that holds only encodable characters: printable ASCII is itself, and
 * `hebrewLetter` gives the byte of the letter that is `index` places after alef in Unicode order,
 * finals included.
 */
function toBytes(value: string, hebrewLetter: (index: number) => number): Uint8Array {
  const bytes = new Uint8Array(value.length);
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if ((code >= 0x20 && code <= 0x7e) || code === 0x0d || code === 0x0a) {
      bytes[i] = code;
    } else if (isHebrewLetter(code)) {
      bytes[i] = hebrewLetter(code - ALEF);
    } else {
      throw new Error(
        `Cannot encode U+${code.toString(16).toUpperCase().padStart(4, '0')} in the file`,
      );
    }
  }
  return bytes;
}

/** How a text encoding stores the names of the file. */
export interface TextFormat {
  /** Puts a name in the order its letters are stored in. */
  arrange(name: string): string;
  /** Fills the field of a payee's name with blanks. */
  padPayee(name: string, width: number): string;
  encode(text: string): Uint8Array;
}

const inReadingOrder = (name: string) => name;
const blanksAfter = (name: string, width: number) => name.padEnd(width, ' ');
const blanksBefore = (name: string, width: number) => name.padStart(width, ' ');

export const TEXT_FORMATS: Readonly<Record<MasavTextEncoding, TextFormat>> = {
  CP862: {
    arrange: toVisualOrder,
    padPayee: blanksAfter,
    encode: text => toBytes(text, index => 0x80 + index),
  },
  MASAV_7BIT: {
    arrange: toVisualOrder,
    padPayee: blanksBefore,
    // alef is `&`, and the other 26 letters are `A` to `Z`
    encode: text => toBytes(text, index => (index === 0 ? 0x26 : 0x40 + index)),
  },
  WINDOWS_1255: {
    arrange: inReadingOrder,
    padPayee: blanksBefore,
    encode: text => toBytes(text, index => 0xe0 + index),
  },
  UTF_8: {
    arrange: inReadingOrder,
    padPayee: blanksBefore,
    encode: text => new TextEncoder().encode(text),
  },
};
