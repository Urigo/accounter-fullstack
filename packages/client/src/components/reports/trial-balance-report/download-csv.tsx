import { useCallback, type ReactElement } from 'react';
import type { TimelessDateString } from '../../../helpers/dates.js';
import { DownloadCSVButton } from '../../common/index.js';
import {
  accountBalance,
  foreignBalances,
  isForeignAmount,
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

interface RowCells {
  sortCode?: string | number;
  accountId?: string;
  name?: string;
  opening?: string;
  debit?: string;
  credit?: string;
  balance?: string;
  /** by currency code */
  foreign?: Record<string, { opening: string; closing: string }>;
}

/** An amount in a foreign currency: a crypto currency has more than two decimals */
function foreignAmount(value: number | null | undefined): string {
  return isForeignAmount(value) ? String(Number(value.toFixed(8))) : '';
}

function text(value: string | null | undefined): string {
  return value ? `"${value.replace(/"/g, '""')}"` : '';
}

/**
 * The trial balance as CSV. Balances are credit positive (a debit balance is negative), as the
 * column names say. `withOpening` adds the opening balances. The result of the earlier years and
 * the income transfer have lines of their own when `lines` has them: when they are on no account's
 * row.
 *
 * With opening balances, every foreign currency an account has a balance in adds two columns at the
 * end, its opening and closing balance. They are filled on the accounts alone: the totals are in
 * the local currency.
 */
export function convertToCSV(
  sortCodesGroups: Record<number, SortCodeGroup>,
  withOpening: boolean,
  lines: RetainedEarningsLines = {},
): string {
  const { priorYearsResult, periodResult } = lines;
  const accounts = Object.values(sortCodesGroups).flatMap(group =>
    Object.values(group.sortCodes).flatMap(sortCode => sortCode.records),
  );
  const currencies = withOpening
    ? [...new Set(accounts.flatMap(foreignBalances).map(({ currency }) => currency))].sort()
    : [];
  const row = (cells: RowCells): string =>
    [
      cells.sortCode ?? '',
      cells.accountId ?? '',
      cells.name ?? '',
      ...(withOpening ? [cells.opening ?? ''] : []),
      cells.debit ?? '',
      cells.credit ?? '',
      cells.balance ?? '',
      ...currencies.flatMap(currency => [
        cells.foreign?.[currency]?.opening ?? '',
        cells.foreign?.[currency]?.closing ?? '',
      ]),
    ].join(',') + '\r\n';

  let csvString = row({
    sortCode: 'Sort Code',
    accountId: 'Account ID',
    name: 'Account Name',
    opening: 'Opening Balance (credit positive)',
    debit: 'Debit',
    credit: 'Credit',
    balance: withOpening ? 'Closing Balance (credit positive)' : 'Balance (credit positive)',
    foreign: Object.fromEntries(
      currencies.map(currency => [
        currency,
        {
          opening: `${currency} Opening Balance (credit positive)`,
          closing: `${currency} Closing Balance (credit positive)`,
        },
      ]),
    ),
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

function handleSortCode(sortCode: ExtendedSortCode, row: (cells: RowCells) => string): string {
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
      foreign: Object.fromEntries(
        foreignBalances(record).map(({ currency, openingBalance, closingBalance }) => [
          currency,
          {
            opening: foreignAmount(openingBalance?.raw),
            closing: foreignAmount(closingBalance?.raw),
          },
        ]),
      ),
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
