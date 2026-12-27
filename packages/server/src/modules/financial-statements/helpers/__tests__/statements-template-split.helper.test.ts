import { describe, expect, it } from 'vitest';
import type { DynamicReportNodeType } from '../../../reports/helpers/dynamic-report.helper.js';
import type { StatementsSettings } from '../settings.helper.js';
import { buildStatements } from '../statements-builder.helper.js';
import { computeStatements } from '../statements-computation.helper.js';
import type { ModelRow, StatementsModel } from '../statements-model.helper.js';
import {
  BALANCE_SHEET_NODES,
  ENTRIES,
  heading,
  input,
  itemOf,
  settings,
  sumsOf,
  type Entry,
} from './statements-fixture.js';

/*
 * A template whose branches send balances of one side elsewhere (`oppositeSide`), as the dynamic
 * report screen and form 6111 split them. On the invented company of `statements-fixture.ts`:
 *   end of 2024: supplier A 800.30 Cr, supplier B 150.00 Dr
 *   end of 2025: supplier A 399.70 Dr, supplier B 850.20 Cr
 */

type Rule = NonNullable<DynamicReportNodeType['data']['oppositeSide']>;

/** The balance sheet template with a rule on one of its branches, and more branches if given. */
const templateWith = (
  branchId: string,
  rule: Rule,
  more: DynamicReportNodeType[] = [],
): DynamicReportNodeType[] => [
  ...BALANCE_SHEET_NODES.map(node =>
    node.id === branchId ? { ...node, data: { ...node.data, oppositeSide: rule } } : node,
  ),
  ...more,
];

const ADVANCES = heading('bs-supplier-advances', 'bs-assets', 'Advances to suppliers');

/** Suppliers with a debit balance are shown under advances to suppliers. */
const SUPPLIERS_RULE = templateWith(
  'bs-suppliers',
  { side: 'debit', branchId: 'bs-supplier-advances' },
  [ADVANCES],
);

/** The settings with no row rule on the suppliers; the advances row is linked when asked. */
const settingsFor = (linkAdvances: boolean): StatementsSettings => {
  const changed = settings();
  delete itemOf(changed, 'balanceSheet', 'suppliers').splitBySignTo;
  if (linkAdvances) {
    itemOf(changed, 'balanceSheet', 'debtors').noteRows![0]!.nodeIds = ['bs-supplier-advances'];
  }
  return changed;
};

const withTemplate = (nodes: DynamicReportNodeType[], changed: StatementsSettings, entries = ENTRIES) =>
  input({
    settings: changed,
    sums: sumsOf(entries),
    templates: { ...input().templates, balanceSheet: { name: 'Balance sheet', nodes } },
  });

const rowOf = (model: StatementsModel, key: string): ModelRow => {
  const rows = [
    ...model.balanceSheet.rows,
    ...model.notes.flatMap(note =>
      note.blocks.flatMap(block => (block.type === 'breakdown' ? block.rows : [])),
    ),
  ];
  const row = rows.find(candidate => candidate.key === key);
  if (!row) {
    throw new Error(`Row ${key} is not printed`);
  }
  return row;
};

const checkOf = (model: StatementsModel, key: string) =>
  model.checks.find(candidate => candidate.key === key)!;

const BOOKS_CHECKS = ['all-placed', 'balance-sheet-equal', 'note-totals', 'links'];

describe('a template that sends balances of one side to another branch', () => {
  it('places each supplier by its balance of the year: an asset in one year, a liability in the other', () => {
    const statementsInput = withTemplate(SUPPLIERS_RULE, settingsFor(true));
    const model = buildStatements(statementsInput);
    expect(rowOf(model, 'suppliers')).toMatchObject({
      current: { exact: 850.2 },
      prior: { exact: 800.3 },
    });
    expect(rowOf(model, 'debtors.advances')).toMatchObject({
      current: { exact: 399.7 },
      prior: { exact: 150 },
    });
    for (const key of BOOKS_CHECKS) {
      expect(checkOf(model, key).status, key).toBe('PASS');
    }

    const { current, prior } = computeStatements(statementsInput);
    const accountsOf = (column: typeof current, key: string) =>
      column.balanceSheet!.accounts.get(key)!.map(({ accountId }) => accountId);
    expect(accountsOf(current, 'suppliers')).toEqual(['supplierB']);
    expect(accountsOf(current, 'debtors.advances')).toEqual(['supplierA']);
    expect(accountsOf(prior, 'suppliers')).toEqual(['supplierA']);
    expect(accountsOf(prior, 'debtors.advances')).toEqual(['supplierB']);
    expect([...current.balanceSheet!.movedByTemplate]).toEqual([
      ['supplierA', 'Advances to suppliers'],
    ]);
    expect([...prior.balanceSheet!.movedByTemplate]).toEqual([
      ['supplierB', 'Advances to suppliers'],
    ]);
  });

  it('gives the same result as the row option that names the same row', () => {
    const byTemplate = buildStatements(withTemplate(SUPPLIERS_RULE, settingsFor(true)));
    const byRow = buildStatements(input());
    for (const key of ['suppliers', 'debtors.advances', 'totalAssets']) {
      const { current, prior } = rowOf(byTemplate, key);
      expect({ current, prior }, key).toEqual({
        current: rowOf(byRow, key).current,
        prior: rowOf(byRow, key).prior,
      });
    }
  });

  it('is the same on every run and for any order of the accounts in the sums', () => {
    const statementsInput = withTemplate(SUPPLIERS_RULE, settingsFor(true));
    const reversed = {
      ...statementsInput,
      sums: Object.fromEntries(
        Object.entries(statementsInput.sums).map(([period, sums]) => [
          period,
          Object.fromEntries(Object.entries(sums).reverse()),
        ]),
      ) as typeof statementsInput.sums,
    };
    expect(buildStatements(reversed)).toEqual(buildStatements(statementsInput));
  });

  it('does not move again, by a row rule, an account the template moved', () => {
    /*
     * The template shows suppliers with a debit balance among the customers, and the customers
     * row moves as a whole to the suppliers when the customers together paid ahead. The customer
     * receives 3,000 more in 2025: 1,001.00 Dr becomes 1,999.00 Cr.
     *   2025: the customer moves to the suppliers; supplier A, which the template moved, stays
     *   2024: the customer owes 2,000.40 and nothing moves by the row; supplier B is there too
     */
    const nodes = templateWith('bs-suppliers', { side: 'debit', branchId: 'bs-customers' });
    const changed = settingsFor(false);
    Object.assign(itemOf(changed, 'balanceSheet', 'customers'), {
      splitBySignTo: 'suppliers',
      splitBy: 'net',
    });
    const more: Entry = { year: 2025, debit: 'bank', credit: 'customer', amount: 3000 };
    for (const splitBy of ['net', 'account'] as const) {
      itemOf(changed, 'balanceSheet', 'customers').splitBy = splitBy;
      const statementsInput = withTemplate(nodes, changed, [...ENTRIES, more]);
      const model = buildStatements(statementsInput);
      expect(rowOf(model, 'customers'), splitBy).toMatchObject({
        current: { exact: 399.7 },
        prior: { exact: 2150.4 },
      });
      expect(rowOf(model, 'suppliers'), splitBy).toMatchObject({
        current: { exact: 2849.2 },
        prior: { exact: 800.3 },
      });
      expect(checkOf(model, 'balance-sheet-equal').status).toBe('PASS');
      const { accounts } = computeStatements(statementsInput).current.balanceSheet!;
      expect(accounts.get('customers')).toEqual([{ accountId: 'supplierA', amount: 39_970 }]);
    }
  });

  it('follows two branches that point at each other, each account moving once', () => {
    // customers with a credit balance among the suppliers, suppliers with a debit one among the
    // customers: the customer of 2025 (1,999.00 Cr) and supplier A (399.70 Dr) change places
    const nodes = templateWith('bs-suppliers', { side: 'debit', branchId: 'bs-customers' }).map(
      node =>
        node.id === 'bs-customers'
          ? {
              ...node,
              data: {
                ...node.data,
                oppositeSide: { side: 'credit' as const, branchId: 'bs-suppliers' },
              },
            }
          : node,
    );
    const more: Entry = { year: 2025, debit: 'bank', credit: 'customer', amount: 3000 };
    const model = buildStatements(withTemplate(nodes, settingsFor(false), [...ENTRIES, more]));
    expect(rowOf(model, 'customers').current?.exact).toBe(399.7);
    expect(rowOf(model, 'suppliers').current?.exact).toBe(2849.2);
  });

  it('leaves an account unplaced in the year the template shows it under a branch no row links', () => {
    const model = buildStatements(withTemplate(SUPPLIERS_RULE, settingsFor(false)));
    expect(checkOf(model, 'all-placed')).toMatchObject({
      status: 'FAIL',
      details: [
        '"Account supplierA" has a balance of 399.70 at the end of 2025, which the balance sheet template shows under "Advances to suppliers", and no row is linked to that branch.',
        '"Account supplierB" has a balance of 150.00 at the end of 2024, which the balance sheet template shows under "Advances to suppliers", and no row is linked to that branch.',
      ],
    });
    expect(rowOf(model, 'suppliers')).toMatchObject({
      current: { exact: 850.2 },
      prior: { exact: 800.3 },
    });
  });

  it('reads a template with no rule, or with a rule that moves nothing, exactly as before', () => {
    const plain = computeStatements(input());
    expect(plain.current.balanceSheet!.claims).toBe(plain.claims.balanceSheet);
    expect(plain.prior.balanceSheet!.claims).toBe(plain.claims.balanceSheet);
    expect(plain.current.profitAndLoss!.claims).toBe(plain.claims.profitAndLoss);
    expect(plain.current.balanceSheet!.movedByTemplate.size).toBe(0);

    // no customer has a credit balance in either year, and the second rule names no branch
    const idle = templateWith('bs-customers', { side: 'credit', branchId: 'bs-suppliers' }).map(
      node =>
        node.id === 'bs-cash'
          ? {
              ...node,
              data: { ...node.data, oppositeSide: { side: 'debit' as const, branchId: 'gone' } },
            }
          : node,
    );
    expect(buildStatements(withTemplate(idle, settings()))).toEqual(buildStatements(input()));
  });
});
