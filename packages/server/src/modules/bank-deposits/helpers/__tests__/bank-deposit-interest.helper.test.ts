import { describe, expect, it } from 'vitest';
import { depositEventKey, identifyInterestTransactionIds } from '../bank-deposit-interest.helper.js';

// All ids, references and amounts are made up.

type Row = {
  id: string;
  charge_id: string | null;
  amount: number;
  source_reference?: string | null;
  debit_date?: string | null;
  event_date?: string | null;
};

function interestIds(rows: Row[]) {
  return [
    ...identifyInterestTransactionIds(rows, {
      getId: r => r.id,
      getChargeId: r => r.charge_id,
      getAmount: r => r.amount,
      getEventKey: depositEventKey,
    }),
  ].sort();
}

describe('identifyInterestTransactionIds', () => {
  it('takes the smaller line of a single-event charge as interest', () => {
    expect(
      interestIds([
        { id: 'w', charge_id: 'c', amount: 1000, source_reference: '11' },
        { id: 'wi', charge_id: 'c', amount: 2, source_reference: '11' },
      ]),
    ).toEqual(['wi']);
  });

  it('keeps every principal movement of a charge that holds several events', () => {
    expect(
      interestIds([
        { id: 'top-up', charge_id: 'c', amount: -300, source_reference: '10' },
        { id: 'w1', charge_id: 'c', amount: 40, source_reference: '11' },
        { id: 'w1i', charge_id: 'c', amount: 0.01, source_reference: '11' },
        { id: 'w2', charge_id: 'c', amount: 5000, source_reference: '12' },
        { id: 'w2i', charge_id: 'c', amount: 3, source_reference: '12' },
      ]),
    ).toEqual(['w1i', 'w2i']);
  });

  it('groups by the day the money moved when the bank gives no reference', () => {
    expect(
      interestIds([
        { id: 'w1', charge_id: 'c', amount: 40, debit_date: '2025-01-02' },
        { id: 'w1i', charge_id: 'c', amount: 1, event_date: '2025-01-02' },
        { id: 'w2', charge_id: 'c', amount: 700, source_reference: ' ', debit_date: '2025-01-09' },
      ]),
    ).toEqual(['w1i']);
  });

  it('does not mix the events of different charges that share a reference', () => {
    expect(
      interestIds([
        { id: 'a', charge_id: 'c1', amount: 100, source_reference: '11' },
        { id: 'b', charge_id: 'c2', amount: 5, source_reference: '11' },
        { id: 'unassigned', charge_id: null, amount: 1, source_reference: '11' },
      ]),
    ).toEqual([]);
  });

  it('treats the whole charge as one event without an event key', () => {
    const ids = identifyInterestTransactionIds(
      [
        { id: 'a', charge_id: 'c', amount: 100 },
        { id: 'b', charge_id: 'c', amount: -60 },
        { id: 'c', charge_id: 'c', amount: 1 },
      ],
      { getId: r => r.id, getChargeId: r => r.charge_id, getAmount: r => r.amount },
    );
    expect([...ids].sort()).toEqual(['b', 'c']);
  });
});
