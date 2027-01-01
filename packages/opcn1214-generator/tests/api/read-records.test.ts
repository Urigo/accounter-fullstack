import { readdirSync, readFileSync } from 'node:fs';
import { getLayout, Opcn1214ParseError, read1214Records } from '../../src/index.js';
import type { FileRecordField } from '../../src/index.js';

const GOLDEN = new URL('../fixtures/golden/', import.meta.url);
/** Every golden single-report file */
const FILES = readdirSync(GOLDEN).filter(
  name => name.endsWith('.opcn') && !name.startsWith('batch'),
);

/** Digits written per unit: the kinds stored ×100 */
const SCALE: Partial<Record<string, number>> = {
  amountX100: 100,
  rateX100: 100,
  percentX100: 100,
};
const TEXT_KINDS = new Set(['text', 'hebrewText']);
const DIGIT_KINDS = new Set(['id9', 'shareholderId', 'digits']);

/**
 * Compares a value with the raw characters of its field, without the package's codecs, so a value
 * the decoder gets wrong is not compared with itself.
 */
function expectWritten(field: FileRecordField, raw: string): void {
  const where = `${field.key} @${field.position}`;
  const text = raw.trim();
  if (field.value === null) {
    // an empty field is written as blanks or zeros
    expect(text.replaceAll('0', ''), where).toBe('');
  } else if (field.kind === 'date') {
    expect(text.split('/').reverse().join('-'), where).toBe(field.value);
  } else if (TEXT_KINDS.has(field.kind) || DIGIT_KINDS.has(field.kind)) {
    expect(field.value.trim(), where).toBe(text);
  } else if (field.kind === 'phonePrefix') {
    // a 2-digit prefix is written zero-padded to 3
    expect(field.value.padStart(3, '0'), where).toBe(text.padStart(3, '0'));
  } else {
    expect(Number(text), where).toBeCloseTo(Number(field.value) * (SCALE[field.kind] ?? 1), 6);
  }
}

describe('read1214Records', () => {
  it('covers the golden files', () => {
    expect(FILES.length).toBeGreaterThan(10);
  });

  it.each(FILES)('%s: returns every field, code and country as the file holds them', name => {
    const bytes = readFileSync(new URL(name, GOLDEN));
    const lines = new TextDecoder('windows-1255').decode(bytes).split('\r\n').slice(0, -1);
    const records = read1214Records(bytes);
    const layout = getLayout(Number(lines[0]?.slice(145, 149)));

    expect(records.map(record => record.recordType)).toEqual(lines.map(line => line.slice(4, 8)));
    for (const [index, record] of records.entries()) {
      const line = lines[index] ?? '';
      const def = layout.records[record.recordType];
      const written = def.fields.filter(field => field.kind !== 'filler');
      expect(record.fields.map(field => field.position)).toEqual(
        written.map(field => field.position),
      );
      for (const [at, field] of record.fields.entries()) {
        const { position, length, nameHe } = written[at]!;
        expect(field.nameHe).toBe(nameHe);
        expectWritten(field, line.slice(position - 1, position - 1 + length));
      }

      if (def.section?.kind === 'codeAmount') {
        let offset = def.section.start - 1;
        for (const { code, kind, value } of record.codes) {
          expect(line.slice(offset, offset + 3)).toBe(code);
          const { length } = def.codes.find(candidate => candidate.code === code)!;
          const raw = line.slice(offset + 3, offset + 3 + length);
          expect(Number(raw), `code ${code}`).toBeCloseTo(value * (SCALE[kind] ?? 1), 6);
          offset += 3 + length;
        }
        // nothing is written after the last code that was returned
        expect(line.slice(offset).replaceAll('0', '')).toBe('');
      } else {
        expect(record.codes).toEqual([]);
      }
      expect(record.countries.length > 0).toBe(record.recordType === '2200');
    }
  });

  it('names the countries of a 2200 record', () => {
    const records = read1214Records(readFileSync(new URL('foreign.opcn', GOLDEN)));
    const countries = records.flatMap(record => record.countries);
    expect(countries.length).toBeGreaterThan(0);
    expect(countries.every(country => country.nameHe)).toBe(true);
  });

  it('throws for a file that is not a report', () => {
    expect(() => read1214Records('not an OPCN file\r\n')).toThrow(Opcn1214ParseError);
  });
});
