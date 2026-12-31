import { useMemo, type ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import { formatStringifyAmount } from '../../../helpers/index.js';
import { t } from '../../../i18n/index.js';
import type { TrialBalanceTable_sums$key } from '../../../relay/__generated__/TrialBalanceTable_sums.graphql.js';
import { Alert, AlertDescription, AlertTitle } from '../../ui/alert.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { DownloadCSV } from './download-csv.js';
import {
  groupTrialBalance,
  retainedEarningsLines,
  trialBalanceTotals,
  unclassifiedAccountsWithOpening,
} from './trial-balance-groups.js';
import type { TrialBalanceReportFilters } from './trial-balance-report-filters.js';
import { TrialBalanceReportGroup } from './trial-balance-report-group.js';
import { useRecordYearEndExport } from './year-end-export.js';

const sumsFragment = graphql`
  fragment TrialBalanceTable_sums on BusinessTransactionsSumFromLedgerRecordsSuccessfulResult {
    businessTransactionsSum {
      business {
        id
        name
      }
      # of the report's year; business.sortCode is today's
      sortCode {
        id
        key
        name
      }
      credit {
        formatted
        raw
      }
      debit {
        formatted
        raw
      }
      total {
        formatted
        raw
      }
      openingBalance {
        formatted
        raw
      }
      closingBalance {
        formatted
        raw
      }
      foreignCurrenciesSum {
        currency
        debit {
          formatted
          raw
        }
        credit {
          formatted
          raw
        }
        openingBalance {
          formatted
          raw
        }
        closingBalance {
          formatted
          raw
        }
      }
    }
    priorYearsResult {
      formatted
      raw
    }
    periodResult {
      raw
    }
    retainedEarningsAccount {
      id
    }
  }
`;

export type { SortCodeGroup } from './trial-balance-groups.js';

type Props = {
  data: TrialBalanceTable_sums$key;
  filter: TrialBalanceReportFilters;
  isAllOpened: boolean;
};

export const TrialBalanceTable = ({ data, filter, isAllOpened }: Props): ReactElement => {
  const sums = useFragment(sumsFragment, data);
  const onDownloaded = useRecordYearEndExport(filter);
  const { businessTransactionsSum, priorYearsResult } = sums;
  const withOpeningBalances = !!priorYearsResult;
  // On the retained earnings account's row when the business has one set: no lines of their own.
  const lines = useMemo(
    () => retainedEarningsLines(sums),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- the three fields are all it reads
    [sums.retainedEarningsAccount, sums.priorYearsResult, sums.periodResult],
  );
  const sortCodesGroups = useMemo(
    () =>
      groupTrialBalance(businessTransactionsSum, {
        includeZeroedAccounts: !!filter.isShowZeroedAccounts,
        // After the income transfer every income and expense account is at zero: keep the ones
        // that moved, or the transfer's own debits and credits have no rows to stand on.
        includeZeroBalanceWithMovement: !!filter.afterIncomeTransfer,
      }),
    [businessTransactionsSum, filter.isShowZeroedAccounts, filter.afterIncomeTransfer],
  );
  // the CSV keeps every account that had movement, whatever the screen hides
  const csvGroups = useMemo(
    () =>
      groupTrialBalance(businessTransactionsSum, {
        includeZeroedAccounts: !!filter.isShowZeroedAccounts,
        includeZeroBalanceWithMovement: true,
      }),
    [businessTransactionsSum, filter.isShowZeroedAccounts],
  );
  // From the CSV's groups, not the screen's: an account that opened with a balance and closed at
  // zero is hidden on screen, and without it the opening, debit and credit totals don't balance.
  const totals = useMemo(() => trialBalanceTotals(csvGroups, lines), [csvGroups, lines]);
  const unclassified = useMemo(
    () => unclassifiedAccountsWithOpening(businessTransactionsSum),
    [businessTransactionsSum],
  );

  return (
    <>
      {unclassified.length > 0 && (
        <Alert variant="destructive" className="mb-2">
          <AlertTitle>
            {t('{count} accounts with an opening balance have no sort code', {
              count: unclassified.length,
            })}
          </AlertTitle>
          <AlertDescription>
            {t(
              'They are carried forward as balance-sheet accounts. Give each a sort code: a profit and loss account should open at zero.',
            )}{' '}
            {unclassified.map(record => record.business.name).join(', ')}
          </AlertDescription>
        </Alert>
      )}
      <Table>
        <TableHeader className="sticky top-0 z-20">
          <TableRow className="bg-gray-300">
            <TableHead>{t('Sort Code')}</TableHead>
            <TableHead>{t('Account')}</TableHead>
            <TableHead>{t('Account Name')}</TableHead>
            {withOpeningBalances && <TableHead>{t('Opening Balance')}</TableHead>}
            <TableHead>{t('Total Debit')}</TableHead>
            <TableHead>{t('Total Credit')}</TableHead>
            <TableHead>{withOpeningBalances ? t('Closing Balance') : t('Balance')}</TableHead>
            <TableHead>
              <DownloadCSV
                data={csvGroups}
                withOpening={withOpeningBalances}
                lines={lines}
                fromDate={filter.fromDate ?? undefined}
                toDate={filter.toDate ?? undefined}
                onDownloaded={onDownloaded}
              />
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {Object.entries(sortCodesGroups).map(([group, data]) => (
            <TrialBalanceReportGroup
              key={group}
              data={data}
              group={group}
              filter={filter}
              isAllOpened={isAllOpened}
              withOpeningBalances={withOpeningBalances}
            />
          ))}
          {lines.priorYearsResult != null && (
            <TableRow className="bg-gray-100">
              <TableCell colSpan={3}>{t('Retained earnings (prior years)')}</TableCell>
              <TableCell>
                <bdi dir="ltr">{formatStringifyAmount(lines.priorYearsResult)}</bdi>
              </TableCell>
              <TableCell />
              <TableCell />
              <TableCell>
                <bdi dir="ltr">{formatStringifyAmount(lines.priorYearsResult)}</bdi>
              </TableCell>
              <TableCell />
            </TableRow>
          )}
          {lines.periodResult != null && (
            <TableRow className="bg-gray-100">
              <TableCell colSpan={3}>{t('Retained earnings (income transfer)')}</TableCell>
              {withOpeningBalances && <TableCell />}
              <TableCell>
                <bdi dir="ltr">
                  {lines.periodResult < 0 && formatStringifyAmount(-lines.periodResult)}
                </bdi>
              </TableCell>
              <TableCell>
                <bdi dir="ltr">
                  {lines.periodResult > 0 && formatStringifyAmount(lines.periodResult)}
                </bdi>
              </TableCell>
              <TableCell>
                <bdi dir="ltr">{formatStringifyAmount(lines.periodResult)}</bdi>
              </TableCell>
              <TableCell />
            </TableRow>
          )}
          <TableRow className="bg-gray-100">
            <TableCell colSpan={2}>{t('Report total:')}</TableCell>
            <TableCell />
            {withOpeningBalances && (
              <TableCell>
                <bdi dir="ltr">{formatStringifyAmount(totals.opening)}</bdi>
              </TableCell>
            )}
            <TableCell>
              (<bdi dir="ltr">{formatStringifyAmount(totals.totalDebit)}</bdi>)
            </TableCell>
            <TableCell>
              (<bdi dir="ltr">{formatStringifyAmount(totals.totalCredit)}</bdi>)
            </TableCell>
            <TableCell colSpan={1}>
              <bdi dir="ltr">{formatStringifyAmount(totals.sum)}</bdi>
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </>
  );
};
