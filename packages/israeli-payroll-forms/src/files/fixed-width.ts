import { hasRtl, toVisual } from '@accounter/tax-form-pdf';

/**
 * Fixed-width record writing for the Tax Authority's report files.
 */

/**
 * - `N` numeric, padded with zeros; zeros without a value.
 * - `NB` numeric, padded with zeros; blank without a value.
 * - `A`/`AN` text, padded with spaces.
 * - `C` a code whose characters have fixed places (a house number), written as given.
 * - `F` filler of spaces, `FN` filler of zeros.
 */
export type FieldType = 'N' | 'NB' | 'A' | 'AN' | 'C' | 'F' | 'FN';

export interface FieldSpec {
  /** Field number as in the specification, e.g. `116` or `40ב`. */
  field: string;
  /** 1-based start position. */
  start: number;
  length: number;
  type: FieldType;
  description: string;
}

export type FieldValues = Record<string, string | number | undefined>;

export class FixedWidthError extends Error {}

/** Characters a text field may hold: Hebrew letters, digits, Latin and common punctuation. */
const TEXT_ALLOWED = /^[א-ת A-Z0-9.,'"()\-/&+:@_#]*$/;

/** Normalizes text for a fixed-width field: Latin to upper case, Hebrew final forms kept. */
export function normalizeFieldText(value: string): string {
  return value
    .normalize('NFC')
    .replace(/[֑-ׇ]/g, '') // niqqud and cantillation
    .replace(/[׳]/g, "'")
    .replace(/[״]/g, '"')
    .replace(/[–—־]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

/** Writes one numeric value; a negative number carries its minus sign in the first character. */
export function formatNumeric(value: string | number | undefined, spec: FieldSpec): string {
  if (value === undefined || value === '') return '0'.repeat(spec.length);
  if (typeof value === 'number') {
    if (!Number.isFinite(value))
      throw new FixedWidthError(`field ${spec.field}: not a finite number`);
    const whole = Math.round(value);
    const digits = String(Math.abs(whole));
    const width = whole < 0 ? spec.length - 1 : spec.length;
    if (digits.length > width) {
      throw new FixedWidthError(
        `field ${spec.field} (${spec.description}): ${value} does not fit ${spec.length} digits`,
      );
    }
    return (whole < 0 ? '-' : '') + digits.padStart(width, '0');
  }
  if (!/^\d*$/.test(value))
    throw new FixedWidthError(
      `field ${spec.field} (${spec.description}): "${value}" is not digits`,
    );
  if (value.length > spec.length) {
    throw new FixedWidthError(
      `field ${spec.field} (${spec.description}): "${value}" is longer than ${spec.length}`,
    );
  }
  return value.padStart(spec.length, '0');
}

const cannotHold = (value: string | number, spec: FieldSpec) =>
  new FixedWidthError(
    `field ${spec.field} (${spec.description}): "${value}" has characters the file cannot hold (Hebrew letters, Latin, digits and basic punctuation only)`,
  );

/**
 * Writes one text value, cut to the field's width. Text with Hebrew is written in visual order
 * (the order the characters stand in on the page, left to right) at the right end of the field, as
 * code page 862 files hold it; the digits and Latin words in it keep their own order. Other text
 * starts at the field's first position.
 */
export function formatText(value: string | number | undefined, spec: FieldSpec): string {
  if (value === undefined) return ' '.repeat(spec.length);
  const text = normalizeFieldText(String(value));
  if (!TEXT_ALLOWED.test(text)) throw cannotHold(value, spec);
  const cut = text.slice(0, spec.length).trimEnd();
  return hasRtl(cut)
    ? toVisual(cut, 'rtl').padStart(spec.length, ' ')
    : cut.padEnd(spec.length, ' ');
}

/** Writes a code whose characters have fixed places; blank without a value. */
export function formatCode(value: string | number | undefined, spec: FieldSpec): string {
  if (value === undefined || value === '') return ' '.repeat(spec.length);
  const text = String(value).toUpperCase();
  if (!TEXT_ALLOWED.test(text)) throw cannotHold(value, spec);
  if (text.length !== spec.length) {
    throw new FixedWidthError(
      `field ${spec.field} (${spec.description}): "${value}" is not ${spec.length} characters`,
    );
  }
  return text;
}

/** Checks that the specs cover positions 1…`length` exactly once, in order. */
export function checkLayout(specs: readonly FieldSpec[], length: number): void {
  let next = 1;
  for (const spec of specs) {
    if (spec.start !== next) {
      throw new FixedWidthError(
        `layout: field ${spec.field} starts at ${spec.start}, expected ${next}`,
      );
    }
    next += spec.length;
  }
  if (next !== length + 1)
    throw new FixedWidthError(`layout ends at ${next - 1}, expected ${length}`);
}

/** Builds one record from its field specs and values (by field number). */
export function writeRecord(specs: readonly FieldSpec[], values: FieldValues): string {
  return specs
    .map(spec => {
      const value = values[spec.field];
      switch (spec.type) {
        case 'N':
          return formatNumeric(value, spec);
        case 'NB':
          return value === undefined || value === ''
            ? ' '.repeat(spec.length)
            : formatNumeric(value, spec);
        case 'C':
          return formatCode(value, spec);
        case 'F':
          return ' '.repeat(spec.length);
        case 'FN':
          return '0'.repeat(spec.length);
        default:
          return formatText(value, spec);
      }
    })
    .join('');
}

/** Reads a field back from a record (for tests and checks). */
export function readField(record: string, spec: Pick<FieldSpec, 'start' | 'length'>): string {
  return record.slice(spec.start - 1, spec.start - 1 + spec.length);
}

const WINDOWS_1255_HEBREW_START = 0xe0;
const CP862_HEBREW_START = 0x80;

/**
 * Encodes a report file for upload, one byte per character. Hebrew letters map to code page 862
 * (0x80–0x9A), the "ASCII NEW CODE" that the Form 126 layout asks for, or to Windows-1255
 * (0xE0–0xFA); everything else must be ASCII.
 */
export function encodeReportFile(
  text: string,
  encoding: 'cp862' | 'windows-1255' = 'cp862',
): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes[i] = code;
    else if (code >= 0x05_d0 && code <= 0x05_ea) {
      bytes[i] =
        (encoding === 'cp862' ? CP862_HEBREW_START : WINDOWS_1255_HEBREW_START) + (code - 0x05_d0);
    } else {
      throw new FixedWidthError(
        `character U+${code.toString(16).toUpperCase().padStart(4, '0')} at ${i} cannot be encoded`,
      );
    }
  }
  return bytes;
}
