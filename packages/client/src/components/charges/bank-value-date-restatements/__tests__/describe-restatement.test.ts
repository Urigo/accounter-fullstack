import { describe, expect, it } from 'vitest';
import { describeRestatement } from '../index.js';

describe('describeRestatement', () => {
  const dates = { oldValueDate: '2026-11-10', newValueDate: '2026-11-12' };

  it('asks for a regenerated ledger when the ledger was built with the old date', () => {
    expect(describeRestatement({ ...dates, ledgerBuilt: true, inLockedPeriod: false })).toBe(
      'The bank moved a value date from 2026-11-10 to 2026-11-12. The ledger was built with the old date: regenerate it.',
    );
  });

  it('says the ledger was left alone in a locked period', () => {
    expect(describeRestatement({ ...dates, ledgerBuilt: false, inLockedPeriod: true })).toBe(
      'The bank moved a value date from 2026-11-10 to 2026-11-12, in the locked period. The ledger was not changed.',
    );
  });
});
