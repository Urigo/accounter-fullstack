import { describe, expect, it } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import {
  clampCutoffMonths,
  computeAccrualBalances,
  cutoffWindowEnd,
  deriveCutoffStatus,
  extractServicePeriodHint,
  isSwingAcknowledged,
  isSwingFlagged,
  readCutoffEvidence,
  selectCutoffBills,
  swingRatio,
  type CutoffDocument,
  type CutoffLedgerRecord,
} from '../cutoff.helper.js';

const OWNER = 'owner';
const TO_PAY = 'expenses-to-pay';
const IN_ADVANCE = 'expenses-in-advance';
const EXPENSE = 'some-expense';

function record(
  chargeId: string,
  date: string,
  debit: string,
  credit: string,
  amount: number,
): CutoffLedgerRecord {
  return {
    charge_id: chargeId,
    invoice_date: date as TimelessDateString,
    debit_entity1: debit,
    debit_entity2: null,
    credit_entity1: credit,
    credit_entity2: null,
    debit_local_amount1: String(amount),
    debit_local_amount2: null,
    credit_local_amount1: String(amount),
    credit_local_amount2: null,
  };
}

describe('computeAccrualBalances', () => {
  const accounts = [
    { role: 'EXPENSES_TO_PAY' as const, taxCategoryId: TO_PAY },
    { role: 'EXPENSES_IN_ADVANCE' as const, taxCategoryId: IN_ADVANCE },
    { role: 'INCOME_TO_COLLECT' as const, taxCategoryId: null },
  ];

  it('shows each balance on its normal side, at both year ends, with the charges behind it', () => {
    const records = [
      // last year: an accrued expense of 1,000, released this year
      record('charge-a', '2024-12-31', EXPENSE, TO_PAY, 1000),
      record('charge-a', '2025-01-15', TO_PAY, 'supplier', 1000),
      // this year: an accrued expense of 3,000
      record('charge-b', '2025-12-31', EXPENSE, TO_PAY, 3000),
      // a prepaid expense of 500
      record('charge-c', '2025-06-01', IN_ADVANCE, 'supplier', 500),
      // after the year end: not in either balance
      record('charge-d', '2026-01-10', EXPENSE, TO_PAY, 9000),
    ];

    const [toPay, inAdvance, toCollect] = computeAccrualBalances(records, accounts, 2025);

    expect(toPay).toEqual({
      role: 'EXPENSES_TO_PAY',
      taxCategoryId: TO_PAY,
      closingBalance: 3000,
      priorBalance: 1000,
      charges: [
        { chargeId: 'charge-b', closingAmount: 3000, priorAmount: 0 },
        { chargeId: 'charge-a', closingAmount: 0, priorAmount: 1000 },
      ],
    });
    expect(inAdvance.closingBalance).toBe(500);
    expect(inAdvance.priorBalance).toBe(0);
    expect(toCollect).toEqual({
      role: 'INCOME_TO_COLLECT',
      taxCategoryId: null,
      closingBalance: 0,
      priorBalance: 0,
      charges: [],
    });
  });
});

describe('swings', () => {
  it('flags a change of more than both the ratio and the minimum amount', () => {
    expect(isSwingFlagged(100_000, 40_000)).toBe(true); // -60%, 60,000
    expect(isSwingFlagged(100_000, 60_000)).toBe(false); // -40%
    expect(isSwingFlagged(10_000, 2000)).toBe(false); // -80% but only 8,000
    expect(isSwingFlagged(0, 20_000)).toBe(true); // from nothing
    expect(isSwingFlagged(0, 5000)).toBe(false);
    expect(isSwingFlagged(100_000, 40_000, 0.7, 10_000)).toBe(false);
    expect(isSwingFlagged(100_000, 40_000, 0.5, 70_000)).toBe(false);
  });

  it('gives the ratio of the change, or null from a zero balance', () => {
    expect(swingRatio(200, 300)).toBe(0.5);
    expect(swingRatio(0, 300)).toBeNull();
  });

  it('keeps an acknowledgement only while both balances are the ones acknowledged', () => {
    const review = { note: 'ok', closingBalance: 100, priorBalance: 50, at: '' };
    expect(isSwingAcknowledged(review, { closingBalance: 100, priorBalance: 50 })).toBe(true);
    expect(isSwingAcknowledged(review, { closingBalance: 120, priorBalance: 50 })).toBe(false);
    expect(isSwingAcknowledged(undefined, { closingBalance: 100, priorBalance: 50 })).toBe(false);
  });
});

describe('the bill window', () => {
  it('ends on the last day of the n-th month after year end', () => {
    expect(cutoffWindowEnd(2025, 2)).toBe('2026-02-28');
    expect(cutoffWindowEnd(2027, 2)).toBe('2028-02-29');
    expect(cutoffWindowEnd(2025, 1)).toBe('2026-01-31');
    expect(cutoffWindowEnd(2025, 12)).toBe('2026-12-31');
  });

  it('clamps the months to 1..12, defaulting to 2', () => {
    expect(clampCutoffMonths(null)).toBe(2);
    expect(clampCutoffMonths(0)).toBe(1);
    expect(clampCutoffMonths(40)).toBe(12);
    expect(clampCutoffMonths(3.7)).toBe(3);
  });
});

function doc(overrides: Partial<CutoffDocument> & Pick<CutoffDocument, 'id'>): CutoffDocument {
  return {
    charge_id: null,
    owner_id: OWNER,
    type: 'INVOICE',
    date: '2026-01-10',
    creditor_id: 'supplier-a',
    debtor_id: OWNER,
    total_amount: 1180,
    vat_amount: 180,
    currency_code: 'ILS',
    description: null,
    remarks: null,
    ...overrides,
  };
}

describe('selectCutoffBills', () => {
  const select = (
    documentsByCharge: Record<string, CutoffDocument[]>,
    spreadByCharge: Record<string, TimelessDateString[]> = {},
  ) =>
    selectCutoffBills({
      ownerId: OWNER,
      year: 2025,
      months: 2,
      documentsByCharge: new Map(Object.entries(documentsByCharge)),
      spreadByCharge: new Map(Object.entries(spreadByCharge)),
    });

  it('lists expenses and incomes dated in the window, one per charge, oldest first', () => {
    const bills = select({
      expense: [
        doc({ id: 'inv', charge_id: 'expense', date: '2026-02-01', description: 'Hosting' }),
        doc({ id: 'rcpt', charge_id: 'expense', type: 'RECEIPT', date: '2026-01-05' }),
      ],
      income: [
        doc({
          id: 'sale',
          charge_id: 'income',
          date: '2026-01-20',
          creditor_id: OWNER,
          debtor_id: 'customer-a',
          total_amount: 2000,
          vat_amount: 0,
        }),
      ],
    });

    expect(bills.map(bill => [bill.chargeId, bill.direction, bill.counterpartyId])).toEqual([
      ['income', 'INCOME', 'customer-a'],
      ['expense', 'EXPENSE', 'supplier-a'],
    ]);
    // the invoice dates the charge, not the earlier receipt
    expect(bills[1].document.id).toBe('inv');
    expect(bills[1].netAmount).toBe(1000);
    expect(bills[1].accrued).toBe(false);
  });

  it('leaves out charges already invoiced in the year, and ones dated after the window', () => {
    const bills = select({
      invoicedInYear: [
        doc({ id: 'dec', charge_id: 'invoicedInYear', date: '2025-12-20' }),
        doc({ id: 'jan', charge_id: 'invoicedInYear', type: 'RECEIPT', date: '2026-01-05' }),
      ],
      late: [doc({ id: 'mar', charge_id: 'late', date: '2026-03-01' })],
      notOurs: [doc({ id: 'x', charge_id: 'notOurs', debtor_id: 'someone', creditor_id: 'else' })],
    });
    expect(bills).toEqual([]);
  });

  it('uses a receipt when the charge has no invoice, and reads the spread', () => {
    const bills = select(
      { receiptOnly: [doc({ id: 'r', charge_id: 'receiptOnly', type: 'RECEIPT' })] },
      { receiptOnly: ['2025-12-31'] },
    );
    expect(bills).toHaveLength(1);
    expect(bills[0].accrued).toBe(true);
    expect(bills[0].spreadYears).toEqual(['2025-12-31']);
  });

  it('is not accrued when the spread names only other years', () => {
    const [bill] = select(
      { c: [doc({ id: 'd', charge_id: 'c' })] },
      { c: ['2026-01-01', '2027-01-01'] },
    );
    expect(bill.accrued).toBe(false);
  });
});

describe('extractServicePeriodHint', () => {
  it.each([
    ['Hosting, billing period December 1 to December 31', 'billing period December 1 to December 31'],
    ['Service period: 01/12/2025 - 31/12/2025', 'Service period: 01/12/2025 - 31/12/2025'],
    ['Monthly fee 2025-12-01 to 2025-12-31', '2025-12-01 to 2025-12-31'],
    ['Consulting for December 2025', 'for December 2025'],
    ['Licence Sep - Aug', 'Sep - Aug'],
    ['דמי מנוי עבור חודש דצמבר', 'עבור חודש דצמבר'],
  ])('finds the period in %s', (text, expected) => {
    expect(extractServicePeriodHint(text)).toBe(expected);
  });

  it('returns null when no text states a period', () => {
    expect(extractServicePeriodHint('Office chairs', null, undefined)).toBeNull();
  });

  it('reads the remarks when the description states nothing', () => {
    expect(extractServicePeriodHint('Invoice', 'usage period 11/2025')).toBe('usage period 11/2025');
  });
});

describe('readCutoffEvidence', () => {
  it('keeps well-formed decisions and drops the rest', () => {
    expect(
      readCutoffEvidence({
        bills: {
          a: { decision: 'DISMISSED', note: 'next year service', at: '2026-03-01T00:00:00Z' },
          b: { decision: 'OTHER', note: 'x' },
          c: { decision: 'DISMISSED' },
        },
        swings: {
          EXPENSES_TO_PAY: { note: 'fewer suppliers', closingBalance: 1, priorBalance: 2 },
          INCOME_TO_COLLECT: { note: 'missing balances' },
          UNKNOWN: { note: 'x', closingBalance: 1, priorBalance: 2 },
        },
      }),
    ).toEqual({
      bills: { a: { decision: 'DISMISSED', note: 'next year service', at: '2026-03-01T00:00:00Z' } },
      swings: {
        EXPENSES_TO_PAY: { note: 'fewer suppliers', closingBalance: 1, priorBalance: 2, at: '' },
      },
    });
    expect(readCutoffEvidence(null)).toEqual({ bills: {}, swings: {} });
    expect(readCutoffEvidence('text')).toEqual({ bills: {}, swings: {} });
  });
});

describe('deriveCutoffStatus', () => {
  it('is blocked without the accrual accounts', () => {
    expect(deriveCutoffStatus({ accountsConfigured: false, bills: [], swings: [] })).toBe(
      'BLOCKED',
    );
  });

  it('is completed with nothing to review', () => {
    expect(
      deriveCutoffStatus({
        accountsConfigured: true,
        bills: [],
        swings: [{ flagged: false, acknowledged: false }],
      }),
    ).toBe('COMPLETED');
  });

  it('counts accrued and dismissed bills and acknowledged swings as resolved', () => {
    const swings = [{ flagged: true, acknowledged: false }];
    expect(
      deriveCutoffStatus({
        accountsConfigured: true,
        bills: [{ accrued: false, dismissed: false }],
        swings,
      }),
    ).toBe('PENDING');
    expect(
      deriveCutoffStatus({
        accountsConfigured: true,
        bills: [{ accrued: true, dismissed: false }],
        swings,
      }),
    ).toBe('IN_PROGRESS');
    expect(
      deriveCutoffStatus({
        accountsConfigured: true,
        bills: [
          { accrued: true, dismissed: false },
          { accrued: false, dismissed: true },
        ],
        swings: [{ flagged: true, acknowledged: true }],
      }),
    ).toBe('COMPLETED');
  });
});
