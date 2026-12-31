import { describe, expect, it } from 'vitest';
import type { ChangedTransaction } from '../../shared/ws-protocol.js';
import {
  describeValueDateRestatement,
  needsLedgerAttention,
  swiftStatusChange,
} from '../lib/change-kinds.js';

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
      'Value date moved from 10 Nov 2026 to 12 Nov 2026; the ledger was built with the old date and the period is locked.',
    );
    expect(describeValueDateRestatement(valueDate(false, false))).toBe(
      'Value date moved from 10 Nov 2026 to 12 Nov 2026.',
    );
    expect(describeValueDateRestatement(other)).toBe('');
  });

  it('tells a change of a transfer’s status in words, and marks how it ended', () => {
    expect(swiftStatusChange(transfer('0Y'))).toEqual({
      from: 'pending',
      to: 'done',
      done: true,
      cancelled: false,
    });
    expect(swiftStatusChange(transfer('1C'))).toMatchObject({ done: false, cancelled: true });
    // A code nobody has seen yet is shown as it is.
    expect(swiftStatusChange(transfer('9Z'))).toMatchObject({ to: '9Z', done: false });
    expect(swiftStatusChange(other)).toBeNull();
  });
});
