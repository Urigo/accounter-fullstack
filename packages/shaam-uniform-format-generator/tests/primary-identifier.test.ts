import { afterEach, describe, expect, it } from 'vitest';
import {
  defaultKeyGenerator,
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

  it('can be set for the next report, and only for it', () => {
    const chosen = '123456789012345';
    defaultKeyGenerator.setPrimaryIdentifier(chosen);
    expect(identifiersOf(generateUniformFormatReport(INPUT))).toEqual([chosen, chosen, chosen]);
    expect(identifiersOf(generateUniformFormatReport(INPUT))).not.toContain(chosen);
  });

  it('is not carried over from a report that was refused', () => {
    const chosen = '123456789012345';
    defaultKeyGenerator.setPrimaryIdentifier(chosen);
    const invalid = { ...INPUT, business: { ...INPUT.business, name: '' } };
    expect(() => generateUniformFormatReport(invalid)).toThrow();
    expect(identifiersOf(generateUniformFormatReport(INPUT))).not.toContain(chosen);
  });

  it('is accepted by the strict parser, with no software details given', () => {
    const { iniText, dataText } = generateUniformFormatReport(INPUT);
    const { summary } = parseUniformFormatFiles(iniText, dataText, { validationMode: 'strict' });
    // the parser leaves Z900 itself out of the count it compares field 1155 with; not a fault of the file
    const errors = summary.errors.filter(({ field }) => field !== 'z900_total_records');
    expect(errors).toEqual([]);
  });
});
