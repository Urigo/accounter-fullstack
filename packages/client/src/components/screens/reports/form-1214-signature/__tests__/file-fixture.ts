import { resolve } from 'node:path';
import type { FileRecord } from '../file-values.js';

/**
 * Invented form 1214 reports, generated as real transmission files with the package the server
 * uses. The generator is loaded by path at run time, so the client package gets no dependency on it
 * for the sake of its tests; `Generator` is the part of it they use.
 */

const PACKAGE = resolve(import.meta.dirname, '../../../../../../../opcn1214-generator');

type ReadField = {
  key: string;
  position: number;
  kind: string;
  nameHe: string;
  value: string | null;
};

type ReadRecord = {
  recordType: string;
  recordIndex: number;
  fields: ReadField[];
  codes: { code: string; value: number }[];
  countries: { country: string; nameHe: string | null; income: number }[];
};

type FieldDef = { key: string; position: number; length: number; kind: string };

type RecordDef = {
  fields: FieldDef[];
  codes: { code: string; kind: string; length: number }[];
  section?: { kind: string; start: number };
};

type Generator = {
  generate1214: (input: object, options: object) => { bytes: Uint8Array; fileName: string };
  read1214Records: (bytes: Uint8Array) => ReadRecord[];
  getLayout: (year: number) => { records: Record<string, RecordDef> };
};

const NUMBERS =
  /^(amount|amountX|amountX100|rateX100|percentX100|percentLiteral|num|count)$/;

/** As the server's `report1214FileRecords` names the kinds */
function kindOf(kind: string): FileRecord['fields'][number]['kind'] {
  if (NUMBERS.test(kind)) {
    return 'NUMBER';
  }
  return kind === 'date'
    ? 'DATE'
    : kind === 'flag'
      ? 'MARK'
      : kind === 'yesNo'
        ? 'YES_NO'
        : 'TEXT';
}

export type GeneratedFile = {
  year: number;
  /** The lines of the file, one per record, as text */
  lines: string[];
  records: FileRecord[];
  layout: Record<string, RecordDef>;
};

/** Generates the package's golden report `name` and reads it back, as the server does */
export async function generatedFile(name: string): Promise<GeneratedFile> {
  const generator = (await import(/* @vite-ignore */ `${PACKAGE}/src/index.ts`)) as Generator;
  const { input, options } = (await import(
    /* @vite-ignore */ `${PACKAGE}/tests/fixtures/golden/${name}.input.ts`
  )) as { input: { taxYear: number }; options: object };
  const { bytes } = generator.generate1214(input, options);
  return {
    year: input.taxYear,
    lines: new TextDecoder('windows-1255').decode(bytes).split('\r\n').slice(0, -1),
    records: generator.read1214Records(bytes).map(record => ({
      ...record,
      fields: record.fields.map(({ nameHe, kind, ...field }) => ({
        ...field,
        kind: kindOf(kind),
        label: nameHe,
      })),
      countries: record.countries.map(({ nameHe, ...country }) => ({ ...country, name: nameHe })),
    })),
    layout: generator.getLayout(input.taxYear).records,
  };
}
