import { describe, expect, it } from 'vitest';
import { validateStatementsSettings, type StatementsSettings } from '../settings.helper.js';
import { buildStatements } from '../statements-builder.helper.js';
import type { ModelRow, StatementsModel } from '../statements-model.helper.js';
import {
  account,
  ACCOUNTS,
  BALANCE_SHEET_NODES,
  ENTRIES,
  heading,
  input,
  itemOf,
  PROFIT_AND_LOSS_NODES,
  settings,
  sumsOf,
  type Entry,
} from './statements-fixture.js';

/*
 * A row a person adds to a section of the statements is in the totals of that section, on the
 * invented company of `statements-fixture.ts`. An item that no total adds up is in
 * `statements-printed-totals.helper.test.ts`: the check names it.
 */

const LOAN: Entry = { year: 2025, debit: 'bank', credit: 'loan', amount: 700 };
const GRANT: Entry = { year: 2025, debit: 'bank', credit: 'grant', amount: 90 };

/** The statements of the company with a loan and a grant in its books. */
const build = (
  changed: StatementsSettings,
  profitAndLossNodes: ReturnType<typeof heading>[] = [],
): StatementsModel => {
  expect(validateStatementsSettings(changed).errors).toEqual([]);
  return buildStatements(
    input({
      settings: changed,
      templates: {
        balanceSheet: {
          name: 'Balance sheet',
          nodes: [
            ...BALANCE_SHEET_NODES,
            heading('bs-loans', 'bs-liabilities'),
            account('loan', 'bs-loans'),
            account('grant', 'bs-results'),
          ],
        },
        profitAndLoss: {
          name: 'Profit and loss',
          nodes: [
            ...PROFIT_AND_LOSS_NODES,
            heading('pl-grants', 'pl-before-tax'),
            account('grant', 'pl-grants'),
            ...profitAndLossNodes,
          ],
        },
      },
      accounts: new Map([
        ...ACCOUNTS,
        ['loan', { name: 'Account loan', sortCode: 540 }],
        ['grant', { name: 'Account grant', sortCode: 820 }],
      ]),
      sums: sumsOf([...ENTRIES, LOAN, GRANT]),
    }),
  );
};

const exactOf = (rows: readonly ModelRow[], key: string): number | undefined =>
  rows.find(row => row.key === key)?.current?.exact;

const failedChecks = (model: StatementsModel): string[] =>
  model.checks.filter(check => check.status === 'FAIL').map(check => check.key);

const addItem = (
  to: StatementsSettings,
  statement: 'balanceSheet' | 'profitAndLoss',
  item: { key: string; label: string; nodeIds: string[] },
  subtotalKey: string,
) => {
  const rows = to.statements[statement];
  const at = rows.findIndex(row => row.key === subtotalKey);
  const subtotal = rows[at];
  if (subtotal?.kind !== 'subtotal') {
    throw new Error(`No subtotal ${subtotalKey}`);
  }
  rows.splice(at, 0, { kind: 'item', side: 'credit', ...item });
  subtotal.terms.push({ key: item.key, sign: 1 });
};

const addGrants = (to: StatementsSettings) =>
  addItem(
    to,
    'profitAndLoss',
    { key: 'grants', label: 'מענקים', nodeIds: ['pl-grants'] },
    'beforeTax',
  );

describe('a row added to a section', () => {
  it('is in the subtotal of its section and in the totals above it', () => {
    const changed = settings();
    addItem(
      changed,
      'balanceSheet',
      { key: 'loans', label: 'הלוואות', nodeIds: ['bs-loans'] },
      'liabilities',
    );
    addGrants(changed);
    const model = build(changed);

    // suppliers 850.20, creditors 1,050.00 and the loan
    expect(exactOf(model.balanceSheet.rows, 'loans')).toBe(700);
    expect(exactOf(model.balanceSheet.rows, 'liabilities')).toBe(2600.2);
    // 4,850.70 without them, and both the loan and the grant in the bank
    expect(exactOf(model.balanceSheet.rows, 'totalLiabilitiesAndEquity')).toBe(5640.7);
    expect(exactOf(model.balanceSheet.rows, 'totalAssets')).toBe(5640.7);

    // revenues 3,000.60 less expenses 1,400.20 and the grant; the tax is 250.00
    expect(exactOf(model.profitAndLoss.rows, 'beforeTax')).toBe(1690.4);
    expect(exactOf(model.profitAndLoss.rows, 'netProfit')).toBe(1440.4);
    // the prior year has books and is not finalized
    expect(failedChecks(model)).toEqual(['prior-year']);
  });

  it('is in its item and in the totals above it when it is a row of a note', () => {
    const changed = settings();
    // nothing else is set: a note row needs no term in a total
    itemOf(changed, 'balanceSheet', 'creditors').noteRows!.push({
      key: 'creditors.loans',
      label: 'הלוואות',
      nodeIds: ['bs-loans'],
    });
    addGrants(changed);
    const model = build(changed);

    expect(exactOf(model.balanceSheet.rows, 'creditors')).toBe(1750);
    expect(exactOf(model.balanceSheet.rows, 'liabilities')).toBe(2600.2);
    expect(exactOf(model.balanceSheet.rows, 'totalLiabilitiesAndEquity')).toBe(5640.7);
    const breakdown = model.notes
      .flatMap(note => note.blocks)
      .find(
        block =>
          block.type === 'breakdown' && block.rows.some(row => row.key === 'creditors.loans'),
      );
    expect(breakdown?.type === 'breakdown' && breakdown.total.current?.exact).toBe(1750);
    expect(failedChecks(model)).toEqual(['prior-year']);
  });

  it('is named by the profit and loss check when no total adds it up', () => {
    const changed = settings();
    addGrants(changed);
    const beforeTax = changed.statements.profitAndLoss.find(row => row.key === 'beforeTax');
    if (beforeTax?.kind === 'subtotal') {
      beforeTax.terms.pop();
    }
    const model = build(changed);
    expect(exactOf(model.profitAndLoss.rows, 'beforeTax')).toBe(1600.4);
    expect(model.checks.find(check => check.key === 'profit-equals-ledger')).toMatchObject({
      status: 'FAIL',
      details: [
        '"רווח לתקופה" leaves out "מענקים", which has 90.00: neither it nor a subtotal it counts has this row among its terms.',
      ],
    });
  });

  const profitCheck = (model: StatementsModel) =>
    model.checks.find(check => check.key === 'profit-equals-ledger')!;

  it('is not said to be left out when the terms that count it cancel out', () => {
    const changed = settings();
    const netProfit = changed.statements.profitAndLoss.find(row => row.key === 'netProfit');
    if (netProfit?.kind === 'total') {
      // counted already, through the profit before tax
      netProfit.terms.push({ key: 'revenues', sign: -1 });
    }
    addGrants(changed);
    expect(profitCheck(build(changed))).toMatchObject({ status: 'FAIL', details: [] });
  });

  it('is not named when counting it would not bring the result to the ledger', () => {
    const changed = settings();
    addGrants(changed);
    const { profitAndLoss } = changed.statements;
    const beforeTax = profitAndLoss.find(row => row.key === 'beforeTax');
    if (beforeTax?.kind === 'subtotal') {
      beforeTax.terms.pop();
    }
    // a row no total counts, with an account that is not of the profit and loss
    profitAndLoss.unshift({
      kind: 'item',
      key: 'misplaced',
      label: 'הלוואות',
      side: 'credit',
      nodeIds: ['pl-misplaced'],
    });
    const details = profitCheck(
      build(changed, [heading('pl-misplaced', 'pl-before-tax'), account('loan', 'pl-misplaced')]),
    ).details;
    expect(details).toEqual([
      expect.stringContaining('leaves out "מענקים", which has 90.00'),
      '"Account loan" sits under a row of the profit and loss statement with a movement of -700.00, and its sort code is not a profit and loss one.',
    ]);
  });
});
