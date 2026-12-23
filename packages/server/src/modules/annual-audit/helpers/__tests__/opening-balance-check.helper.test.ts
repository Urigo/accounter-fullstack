import { describe, expect, it } from 'vitest';
import {
  compareOpeningBalances,
  readDifferenceExplanations,
  toDebitPositive,
  type DifferenceExplanation,
} from '../opening-balance-check.helper.js';

const map = (entries: Record<string, number>) => new Map(Object.entries(entries));
const noExplanations = new Map<string, DifferenceExplanation>();

describe('compareOpeningBalances', () => {
  it('finds nothing when the books agree with the signed-off figures', () => {
    const result = compareOpeningBalances({
      books: map({ bank: 1000, supplier: -400, revenue: -600 }),
      signedOff: map({ bank: 1000, supplier: -400, revenue: -600 }),
      explanations: noExplanations,
    });

    expect(result).toEqual({ comparedCount: 3, differences: [], unexplainedCount: 0 });
  });

  it('ignores agorot rounding', () => {
    const result = compareOpeningBalances({
      books: map({ bank: 1000.004 }),
      signedOff: map({ bank: 1000 }),
      explanations: noExplanations,
    });

    expect(result.differences).toEqual([]);
  });

  it('lists each account that differs, largest first, with an account missing on one side as zero', () => {
    const result = compareOpeningBalances({
      books: map({ bank: 1000, supplier: -450, adjustment: 75, zero: 0 }),
      signedOff: map({ bank: 1000, supplier: -400, auditOnly: -2000 }),
      explanations: noExplanations,
    });

    expect(result.comparedCount).toBe(4);
    expect(result.unexplainedCount).toBe(3);
    expect(
      result.differences.map(({ entityId, books, signedOff, difference }) => ({
        entityId,
        books,
        signedOff,
        difference,
      })),
    ).toEqual([
      { entityId: 'auditOnly', books: 0, signedOff: -2000, difference: 2000 },
      { entityId: 'adjustment', books: 75, signedOff: 0, difference: 75 },
      { entityId: 'supplier', books: -450, signedOff: -400, difference: -50 },
    ]);
  });

  it('counts an explanation only for the difference it was written for', () => {
    const explanations = new Map<string, DifferenceExplanation>([
      ['supplier', { text: 'Invoice booked after the audit', difference: -50 }],
      ['adjustment', { text: 'Written for an older difference', difference: 40 }],
    ]);
    const result = compareOpeningBalances({
      books: map({ supplier: -450, adjustment: 75 }),
      signedOff: map({ supplier: -400 }),
      explanations,
    });

    const byId = new Map(result.differences.map(d => [d.entityId, d]));
    expect(byId.get('supplier')?.isExplained).toBe(true);
    expect(byId.get('adjustment')?.isExplained).toBe(false);
    expect(byId.get('adjustment')?.explanation?.text).toBe('Written for an older difference');
    expect(result.unexplainedCount).toBe(1);
  });
});

describe('readDifferenceExplanations', () => {
  it('reads the explanations of the step 3 evidence and skips malformed ones', () => {
    const explanations = readDifferenceExplanations({
      other: 'kept apart',
      differenceExplanations: {
        a: { text: 'Auditor adjustment', difference: 12.5 },
        blank: { text: '  ', difference: 1 },
        noAmount: { text: 'x' },
        notAnObject: 'x',
      },
    });

    expect([...explanations]).toEqual([['a', { text: 'Auditor adjustment', difference: 12.5 }]]);
  });

  it.each([null, undefined, 'text', [], {}, { differenceExplanations: [] }])(
    'is empty for %j',
    evidence => {
      expect(readDifferenceExplanations(evidence).size).toBe(0);
    },
  );
});

describe('toDebitPositive', () => {
  it('flips the ledger sign and rounds to agorot', () => {
    expect(toDebitPositive(1234.567)).toBe(-1234.57);
    expect(toDebitPositive(-10)).toBe(10);
    expect(Object.is(toDebitPositive(0), 0)).toBe(true);
  });
});
