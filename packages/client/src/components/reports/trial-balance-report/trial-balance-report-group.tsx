import type { ReactElement } from 'react';
import { Currency } from '../../../gql/graphql.js';
import { formatAmountWithCurrency } from '../../../helpers/index.js';
import { t } from '../../../i18n/index.js';
import { cn } from '../../../lib/utils.js';
import { TableCell, TableRow } from '../../ui/table.js';
import type { SortCodeGroup } from './trial-balance-groups.js';
import { TrialBalanceReportFilters } from './trial-balance-report-filters.js';
import { TrialBalanceReportSortCode } from './trial-balance-report-sort-code.js';

interface Props {
  data: SortCodeGroup;
  group: string;
  filter: TrialBalanceReportFilters;
  isAllOpened: boolean;
  withOpeningBalances: boolean;
}

export const TrialBalanceReportGroup = ({
  group,
  data,
  filter,
  isAllOpened,
  withOpeningBalances,
}: Props): ReactElement => {
  return (
    <>
      {Object.values(data.sortCodes)
        .sort((a, b) => a.key - b.key)
        .map((sortCode, i) => (
          <TrialBalanceReportSortCode
            key={`${sortCode.key} ${i}`}
            sortCode={sortCode}
            filter={filter}
            isAllOpened={isAllOpened}
            withOpeningBalances={withOpeningBalances}
          />
        ))}
      <TableRow key={'group' + group} className="bg-gray-100">
        <TableCell colSpan={2}>{t('Group total:')}</TableCell>
        <TableCell colSpan={1}>{group.replaceAll('0', '*')}</TableCell>
        {withOpeningBalances && (
          <TableCell colSpan={1}>
            <bdi dir="ltr">
              {!!data.opening && formatAmountWithCurrency(data.opening, Currency.Ils)}
            </bdi>
          </TableCell>
        )}
        <TableCell colSpan={1}>
          <bdi dir="ltr">
            {!!data.totalDebit && formatAmountWithCurrency(data.totalDebit, Currency.Ils)}
          </bdi>
        </TableCell>
        <TableCell colSpan={1}>
          <bdi dir="ltr">
            {!!data.totalCredit && formatAmountWithCurrency(data.totalCredit, Currency.Ils)}
          </bdi>
        </TableCell>
        <TableCell colSpan={1}>
          <div
            className={cn(
              'font-bold',
              data.sum > 0 ? 'text-green-500' : data.sum < 0 ? 'text-red-500' : undefined,
            )}
          >
            <bdi dir="ltr">{formatAmountWithCurrency(data.sum, Currency.Ils)}</bdi>
          </div>
        </TableCell>
      </TableRow>
    </>
  );
};
