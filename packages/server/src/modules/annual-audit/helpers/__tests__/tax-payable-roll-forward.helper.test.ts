import { describe, expect, it } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import {
  buildTaxPayableRollForward,
  classifyTaxPayableMovement,
  deducedAdvancePeriod,
  periodInText,
  relatedYearsOfCharge,
  type RollForwardChargeInfo,
  type RollForwardEntityInfo,
  type RollForwardLedgerRecord,
  type TaxPayableRollForwardInput,
} from '../tax-payable-roll-forward.helper.js';

const TAX_AUTHORITY = 'tax-authority';
const TAX_BALANCES = 'tax-balances-category';
const TAX_EXPENSES = 'tax-expenses-category';
const BANK = 'bank-account';
const WITHHOLDING = 'withholding-category';
const FINES = 'fines-category';
const LINKAGE_EXCLUDED = 'linkage-excluded-category';
const INTEREST_EXPENSE = 'interest-expense-category';
const INTEREST_INCOME = 'interest-income-category';
const FOREIGN_WITHHOLDING = 'foreign-withholding-category';
const DIVIDEND_INCOME = 'dividend-income-category';

let recordCounter = 0;
function record(
  chargeId: string,
  date: string,
  debit: [string, number],
  credit: [string, number],
  description: string | null = null,
): RollForwardLedgerRecord {
  recordCounter += 1;
  return {
    id: `record-${recordCounter}`,
    charge_id: chargeId,
    invoice_date: date as TimelessDateString,
    description,
    debit_entity1: debit[0],
    debit_local_amount1: String(debit[1]),
    debit_entity2: null,
    debit_local_amount2: null,
    credit_entity1: credit[0],
    credit_local_amount1: String(credit[1]),
    credit_entity2: null,
    credit_local_amount2: null,
  };
}

function charge(id: string, overrides: Partial<RollForwardChargeInfo> = {}): RollForwardChargeInfo {
  return {
    id,
    type: null,
    userDescription: null,
    yearsOfRelevance: [],
    tagNames: [],
    ...overrides,
  };
}

const entities = new Map<string, RollForwardEntityInfo>([
  [TAX_AUTHORITY, { sortCode: 500, taxExcluded: false }],
  [TAX_BALANCES, { sortCode: 500, taxExcluded: false }],
  [TAX_EXPENSES, { sortCode: 999, taxExcluded: false }],
  [BANK, { sortCode: 100, taxExcluded: false }],
  [WITHHOLDING, { sortCode: 200, taxExcluded: false }],
  [FINES, { sortCode: 948, taxExcluded: false }],
  [LINKAGE_EXCLUDED, { sortCode: 990, taxExcluded: true }],
  [INTEREST_EXPENSE, { sortCode: 990, taxExcluded: false }],
  [INTEREST_INCOME, { sortCode: 990, taxExcluded: false }],
  [FOREIGN_WITHHOLDING, { sortCode: 500, taxExcluded: false }],
  [DIVIDEND_INCOME, { sortCode: 990, taxExcluded: false }],
]);

/** A roll-forward input; `ledgerClosingBalance` is the balance of the tax authority, the one account of its line */
function input({
  ledgerClosingBalance = 0,
  ...overrides
}: Partial<TaxPayableRollForwardInput> & { ledgerClosingBalance?: number }): TaxPayableRollForwardInput {
  return {
    year: 2025,
    accountIds: [TAX_AUTHORITY],
    accountsSource: 'SORT_CODE',
    sortCode: 500,
    lineAccounts: [{ entityId: TAX_AUTHORITY, name: 'Tax authority', balance: ledgerClosingBalance }],
    records: [],
    charges: new Map(),
    entities,
    taxExpensesChargeId: 'tax-charge-2025',
    withholdingAccountIds: [WITHHOLDING],
    internalWalletIds: [BANK],
    fineTaxCategoryId: FINES,
    profitLossSortCodes: [948, 985, 990],
    nontaxableLinkageSortCodes: [990],
    computedTax: 8000,
    notes: new Map(),
    ...overrides,
  };
}

/** Opening 1,000; 1,050 paid of it with 50 of linkage; 6,000 of advances; 200 withheld; 8,000 of tax */
function exampleRecords() {
  return [
    // last year's tax, booked at the end of last year
    record('tax-charge-2024', '2024-12-31', [TAX_EXPENSES, 1000], [TAX_AUTHORITY, 1000]),
    // last year's balance paid, with 50 of linkage booked to a tax-excluded linkage account
    record('balance-payment', '2025-05-10', [LINKAGE_EXCLUDED, 50], [TAX_AUTHORITY, 50]),
    record('balance-payment', '2025-05-10', [TAX_AUTHORITY, 1050], [BANK, 1050]),
    // advances, monthly payments of 1,000
    ...[2, 3, 4, 5, 6, 7].map(month =>
      record(
        `advance-${month}`,
        `2025-0${month}-15`,
        [TAX_AUTHORITY, 1000],
        [BANK, 1000],
        'Advance payment',
      ),
    ),
    // withholding at source moved to the tax authority
    record('withholding-credit', '2025-12-31', [TAX_AUTHORITY, 200], [WITHHOLDING, 200]),
    // the year's tax
    record('tax-charge-2025', '2025-12-31', [TAX_EXPENSES, 8000], [TAX_AUTHORITY, 8000]),
  ];
}

function exampleCharges() {
  return new Map<string, RollForwardChargeInfo>([
    ['balance-payment', charge('balance-payment', { yearsOfRelevance: [2024] })],
    ...[2, 3, 4, 5, 6, 7].map(
      month => [`advance-${month}`, charge(`advance-${month}`)] as [string, RollForwardChargeInfo],
    ),
    ['withholding-credit', charge('withholding-credit')],
    ['tax-charge-2025', charge('tax-charge-2025', { userDescription: 'Tax expenses charge for 2025' })],
  ]);
}

describe('buildTaxPayableRollForward', () => {
  it('rolls a year forward to the closing balance', () => {
    const result = buildTaxPayableRollForward(
      input({ records: exampleRecords(), charges: exampleCharges(), ledgerClosingBalance: 1800 }),
    );

    expect(result.openingBalance).toBe(1000);
    const amounts = Object.fromEntries(result.lines.map(line => [line.kind, line.amount]));
    expect(amounts).toEqual({
      PRIOR_YEAR_BALANCE: -1000,
      ADVANCES: -6000,
      WITHHOLDING: -200,
      TAX_FOR_YEAR: 8000,
      OTHER: 0,
    });
    expect(result.closingBalance).toBe(1800);
    expect(result.closingBalanceMeaning).toBe('PAYABLE');
    expect(result.taxForYearDifference).toBe(0);
    expect(result.checksPassed).toBe(true);
  });

  it('keeps the linkage in the prior-year line and reports it as added back', () => {
    const result = buildTaxPayableRollForward(
      input({ records: exampleRecords(), charges: exampleCharges(), ledgerClosingBalance: 1800 }),
    );
    const [payment] = result.lines.find(line => line.kind === 'PRIOR_YEAR_BALANCE')!.movements;
    expect(payment.chargeId).toBe('balance-payment');
    expect(payment.relatedYear).toBe(2024);
    expect(payment.expenseAccounts).toEqual([
      { entityId: LINKAGE_EXCLUDED, amount: 50, addedBack: true },
    ]);
  });

  it('flags interest on tax booked to a deductible account until it is noted', () => {
    const records = [
      record('late-payment', '2025-03-01', [INTEREST_EXPENSE, 30], [TAX_AUTHORITY, 30]),
      record('late-payment', '2025-03-01', [TAX_AUTHORITY, 30], [BANK, 30]),
    ];
    const charges = new Map([['late-payment', charge('late-payment', { yearsOfRelevance: [2024] })]]);
    const base = input({ records, charges, computedTax: 0, taxExpensesChargeId: null });

    const flagged = buildTaxPayableRollForward(base);
    // the charge nets to nil on the payable, but is listed for the interest it books
    const [movement] = flagged.lines.find(line => line.kind === 'PRIOR_YEAR_BALANCE')!.movements;
    expect(movement).toMatchObject({ chargeId: 'late-payment', amount: 0 });
    expect(movement.expenseAccounts).toEqual([
      { entityId: INTEREST_EXPENSE, amount: 30, addedBack: false },
    ]);
    expect(flagged.checks.find(c => c.kind === 'NON_DEDUCTIBLE_ADDED_BACK')!.passed).toBe(false);

    const noted = buildTaxPayableRollForward({
      ...base,
      notes: new Map([['late-payment', 'Added back by hand in the return']]),
    });
    expect(noted.checks.find(c => c.kind === 'NON_DEDUCTIBLE_ADDED_BACK')!.passed).toBe(true);
  });

  it('nets several tax payable accounts and ignores moves between them', () => {
    const records = [
      record('opening', '2024-12-31', [TAX_EXPENSES, 500], [TAX_BALANCES, 500]),
      record('reclass', '2025-01-05', [TAX_BALANCES, 500], [TAX_AUTHORITY, 500]),
      record('payment', '2025-02-01', [TAX_AUTHORITY, 500], [BANK, 500]),
    ];
    const charges = new Map([['payment', charge('payment', { userDescription: 'Assessment 2024' })]]);
    const result = buildTaxPayableRollForward(
      input({
        accountIds: [TAX_AUTHORITY, TAX_BALANCES],
        records,
        charges,
        computedTax: 0,
        taxExpensesChargeId: null,
      }),
    );
    expect(result.openingBalance).toBe(500);
    expect(result.lines.flatMap(line => line.movements).map(m => m.chargeId)).toEqual(['payment']);
    expect(result.closingBalance).toBe(0);
    expect(result.closingBalanceMeaning).toBe('SETTLED');
  });

  it('lists unclassified movements and needs a note on each', () => {
    const records = [record('refund', '2025-08-01', [BANK, 300], [TAX_AUTHORITY, 300])];
    const charges = new Map([['refund', charge('refund')]]);
    const base = input({
      records,
      charges,
      computedTax: 0,
      taxExpensesChargeId: null,
      ledgerClosingBalance: 300,
    });

    const result = buildTaxPayableRollForward(base);
    const other = result.lines.find(line => line.kind === 'OTHER')!;
    expect(other.movements.map(m => m.chargeId)).toEqual(['refund']);
    expect(result.checks.find(c => c.kind === 'OTHER_MOVEMENTS_EXPLAINED')!.passed).toBe(false);
    expect(result.checksPassed).toBe(false);

    const noted = buildTaxPayableRollForward({
      ...base,
      notes: new Map([['refund', 'Refund of an earlier year, see the assessment']]),
    });
    expect(noted.checks.find(c => c.kind === 'OTHER_MOVEMENTS_EXPLAINED')!.passed).toBe(true);
    expect(noted.lines.find(line => line.kind === 'OTHER')!.movements[0].note).toBe(
      'Refund of an earlier year, see the assessment',
    );
  });

  it('shows the difference between the tax booked and the tax computed', () => {
    const records = [record('tax-charge-2025', '2025-12-31', [TAX_EXPENSES, 7900], [TAX_AUTHORITY, 7900])];
    const result = buildTaxPayableRollForward(input({ records, ledgerClosingBalance: 7900 }));
    expect(result.taxForYearDifference).toBe(-100);
    const check = result.checks.find(c => c.kind === 'TAX_FOR_YEAR_MATCHES')!;
    expect(check.passed).toBe(false);
    expect(check.message).toContain('-100.00');
  });

  it('fails the tax check when the tax could not be computed', () => {
    const result = buildTaxPayableRollForward(input({ computedTax: null }));
    expect(result.taxForYearDifference).toBeNull();
    expect(result.checks.find(c => c.kind === 'TAX_FOR_YEAR_MATCHES')!.passed).toBe(false);
  });

  it('reports a ledger balance that does not match the roll-forward', () => {
    const records = [record('tax-charge-2025', '2025-12-31', [TAX_EXPENSES, 8000], [TAX_AUTHORITY, 8000])];
    const result = buildTaxPayableRollForward(input({ records, ledgerClosingBalance: 7000 }));
    expect(result.checks.find(c => c.kind === 'CLOSING_BALANCE_MATCHES_LEDGER')!.passed).toBe(false);
  });

  it('reads a debit closing balance as due back from the tax authority', () => {
    const records = [
      record('advance', '2025-03-15', [TAX_AUTHORITY, 2000], [BANK, 2000]),
      record('tax-charge-2025', '2025-12-31', [TAX_EXPENSES, 1500], [TAX_AUTHORITY, 1500]),
    ];
    const result = buildTaxPayableRollForward(
      input({ records, computedTax: 1500, ledgerClosingBalance: -500 }),
    );
    expect(result.closingBalance).toBe(-500);
    expect(result.closingBalanceMeaning).toBe('REFUNDABLE');
  });

  it('leaves records after the year out of the roll-forward', () => {
    const records = [record('advance', '2026-01-15', [TAX_AUTHORITY, 1000], [BANK, 1000])];
    const result = buildTaxPayableRollForward(
      input({ records, computedTax: 0, taxExpensesChargeId: null }),
    );
    expect(result.lines.flatMap(line => line.movements)).toEqual([]);
    expect(result.closingBalance).toBe(0);
  });
});

describe('classifyTaxPayableMovement', () => {
  const base = {
    chargeId: 'c',
    year: 2025,
    amount: -100,
    counterAccountIds: new Set([BANK]),
    relatedYears: [] as number[],
    text: '',
    isTaxExpensesCharge: false,
    withholdingAccountIds: new Set([WITHHOLDING]),
    internalWalletIds: new Set([BANK]),
    payableAccountIds: new Set([TAX_AUTHORITY]),
    date: '2025-06-15' as TimelessDateString,
  };

  it('counts a payment tied to the year as an advance', () => {
    expect(classifyTaxPayableMovement({ ...base, relatedYears: [2025] }).kind).toBe('ADVANCES');
  });

  it('counts a payment with no year information as an advance, and says so', () => {
    const { kind, reason } = classifyTaxPayableMovement(base);
    expect(kind).toBe('ADVANCES');
    expect(reason).toContain('no year of relevance');
  });

  it('counts a payment tied to an earlier year as a prior-year balance', () => {
    expect(classifyTaxPayableMovement({ ...base, relatedYears: [2023] })).toMatchObject({
      kind: 'PRIOR_YEAR_BALANCE',
      relatedYear: 2023,
    });
  });

  it('counts a movement tied to a later year as other', () => {
    expect(classifyTaxPayableMovement({ ...base, relatedYears: [2026] }).kind).toBe('OTHER');
  });

  it('reads withholding from the description when no withholding account is involved', () => {
    expect(
      classifyTaxPayableMovement({
        ...base,
        counterAccountIds: new Set(['customer']),
        text: 'ניכוי במקור from Customer A',
      }).kind,
    ).toBe('WITHHOLDING');
  });

  it('puts the tax-expense charge first', () => {
    expect(
      classifyTaxPayableMovement({ ...base, isTaxExpensesCharge: true, relatedYears: [2024] }).kind,
    ).toBe('TAX_FOR_YEAR');
  });
});

describe('relatedYearsOfCharge', () => {
  it('prefers the years of relevance over the description', () => {
    expect(
      relatedYearsOfCharge(
        charge('c', { yearsOfRelevance: [2024], userDescription: 'Balance for 2023' }),
      ),
    ).toEqual([2024]);
  });

  it('reads the years the description names', () => {
    expect(relatedYearsOfCharge(charge('c', { userDescription: 'Balance 2023 and 2022' }))).toEqual(
      [2022, 2023],
    );
  });
});

describe('the balance-sheet line', () => {
  /** The year's tax split by a year-end charge between the tax authority and a tax category of its own */
  const splitRecords = () => [
    record('opening', '2024-12-31', [TAX_EXPENSES, 300], [TAX_BALANCES, 300]),
    record('tax-charge-2025', '2025-12-31', [TAX_EXPENSES, 6000], [TAX_AUTHORITY, 6000]),
    record('tax-charge-2025', '2025-12-31', [TAX_EXPENSES, 2000], [TAX_BALANCES, 2000]),
  ];
  const lineAccounts = [
    { entityId: TAX_AUTHORITY, name: 'Tax authority', balance: 6000 },
    { entityId: TAX_BALANCES, name: 'Tax balances', balance: 2300 },
  ];

  it('nets both accounts of the line when both are tax payable accounts', () => {
    const result = buildTaxPayableRollForward(
      input({
        accountIds: [TAX_AUTHORITY, TAX_BALANCES],
        lineAccounts,
        records: splitRecords(),
      }),
    );
    expect(result.openingBalance).toBe(300);
    expect(result.lines.find(line => line.kind === 'TAX_FOR_YEAR')!.amount).toBe(8000);
    expect(result.closingBalance).toBe(8300);
    expect(result.ledgerClosingBalance).toBe(8300);
    expect(result.missingAccountIds).toEqual([]);
    expect(result.checksPassed).toBe(true);
  });

  it('fails, naming the account, when a list leaves an account of the line out', () => {
    const result = buildTaxPayableRollForward(
      input({
        accountIds: [TAX_AUTHORITY],
        accountsSource: 'ADMIN_CONTEXT',
        lineAccounts,
        records: splitRecords(),
      }),
    );
    // the closing is the tax authority alone, and is no longer the balance-sheet line
    expect(result.closingBalance).toBe(6000);
    expect(result.ledgerClosingBalance).toBe(8300);
    expect(result.missingAccountIds).toEqual([TAX_BALANCES]);
    const check = result.checks.find(c => c.kind === 'CLOSING_BALANCE_MATCHES_LEDGER')!;
    expect(check.passed).toBe(false);
    expect(check.message).toContain('Tax balances (2300.00)');
    // and the tax booked on the left-out account is missing from the tax for the year
    expect(result.taxForYearDifference).toBe(-2000);
  });

  it('reports a tax payable account outside the line', () => {
    const result = buildTaxPayableRollForward(
      input({
        accountIds: [TAX_AUTHORITY, WITHHOLDING],
        accountsSource: 'ADMIN_CONTEXT',
        computedTax: 0,
        taxExpensesChargeId: null,
      }),
    );
    expect(result.outsideLineAccountIds).toEqual([WITHHOLDING]);
    expect(result.checks.find(c => c.kind === 'CLOSING_BALANCE_MATCHES_LEDGER')!.passed).toBe(false);
  });
});

describe('advances', () => {
  it('counts the January payment of the December advance as an advance of the year before', () => {
    const records = [
      record('december-advance', '2025-01-12', [TAX_AUTHORITY, 700], [BANK, 700]),
      record('tax-charge-2024', '2024-12-31', [TAX_EXPENSES, 700], [TAX_AUTHORITY, 700]),
    ];
    const charges = new Map([
      [
        'december-advance',
        charge('december-advance', {
          userDescription: 'Advance Tax for 12/2024',
          yearsOfRelevance: [2024],
        }),
      ],
    ]);
    const result = buildTaxPayableRollForward(
      input({ records, charges, computedTax: 0, taxExpensesChargeId: null }),
    );
    const [movement] = result.lines.find(line => line.kind === 'ADVANCES')!.movements;
    expect(movement).toMatchObject({
      chargeId: 'december-advance',
      relatedYear: 2024,
      advancePeriod: { year: 2024, month: 12, deduced: false },
    });
    expect(result.lines.find(line => line.kind === 'PRIOR_YEAR_BALANCE')!.movements).toEqual([]);
    // it pays the year before: not one of the year's own advances
    expect(result.advancesForYear.movements).toEqual([]);
  });

  it('gathers the advances for the year: February to December, and December paid the year after', () => {
    const records = [
      // the December 2024 advance, paid in January 2025
      record('advance-2025-01', '2025-01-15', [TAX_AUTHORITY, 500], [BANK, 500]),
      ...[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(month =>
        record(
          `advance-2025-${month}`,
          `2025-${String(month).padStart(2, '0')}-15`,
          [TAX_AUTHORITY, 500],
          [BANK, 500],
        ),
      ),
      // the December 2025 advance, paid in January 2026
      record('advance-2026-01', '2026-01-15', [TAX_AUTHORITY, 500], [BANK, 500]),
    ];
    const result = buildTaxPayableRollForward(
      input({ records, computedTax: 0, taxExpensesChargeId: null, ledgerClosingBalance: -6000 }),
    );

    // the roll-forward has the twelve payments made in 2025
    expect(result.lines.find(line => line.kind === 'ADVANCES')!.movements).toHaveLength(12);
    expect(result.closingBalance).toBe(-6000);
    // the advances for 2025 are January to December 2025, paid February 2025 to January 2026
    expect(result.advancesForYear.amount).toBe(6000);
    expect(
      result.advancesForYear.movements.map(
        movement => `${movement.advancePeriod!.year}-${movement.advancePeriod!.month}`,
      ),
    ).toEqual([
      '2025-1',
      '2025-2',
      '2025-3',
      '2025-4',
      '2025-5',
      '2025-6',
      '2025-7',
      '2025-8',
      '2025-9',
      '2025-10',
      '2025-11',
      '2025-12',
    ]);
  });

  it('deduces the month an advance pays from its date', () => {
    expect(deducedAdvancePeriod('2025-03-10' as TimelessDateString)).toEqual({
      year: 2025,
      month: 2,
      deduced: true,
    });
    expect(deducedAdvancePeriod('2025-01-20' as TimelessDateString)).toEqual({
      year: 2024,
      month: 12,
      deduced: true,
    });
    expect(deducedAdvancePeriod('2025-03-28' as TimelessDateString)).toEqual({
      year: 2025,
      month: 3,
      deduced: true,
    });
  });

  it('reads MM/YYYY as a period, and not the tail of a full date', () => {
    expect(periodInText('Advance Tax for 12/2024')).toEqual({ year: 2024, month: 12 });
    expect(periodInText('מקדמה 03-2025')).toEqual({ year: 2025, month: 3 });
    expect(periodInText('Payment of 15/01/2025')).toBeNull();
  });
});

describe('linkage and interest on a refund', () => {
  const refund = (incomeAccount: string) => [
    // a refund of an earlier year, with 40 of interest
    record('refund', '2025-09-01', [BANK, 1040], [TAX_AUTHORITY, 1040]),
    record('refund', '2025-09-01', [TAX_AUTHORITY, 40], [incomeAccount, 40]),
  ];
  const charges = new Map([['refund', charge('refund', { yearsOfRelevance: [2023] })]]);
  const base = { charges, computedTax: 0, taxExpensesChargeId: null, ledgerClosingBalance: 1000 };

  it('is flagged when booked to an account the computation taxes', () => {
    const result = buildTaxPayableRollForward(input({ ...base, records: refund(INTEREST_INCOME) }));
    const [movement] = result.lines.find(line => line.kind === 'PRIOR_YEAR_BALANCE')!.movements;
    expect(movement.amount).toBe(1000);
    expect(movement.expenseAccounts).toEqual([
      { entityId: INTEREST_INCOME, amount: -40, addedBack: false },
    ]);
    expect(result.checks.find(c => c.kind === 'REFUND_LINKAGE_EXCLUDED')!.passed).toBe(false);
    expect(result.checks.find(c => c.kind === 'NON_DEDUCTIBLE_ADDED_BACK')!.passed).toBe(true);
  });

  it('passes on a tax-excluded linkage account', () => {
    const result = buildTaxPayableRollForward(input({ ...base, records: refund(LINKAGE_EXCLUDED) }));
    expect(result.checks.find(c => c.kind === 'REFUND_LINKAGE_EXCLUDED')!.passed).toBe(true);
  });

  it('passes with a note', () => {
    const result = buildTaxPayableRollForward(
      input({
        ...base,
        records: refund(INTEREST_INCOME),
        notes: new Map([['refund', 'Left out of taxable income in the return']]),
      }),
    );
    expect(result.checks.find(c => c.kind === 'REFUND_LINKAGE_EXCLUDED')!.passed).toBe(true);
  });
});

describe('related years from the ledger records', () => {
  it('reads the record descriptions when the charge names no year', () => {
    expect(
      relatedYearsOfCharge(charge('c'), [
        record('c', '2025-04-01', [TAX_AUTHORITY, 10], [BANK, 10], 'Balance of 2023'),
      ]),
    ).toEqual([2023]);
  });
});

describe('a withholding account on the tax payable line', () => {
  /** A foreign dividend of 100 with 15 withheld abroad: bank 85, foreign withholding 15 */
  const foreignDividend: RollForwardLedgerRecord = {
    ...record('dividend', '2025-04-01', [BANK, 85], [DIVIDEND_INCOME, 100]),
    debit_entity2: FOREIGN_WITHHOLDING,
    debit_local_amount2: '15',
  };
  const base = {
    accountIds: [TAX_AUTHORITY, FOREIGN_WITHHOLDING],
    withholdingAccountIds: [WITHHOLDING, FOREIGN_WITHHOLDING],
    lineAccounts: [
      { entityId: TAX_AUTHORITY, name: 'Tax authority', balance: 0 },
      { entityId: FOREIGN_WITHHOLDING, name: 'Foreign withholding', balance: -15 },
    ],
    records: [foreignDividend],
    computedTax: 0,
    taxExpensesChargeId: null,
  };

  it('classes a movement on the withholding account itself as withholding, not other', () => {
    const result = buildTaxPayableRollForward(input(base));
    const [movement] = result.lines.find(line => line.kind === 'WITHHOLDING')!.movements;
    expect(movement).toMatchObject({ chargeId: 'dividend', amount: -15 });
    expect(result.lines.find(line => line.kind === 'OTHER')!.movements).toEqual([]);
    expect(result.checks.find(c => c.kind === 'OTHER_MOVEMENTS_EXPLAINED')!.passed).toBe(true);
  });

  it('does not take the income the tax was withheld from for linkage on a refund', () => {
    const result = buildTaxPayableRollForward(input(base));
    expect(result.checks.find(c => c.kind === 'REFUND_LINKAGE_EXCLUDED')!.passed).toBe(true);
  });
});

describe('the refund linkage check', () => {
  /** Interest credited against the tax authority with no money moving: a year-end correction */
  const correction = (incomeAccount: string) => [
    record('correction', '2025-12-31', [TAX_AUTHORITY, 20], [incomeAccount, 20]),
  ];
  const base = { computedTax: 0, taxExpensesChargeId: null, ledgerClosingBalance: -20 };

  it('checks income against the tax authority with no money received, and fails it when taxable', () => {
    const result = buildTaxPayableRollForward(input({ ...base, records: correction(INTEREST_INCOME) }));
    expect(result.checks.find(c => c.kind === 'REFUND_LINKAGE_EXCLUDED')!.passed).toBe(false);
  });

  it('passes it on a tax-excluded account on sort code 990', () => {
    const result = buildTaxPayableRollForward(input({ ...base, records: correction(LINKAGE_EXCLUDED) }));
    expect(result.checks.find(c => c.kind === 'REFUND_LINKAGE_EXCLUDED')!.passed).toBe(true);
  });
});

describe('the foreign tax credit of the tax-expense charge', () => {
  /** The year's tax of 8,000, of which 300 is paid by foreign tax withheld (a credit) */
  const taxCharge = () => [
    record('tax-charge-2025', '2025-12-31', [TAX_EXPENSES, 8000], [TAX_AUTHORITY, 8000]),
    {
      ...record(
        'tax-charge-2025',
        '2025-12-31',
        [TAX_AUTHORITY, 300],
        [FOREIGN_WITHHOLDING, 300],
        'Foreign tax credit for 2025',
      ),
      reference1: 'foreign-tax-credit',
    },
  ];

  it('counts the credit as withholding, so the tax for the year stays the tax computed', () => {
    const result = buildTaxPayableRollForward(
      input({ records: taxCharge(), ledgerClosingBalance: 7700 }),
    );
    expect(result.lines.find(line => line.kind === 'TAX_FOR_YEAR')!.amount).toBe(8000);
    const [credit] = result.lines.find(line => line.kind === 'WITHHOLDING')!.movements;
    expect(credit).toMatchObject({ chargeId: 'tax-charge-2025', amount: -300 });
    expect(credit.key).not.toBe(credit.chargeId);
    expect(result.taxForYearDifference).toBe(0);
    expect(result.checks.find(c => c.kind === 'TAX_FOR_YEAR_MATCHES')!.passed).toBe(true);
    expect(result.closingBalance).toBe(7700);
  });

  it('nets the credit away when the withholding account is a tax payable account too', () => {
    const result = buildTaxPayableRollForward(
      input({
        accountIds: [TAX_AUTHORITY, FOREIGN_WITHHOLDING],
        withholdingAccountIds: [WITHHOLDING, FOREIGN_WITHHOLDING],
        lineAccounts: [
          { entityId: TAX_AUTHORITY, name: 'Tax authority', balance: 7700 },
          { entityId: FOREIGN_WITHHOLDING, name: 'Foreign withholding', balance: 300 },
        ],
        records: taxCharge(),
      }),
    );
    expect(result.lines.find(line => line.kind === 'TAX_FOR_YEAR')!.amount).toBe(8000);
    expect(result.lines.find(line => line.kind === 'WITHHOLDING')!.movements).toEqual([]);
    expect(result.checks.find(c => c.kind === 'TAX_FOR_YEAR_MATCHES')!.passed).toBe(true);
  });
});

describe('the non-taxable linkage sort codes', () => {
  it('follow the business settings, not a fixed sort code', () => {
    const LINKAGE_985 = 'linkage-985-category';
    const records = [
      record('late-payment', '2025-03-01', [LINKAGE_985, 30], [TAX_AUTHORITY, 30]),
    ];
    const base = {
      records,
      charges: new Map([['late-payment', charge('late-payment', { yearsOfRelevance: [2024] })]]),
      entities: new Map([...entities, [LINKAGE_985, { sortCode: 985, taxExcluded: true }]]),
      computedTax: 0,
      taxExpensesChargeId: null,
      ledgerClosingBalance: 30,
    };
    const without = buildTaxPayableRollForward(input(base));
    expect(without.checks.find(c => c.kind === 'NON_DEDUCTIBLE_ADDED_BACK')!.passed).toBe(false);
    const withSetting = buildTaxPayableRollForward(
      input({ ...base, nontaxableLinkageSortCodes: [985] }),
    );
    expect(withSetting.checks.find(c => c.kind === 'NON_DEDUCTIBLE_ADDED_BACK')!.passed).toBe(
      true,
    );
  });
});
