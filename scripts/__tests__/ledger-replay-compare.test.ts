import { describe, expect, it } from 'vitest';
import {
  chargeShapes,
  compareCharge,
  compareSides,
  entityTotalsByYear,
  parityMismatches,
} from '../ledger-replay/compare.js';
import type { ChargeFacts, ChargeOutcome, NormalizedRecord } from '../ledger-replay/types.js';

const record = (overrides: Partial<NormalizedRecord> = {}): NormalizedRecord => ({
  invoiceDate: '2026-03-01',
  valueDate: '2026-03-01',
  currency: 'USD',
  debit1: 'customer',
  debitLocal1: 3600,
  debitForeign1: 1000,
  debit2: null,
  debitLocal2: null,
  debitForeign2: null,
  credit1: 'income',
  creditLocal1: 3600,
  creditForeign1: 1000,
  credit2: null,
  creditLocal2: null,
  creditForeign2: null,
  description: 'Invoice 1',
  reference: null,
  ...overrides,
});

const outcome = (overrides: Partial<ChargeOutcome> = {}): ChargeOutcome => ({
  chargeId: 'charge-1',
  ownerId: 'owner',
  status: 'ok',
  message: null,
  ledgerErrors: [],
  isBalanced: true,
  unbalanced: [],
  records: [record()],
  missingInfo: [],
  sqlMissingInfo: [],
  ...overrides,
});

describe('compareCharge', () => {
  it('finds nothing when the outcomes match, whatever order the records come in', () => {
    const a = record();
    const b = record({ debit1: 'income', credit1: 'customer', invoiceDate: '2026-06-01' });
    expect(
      compareCharge(outcome({ records: [a, b] }), outcome({ records: [b, a] })),
    ).toBeNull();
  });

  it('ignores differences below a cent', () => {
    expect(
      compareCharge(outcome(), outcome({ records: [record({ debitLocal1: 3600.001 })] })),
    ).toBeNull();
  });

  it('files a charge whose ledger generates now under ledger_fixed', () => {
    const change = compareCharge(
      outcome({ status: 'error', message: 'Failed to generate ledger records', records: [] }),
      outcome({ missingInfo: [] }),
    );
    expect(change?.primary).toBe('ledger_fixed');
  });

  it('files a charge that breaks under ledger_broken, before anything else it shows', () => {
    const change = compareCharge(
      outcome({ missingInfo: ['TRANSACTIONS'] }),
      outcome({ status: 'crash', message: 'the server died', missingInfo: [] }),
    );
    expect(change?.kinds).toEqual(['ledger_broken', 'missing_info_cleared']);
    expect(change?.primary).toBe('ledger_broken');
  });

  it('lists the records added and removed, counting duplicates', () => {
    const exchange = record({ debit1: 'fx', credit1: 'customer', debitLocal1: 100, creditLocal1: 100, debitForeign1: null, creditForeign1: null, currency: 'ILS' });
    const change = compareCharge(
      outcome({ records: [record(), record()] }),
      outcome({ records: [record(), exchange] }),
    );
    expect(change?.kinds).toEqual(['records_changed']);
    expect(change?.recordsAdded).toEqual([exchange]);
    expect(change?.recordsRemoved).toEqual([record()]);
  });

  it('tells a change of text apart from a change of entries', () => {
    const change = compareCharge(
      outcome(),
      outcome({ records: [record({ description: 'Invoice 1 (USD)' })] }),
    );
    expect(change?.kinds).toEqual(['records_text_changed']);
  });

  it('reports the missing-info reasons each way', () => {
    const change = compareCharge(
      outcome({ missingInfo: ['TRANSACTIONS', 'TAGS'] }),
      outcome({ missingInfo: ['TAGS', 'VAT'] }),
    );
    expect(change?.missingInfoAdded).toEqual(['VAT']);
    expect(change?.missingInfoCleared).toEqual(['TRANSACTIONS']);
    expect(change?.primary).toBe('missing_info_added');
  });

  it('does not compare missing info a side could not read', () => {
    expect(
      compareCharge(outcome({ missingInfo: null }), outcome({ missingInfo: ['VAT'] })),
    ).toBeNull();
  });

  it('notices a ledger that balances now', () => {
    const change = compareCharge(outcome({ isBalanced: false }), outcome());
    expect(change?.kinds).toEqual(['balanced_now']);
  });
});

describe('parityMismatches', () => {
  it('lists where the charge page and the list filter disagree, and only there', () => {
    expect(
      parityMismatches([
        outcome({ chargeId: 'same', missingInfo: ['TAGS'], sqlMissingInfo: ['TAGS'] }),
        outcome({ chargeId: 'differs', missingInfo: ['TAGS', 'VAT'], sqlMissingInfo: ['TAGS', 'TRANSACTIONS'] }),
        outcome({ chargeId: 'no-sql', missingInfo: ['VAT'], sqlMissingInfo: null }),
      ]),
    ).toEqual([
      { chargeId: 'differs', ownerId: 'owner', typescriptOnly: ['VAT'], sqlOnly: ['TRANSACTIONS'] },
    ]);
  });
});

describe('entityTotalsByYear', () => {
  it('nets debits against credits per entity and year', () => {
    const totals = entityTotalsByYear([
      outcome({
        records: [
          record(),
          record({ invoiceDate: '2026-06-01', debit1: 'income', credit1: 'customer', debitLocal1: 3500, creditLocal1: 3500 }),
        ],
      }),
    ]);
    expect(totals.get('2026|customer')).toBe(100);
    expect(totals.get('2026|income')).toBe(-100);
  });
});

describe('compareSides', () => {
  const facts = (chargeId: string, overrides: Partial<ChargeFacts> = {}): ChargeFacts => ({
    chargeId,
    ownerId: 'owner',
    type: null,
    documents: [
      { type: 'INVOICE', currency: 'USD', date: '2026-03-01' },
      { type: 'CREDIT_INVOICE', currency: 'USD', date: '2026-06-01' },
    ],
    transactions: [],
    miscExpenses: 0,
    lockedInSource: false,
    ...overrides,
  });

  it('counts the changes, moves the totals and groups the shapes', () => {
    const fixed = outcome({ chargeId: 'a', records: [record(), record({ debit1: 'income', credit1: 'customer', invoiceDate: '2026-06-01', debitLocal1: 3500, creditLocal1: 3500 }), record({ debit1: 'fx', credit1: 'customer', debitLocal1: 100, creditLocal1: 100, currency: 'ILS', debitForeign1: null, creditForeign1: null })] });
    const base = new Map([
      ['a', outcome({ chargeId: 'a', status: 'error', message: 'failed', records: [] })],
      ['b', outcome({ chargeId: 'b', status: 'error', message: 'failed', records: [] })],
      ['c', outcome({ chargeId: 'c' })],
    ]);
    const head = new Map([
      ['a', fixed],
      ['b', { ...fixed, chargeId: 'b' }],
      ['c', outcome({ chargeId: 'c' })],
    ]);
    const comparison = compareSides(
      base,
      head,
      new Map([['a', facts('a')], ['b', facts('b')], ['c', facts('c')]]),
    );

    expect(comparison.changes.map(change => change.chargeId)).toEqual(['a', 'b']);
    expect(comparison.countsByKind.ledger_fixed).toBe(2);
    expect(comparison.totals.find(delta => delta.entityId === 'fx')).toEqual({
      year: '2026',
      entityId: 'fx',
      base: 0,
      head: 200,
    });
    expect(comparison.shapes).toEqual([
      {
        change: 'ledger_fixed',
        chargeType: 'inferred',
        documentTypes: ['CREDIT_INVOICE', 'INVOICE'],
        documentCurrencies: ['USD'],
        transactionCurrencies: [],
        transactions: 0,
        miscExpenses: 0,
        dateSpan: 'under a year',
        lockedInSource: false,
        count: 2,
      },
    ]);
  });

  it('leaves the parity check out for a side without the list filter', () => {
    const base = new Map([['a', outcome({ chargeId: 'a', sqlMissingInfo: null })]]);
    const head = new Map([['a', outcome({ chargeId: 'a' })]]);
    const comparison = compareSides(base, head, new Map());
    expect(comparison.parity).toEqual({ base: null, head: [] });
  });
});

describe('chargeShapes', () => {
  it('skips charges it has no facts for', () => {
    const change = compareCharge(outcome({ isBalanced: false }), outcome())!;
    expect(chargeShapes([change], new Map())).toEqual([]);
  });
});
