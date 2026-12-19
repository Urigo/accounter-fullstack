import { describe, expect, it } from 'vitest';
import { allocationProblem, needsVatNumber } from '../records-section/record-columns.js';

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
