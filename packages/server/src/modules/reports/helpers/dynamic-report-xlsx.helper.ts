import { splitReportBySign, type ShownFrom } from './dynamic-report-sign-split.helper.js';
import type { DynamicReportNodeType } from './dynamic-report.helper.js';
import { roundAmount, xlsxSheet, type XlsxColumn, type XlsxSheet } from './report-xlsx.helper.js';

/*
 * A dynamic report as an Excel workbook, the composition paper (נייר הרכב) of a financial
 * statement: which accounts make up each of its lines.
 *
 * - "Report": the report's tree from top to bottom. A heading's row has its total; under it, one
 *   row per account, with its ID and codes. Accounts are where the report shows them: a branch that
 *   sends the balances of one side elsewhere (`oppositeSide`) has them under that other branch, as
 *   on screen, with the branch the template places them under.
 * - "Not in the report": the accounts with a balance in the period that the report does not place
 *   anywhere, and what they add up to. When it has rows, the report's figures leave them out.
 */

/** The parent of the report's top nodes: 'report', or 0 in older templates */
const ROOT_IDS: ReadonlySet<string> = new Set(['report', '0']);

const PATH_SEPARATOR = ' > ';

export type AccountBalance = {
  id: string;
  /** Credit minus debit, in local currency */
  balance: number;
};

type Entity = {
  id: string;
  name: string;
  sort_code: number | null;
  irs_code: number | null;
};

type SortCode = { key: number; name: string; default_irs_code: number | null };

export type DynamicReportXlsxInput = {
  template: readonly DynamicReportNodeType[];
  balances: readonly AccountBalance[];
  entities: readonly Entity[];
  sortCodes: readonly SortCode[];
  /** The currency of the balances */
  currency: string;
};

type Row = {
  /** The headings above the row, and its own when it is a heading */
  path: string;
  account: Entity | null;
  label: string | null;
  amount: number;
  /** For an account the split by sign moved, where the template places it */
  shownFrom?: ShownFrom;
};

/** Whether the balance shows as anything but zero */
function hasBalance(amount: number): boolean {
  return roundAmount(amount) !== 0;
}

export function dynamicReportSheets({
  template,
  balances,
  entities,
  sortCodes,
  currency,
}: DynamicReportXlsxInput): XlsxSheet[] {
  const entitiesById = new Map(entities.map(entity => [entity.id, entity]));
  const sortCodesByKey = new Map(sortCodes.map(sortCode => [sortCode.key, sortCode]));
  // debit positive, as the report shows it
  const amounts = new Map(balances.map(({ id, balance }) => [id, -balance]));
  const entityOf = (id: string, name: string): Entity =>
    entitiesById.get(id) ?? { id, name, sort_code: null, irs_code: null };

  const shown = splitReportBySign(template, id => amounts.get(id));
  const childrenOf = Map.groupBy(shown, node => {
    const parent = String(node.parent);
    return ROOT_IDS.has(parent) ? 'report' : parent;
  });

  /** The rows under a node and what its accounts add up to, zero accounts included */
  const visit = (parentId: string, parentPath: string[]): { rows: Row[]; total: number } => {
    const rows: Row[] = [];
    let total = 0;
    for (const node of childrenOf.get(parentId) ?? []) {
      const id = String(node.id);
      if (node.droppable) {
        const path = [...parentPath, node.text];
        const branch = visit(id, path);
        rows.push(
          {
            path: path.join(PATH_SEPARATOR),
            account: null,
            label: node.text,
            amount: branch.total,
          },
          ...branch.rows,
        );
        total += branch.total;
      } else {
        const amount = amounts.get(id) ?? 0;
        total += amount;
        if (hasBalance(amount)) {
          const account = entityOf(id, node.text);
          rows.push({
            path: parentPath.join(PATH_SEPARATOR),
            account,
            label: account.name,
            amount,
            shownFrom: 'shownFrom' in node ? node.shownFrom : undefined,
          });
        }
      }
    }
    return { rows, total };
  };

  const placedIds = new Set(template.filter(node => !node.droppable).map(node => String(node.id)));
  const unplaced = [...amounts]
    .filter(([id, amount]) => !placedIds.has(id) && hasBalance(amount))
    .map(([id, amount]): Row => {
      const account = entityOf(id, id);
      return { path: '', account, label: account.name, amount };
    })
    .sort(
      (a, b) =>
        (a.account?.sort_code ?? 0) - (b.account?.sort_code ?? 0) ||
        (a.label ?? '').localeCompare(b.label ?? ''),
    );
  const unplacedTotal: Row = {
    path: '',
    account: null,
    label: unplaced.length > 0 ? 'Total' : 'Every account with a balance is in the report',
    amount: unplaced.reduce((sum, row) => sum + row.amount, 0),
  };

  const sortCodeOf = (row: Row) => sortCodesByKey.get(row.account?.sort_code ?? Number.NaN);
  const accountColumns: XlsxColumn<Row>[] = [
    { heading: 'Account ID', width: 38, kind: 'text', value: row => row.account?.id },
    { heading: 'Sort code', width: 10, kind: 'integer', value: row => row.account?.sort_code },
    { heading: 'Sort code name', width: 28, kind: 'text', value: row => sortCodeOf(row)?.name },
    {
      // the account's own code, or its sort code's default, as on form 6111
      heading: 'IRS code (6111)',
      width: 11,
      kind: 'integer',
      value: row => row.account && (row.account.irs_code ?? sortCodeOf(row)?.default_irs_code),
    },
    { heading: `Amount (${currency})`, width: 17, kind: 'amount', value: row => row.amount },
  ];

  return [
    xlsxSheet<Row>({
      name: 'Report',
      columns: [
        { heading: 'Report line', width: 50, kind: 'text', value: row => row.path },
        { heading: 'Name', width: 34, kind: 'text', value: row => row.label },
        ...accountColumns,
        {
          heading: 'Placed in the template under',
          width: 34,
          kind: 'text',
          value: row =>
            row.shownFrom &&
            `${row.shownFrom.branchText} (${row.shownFrom.side} balance shown here)`,
        },
      ],
      rows: visit('report', []).rows,
      isBold: row => row.account === null,
    }),
    xlsxSheet<Row>({
      name: 'Not in the report',
      columns: [
        { heading: 'Name', width: 44, kind: 'text', value: row => row.label },
        ...accountColumns,
      ],
      rows: [...unplaced, unplacedTotal],
      isBold: row => row.account === null,
    }),
  ];
}
