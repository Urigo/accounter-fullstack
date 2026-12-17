import { useMemo, type ReactElement } from 'react';
import { TrialBalanceTableFieldsFragmentDoc } from '../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../gql/index.js';
import { formatStringifyAmount } from '../../../helpers/index.js';
import { t } from '../../../i18n/index.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { DownloadCSV } from './download-csv.js';
import { groupTrialBalance, trialBalanceTotals } from './trial-balance-groups.js';
import type { TrialBalanceReportFilters } from './trial-balance-report-filters.js';
import { TrialBalanceReportGroup } from './trial-balance-report-group.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment TrialBalanceTableFields on BusinessTransactionsSumFromLedgerRecordsSuccessfulResult {
    businessTransactionsSum {
      business {
        id
        name
        sortCode {
          id
          key
          name
        }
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
    }
    priorYearsResult {
      formatted
      raw
    }
  }
`;

export type { SortCodeGroup } from './trial-balance-groups.js';

type Props = {
  data: FragmentType<typeof TrialBalanceTableFieldsFragmentDoc>;
  filter: TrialBalanceReportFilters;
  isAllOpened: boolean;
};

export const TrialBalanceTable = ({ data, filter, isAllOpened }: Props): ReactElement => {
  const { businessTransactionsSum, priorYearsResult } = getFragmentData(
    TrialBalanceTableFieldsFragmentDoc,
    data,
  );
  const withOpeningBalances = !!priorYearsResult;
  const sortCodesGroups = useMemo(
    () =>
      groupTrialBalance(businessTransactionsSum, {
        includeZeroedAccounts: !!filter.isShowZeroedAccounts,
        includeZeroBalanceWithMovement: false,
      }),
    [businessTransactionsSum, filter.isShowZeroedAccounts],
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
  const totals = useMemo(
    () => trialBalanceTotals(sortCodesGroups, priorYearsResult?.raw),
    [sortCodesGroups, priorYearsResult?.raw],
  );

  return (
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
              priorYearsResult={priorYearsResult?.raw}
              fromDate={filter.fromDate ?? undefined}
              toDate={filter.toDate ?? undefined}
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
        {priorYearsResult && (
          <TableRow className="bg-gray-100">
            <TableCell colSpan={3}>{t('Retained earnings (prior years)')}</TableCell>
            <TableCell>{formatStringifyAmount(priorYearsResult.raw)}</TableCell>
            <TableCell />
            <TableCell />
            <TableCell>{formatStringifyAmount(priorYearsResult.raw)}</TableCell>
            <TableCell />
          </TableRow>
        )}
        <TableRow className="bg-gray-100">
          <TableCell colSpan={2}>{t('Report total:')}</TableCell>
          <TableCell />
          {withOpeningBalances && <TableCell>{formatStringifyAmount(totals.opening)}</TableCell>}
          <TableCell>({formatStringifyAmount(totals.totalDebit)})</TableCell>
          <TableCell>({formatStringifyAmount(totals.totalCredit)})</TableCell>
          <TableCell colSpan={1}>{formatStringifyAmount(totals.sum)}</TableCell>
        </TableRow>
      </TableBody>
    </Table>
  );
};
