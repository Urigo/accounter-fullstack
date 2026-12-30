/**
 * The sign of an account's opening balance (B110 field 1414, columns 278-292): "+" for a debit
 * balance, "-" for a credit balance, and zero is written as "+" (SHAAM 1.31, section 4.7 and
 * general instruction 11).
 */

import { describe, expect, it } from 'vitest';
import { generateUniformFormatReport } from '../src/api/generate-report.js';
import { parseUniformFormatFiles } from '../src/api/parse-files.js';
import type { ReportInput } from '../src/types/index.js';

const input: ReportInput = {
  business: {
    businessId: '1',
    name: 'Example Ltd',
    taxId: '123456789',
    reportingPeriod: { startDate: '2025-01-01', endDate: '2025-12-31' },
  },
  documents: [],
  journalEntries: [],
  accounts: [
    {
      id: 'DEBIT',
      name: 'Account with a debit balance',
      sortCode: { key: '100', name: 'Assets' },
      accountOpeningBalance: 1234.56,
    },
    {
      id: 'CREDIT',
      name: 'Account with a credit balance',
      sortCode: { key: '300', name: 'Liabilities' },
      accountOpeningBalance: -1234.56,
    },
    {
      id: 'ZERO',
      name: 'Account with no balance',
      sortCode: { key: '200', name: 'Other' },
      accountOpeningBalance: 0,
    },
  ],
  inventory: [],
};

describe('B110 opening balance sign', () => {
  const report = generateUniformFormatReport(input, { fileNameBase: 'sign' });

  const openingField = (accountKey: string) => {
    const line = report.dataText
      .split('\r\n')
      .find(l => l.startsWith('B110') && l.slice(22, 37).trim() === accountKey);
    if (!line) {
      throw new Error(`no B110 line for ${accountKey}`);
    }
    return line.slice(277, 292);
  };

  it('writes a debit balance with "+" and a credit balance with "-"', () => {
    expect(openingField('DEBIT')).toBe('+00000000123456');
    expect(openingField('CREDIT')).toBe('-00000000123456');
  });

  it('writes zero with "+"', () => {
    expect(openingField('ZERO')).toBe('+00000000000000');
  });

  it('reads the same signed balances back', () => {
    const parsed = parseUniformFormatFiles(report.iniText, report.dataText);
    const byId = Object.fromEntries(
      parsed.data.accounts.map(account => [account.id, account.accountOpeningBalance]),
    );
    expect(byId).toEqual({ DEBIT: 1234.56, CREDIT: -1234.56, ZERO: 0 });
  });
});
