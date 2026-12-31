import { useState, type ReactElement } from 'react';
import { PanelTopClose, PanelTopOpen } from 'lucide-react';
import { t } from '../../../i18n/index.js';
import type { TrialBalanceTable_sums$data } from '../../../relay/__generated__/TrialBalanceTable_sums.graphql.js';
import { BusinessExtendedInfo } from '../../business-ledger/business-extended-info.js';
import { Tooltip } from '../../common/index.js';
import { Button } from '../../ui/button.js';
import { TableCell, TableRow } from '../../ui/table.js';
import { foreignLines, isForeignAmount } from './trial-balance-groups.js';
import { TrialBalanceReportFilters } from './trial-balance-report-filters.js';

export type ExtendedBusiness = Extract<
  TrialBalanceTable_sums$data,
  { businessTransactionsSum: unknown }
>['businessTransactionsSum'][number];

interface Props {
  record: ExtendedBusiness;
  sortCodeKey: number;
  filter: TrialBalanceReportFilters;
  isAllOpened: boolean;
  withOpeningBalances: boolean;
}

export const TrialBalanceReportBusiness = ({
  record,
  sortCodeKey,
  filter,
  isAllOpened,
  withOpeningBalances,
}: Props): ReactElement => {
  const [isExtended, setIsExtended] = useState(isAllOpened);
  const balance = record.closingBalance ?? record.total;
  const rowTotal = balance?.raw ?? 0;
  const rowOpening = record.openingBalance?.raw ?? 0;
  const rowDebit = record?.debit?.raw ?? 0;
  const rowCredit = record?.credit?.raw ?? 0;
  return (
    <>
      <TableRow key={record.business.id}>
        <TableCell>{sortCodeKey}</TableCell>
        <TableCell>{record.business.id}</TableCell>
        <TableCell>{record.business.name ?? undefined}</TableCell>
        {withOpeningBalances && (
          <TableCell>
            <bdi dir="ltr">
              {(rowOpening > 0.001 || rowOpening < -0.001) && record.openingBalance?.formatted}
            </bdi>
          </TableCell>
        )}
        <TableCell>
          <bdi dir="ltr">{rowDebit ? record?.debit?.formatted : undefined}</bdi>
        </TableCell>
        <TableCell>
          <bdi dir="ltr">{rowCredit ? record?.credit?.formatted : undefined}</bdi>
        </TableCell>
        <TableCell>
          {(rowTotal > 0.001 || rowTotal < -0.001) && (
            <div className={rowTotal > 0 ? 'text-green-500' : 'text-red-500'}>
              <bdi dir="ltr">{balance?.formatted}</bdi>
            </div>
          )}
        </TableCell>
        <TableCell>
          <Tooltip content={t('Detailed records')}>
            <Button
              variant="outline"
              size="icon"
              className="size-7.5"
              onClick={(): void => setIsExtended(i => !i)}
            >
              {isExtended || isAllOpened ? (
                <PanelTopClose className="size-5" />
              ) : (
                <PanelTopOpen className="size-5" />
              )}
            </Button>
          </Tooltip>
        </TableCell>
      </TableRow>
      {withOpeningBalances &&
        foreignLines(record).map(({ currency, openingBalance, debit, credit, closingBalance }) => (
          <TableRow key={currency} className="text-muted-foreground">
            <TableCell colSpan={2} />
            <TableCell>{currency}</TableCell>
            <TableCell>
              <bdi dir="ltr">
                {isForeignAmount(openingBalance?.raw) && openingBalance?.formatted}
              </bdi>
            </TableCell>
            <TableCell>
              <bdi dir="ltr">{isForeignAmount(debit.raw) && debit.formatted}</bdi>
            </TableCell>
            <TableCell>
              <bdi dir="ltr">{isForeignAmount(credit.raw) && credit.formatted}</bdi>
            </TableCell>
            <TableCell>
              <bdi dir="ltr">
                {isForeignAmount(closingBalance?.raw) && closingBalance?.formatted}
              </bdi>
            </TableCell>
            <TableCell />
          </TableRow>
        ))}
      {(isExtended || isAllOpened) && (
        <TableRow>
          <TableCell colSpan={withOpeningBalances ? 8 : 7}>
            {/* The card opens as the row does: with an opening balance only when the report has
                them. The income transfer is computed for the report and is not a ledger record. */}
            <BusinessExtendedInfo
              businessID={record.business?.id}
              filter={filter}
              showOpeningBalance={withOpeningBalances}
              note={
                filter.afterIncomeTransfer
                  ? t('The account card shows the ledger records, before the income transfer.')
                  : undefined
              }
            />
          </TableCell>
        </TableRow>
      )}
    </>
  );
};
