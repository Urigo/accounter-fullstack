import { describe, expect, it } from 'vitest';
import {
  changeKindCounts,
  describeValueDateRestatement,
  needsLedgerAttention,
  swiftStatusChange,
} from '../lib/change-kinds.js';
import type { ChangedTransaction } from '../lib/ws.js';

const valueDate = (ledgerBuilt: boolean, inLockedPeriod: boolean): ChangedTransaction => ({
  id: 'v',
  changedFields: [{ field: 'value_date', oldValue: '2026-11-10', newValue: '2026-11-12' }],
  valueDateRestatement: {
    oldValueDate: '2026-11-10',
    newValueDate: '2026-11-12',
    ledgerBuilt,
    inLockedPeriod,
  },
});
const transfer = (to: string): ChangedTransaction => ({
  id: 't',
  changedFields: [{ field: 'swift_status_code', oldValue: '0W', newValue: to }],
});
const other: ChangedTransaction = {
  id: 'o',
  changedFields: [{ field: 'description', oldValue: 'A', newValue: 'B' }],
};

describe('change kinds', () => {
  it('needs attention only when a restated value date reaches a built or locked ledger', () => {
    expect(needsLedgerAttention(valueDate(true, false))).toBe(true);
    expect(needsLedgerAttention(valueDate(false, true))).toBe(true);
    expect(needsLedgerAttention(valueDate(false, false))).toBe(false);
    expect(needsLedgerAttention(other)).toBe(false);
  });

  it('says what moved and why it matters', () => {
    expect(describeValueDateRestatement(valueDate(true, true))).toBe(
      'Value date moved from 2026-11-10 to 2026-11-12; the ledger was built with the old date and the period is locked.',
    );
  });

  it('tells a transfer status change in words, and marks a cancellation', () => {
    expect(swiftStatusChange(transfer('0Y'))).toEqual({
      from: 'pending',
      to: 'done',
      cancelled: false,
    });
    expect(swiftStatusChange(transfer('1C'))?.cancelled).toBe(true);
    expect(swiftStatusChange(other)).toBe(null);
  });

  it('counts the rows of each kind', () => {
    expect(changeKindCounts([valueDate(true, false), transfer('0Y'), other, other])).toEqual({
      valueDate: 1,
      transferStatus: 1,
      other: 2,
    });
  });
});
