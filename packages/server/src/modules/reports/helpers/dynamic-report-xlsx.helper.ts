import { isProfitLossSortCode } from '../../financial-entities/helpers/business-transactions.helper.js';
import type { DynamicReportNodeType } from './dynamic-report.helper.js';
import { roundAmount, xlsxSheet, type XlsxColumn, type XlsxSheet } from './report-xlsx.helper.js';

/*
 * A dynamic report as an Excel workbook, the composition paper (נייר הרכב) of a financial
 * statement: which accounts make up each of its lines.
 *
 * - "Report": the report's tree from top to bottom. A heading's row has its total; under it, one
 *   row per account, with its ID and codes
 * - "Not in the report": the accounts with a balance in the period that the report does not place
 *   anywhere, and what they add up to: the amount that the report's figures leave out. A profit and
 *   loss report leaves out every balance sheet account by nature, so those come after its own
 *   accounts, with a total of their own. A balance sheet includes the year's result, so for it
 *   every account counts.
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
};

/** An account with no sort code may belong to either statement, so it is not counted as one */
function isBalanceSheetAccount(account: Entity | null): boolean {
  return account?.sort_code != null && !isProfitLossSortCode(account.sort_code);
}

function statementOf(account: Entity | null): string | null {
  if (account?.sort_code == null) {
    return null;
  }
  return isProfitLossSortCode(account.sort_code) ? 'Profit and loss' : 'Balance sheet';
}

function totalRow(label: string, rows: readonly Row[]): Row {
  return {
    path: '',
    account: null,
    label,
    amount: rows.reduce((sum, row) => sum + row.amount, 0),
  };
}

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

  const childrenOf = Map.groupBy(template, node => {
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
          });
        }
      }
    }
    return { rows, total };
  };

  const report = visit('report', []);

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
  // By the accounts that have a balance: one left in the template from an earlier year says nothing
  // about what the report is.
  const placed = report.rows.filter(row => row.account !== null);
  const isProfitAndLoss =
    placed.some(row => isProfitLossSortCode(row.account?.sort_code)) &&
    !placed.some(row => isBalanceSheetAccount(row.account));
  const ofOtherStatement = isProfitAndLoss
    ? unplaced.filter(row => isBalanceSheetAccount(row.account))
    : [];
  const missing = unplaced.filter(row => !ofOtherStatement.includes(row));
  const unplacedRows: Row[] = [
    ...missing,
    totalRow(
      missing.length > 0
        ? 'Total missing from the report'
        : `Every ${isProfitAndLoss ? 'profit and loss ' : ''}account with a balance is in the report`,
      missing,
    ),
  ];
  if (ofOtherStatement.length > 0) {
    unplacedRows.push(
      ...ofOtherStatement,
      totalRow(
        'Total of the balance sheet accounts, which are not part of a profit and loss report',
        ofOtherStatement,
      ),
    );
  }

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
      ],
      rows: report.rows,
      isBold: row => row.account === null,
    }),
    xlsxSheet<Row>({
      name: 'Not in the report',
      columns: [
        { heading: 'Name', width: 44, kind: 'text', value: row => row.label },
        { heading: 'Statement', width: 16, kind: 'text', value: row => statementOf(row.account) },
        ...accountColumns,
      ],
      rows: unplacedRows,
      isBold: row => row.account === null,
    }),
  ];
}
