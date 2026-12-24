import { describe, expect, it } from 'vitest';
import {
  allocationProblem,
  documentVatInShekels,
  needsVatNumber,
} from '../records-section/record-columns.js';

describe('VAT report record warnings', () => {
  it('flags a regular input invoice without a VAT number, and nothing else', () => {
    expect(needsVatNumber({ recordType: 'T', vatNumber: null })).toBe(true);
    expect(needsVatNumber({ recordType: 'T', vatNumber: '123456789' })).toBe(false);
    // Petty cash and imports are filed without the supplier's VAT number.
    expect(needsVatNumber({ recordType: 'K', vatNumber: null })).toBe(false);
    expect(needsVatNumber({ recordType: 'R', vatNumber: null })).toBe(false);
  });

  it("reports the server's allocation check only when it failed", () => {
    const withCheck = (isValid: boolean, message: string | null) =>
      ({
        document: { validation: { allocationValidation: { isValid, message } } },
      }) as Parameters<typeof allocationProblem>[0];

    expect(allocationProblem(withCheck(true, null))).toBeNull();
    expect(allocationProblem(withCheck(false, 'Allocation number required above ₪10,000'))).toBe(
      'Allocation number required above ₪10,000',
    );
    expect(allocationProblem(withCheck(false, null))).toBe('Allocation number missing');
    expect(allocationProblem({ document: null } as Parameters<typeof allocationProblem>[0])).toBeNull();
  });
});

describe('VAT report document VAT in shekels', () => {
  const amount = (raw: number, symbol: string) => ({ raw, formatted: `${symbol} ${raw}` });

  it('shows the VAT of a shekel document as the server sends it', () => {
    expect(
      documentVatInShekels({
        localVat: amount(17, '₪'),
        foreignVat: null,
        foreignVatAfterDeduction: amount(17, '₪'),
        localVatAfterDeduction: amount(17, '₪'),
      }),
    ).toEqual({ raw: 17, formatted: '₪ 17', foreign: null });
  });

  it('converts the VAT of a foreign-currency document and keeps the original as a hint', () => {
    // The reported bug: the server sends no `localVat` for a document in another currency, so the
    // column was empty although VAT was filed for the row.
    expect(
      documentVatInShekels({
        localVat: null,
        foreignVat: amount(100, '$'),
        foreignVatAfterDeduction: amount(100, '$'),
        localVatAfterDeduction: amount(365, '₪'),
      }),
    ).toEqual({ raw: 365, formatted: '₪ 365.00', foreign: '$ 100' });
  });

  it('converts the whole VAT, not the deductible part, on a property charge', () => {
    // Two thirds of the VAT is deductible: $ 100 of $ 150, at 3.65 shekels to the dollar.
    expect(
      documentVatInShekels({
        localVat: null,
        foreignVat: amount(150, '$'),
        foreignVatAfterDeduction: amount(100, '$'),
        localVatAfterDeduction: amount(365, '₪'),
      }),
    ).toEqual({ raw: 547.5, formatted: '₪ 547.50', foreign: '$ 150' });
  });

  it('shows nothing for a document without VAT', () => {
    expect(
      documentVatInShekels({
        localVat: null,
        foreignVat: null,
        foreignVatAfterDeduction: null,
        localVatAfterDeduction: null,
      }),
    ).toBeNull();
  });
});
