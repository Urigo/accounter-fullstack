import { describe, expect, it } from 'vitest';
import { validateStatementsSettings, type StatementsSettings } from '../settings.helper.js';
import { buildStatements } from '../statements-builder.helper.js';
import type { ModelRow, StatementsModel } from '../statements-model.helper.js';
import { figureOf, wholeShekels } from '../statements-text.helper.js';
import {
  account,
  ACCOUNTS,
  BALANCE_SHEET_NODES,
  ENTRIES,
  heading,
  input,
  itemOf,
  settings,
  sumsOf,
  YEAR,
  type Entry,
} from './statements-fixture.js';

/*
 * The figures that print against each other, on the invented company of `statements-fixture.ts`:
 * the two totals of the balance sheet, the prior year's retained earnings movement, a ledger that
 * is off by less than a shekel, rounding to whole shekels, and a row that moves by its net.
 *
 * The balance sheet of the fixture at the end of 2025: cash 3,450.00, customers 1,001.00 and
 * advances to suppliers 399.70 are 4,850.70 of assets; suppliers 850.20, creditors 1,050.00,
 * share capital 1,000.00 and retained earnings 1,950.50 are 4,850.70 as well.
 */

const extra = (year: number, debit: string, credit: string, amount: number): Entry => ({
  year,
  debit,
  credit,
  amount,
});

const checkOf = (model: StatementsModel, key: string) => {
  const check = model.checks.find(candidate => candidate.key === key);
  if (!check) {
    throw new Error(`No check ${key}`);
  }
  return check;
};

const rowOf = (model: StatementsModel, key: string): ModelRow => {
  const row = [
    ...model.balanceSheet.rows,
    ...model.profitAndLoss.rows,
    ...(model.retainedEarnings?.rows ?? []),
    ...model.notes.flatMap(note =>
      note.blocks.flatMap(block =>
        block.type === 'breakdown' ? [...block.rows, block.total] : [],
      ),
    ),
  ].find(candidate => candidate.key === key);
  if (!row) {
    throw new Error(`Row ${key} is not printed`);
  }
  return row;
};

const sumRow = (from: StatementsSettings, key: string) => {
  const row = from.statements.balanceSheet.find(candidate => candidate.key === key);
  if (row?.kind !== 'subtotal' && row?.kind !== 'total') {
    throw new Error(`No sum ${key}`);
  }
  return row;
};

/** The checks that looked at the balance sheet before its totals were compared. */
const OTHER_CHECKS = ['links', 'all-placed', 'retained-earnings', 'profit-equals-ledger'] as const;

describe('the two totals of the balance sheet', () => {
  it('pass on the books as they are', () => {
    const model = buildStatements(input());
    expect(checkOf(model, 'balance-sheet-equal')).toMatchObject({ status: 'PASS', details: [] });
    expect(rowOf(model, 'totalAssets').current?.text).toBe('4,851');
    expect(rowOf(model, 'totalLiabilitiesAndEquity').current?.text).toBe('4,851');
  });

  it('fail for an item a subtotal leaves out: the totals print different figures', () => {
    const changed = settings();
    const currentAssets = sumRow(changed, 'currentAssets');
    currentAssets.terms = currentAssets.terms.filter(term => term.key !== 'customers');
    expect(validateStatementsSettings(changed).errors).toEqual([]);
    const model = buildStatements(input({ settings: changed }));

    // the document itself is wrong, and the items of the two sides are still equal
    expect(rowOf(model, 'totalAssets').current?.text).toBe('3,850');
    expect(rowOf(model, 'totalLiabilitiesAndEquity').current?.text).toBe('4,851');
    for (const key of OTHER_CHECKS) {
      expect(checkOf(model, key).status, key).toBe('PASS');
    }
    expect(checkOf(model, 'balance-sheet-equal')).toEqual({
      key: 'balance-sheet-equal',
      status: 'FAIL',
      message:
        'The totals of the balance sheet are not what its items add up to: "סה"כ נכסים" is off by 1,001.00 in 2025.',
      details: [
        'In 2025 "סה"כ נכסים" comes to 3,849.70, and the items it should add up come to 4,850.70, a difference of 1,001.00.',
        'In 2025 no total of the balance sheet adds up "לקוחות", which has 1,001.00: "סה"כ נכסים" is short of it.',
        'In 2024 "סה"כ נכסים" comes to 1,300.00, and the items it should add up come to 3,300.40, a difference of 2,000.40.',
        'In 2024 no total of the balance sheet adds up "לקוחות", which has 2,000.40: "סה"כ נכסים" is short of it.',
      ],
    });
  });

  it('fail for an item that was added to no total', () => {
    const changed = settings();
    const at = changed.statements.balanceSheet.findIndex(row => row.key === 'liabilities');
    changed.statements.balanceSheet.splice(at, 0, {
      kind: 'item',
      key: 'loans',
      label: 'הלוואות',
      side: 'credit',
      nodeIds: ['bs-loans'],
    });
    expect(validateStatementsSettings(changed).errors).toEqual([]);
    const model = buildStatements(
      input({
        settings: changed,
        templates: {
          balanceSheet: {
            name: 'Balance sheet',
            nodes: [
              ...BALANCE_SHEET_NODES,
              heading('bs-loans', 'bs-liabilities'),
              account('loan', 'bs-loans'),
            ],
          },
          profitAndLoss: input().templates.profitAndLoss,
        },
        accounts: new Map([...ACCOUNTS, ['loan', { name: 'Account loan', sortCode: 540 }]]),
        sums: sumsOf([...ENTRIES, extra(2025, 'bank', 'loan', 700)]),
      }),
    );
    expect(rowOf(model, 'totalAssets').current?.text).toBe('5,551');
    expect(rowOf(model, 'totalLiabilitiesAndEquity').current?.text).toBe('4,851');
    for (const key of OTHER_CHECKS) {
      expect(checkOf(model, key).status, key).toBe('PASS');
    }
    expect(checkOf(model, 'balance-sheet-equal')).toMatchObject({
      status: 'FAIL',
      message:
        'The totals of the balance sheet are not what its items add up to: "סה"כ התחייבויות והון" is off by 700.00 in 2025.',
      details: [
        'In 2025 "סה"כ התחייבויות והון" comes to 4,850.70, and the items it should add up come to 5,550.70, a difference of 700.00.',
        'In 2025 no total of the balance sheet adds up "הלוואות", which has 700.00: "סה"כ התחייבויות והון" is short of it.',
      ],
    });
  });

  it('fail for a term with the wrong sign', () => {
    const changed = settings();
    sumRow(changed, 'currentAssets').terms.find(term => term.key === 'customers')!.sign = -1;
    const model = buildStatements(input({ settings: changed }));
    expect(rowOf(model, 'totalAssets').current?.text).toBe('2,849');
    for (const key of OTHER_CHECKS) {
      expect(checkOf(model, key).status, key).toBe('PASS');
    }
    const check = checkOf(model, 'balance-sheet-equal');
    expect(check.status).toBe('FAIL');
    expect(check.message).toBe(
      'The totals of the balance sheet are not what its items add up to: "סה"כ נכסים" is off by 2,002.00 in 2025.',
    );
    expect(check.details).toContain(
      'In 2025 "סה"כ נכסים" deducts "לקוחות", which has 1,001.00 and is on the total\'s own side, where it should add it.',
    );
  });

  it('fail for an item of one side that the total of the other side adds', () => {
    const changed = settings();
    sumRow(changed, 'totalAssets').terms.push({ key: 'capital', sign: 1 });
    const check = checkOf(buildStatements(input({ settings: changed })), 'balance-sheet-equal');
    expect(check.status).toBe('FAIL');
    expect(check.details).toContain(
      'In 2025 "סה"כ נכסים" adds "הון מניות", which has 1,000.00 and is on the other side of the balance sheet, where it could only deduct it.',
    );
  });

  it('fail for an item that two subtotals of a total both add', () => {
    const changed = settings();
    sumRow(changed, 'nonCurrentAssets').terms.push({ key: 'cash', sign: 1 });
    const check = checkOf(buildStatements(input({ settings: changed })), 'balance-sheet-equal');
    expect(check.status).toBe('FAIL');
    expect(check.details).toContain(
      'In 2025 the totals of the balance sheet count "מזומנים", which has 3,450.00, more than once.',
    );
  });

  it('take an item that is netted in the total of the other side, deducted there', () => {
    // the suppliers are shown as a deduction from the assets, and are no liability
    const changed = settings();
    const liabilities = sumRow(changed, 'liabilities');
    liabilities.terms = liabilities.terms.filter(term => term.key !== 'suppliers');
    sumRow(changed, 'totalAssets').terms.push({ key: 'suppliers', sign: -1 });
    const model = buildStatements(input({ settings: changed }));
    // 4,850.70 less the suppliers' 850.20, on both sides
    expect(rowOf(model, 'totalAssets').current?.exact).toBe(4000.5);
    expect(rowOf(model, 'totalLiabilitiesAndEquity').current?.exact).toBe(4000.5);
    expect(checkOf(model, 'balance-sheet-equal')).toMatchObject({ status: 'PASS', details: [] });
  });

  it('say nothing of an item with no figure that no total adds up', () => {
    const changed = settings();
    sumRow(changed, 'nonCurrentAssets').terms = [];
    const model = buildStatements(input({ settings: changed }));
    expect(checkOf(model, 'balance-sheet-equal')).toMatchObject({ status: 'PASS', details: [] });
  });

  it('are compared in a prior year that was finalized, as they print', () => {
    const final = buildStatements(input({ year: YEAR - 1, sums: sumsOf(ENTRIES, YEAR - 1) }));
    const changed = settings();
    // one total as it was filed, and not the other
    changed.priorOverrides = { totalAssets: { amount: 3400 } };
    const check = checkOf(
      buildStatements(input({ settings: changed, priorFinal: final })),
      'prior-year',
    );
    expect(check.status).toBe('FAIL');
    expect(check.details).toContain(
      'In 2024 "סה"כ נכסים" prints 3,400 and "סה"כ התחייבויות והון" prints 3,300, a difference of 100.',
    );
  });
});

describe('a ledger whose debits and credits differ', () => {
  /** The books with the bank account off by this much, with nothing against it. */
  const off = (shekels: number, entries: Entry[] = ENTRIES) => {
    const sums = sumsOf(entries);
    return buildStatements(
      input({ sums: { ...sums, year: { ...sums.year, bank: sums.year['bank']! + shekels } } }),
    );
  };

  it('fails nothing by itself under one shekel, while the totals print the same figure', () => {
    // 4,850.55 and 4,850.70 both print 4,851
    const model = off(0.15);
    expect(rowOf(model, 'totalAssets').current?.text).toBe('4,851');
    expect(checkOf(model, 'balance-sheet-equal')).toEqual({
      key: 'balance-sheet-equal',
      status: 'PASS',
      message:
        'The debit side and the credit side of the balance sheet are equal in every year that prints.',
      details: [
        'In the ledger up to the end of 2025 the debits and the credits of all the accounts differ by 0.15, which is under one shekel and fails nothing by itself.',
      ],
    });
  });

  it('is named, with the amount, when it makes the two totals print different figures', () => {
    // 4,849.71 prints 4,850 beside 4,851
    expect(checkOf(off(0.99), 'balance-sheet-equal')).toEqual({
      key: 'balance-sheet-equal',
      status: 'FAIL',
      message:
        'The two totals of the balance sheet print different figures. Up to the end of 2025 the debits and the credits of the ledger itself differ by 0.99, and the two totals of the balance sheet round to either side of it: "סה"כ נכסים" prints 4,850 and "סה"כ התחייבויות והון" prints 4,851.',
      details: [
        'Up to the end of 2025 the debits and the credits of the ledger itself differ by 0.99, and the two totals of the balance sheet round to either side of it: "סה"כ נכסים" prints 4,850 and "סה"כ התחייבויות והון" prints 4,851.',
        'In the ledger up to the end of 2025 the debits and the credits of all the accounts differ by 0.99, which is under one shekel and fails nothing by itself.',
      ],
    });
  });

  it('is named when a difference of under an agora falls on half a shekel', () => {
    // both sides at 4,850.50, which prints 4,851; the assets lose 0.6 of an agora
    const check = checkOf(
      off(0.006, [...ENTRIES, extra(2025, 'expense', 'bank', 0.2)]),
      'balance-sheet-equal',
    );
    expect(check.status).toBe('FAIL');
    expect(check.details[0]).toBe(
      'Up to the end of 2025 the debits and the credits of the ledger itself differ by 0.01, and the two totals of the balance sheet round to either side of it: "סה"כ נכסים" prints 4,850 and "סה"כ התחייבויות והון" prints 4,851.',
    );
  });

  it('fails as a ledger that does not balance from one shekel up', () => {
    expect(checkOf(off(1), 'balance-sheet-equal')).toMatchObject({
      status: 'FAIL',
      message:
        'The ledger itself does not balance: up to the end of 2025 its debits and its credits differ by 1.00, so the balance sheet cannot balance.',
    });
  });

  it('still fails for an account under no row, beside a ledger that is nearly off', () => {
    const sums = sumsOf(ENTRIES);
    const model = buildStatements(
      input({
        sums: {
          ...sums,
          year: { ...sums.year, bank: sums.year['bank']! + 0.15 - 40, stray: 40 },
        },
        accounts: new Map([...ACCOUNTS, ['stray', { name: 'Account stray', sortCode: 550 }]]),
      }),
    );
    expect(checkOf(model, 'balance-sheet-equal')).toMatchObject({
      status: 'FAIL',
      message:
        'The balance sheet does not balance: its debit side and its credit side differ by 39.85 in 2025.',
    });
  });
});

describe('the retained earnings movement of the prior year', () => {
  // 2024 as it was finalized: opening 300.00, a result of 800.10, no dividend, closing 1,100.10
  const final = buildStatements(input({ year: YEAR - 1, sums: sumsOf(ENTRIES, YEAR - 1) }));
  const withOverrides = (
    priorOverrides: StatementsSettings['priorOverrides'],
    dividendInBrackets?: boolean,
  ) => {
    const changed = settings();
    changed.priorOverrides = priorOverrides;
    if (dividendInBrackets !== undefined) {
      changed.retainedEarnings!.dividendInBrackets = dividendInBrackets;
    }
    return buildStatements(input({ settings: changed, priorFinal: final }));
  };

  it('must add up: an opening balance that does not lead to the closing one is named', () => {
    const check = checkOf(
      withOverrides({ 'retainedEarningsMovement.opening': { amount: 250 } }),
      'prior-year',
    );
    expect(check.status).toBe('FAIL');
    expect(check.details).toContain(
      'The retained earnings movement of 2024 does not add up: an opening balance of 250, a result of 800 and a dividend of 0 give 1,050, and the closing balance prints 1,100; they differ by 50, which is more than rounding explains.',
    );
  });

  it('adds up within what rounding explains, and the place is listed for information', () => {
    const model = withOverrides({ 'retainedEarningsMovement.opening': { amount: 302 } });
    expect(checkOf(model, 'prior-year').status).toBe('INFO');
    expect(checkOf(model, 'shown-sums').details).toContain(
      '"יתרה לסוף השנה" in 2024: the printed rows add up to 1,102 and the printed figure is 1,100, a difference of 2.',
    );
  });

  it('takes the override of the dividend as the amount distributed, and prints it as the settings say', () => {
    const overrides = {
      'retainedEarningsMovement.dividend': { amount: 100 },
      'retainedEarningsMovement.opening': { amount: 400 },
    };
    const inBrackets = withOverrides(overrides);
    expect(rowOf(inBrackets, 'retainedEarningsMovement.dividend').prior).toEqual({
      exact: -100,
      shown: -100,
      text: '(100)',
    });
    const plain = withOverrides(overrides, false);
    expect(rowOf(plain, 'retainedEarningsMovement.dividend').prior).toEqual({
      exact: 100,
      shown: 100,
      text: '100',
    });
    // a deduction either way: 400 + 800 - 100 is the 1,100 that closes the year
    for (const model of [inBrackets, plain]) {
      expect(checkOf(model, 'prior-year').status).toBe('INFO');
      expect(checkOf(model, 'shown-sums').details.filter(line => line.includes('2024'))).toEqual(
        [],
      );
    }
  });

  it('names a dividend that the rest of the movement does not have', () => {
    const check = checkOf(
      withOverrides({ 'retainedEarningsMovement.dividend': { amount: 100 } }),
      'prior-year',
    );
    expect(check.details).toContain(
      'The retained earnings movement of 2024 does not add up: an opening balance of 300, a result of 800 and a dividend of 100 give 1,000, and the closing balance prints 1,100; they differ by 100, which is more than rounding explains.',
    );
  });

  it('reads a dividend override that was stored with a minus as the amount', () => {
    const model = withOverrides({ 'retainedEarningsMovement.dividend': { amount: -100 } });
    expect(rowOf(model, 'retainedEarningsMovement.dividend').prior?.text).toBe('(100)');
  });
});

describe('rounding to whole shekels', () => {
  it('rounds once, from the sum itself: 100.495 is 100', () => {
    expect(wholeShekels(10_049.5)).toBe(100);
    expect(wholeShekels(-10_049.5)).toBe(-100);
    expect(wholeShekels(10_050)).toBe(101);
    // to the agora it is 100.50, and in whole shekels it is still under half
    expect(figureOf(10_049.5)).toEqual({ exact: 100.5, shown: 100, text: '100' });
    expect(figureOf(-10_049.5)).toEqual({ exact: -100.5, shown: -100, text: '(100)' });
  });

  it('prints a row that adds up to 100.495 as 100', () => {
    const model = buildStatements(
      input({
        sums: {
          beforePriorYear: {},
          priorYear: {},
          year: { bank: -100.495, capital: 100.495 },
        },
      }),
    );
    expect(rowOf(model, 'cash').current).toEqual({ exact: 100.5, shown: 100, text: '100' });
    expect(rowOf(model, 'totalAssets').current?.text).toBe('100');
    expect(rowOf(model, 'totalLiabilitiesAndEquity').current?.text).toBe('100');
  });
});

describe('a row with note rows that moves by its net', () => {
  /** The creditors with an account of their own beside their two note rows. */
  const netted = (sums: Record<string, number>) => {
    const changed = settings();
    const creditors = itemOf(changed, 'balanceSheet', 'creditors');
    creditors.splitBySignTo = 'debtors.advances';
    creditors.splitBy = 'net';
    delete itemOf(changed, 'balanceSheet', 'suppliers').splitBySignTo;
    expect(validateStatementsSettings(changed).errors).toEqual([]);
    return buildStatements(
      input({
        settings: changed,
        templates: {
          balanceSheet: {
            name: 'Balance sheet',
            nodes: [...BALANCE_SHEET_NODES, account('accrued', 'bs-creditors')],
          },
          profitAndLoss: input().templates.profitAndLoss,
        },
        accounts: new Map([...ACCOUNTS, ['accrued', { name: 'Account accrued', sortCode: 550 }]]),
        sums: { beforePriorYear: {}, priorYear: {}, year: sums },
      }),
    );
  };

  it('stays when the line is on its own side: its own accounts and its note rows together', () => {
    // its own account is 10 in debit, the employees are owed 100: the line is 90 in credit
    const model = netted({ accrued: -10, payroll: 100, bank: -90 });
    expect(rowOf(model, 'creditors').current).toEqual({ exact: 90, shown: 90, text: '90' });
    expect(model.balanceSheet.rows.map(row => row.key)).not.toContain('debtors');
    expect(checkOf(model, 'balance-sheet-equal').status).toBe('PASS');
  });

  it('moves its own accounts when the line is on the other side', () => {
    // 10 in debit beside 4 in credit: the line is 6 in debit, and the note row decides for itself
    const model = netted({ accrued: -10, payroll: 4, bank: 6 });
    expect(rowOf(model, 'debtors.advances').current?.text).toBe('10');
    expect(rowOf(model, 'creditors').current?.text).toBe('4');
    expect(checkOf(model, 'balance-sheet-equal').status).toBe('PASS');
  });
});
