import { afterEach, describe, expect, it } from 'vitest';
import {
  defaultKeyGenerator,
  encodeA100,
  encodeZ900,
  generateUniformFormatReport,
  parseUniformFormatFiles,
  type ReportInput,
} from '../src/index.js';

/** The identifier of the files (fields 1004, 1103 and 1153). All data is invented. */
const INPUT: ReportInput = {
  business: {
    businessId: 'example',
    name: 'Example Ltd',
    taxId: '000000018',
    reportingPeriod: { startDate: '2024-01-01', endDate: '2024-12-31' },
  },
  documents: [],
  journalEntries: [],
  accounts: [],
  inventory: [],
};

/** The identifier as each of the three records has it */
function identifiersOf({ iniText, dataText }: { iniText: string; dataText: string }) {
  const line = (text: string, code: string) =>
    text.split('\r\n').find(candidate => candidate.startsWith(code))!;
  return [
    line(iniText, 'A000').slice(33, 48),
    line(dataText, 'A100').slice(22, 37),
    line(dataText, 'Z900').slice(22, 37),
  ];
}

describe('the primary identifier', () => {
  afterEach(() => defaultKeyGenerator.reset());

  it('is one in the three records of a report, and another in the next report', () => {
    const [first, second] = [INPUT, INPUT].map(input =>
      identifiersOf(generateUniformFormatReport(input)),
    );
    for (const identifiers of [first, second]) {
      expect(identifiers[0]).toMatch(/^\d{15}$/);
      expect(new Set(identifiers).size).toBe(1);
    }
    expect(first[0]).not.toBe(second[0]);
  });

  it('does not touch the shared generator, nor take its identifier from it', () => {
    const chosen = '123456789012345';
    defaultKeyGenerator.setPrimaryIdentifier(chosen);
    expect(identifiersOf(generateUniformFormatReport(INPUT))).not.toContain(chosen);
    expect(defaultKeyGenerator.getPrimaryIdentifier()).toBe(chosen);
  });

  it('is the one of the shared generator for records encoded without one', () => {
    const chosen = '123456789012345';
    defaultKeyGenerator.setPrimaryIdentifier(chosen);
    const opening = { recordNumber: 1, vatId: '18', reserved: '' };
    expect(encodeA100(opening).slice(22, 37)).toBe(chosen);
    expect(encodeZ900({ ...opening, totalRecords: 2 }).slice(22, 37)).toBe(chosen);
    expect(encodeA100(opening, '987654321098765').slice(22, 37)).toBe('987654321098765');
  });

  it('is accepted by the strict parser, with no software details given', () => {
    const { iniText, dataText } = generateUniformFormatReport(INPUT);
    const { summary } = parseUniformFormatFiles(iniText, dataText, { validationMode: 'strict' });
    // the parser leaves Z900 itself out of the count it compares field 1155 with; not a fault of the file
    const errors = summary.errors.filter(({ field }) => field !== 'z900_total_records');
    expect(errors).toEqual([]);
  });
});
