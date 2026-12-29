import { describe, expect, it } from 'vitest';
import type { DynamicReportNodeType } from '../../../reports/helpers/dynamic-report.helper.js';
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
  settings,
  sumsOf,
  type Entry,
} from './statements-fixture.js';

/*
 * A row linked to a branch whose accounts sit two levels down, under sort-code branches, as a
 * dynamic report template built from sort codes has them:
 *
 *   fixed-net                "רכוש קבוע, נטו"
 *   ├─ fixed-empty           "Fixed Assets, Net", with the same Hebrew text: nothing under it
 *   ├─ 200                   sort-code branch
 *   │   ├─ computers         5,000.00 Dr
 *   │   └─ equipment         3,000.00 Dr
 *   └─ 210                   sort-code branch
 *       └─ depreciation      1,000.00 Cr
 *
 * The dynamic report totals a branch as the sum of every leaf under it: 7,000.00 on "fixed-net".
 */

const sortCodeBranch = (
  sortCode: number,
  parent: string,
  text: string,
): DynamicReportNodeType => ({
  // a sort-code branch of an older template keeps its sort code as a numeric id
  id: sortCode,
  parent,
  text,
  droppable: true,
  data: { nodeType: 'sort-code-branch', isOpen: false, sortCode },
});

const NODES: DynamicReportNodeType[] = [
  ...BALANCE_SHEET_NODES,
  heading('fixed-net', 'bs-assets', 'רכוש קבוע, נטו'),
  {
    ...heading('fixed-empty', 'fixed-net', 'Fixed Assets, Net'),
    data: { nodeType: 'synthetic-branch', isOpen: true, hebrewText: 'רכוש קבוע, נטו' },
  },
  sortCodeBranch(200, 'fixed-net', '200 — רכוש'),
  account('computers', 200),
  account('equipment', 200),
  sortCodeBranch(210, 'fixed-net', '210 — פחת נצבר'),
  account('depreciation', 210),
];

const FIXED_ASSET_ENTRIES: Entry[] = [
  ...ENTRIES,
  { year: 2025, debit: 'computers', credit: 'bank', amount: 5000 },
  { year: 2025, debit: 'equipment', credit: 'bank', amount: 3000 },
  { year: 2025, debit: 'expense', credit: 'depreciation', amount: 1000 },
];

const build = (links: Record<string, string[]>): StatementsModel => {
  const changed = settings();
  const fixedAssets = itemOf(changed, 'balanceSheet', 'fixedAssets');
  fixedAssets.nodeIds = links.fixedAssets ?? [];
  if (links.depreciation) {
    fixedAssets.noteRows = [
      { key: 'fixedAssets.depreciation', label: 'פחת נצבר', nodeIds: links.depreciation },
    ];
  }
  return buildStatements(
    input({
      settings: changed,
      sums: sumsOf(FIXED_ASSET_ENTRIES),
      accounts: new Map([
        ...ACCOUNTS,
        ['computers', { name: 'מחשבים', sortCode: 200 }],
        ['equipment', { name: 'ציוד', sortCode: 200 }],
        ['depreciation', { name: 'Accumulated Depreciation', sortCode: 210 }],
      ]),
      templates: { ...input().templates, balanceSheet: { name: 'Balance sheet', nodes: NODES } },
    }),
  );
};

const printed = (model: StatementsModel, key: string): ModelRow | undefined =>
  model.balanceSheet.rows.find(row => row.key === key);

const checkOf = (model: StatementsModel, key: string) =>
  model.checks.find(check => check.key === key)!;

describe('a row linked to a branch with sort-code branches under it', () => {
  it('adds up every account under the branch, as the dynamic report totals it', () => {
    const model = build({ fixedAssets: ['fixed-net'] });
    expect(printed(model, 'fixedAssets')).toMatchObject({ current: { exact: 7000 } });
    expect(checkOf(model, 'all-placed').status).toBe('PASS');
    expect(checkOf(model, 'links').status).toBe('PASS');
    expect(checkOf(model, 'balance-sheet-equal').status).toBe('PASS');
  });

  it('gives the same amount when the row is linked to the three accounts', () => {
    const model = build({ fixedAssets: ['computers', 'equipment', 'depreciation'] });
    expect(printed(model, 'fixedAssets')).toMatchObject({ current: { exact: 7000 } });
    expect(checkOf(model, 'all-placed').status).toBe('PASS');
  });

  it('lets another row linked to one of the accounts take it from the branch', () => {
    const model = build({ fixedAssets: ['fixed-net'], depreciation: ['depreciation'] });
    // the item's line is its own accounts and its note row: still 7,000.00
    expect(printed(model, 'fixedAssets')).toMatchObject({ current: { exact: 7000 } });
    const breakdown = model.notes
      .flatMap(note => note.blocks)
      .flatMap(block => (block.type === 'breakdown' ? block.rows : []));
    // the note row is on its item's side, so the credit balance is a negative amount
    expect(breakdown.find(row => row.key === 'fixedAssets.depreciation')).toMatchObject({
      current: { exact: -1000 },
    });
    expect(checkOf(model, 'links').status).toBe('PASS');
    expect(checkOf(model, 'all-placed').status).toBe('PASS');
  });

  it('says so when the row is linked to the empty branch of a similar name', () => {
    const model = build({ fixedAssets: ['fixed-empty'] });
    // nothing under the link: the row prints nothing and the accounts are under no row
    expect(printed(model, 'fixedAssets')).toBeUndefined();
    expect(checkOf(model, 'all-placed').details).toHaveLength(3);
    // the link exists, so it is not broken, and the check names what it adds up to
    expect(checkOf(model, 'links')).toEqual({
      key: 'links',
      status: 'INFO',
      message:
        'Every linked node exists in its template and no account is claimed by two rows, but some rows are linked to a heading that has no accounts under it.',
      details: [
        'The row "רכוש קבוע" is linked to the heading "Fixed Assets, Net (רכוש קבוע, נטו)", which has no accounts under it in the template "Balance sheet", so the link adds nothing to the row.',
      ],
    });
  });

  it('keeps a broken link a failure, and lists the empty heading with it', () => {
    const model = build({ fixedAssets: ['fixed-empty', 'gone'] });
    const links = checkOf(model, 'links');
    expect(links.status).toBe('FAIL');
    expect(links.details).toHaveLength(2);
  });
});
