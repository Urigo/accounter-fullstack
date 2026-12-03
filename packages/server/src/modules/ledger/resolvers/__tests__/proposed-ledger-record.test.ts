import { describe, expect, it } from 'vitest';
import { EMPTY_UUID } from '../../../../shared/constants.js';
import { ledgerResolvers } from '../ledger.resolver.js';

/**
 * `ProposedLedgerRecord`: a ledger record as generating the charge's ledger again would write it.
 * The generation hands these over in the shape of stored records, carrying the id of the record
 * each would replace, or the all-zero id for one that would be added. The type gives that id a
 * name of its own and has no `id`, so a client that files objects by id keeps them apart from the
 * stored records.
 */

type FieldResolver = (record: Record<string, unknown>) => unknown;

const proposed = ledgerResolvers.ProposedLedgerRecord as unknown as Record<string, FieldResolver>;
const stored = ledgerResolvers.LedgerRecord as unknown as Record<string, FieldResolver>;

const row = (overrides: Record<string, unknown> = {}) => ({
  id: '11111111-1111-4111-8111-111111111111',
  description: 'Rent',
  reference1: 'INV-7',
  invoice_date: new Date('2025-01-02'),
  value_date: new Date('2025-01-03'),
  debit_foreign_amount1: null,
  ...overrides,
});

describe('ProposedLedgerRecord', () => {
  it('names the stored record it would replace', () => {
    expect(proposed.replacesRecordId!(row())).toBe('11111111-1111-4111-8111-111111111111');
  });

  it('replaces nothing when it is a record that would be added', () => {
    expect(proposed.replacesRecordId!(row({ id: EMPTY_UUID }))).toBeNull();
  });

  it('has no id of its own', () => {
    expect(proposed.id).toBeUndefined();
  });

  it('shows the same values as a stored record does', () => {
    const record = row();
    for (const field of ['description', 'reference', 'invoiceDate', 'valueDate', 'debitAmount1']) {
      expect(proposed[field]!(record), field).toEqual(stored[field]!(record));
    }
    // One function for both, so the two cannot drift apart.
    expect(proposed.description).toBe(stored.description);
    expect(proposed.localCurrencyDebitAmount1).toBe(stored.localCurrencyDebitAmount1);
  });
});
