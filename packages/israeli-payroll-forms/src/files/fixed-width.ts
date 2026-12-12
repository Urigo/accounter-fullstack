/**
 * Fixed-width record writing for the Tax Authority's report files.
 */

/** `N` numeric (zero-padded), `A`/`AN` text (space-padded), `F` filler (spaces). */
export type FieldType = 'N' | 'A' | 'AN' | 'F';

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

/**
 * Writes one text value in logical order from the field's first position, padded with spaces, cut
 * to the field's width.
 */
export function formatText(value: string | number | undefined, spec: FieldSpec): string {
  if (value === undefined) return ' '.repeat(spec.length);
  // A value already laid out to the field's width (e.g. a house number ` 0012`) keeps its leading
  // spaces; anything else is trimmed and written from the field's first position.
  const raw = String(value);
  const leading = raw.length === spec.length ? (/^ +/.exec(raw)?.[0] ?? '') : '';
  const text = leading + normalizeFieldText(raw);
  if (!TEXT_ALLOWED.test(text)) {
    throw new FixedWidthError(
      `field ${spec.field} (${spec.description}): "${value}" has characters the file cannot hold (Hebrew letters, Latin, digits and basic punctuation only)`,
    );
  }
  return text.slice(0, spec.length).padEnd(spec.length, ' ');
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
        case 'F':
          return ' '.repeat(spec.length);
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
 * Encodes a report file for upload. Hebrew letters map to Windows-1255 (0xE0–0xFA) or to code page
 * 862, "ASCII NEW CODE" (0x80–0x9A); everything else must be ASCII.
 */
export function encodeReportFile(
  text: string,
  encoding: 'windows-1255' | 'cp862' = 'windows-1255',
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
