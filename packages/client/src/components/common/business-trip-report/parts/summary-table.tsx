import type { ReactElement, ReactNode } from 'react';
import { Currency } from '../../../../gql/graphql.js';
import { BusinessTripSummaryCategories } from '../../../../gql/schema-types.js';
import {
  daysLabel,
  hasCeiling,
  inSummaryOrder,
  nightsLabel,
  TRIP_SUMMARY_LABELS,
} from '../../../../helpers/business-trips.js';
import { currencyCodeToSymbol, formatAmountWithCurrency } from '../../../../helpers/currency.js';
import { t } from '../../../../i18n/index.js';
import { cn } from '../../../../lib/utils.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../ui/table.js';

type Money = { readonly raw: number; readonly currency: Currency };

export type TripSummaryRow = {
  readonly type: BusinessTripSummaryCategories;
  readonly quantity?: number | null;
  readonly totalForeignCurrency: Money;
  readonly totalLocalCurrency?: Money | null;
  readonly taxableForeignCurrency: Money;
  readonly taxableLocalCurrency?: Money | null;
  readonly maxTaxableForeignCurrency: Money;
  readonly excessExpenditure?: Money | null;
};

type Props = {
  rows: readonly TripSummaryRow[];
  /** False for an event for the employees, which has no ceilings */
  capped: boolean;
  /** Amounts as costs, above 0, the way a report states them; otherwise as the books keep them */
  asCosts?: boolean;
  className?: string;
};

/** `4 nights`: what the ceiling of a row was counted for */
export function quantityLabel({
  type,
  quantity,
}: Pick<TripSummaryRow, 'type' | 'quantity'>): string {
  if (!quantity) {
    return '';
  }
  const count = Math.round(quantity * 100) / 100;
  return type === BusinessTripSummaryCategories.Accommodation
    ? nightsLabel(count)
    : daysLabel(count);
}

/** What was spent above the recognised part, in dollars. Amounts are negative (money spent) */
export function excessInDollars(row: TripSummaryRow): number {
  return Math.max(row.taxableForeignCurrency.raw - row.totalForeignCurrency.raw, 0);
}

/** What a trip cost by kind of expense, and how much of it the tax authority recognises */
export function SummaryTable({ rows, capped, asCosts = false, className }: Props): ReactElement {
  const localCurrency = rows[0]?.totalLocalCurrency?.currency ?? Currency.Ils;
  // a business that keeps its books in dollars would see every amount twice
  const showsLocal = localCurrency !== Currency.Usd;
  const dollar = currencyCodeToSymbol(Currency.Usd);
  const local = currencyCodeToSymbol(localCurrency);
  const cost = (money: Money | null | undefined): string => {
    if (!money) {
      return '';
    }
    // `|| 0` keeps a zero from turning into a minus zero
    const amount = asCosts ? -money.raw || 0 : money.raw;
    return formatAmountWithCurrency(amount, money.currency);
  };

  return (
    <Table className={cn('border', className)}>
      <TableHeader>
        <TableRow>
          <TableHead>{t('Expense Type')}</TableHead>
          <TableHead>{t('Nights or days')}</TableHead>
          <AmountHead>{t('Total {currency}', { currency: dollar })}</AmountHead>
          {showsLocal && <AmountHead>{t('Total {currency}', { currency: local })}</AmountHead>}
          <AmountHead>{t('Ceiling {currency}', { currency: dollar })}</AmountHead>
          <AmountHead>{t('Recognised {currency}', { currency: dollar })}</AmountHead>
          {showsLocal && <AmountHead>{t('Recognised {currency}', { currency: local })}</AmountHead>}
          <AmountHead>{t('Excess {currency}', { currency: dollar })}</AmountHead>
          {showsLocal && <AmountHead>{t('Excess {currency}', { currency: local })}</AmountHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {inSummaryOrder(rows).map(row => (
          <TableRow
            key={row.type}
            className={cn(row.type === BusinessTripSummaryCategories.Total && 'font-semibold')}
          >
            <TableCell>{TRIP_SUMMARY_LABELS[row.type]}</TableCell>
            <TableCell>{capped && quantityLabel(row)}</TableCell>
            <AmountCell>{cost(row.totalForeignCurrency)}</AmountCell>
            {showsLocal && <AmountCell>{cost(row.totalLocalCurrency)}</AmountCell>}
            <AmountCell>
              {capped && hasCeiling(row.type) ? cost(row.maxTaxableForeignCurrency) : '–'}
            </AmountCell>
            <AmountCell>{cost(row.taxableForeignCurrency)}</AmountCell>
            {showsLocal && <AmountCell>{cost(row.taxableLocalCurrency)}</AmountCell>}
            <AmountCell>{formatAmountWithCurrency(excessInDollars(row), Currency.Usd)}</AmountCell>
            {showsLocal && (
              <AmountCell>
                {row.excessExpenditure &&
                  formatAmountWithCurrency(
                    row.excessExpenditure.raw,
                    row.excessExpenditure.currency,
                  )}
              </AmountCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function AmountHead({ children }: { children: string }): ReactElement {
  return <TableHead className="text-end rtl:text-start">{children}</TableHead>;
}

function AmountCell({ children }: { children: ReactNode }): ReactElement {
  return (
    <TableCell className="text-end tabular-nums rtl:text-start">
      <bdi dir="ltr">{children}</bdi>
    </TableCell>
  );
}
