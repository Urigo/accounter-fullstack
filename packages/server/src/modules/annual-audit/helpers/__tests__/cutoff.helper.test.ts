import { describe, expect, it } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import {
  billDismissal,
  clampCutoffMonths,
  computeAccrualBalances,
  cutoffWindowEnd,
  deriveCutoffStatus,
  isSwingAcknowledged,
  isSwingFlagged,
  readCutoffEvidence,
  selectCutoffBills,
  shareCalculation,
  swingRatio,
  validateCutoffSettings,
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
      record('charge-a', '2029-12-31', EXPENSE, TO_PAY, 1000),
      record('charge-a', '2030-01-15', TO_PAY, 'supplier', 1000),
      // this year: an accrued expense of 3,000
      record('charge-b', '2030-12-31', EXPENSE, TO_PAY, 3000),
      // a prepaid expense of 500
      record('charge-c', '2030-06-01', IN_ADVANCE, 'supplier', 500),
      // after the year end: not in either balance
      record('charge-d', '2031-01-10', EXPENSE, TO_PAY, 9000),
    ];

    const [toPay, inAdvance, toCollect] = computeAccrualBalances(records, accounts, 2030);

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
    expect(cutoffWindowEnd(2030, 2)).toBe('2031-02-28');
    expect(cutoffWindowEnd(2031, 2)).toBe('2032-02-29');
    expect(cutoffWindowEnd(2030, 1)).toBe('2031-01-31');
    expect(cutoffWindowEnd(2030, 12)).toBe('2031-12-31');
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
    date: '2031-01-10',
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
  const MATERIALITY = 5000;
  const select = (
    documentsByCharge: Record<string, CutoffDocument[]>,
    options: {
      spreadByCharge?: Record<string, TimelessDateString[]>;
      ledgerLock?: TimelessDateString;
      rates?: Record<string, number | null>;
    } = {},
  ) => {
    const rates = new Map<string, number | null>();
    for (const docs of Object.values(documentsByCharge)) {
      for (const d of docs) rates.set(d.id, options.rates && d.id in options.rates ? options.rates[d.id] : 1);
    }
    return selectCutoffBills({
      ownerId: OWNER,
      year: 2030,
      months: 2,
      materialityAmount: MATERIALITY,
      ledgerLock: options.ledgerLock ?? null,
      documentsByCharge: new Map(Object.entries(documentsByCharge)),
      spreadByCharge: new Map(Object.entries(options.spreadByCharge ?? {})),
      localRateByDocument: rates,
    });
  };

  it('a bill dated 1 January for December belongs wholly to the closing year', () => {
    const [bill] = select({
      usage: [
        doc({
          id: 'jan-1',
          charge_id: 'usage',
          date: '2031-01-01',
          total_amount: 11_800,
          vat_amount: 1800,
          description: 'Cloud usage, billing period December 1 - December 31',
        }),
      ],
    });
    expect(bill.billClass).toBe('CLOSING_YEAR');
    expect(bill.documents[0].period).toMatchObject({ start: '2030-12-01', end: '2030-12-31' });
    expect(bill.proposal).toEqual({
      closingYearShare: 10_000,
      wholeCharge: true,
      localShare: 10_000,
      needsAmount: false,
      choices: [],
      refusal: null,
    });
    expect(bill.blocking).toBe(true);
  });

  it('proposes the share of a bill that crosses year end by its days', () => {
    const [bill] = select({
      crossing: [
        doc({
          id: 'x',
          charge_id: 'crossing',
          total_amount: 31_000,
          vat_amount: 0,
          description: 'Subscription Dec 18 – Jan 17',
        }),
      ],
    });
    expect(bill.billClass).toBe('CLOSING_YEAR');
    const [document] = bill.documents;
    expect(document.period).toMatchObject({ start: '2030-12-18', end: '2031-01-17' });
    expect([document.closingYearDays, document.periodDays]).toEqual([14, 31]);
    expect(bill.proposal).toMatchObject({ closingYearShare: 14_000, wholeCharge: false });
    expect(shareCalculation(document)).toBe(
      '14/31 days of 2030-12-18 to 2031-01-17 × ₪ 31,000.00 = ₪ 14,000.00',
    );
  });

  it('lets a crossing share below materiality stay in the next year', () => {
    const [bill] = select({
      small: [
        doc({
          id: 's',
          charge_id: 'small',
          total_amount: 3100,
          vat_amount: 0,
          description: 'Support Dec 18 - Jan 17',
        }),
      ],
    });
    expect(bill.proposal?.closingYearShare).toBe(1400);
    expect(bill.belowMateriality).toBe(true);
    expect(bill.blocking).toBe(false);
  });

  it('finds the one closing-year document of a batch, and refuses to accrue the whole batch', () => {
    const batch = [
      doc({
        id: 'b1',
        charge_id: 'batch',
        date: '2031-02-05',
        total_amount: 6000,
        vat_amount: 0,
        description: 'Contractor A, work for January',
      }),
      doc({
        id: 'b2',
        charge_id: 'batch',
        date: '2031-02-05',
        total_amount: 8000,
        vat_amount: 0,
        description: 'Contractor B, work for December',
      }),
      doc({
        id: 'b3',
        charge_id: 'batch',
        date: '2031-02-05',
        total_amount: 7000,
        vat_amount: 0,
        description: 'Contractor C, work for January',
      }),
    ];
    const [bill] = select({ batch });
    expect(bill.billClass).toBe('CLOSING_YEAR');
    expect(bill.documents.filter(d => d.closingYearShare !== null).map(d => d.document.id)).toEqual([
      'b2',
    ]);
    expect(bill.proposal).toMatchObject({ closingYearShare: 8000, wholeCharge: false });
    expect(bill.proposal?.refusal).toContain('cannot split a charge of several documents');
    expect(bill.blocking).toBe(true);
  });

  it('reads a US month-first billing period, and accrues only its December days', () => {
    const [bill] = select({
      us: [
        doc({
          id: 'us',
          charge_id: 'us',
          date: '2031-01-05',
          total_amount: 31_000,
          vat_amount: 0,
          description: 'US cloud vendor. Billing Period: 12/04/2030 - 01/03/2031',
        }),
      ],
    });
    expect(bill.billClass).toBe('CLOSING_YEAR');
    expect(bill.documents[0].period).toMatchObject({
      start: '2030-12-04',
      end: '2031-01-03',
      order: 'MONTH_FIRST',
    });
    expect(bill.proposal?.closingYearShare).toBe(28_000);
  });

  it('asks the user to pick a reading when the date order stays ambiguous', () => {
    const [bill] = select({
      amb: [
        doc({
          id: 'amb',
          charge_id: 'amb',
          total_amount: 33_000,
          vat_amount: 0,
          description: 'Usage 12/01/2030 - 01/02/2031',
        }),
      ],
    });
    expect(bill.billClass).toBe('AMBIGUOUS_PERIOD');
    expect(bill.documents[0].periodState).toBe('AMBIGUOUS');
    expect(bill.proposal).toMatchObject({ closingYearShare: null, needsAmount: false });
    expect(
      bill.proposal?.choices.map(c => [c.period.order, c.period.start, c.period.end, c.closingYearShare]),
    ).toEqual([
      ['DAY_FIRST', '2030-01-12', '2031-02-01', 30_264.25],
      ['MONTH_FIRST', '2030-12-01', '2031-01-02', 31_000],
    ]);
    // never prorated on a guess: blocks like a bill with no period, by its net amount
    expect(bill.blocking).toBe(true);
  });

  it('reads an ambiguous range whose readings agree on the closing year', () => {
    const bills = select({
      // day first 1-1 January, month first all of January: no closing-year days either way
      after: [
        doc({
          id: 'after',
          charge_id: 'after',
          date: '2031-02-03',
          total_amount: 20_000,
          vat_amount: 0,
          description: 'Period: 01/01/2031 00:00 to 02/01/2031 00:00.',
        }),
      ],
      // day first 1 February to 3 March, month first 2 January to 3 February: both wholly in 2030
      inYear: [
        doc({
          id: 'in',
          charge_id: 'inYear',
          date: '2031-01-10',
          total_amount: 20_000,
          vat_amount: 0,
          description: 'Charges 01/02/2030 - 02/03/2030',
        }),
      ],
    });
    const byCharge = new Map(bills.map(bill => [bill.chargeId, bill]));
    expect(byCharge.get('after')).toMatchObject({ billClass: 'AFTER_YEAR_END', blocking: false });
    expect(byCharge.get('inYear')).toMatchObject({
      billClass: 'CLOSING_YEAR',
      proposal: { closingYearShare: 20_000, wholeCharge: true },
    });
  });

  it('keeps a range ambiguous when its readings split the closing year differently', () => {
    const [bill] = select({
      split: [
        doc({
          id: 'split',
          charge_id: 'split',
          date: '2031-01-10',
          total_amount: 20_000,
          vat_amount: 0,
          description: 'Usage 12/01/2030 - 01/02/2031',
        }),
      ],
    });
    expect(bill.billClass).toBe('AMBIGUOUS_PERIOD');
    expect(bill.proposal?.choices).toHaveLength(2);
  });

  it('lets the user confirm the amount of a bill with several periods', () => {
    const [bill] = select({
      several: [
        doc({
          id: 'sev',
          charge_id: 'several',
          total_amount: 20_000,
          vat_amount: 0,
          description: 'Usage and subscription for the period Dec 6, 2030 – Jan 5, 2031 and Jan 6 – Feb 5, 2031',
        }),
      ],
    });
    expect(bill.billClass).toBe('CLOSING_YEAR');
    expect(bill.documents[0].periodState).toBe('SEVERAL');
    expect(bill.documents[0].periods.map(p => [p.start, p.end])).toEqual([
      ['2030-12-06', '2031-01-05'],
      ['2031-01-06', '2031-02-05'],
    ]);
    expect(bill.proposal).toMatchObject({ closingYearShare: null, needsAmount: true });
    expect(bill.blocking).toBe(true);
  });

  it('prefers the service period over the billing period', () => {
    const [bill] = select({
      both: [
        doc({
          id: 'both',
          charge_id: 'both',
          total_amount: 31_000,
          vat_amount: 0,
          description: 'Billing Period: 12/04 - 01/03. Service period: 12/27 - 01/26',
        }),
      ],
    });
    expect(bill.documents[0].period).toMatchObject({
      start: '2030-12-27',
      end: '2031-01-26',
      label: 'SERVICE',
    });
    expect(bill.proposal?.closingYearShare).toBe(5000);
  });

  it('reads a period written at midnight as the closing-year month', () => {
    const [bill] = select({
      midnight: [
        doc({
          id: 'mid',
          charge_id: 'midnight',
          date: '2031-01-02',
          total_amount: 9000,
          vat_amount: 0,
          description: 'Period: 12/01/2030 00:00 - 01/01/2031 00:00',
        }),
      ],
    });
    expect(bill.billClass).toBe('CLOSING_YEAR');
    expect(bill.proposal).toMatchObject({ closingYearShare: 9000, wholeCharge: true });
  });

  it('takes the period from the receipt when the invoice states none', () => {
    const [bill] = select({
      receipt: [
        doc({ id: 'inv', charge_id: 'receipt', total_amount: 6000, vat_amount: 0 }),
        doc({
          id: 'rcpt',
          charge_id: 'receipt',
          type: 'RECEIPT',
          date: '2031-01-12',
          description: 'Paid for December',
        }),
      ],
    });
    expect(bill.billClass).toBe('CLOSING_YEAR');
    expect(bill.proposal).toMatchObject({ closingYearShare: 6000, wholeCharge: true });
  });

  it('blocks on a date range it cannot read, whatever the amount', () => {
    const [bill] = select({
      bad: [
        doc({
          id: 'bad',
          charge_id: 'bad',
          total_amount: 100,
          vat_amount: 0,
          description: 'Usage from 31/02/2030 - 31/03/2030.',
        }),
      ],
    });
    expect(bill.billClass).toBe('UNREADABLE_PERIOD');
    expect(bill.documents[0].unreadable).toEqual(['31/02/2030 - 31/03/2030']);
    expect(bill.belowMateriality).toBe(false);
    expect(bill.blocking).toBe(true);
  });

  it('reads a European range that ends a sentence', () => {
    const [bill] = select({
      eu: [
        doc({
          id: 'eu',
          charge_id: 'eu',
          date: '2031-01-19',
          total_amount: 37_000,
          vat_amount: 0,
          description: 'Cloud services 07/12/2030 - 12/01/2031. Subscription ID: x',
        }),
      ],
    });
    expect(bill.billClass).toBe('CLOSING_YEAR');
    expect(bill.proposal?.closingYearShare).toBe(25_000);
  });

  it('needs no action for a bill entirely after year end', () => {
    const [bill] = select({
      later: [doc({ id: 'l', charge_id: 'later', description: 'Licence, period 01/2031' })],
    });
    expect(bill.billClass).toBe('AFTER_YEAR_END');
    expect(bill.proposal).toBeNull();
    expect(bill.blocking).toBe(false);
  });

  it('blocks a bill with no period only above the materiality amount', () => {
    const bills = select({
      big: [doc({ id: 'big', charge_id: 'big', total_amount: 11_800, vat_amount: 1800 })],
      small: [doc({ id: 'small', charge_id: 'small', total_amount: 1180, vat_amount: 180 })],
      // a foreign bill with no rate counts as material
      norate: [doc({ id: 'nr', charge_id: 'norate', total_amount: 100, vat_amount: 0, currency_code: 'USD' })],
    }, { rates: { nr: null } });
    expect(Object.fromEntries(bills.map(b => [b.chargeId, [b.billClass, b.blocking]]))).toEqual({
      big: ['NO_PERIOD', true],
      small: ['NO_PERIOD', false],
      norate: ['NO_PERIOD', true],
    });
  });

  it('compares a foreign share with materiality in the local currency', () => {
    const [bill] = select(
      {
        usd: [
          doc({
            id: 'u',
            charge_id: 'usd',
            total_amount: 2000,
            vat_amount: 0,
            currency_code: 'USD',
            description: 'for December',
          }),
        ],
      },
      { rates: { u: 3 } },
    );
    expect(bill.proposal?.localShare).toBe(6000);
    expect(bill.blocking).toBe(true);
  });

  it('refuses to accrue into a locked year', () => {
    const [bill] = select(
      { c: [doc({ id: 'd', charge_id: 'c', description: 'for December' })] },
      { ledgerLock: '2030-12-31' },
    );
    expect(bill.proposal?.refusal).toContain('locked up to 2030-12-31');
    expect(bill.proposal?.refusal).toContain('prior-period correction');
  });

  it('lists expenses and incomes in the window, one per charge, oldest first', () => {
    const bills = select({
      expense: [
        doc({ id: 'inv', charge_id: 'expense', date: '2031-02-01' }),
        doc({ id: 'rcpt', charge_id: 'expense', type: 'RECEIPT', date: '2031-01-05' }),
      ],
      income: [
        doc({
          id: 'sale',
          charge_id: 'income',
          date: '2031-01-20',
          creditor_id: OWNER,
          debtor_id: 'customer-a',
        }),
      ],
    });
    expect(bills.map(bill => [bill.chargeId, bill.direction, bill.counterpartyId])).toEqual([
      ['income', 'INCOME', 'customer-a'],
      ['expense', 'EXPENSE', 'supplier-a'],
    ]);
    // the invoice dates and books the charge, not the earlier receipt
    expect(bills[1].document.id).toBe('inv');
    expect(bills[1].documents.map(d => d.document.id)).toEqual(['inv']);
  });

  it('leaves out charges already invoiced in the year, after the window, or not of the business', () => {
    const bills = select({
      invoicedInYear: [
        doc({ id: 'dec', charge_id: 'invoicedInYear', date: '2030-12-20' }),
        doc({ id: 'jan', charge_id: 'invoicedInYear', type: 'RECEIPT', date: '2031-01-05' }),
      ],
      late: [doc({ id: 'mar', charge_id: 'late', date: '2031-03-01' })],
      notOurs: [doc({ id: 'x', charge_id: 'notOurs', debtor_id: 'someone', creditor_id: 'else' })],
    });
    expect(bills).toEqual([]);
  });

  it('reads an accrued spread, and no blocking once accrued', () => {
    const [bill] = select(
      { c: [doc({ id: 'r', charge_id: 'c', type: 'RECEIPT', description: 'for December' })] },
      { spreadByCharge: { c: ['2030-12-31'] } },
    );
    expect(bill.accrued).toBe(true);
    expect(bill.blocking).toBe(false);
    const [other] = select(
      { c: [doc({ id: 'd', charge_id: 'c', total_amount: 11_800, vat_amount: 1800 })] },
      { spreadByCharge: { c: ['2031-01-01', '2032-01-01'] } },
    );
    expect(other.accrued).toBe(false);
  });
});

describe('validateCutoffSettings', () => {
  it('keeps the values given, in range', () => {
    expect(validateCutoffSettings({ swingRatio: 0.3, monthsAfterYearEnd: 3 })).toEqual({
      swingRatio: 0.3,
      monthsAfterYearEnd: 3,
    });
  });

  it('refuses values out of range', () => {
    expect(() => validateCutoffSettings({ monthsAfterYearEnd: 13 })).toThrow('1 to 12');
    expect(() => validateCutoffSettings({ monthsAfterYearEnd: 1.5 })).toThrow('1 to 12');
    expect(() => validateCutoffSettings({ materialityAmount: -1 })).toThrow('0 or more');
  });
});

describe('readCutoffEvidence and billDismissal', () => {
  const evidence = readCutoffEvidence({
    bills: {
      a: { decision: 'DISMISSED', note: 'a service of the next year', at: 't' },
      b: { decision: 'OTHER', note: 'x' },
    },
    swings: {
      EXPENSES_TO_PAY: { note: 'fewer open bills', closingBalance: 1, priorBalance: 2 },
      INCOME_TO_COLLECT: { note: 'no balances' },
    },
    minorBills: { all: { note: 'small items', chargeIds: ['m1', 'm2'], at: 't' } },
  });

  it('keeps well-formed decisions and drops the rest', () => {
    expect(evidence).toEqual({
      bills: { a: { decision: 'DISMISSED', note: 'a service of the next year', at: 't' } },
      swings: {
        EXPENSES_TO_PAY: { note: 'fewer open bills', closingBalance: 1, priorBalance: 2, at: '' },
      },
      minorBills: { note: 'small items', chargeIds: ['m1', 'm2'], at: 't' },
    });
    expect(readCutoffEvidence(null)).toEqual({ bills: {}, swings: {}, minorBills: null });
  });

  it('covers a minor bill with the one note, but not one that has become material', () => {
    expect(billDismissal({ chargeId: 'a', blocking: true }, evidence)).toEqual({
      note: 'a service of the next year',
      at: 't',
      bulk: false,
    });
    expect(billDismissal({ chargeId: 'm1', blocking: false }, evidence)?.bulk).toBe(true);
    expect(billDismissal({ chargeId: 'm1', blocking: true }, evidence)).toBeNull();
    expect(billDismissal({ chargeId: 'new', blocking: false }, evidence)).toBeNull();
  });
});

describe('deriveCutoffStatus', () => {
  const bill = (blocking: boolean, accrued = false, dismissed = false) => ({
    blocking,
    accrued,
    dismissed,
  });

  it('is blocked without the accrual accounts', () => {
    expect(deriveCutoffStatus({ accountsConfigured: false, bills: [], swings: [] })).toBe(
      'BLOCKED',
    );
  });

  it('ignores bills that do not block', () => {
    expect(
      deriveCutoffStatus({
        accountsConfigured: true,
        bills: [bill(false), bill(false)],
        swings: [{ flagged: false, acknowledged: false }],
      }),
    ).toBe('COMPLETED');
  });

  it('counts accrued and dismissed blocking bills and acknowledged swings as resolved', () => {
    const swings = [{ flagged: true, acknowledged: false }];
    expect(deriveCutoffStatus({ accountsConfigured: true, bills: [bill(true)], swings })).toBe(
      'PENDING',
    );
    expect(
      deriveCutoffStatus({ accountsConfigured: true, bills: [bill(true, true)], swings }),
    ).toBe('IN_PROGRESS');
    expect(
      deriveCutoffStatus({
        accountsConfigured: true,
        bills: [bill(true, true), bill(true, false, true)],
        swings: [{ flagged: true, acknowledged: true }],
      }),
    ).toBe('COMPLETED');
  });
});
