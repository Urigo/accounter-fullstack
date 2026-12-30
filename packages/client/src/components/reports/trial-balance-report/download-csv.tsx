import { useCallback, type ReactElement } from 'react';
import type { TimelessDateString } from '../../../helpers/dates.js';
import { DownloadCSVButton } from '../../common/index.js';
import {
  accountBalance,
  trialBalanceTotals,
  type RetainedEarningsLines,
  type SortCodeGroup,
} from './trial-balance-groups.js';
import type { ExtendedSortCode } from './trial-balance-report-sort-code.js';

interface Props {
  data: Record<number, SortCodeGroup>;
  /** the report has opening and closing balances */
  withOpening: boolean;
  /** the computed amounts that are on no account's row */
  lines?: RetainedEarningsLines;
  fromDate?: TimelessDateString;
  toDate?: TimelessDateString;
  /** Called once the file was handed to the browser */
  onDownloaded?: () => void;
}

export const DownloadCSV = ({
  data,
  withOpening,
  lines,
  fromDate,
  toDate,
  onDownloaded,
}: Props): ReactElement => {
  const createFileVariables = useCallback(async () => {
    const csvData = convertToCSV(data, withOpening, lines);
    const fileName = `trial_balance_report${fromDate ? `_${fromDate}` : ''}${toDate ? `_${toDate}` : ''}`;
    return { fileContent: csvData, fileName };
  }, [data, withOpening, lines, fromDate, toDate]);

  return (
    <DownloadCSVButton createFileVariables={createFileVariables} onDownloaded={onDownloaded} />
  );
};

const EPSILON = 0.001;

/** An amount cell: empty for zero, never `undefined` */
function amount(value: number | null | undefined): string {
  if (value == null || (value < EPSILON && value > -EPSILON)) {
    return '';
  }
  // sums of many amounts carry float noise
  return String(Math.round(value * 100) / 100);
}

function text(value: string | null | undefined): string {
  return value ? `"${value.replace(/"/g, '""')}"` : '';
}

/**
 * The trial balance as CSV. Balances are credit positive (a debit balance is negative), as the
 * column names say. `withOpening` adds the opening balances. The result of the earlier years and
 * the income transfer have lines of their own when `lines` has them: when they are on no account's
 * row.
 */
export function convertToCSV(
  sortCodesGroups: Record<number, SortCodeGroup>,
  withOpening: boolean,
  lines: RetainedEarningsLines = {},
): string {
  const { priorYearsResult, periodResult } = lines;
  const row = (cells: {
    sortCode?: string | number;
    accountId?: string;
    name?: string;
    opening?: string;
    debit?: string;
    credit?: string;
    balance?: string;
  }): string =>
    [
      cells.sortCode ?? '',
      cells.accountId ?? '',
      cells.name ?? '',
      ...(withOpening ? [cells.opening ?? ''] : []),
      cells.debit ?? '',
      cells.credit ?? '',
      cells.balance ?? '',
    ].join(',') + '\r\n';

  let csvString = row({
    sortCode: 'Sort Code',
    accountId: 'Account ID',
    name: 'Account Name',
    opening: 'Opening Balance (credit positive)',
    debit: 'Debit',
    credit: 'Credit',
    balance: withOpening ? 'Closing Balance (credit positive)' : 'Balance (credit positive)',
  });

  for (const [group, groupData] of Object.entries(sortCodesGroups)) {
    for (const sortCode of Object.values(groupData.sortCodes).sort((a, b) => a.key - b.key)) {
      csvString += handleSortCode(sortCode, row);
    }
    csvString += row({
      sortCode: group.replaceAll('0', '*'),
      name: 'Group Total:',
      opening: amount(groupData.opening),
      debit: amount(groupData.totalDebit),
      credit: amount(groupData.totalCredit),
      balance: amount(groupData.sum),
    });
  }

  if (priorYearsResult != null) {
    csvString += row({
      name: 'Retained earnings (prior years)',
      opening: amount(priorYearsResult),
      balance: amount(priorYearsResult),
    });
  }
  if (periodResult != null) {
    csvString += row({
      name: 'Retained earnings (income transfer)',
      debit: amount(Math.max(-periodResult, 0)),
      credit: amount(Math.max(periodResult, 0)),
      balance: amount(periodResult),
    });
  }

  const totals = trialBalanceTotals(sortCodesGroups, lines);
  csvString += row({
    sortCode: 'Report total:',
    opening: amount(totals.opening),
    debit: amount(totals.totalDebit),
    credit: amount(totals.totalCredit),
    balance: amount(totals.sum),
  });

  return csvString;
}

function handleSortCode(
  sortCode: ExtendedSortCode,
  row: (cells: Record<string, string | number | undefined>) => string,
): string {
  let sortCodeString = row({ sortCode: sortCode.key, name: text(sortCode.name) });

  for (const record of [...sortCode.records].sort((a, b) =>
    a.business.name.localeCompare(b.business.name),
  )) {
    sortCodeString += row({
      sortCode: sortCode.key,
      accountId: record.business.id,
      name: text(record.business.name),
      opening: amount(record.openingBalance?.raw),
      debit: amount(record.debit?.raw),
      credit: amount(record.credit?.raw),
      balance: amount(accountBalance(record)),
    });
  }

  sortCodeString += row({
    sortCode: sortCode.key,
    name: 'Group total:',
    opening: amount(sortCode.opening),
    debit: amount(sortCode.totalDebit),
    credit: amount(sortCode.totalCredit),
    balance: amount(sortCode.sum),
  });
  if (sortCode.debit) {
    sortCodeString += row({ name: 'Total Debit Balances:', balance: amount(sortCode.debit) });
  }
  if (sortCode.credit) {
    sortCodeString += row({ name: 'Total Credit Balances:', balance: amount(sortCode.credit) });
  }
  return sortCodeString;
}
