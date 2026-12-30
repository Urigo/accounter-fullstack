/** read1214Records (SPEC §6.1): what each record of a file holds, field by field, with its labels. */
import { decodeRecord } from '../codec/record.js';
import type { Primitive } from '../codec/types.js';
import { Opcn1214InternalError } from '../errors.js';
import { parseLines } from '../file/parse.js';
import { splitFile } from '../file/split.js';
import { countryKey } from '../layout/countries.js';
import type { CodeKind, FieldKind, RecordDef, RecordType, YearLayout } from '../layout/types.js';
import type { NormalizedRecord } from '../model/normalized.js';
import type { ParseOptions } from '../model/options.js';

/** A header field of a record, as the file holds it. */
export interface FileRecordField {
  /** Canonical key (SPEC §7.3), e.g. `company.fileNumber`. */
  key: string;
  /** 1-based start position in the record. */
  position: number;
  kind: FieldKind;
  /** The field's Hebrew name in the SHAAM specification. */
  nameHe: string;
  /**
   * The value: text as written without its padding, a date as `YYYY-MM-DD`, a number in its natural
   * unit (`10.23` for a field stored ×100), a flag as `1`, a yes/no as `1` or `2`. `null` when the
   * file leaves the field empty.
   */
  value: string | null;
}

/** A code-amount pair of a record, in the file's order. */
export interface FileRecordCode {
  code: string;
  kind: CodeKind;
  /** In the code's natural unit (`23` for a rate stored as 2300). */
  value: number;
}

/** A country-amount pair of a 2200 record. */
export interface FileRecordCountry {
  country: string;
  /** The country's Hebrew name; `null` for a code the layout does not list. */
  nameHe: string | null;
  income: number;
}

/** One record of a file. */
export interface FileRecord {
  recordType: RecordType;
  /** 0-based among the records of its type. */
  recordIndex: number;
  /** Every header field of the record, fillers left out, in position order. */
  fields: FileRecordField[];
  codes: FileRecordCode[];
  countries: FileRecordCountry[];
}

function fieldText(value: Primitive): string | null {
  if (value === undefined) {
    return null;
  }
  if (typeof value === 'boolean') {
    return value ? '1' : '2';
  }
  return String(value);
}

function toFileRecord(layout: YearLayout, def: RecordDef, record: NormalizedRecord): FileRecord {
  return {
    recordType: record.recordType,
    recordIndex: record.index,
    fields: def.fields
      .filter(field => field.kind !== 'filler')
      .map(field => ({
        key: field.key,
        position: field.position,
        kind: field.kind,
        nameHe: field.nameHe,
        value: fieldText(record.values[field.key]),
      })),
    codes: [...record.codes].map(([code, value]) => {
      const codeDef = def.codes.find(candidate => candidate.code === code);
      if (!codeDef) {
        throw new Opcn1214InternalError(`Record ${def.type} has no code ${code}`);
      }
      return { code, kind: codeDef.kind, value };
    }),
    countries: record.countries.map(({ country, income }) => ({
      country,
      nameHe: layout.countries.get(countryKey(country)) ?? null,
      income,
    })),
  };
}

/**
 * Reads a single-report file record by record, the closing 9999 record included, with the name of
 * every field: for a reader that shows what a file holds, such as a printed copy of it. Nothing is
 * computed, so what it returns is what was transmitted. Throws as parse1214 does.
 */
export function read1214Records(
  content: string | Uint8Array,
  options?: ParseOptions,
): FileRecord[] {
  const lines = splitFile(content, options);
  const { layout, records } = parseLines(lines);
  // parseLines checked that the 9999 record is there and is the last one
  const control = lines.at(-1);
  if (!control) {
    throw new Opcn1214InternalError('A parsed file has no lines');
  }
  return [...records, decodeRecord(layout.records['9999'], control.text, 0)].map(record =>
    toFileRecord(layout, layout.records[record.recordType], record),
  );
}
