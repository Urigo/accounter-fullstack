import type { ReactElement } from 'react';
import { Currency } from '../../../gql/graphql.js';
import { formatAmountWithCurrency } from '../../../helpers/index.js';
import { ltr, t } from '../../../i18n/index.js';
import { TableCell, TableRow } from '../../ui/table.js';
import {
  TrialBalanceReportBusiness,
  type ExtendedBusiness,
} from './trial-balance-report-account.js';
import { TrialBalanceReportFilters } from './trial-balance-report-filters.js';

export type ExtendedSortCode = {
  key: number;
  name?: string | null;
  records: Array<ExtendedBusiness>;
  opening: number;
  totalCredit: number;
  totalDebit: number;
  credit: number;
  debit: number;
  sum: number;
};

interface Props {
  sortCode: ExtendedSortCode;
  filter: TrialBalanceReportFilters;
  isAllOpened: boolean;
  withOpeningBalances: boolean;
}

export const TrialBalanceReportSortCode = ({
  sortCode,
  filter,
  isAllOpened,
  withOpeningBalances,
}: Props): ReactElement | null => {
  return sortCode.records.length > 0 ? (
    <>
      <TableRow>
        <TableCell colSpan={withOpeningBalances ? 8 : 7}>
          <span className="font-bold">{sortCode.name}</span>
        </TableCell>
      </TableRow>
      {sortCode.records
        .sort((a, b) => a.business.name.localeCompare(b.business.name))
        .map(record => (
          <TrialBalanceReportBusiness
            key={record.business.id}
            record={record}
            sortCodeKey={sortCode.key}
            filter={filter}
            isAllOpened={isAllOpened}
            withOpeningBalances={withOpeningBalances}
          />
        ))}

      <TableRow className="bg-gray-100">
        {sortCode.records.length > 1 ? (
          <>
            <TableCell colSpan={2}>{t('Group total:')}</TableCell>
            <TableCell colSpan={1}>{sortCode.key}</TableCell>
            {withOpeningBalances && (
              <TableCell colSpan={1}>
                <bdi dir="ltr">
                  {!!sortCode.opening && formatAmountWithCurrency(sortCode.opening, Currency.Ils)}
                </bdi>
              </TableCell>
            )}
            <TableCell colSpan={1}>
              <bdi dir="ltr">
                {!!sortCode.totalDebit &&
                  formatAmountWithCurrency(sortCode.totalDebit, Currency.Ils)}
              </bdi>
            </TableCell>
            <TableCell colSpan={1}>
              <bdi dir="ltr">
                {!!sortCode.totalCredit &&
                  formatAmountWithCurrency(sortCode.totalCredit, Currency.Ils)}
              </bdi>
            </TableCell>
            <TableCell colSpan={1}>
              <div
                className={
                  sortCode.sum > 0
                    ? 'text-green-500'
                    : sortCode.sum < 0
                      ? 'text-red-500'
                      : undefined
                }
              >
                <bdi dir="ltr">{formatAmountWithCurrency(sortCode.sum, Currency.Ils)}</bdi>
              </div>
              {!!sortCode.debit && (
                <>
                  <br />
                  {t('Total Debit Balances: {amount}', {
                    amount: ltr(formatAmountWithCurrency(sortCode.debit, Currency.Ils)),
                  })}
                </>
              )}
              {!!sortCode.credit && (
                <>
                  <br />
                  {t('Total Credit Balances: {amount}', {
                    amount: ltr(formatAmountWithCurrency(sortCode.credit, Currency.Ils)),
                  })}
                </>
              )}
            </TableCell>
          </>
        ) : undefined}
      </TableRow>
    </>
  ) : null;
};
