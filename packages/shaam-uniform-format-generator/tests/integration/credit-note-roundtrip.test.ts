import { describe, expect, it } from 'vitest';
import { generateUniformFormatReport } from '../../src/api/generate-report.js';
import { parseUniformFormatFiles } from '../../src/api/parse-files.js';

const BUSINESS = {
  businessId: '12345',
  name: 'Example Ltd',
  taxId: '123456789',
  reportingPeriod: { startDate: '2023-01-01', endDate: '2023-12-31' },
};

describe('uniform format round-trip (#4968)', () => {
  it('round-trips a negative credit-note amount and passes strict cross-validation', () => {
    const report = generateUniformFormatReport(
      {
        business: BUSINESS,
        documents: [{ id: 'CN-1', type: '330', date: '2023-06-15', amount: -100 }],
        journalEntries: [{ id: 'JE-1', date: '2023-06-15', amount: -100, accountId: '1100' }],
        accounts: [
          {
            id: '1100',
            name: 'Revenue',
            sortCode: { key: '400' },
            accountOpeningBalance: 0,
          },
        ],
        inventory: [],
      },
      { validationMode: 'fail-fast' },
    );

    const parsed = parseUniformFormatFiles(report.iniText, report.dataText, {
      validationMode: 'strict',
    });

    expect(parsed.summary.errors).toEqual([]);
    expect(parsed.summary.crossValidationPassed).toBe(true);
    expect(parsed.data.documents).toHaveLength(1);
    expect(parsed.data.documents[0]?.amount).toBe(-100);
    expect(parsed.data.documents[0]?.type).toBe('330');
    expect(parsed.data.journalEntries).toHaveLength(1);
    expect(parsed.data.journalEntries[0]?.amount).toBe(-100);
  });

  it('passes strict cross-validation for a positive invoice report', () => {
    const report = generateUniformFormatReport({
      business: BUSINESS,
      documents: [{ id: 'INV-1', type: '305', date: '2023-06-15', amount: 100 }],
      journalEntries: [],
      accounts: [],
      inventory: [],
    });

    const parsed = parseUniformFormatFiles(report.iniText, report.dataText, {
      validationMode: 'strict',
    });

    expect(parsed.summary.errors).toEqual([]);
    expect(parsed.summary.crossValidationPassed).toBe(true);
    expect(parsed.data.documents).toHaveLength(1);
    expect(parsed.data.documents[0]?.amount).toBe(100);
  });
});
