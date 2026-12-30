import { formatFileNumber, formatFormDate } from '../tax-form-print-kit/index.js';

/**
 * What the sheets print: the records of the transmission file, as the server read them back from
 * its bytes. Nothing here computes a figure; a value is only laid out for reading.
 */
export type FileField = {
  readonly key: string;
  readonly position: number;
  readonly kind: 'TEXT' | 'NUMBER' | 'DATE' | 'MARK' | 'YES_NO';
  readonly label: string;
  readonly value: string | null | undefined;
};

export type FileRecord = {
  readonly recordType: string;
  readonly recordIndex: number;
  readonly fields: readonly FileField[];
  readonly codes: readonly { readonly code: string; readonly value: number }[];
  readonly countries: readonly {
    readonly country: string;
    readonly name: string | null | undefined;
    readonly income: number;
  }[];
};

/** The record of the form itself */
export const FORM_RECORD = '1000';

/** The `data-file` of a printed value: which field or code of which record it is */
export function fieldRef(record: FileRecord, key: string): string {
  return `${record.recordType}:${record.recordIndex}:${key}`;
}

export function codeRef(record: FileRecord, code: string): string {
  return `${record.recordType}:${record.recordIndex}:#${code}`;
}

export function countryRef(record: FileRecord, country: string): string {
  return `${record.recordType}:${record.recordIndex}:@${country}`;
}

export function findField(record: FileRecord, key: string): FileField | undefined {
  return record.fields.find(field => field.key === key);
}

/** The value as the file has it; null when the file leaves the field empty */
export function fieldValue(record: FileRecord, key: string): string | null {
  return findField(record, key)?.value ?? null;
}

export function codeValue(record: FileRecord, code: string): number | null {
  return record.codes.find(entry => entry.code === code)?.value ?? null;
}

/** A field's value as text to read, by its kind; empty when the file leaves it empty */
export function fieldText(field: FileField | undefined): string {
  if (field?.value == null) {
    return '';
  }
  switch (field.kind) {
    case 'NUMBER':
      return formatFileNumber(Number(field.value));
    case 'DATE':
      return formatFormDate(field.value);
    case 'MARK':
      return '✓';
    case 'YES_NO':
      return field.value === '1' ? 'כן' : 'לא';
    default:
      return field.value;
  }
}

/** Code 278 holds the bank (2 digits) and the branch (3), as one number */
export function bankAndBranch(value: number | null): { bank: string; branch: string } {
  if (value === null) {
    return { bank: '', branch: '' };
  }
  const digits = String(value).padStart(5, '0');
  return { bank: digits.slice(0, -3), branch: digits.slice(-3) };
}
