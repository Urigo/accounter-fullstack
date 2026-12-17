import { useCallback, type ReactElement } from 'react';
import type { TimelessDateString } from '../../../helpers/dates.js';
import { DownloadCSVButton } from '../../common/index.js';
import { accountBalance, trialBalanceTotals, type SortCodeGroup } from './trial-balance-groups.js';
import type { ExtendedSortCode } from './trial-balance-report-sort-code.js';

interface Props {
  data: Record<number, SortCodeGroup>;
  /** set when the report has opening and closing balances */
  priorYearsResult?: number | null;
  fromDate?: TimelessDateString;
  toDate?: TimelessDateString;
}

export const DownloadCSV = ({ data, priorYearsResult, fromDate, toDate }: Props): ReactElement => {
  const createFileVariables = useCallback(async () => {
    const csvData = convertToCSV(data, priorYearsResult);
    const fileName = `trial_balance_report${fromDate ? `_${fromDate}` : ''}${toDate ? `_${toDate}` : ''}`;
    return { fileContent: csvData, fileName };
  }, [data, priorYearsResult, fromDate, toDate]);

  return <DownloadCSVButton createFileVariables={createFileVariables} />;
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
 * column names say. With `priorYearsResult` set the report has opening and closing balances, and
 * the result of the earlier years has a line of its own.
 */
export function convertToCSV(
  sortCodesGroups: Record<number, SortCodeGroup>,
  priorYearsResult?: number | null,
): string {
  const withOpening = priorYearsResult != null;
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

  if (withOpening) {
    csvString += row({
      name: 'Retained earnings (prior years)',
      opening: amount(priorYearsResult),
      balance: amount(priorYearsResult),
    });
  }

  const totals = trialBalanceTotals(sortCodesGroups, priorYearsResult);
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
