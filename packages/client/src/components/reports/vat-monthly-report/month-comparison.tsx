import { useState, type ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import { Card } from '@/components/ui/card.js';
import type { Currency } from '../../../gql/graphql.js';
import type { TimelessDateString } from '../../../helpers/index.js';
import { formatAmountWithCurrency } from '../../../helpers/index.js';
import { ltr, t } from '../../../i18n/index.js';
import type { MonthComparison_report$key } from '../../../relay/__generated__/MonthComparison_report.graphql.js';
import type { MonthComparisonPreviousQuery } from '../../../relay/__generated__/MonthComparisonPreviousQuery.graphql.js';
import type { VatReportFilter } from '../../../relay/__generated__/VatMonthlyReportQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { Button } from '../../ui/button.js';
import { useOpenChargePanel } from './charge-side-panel.js';

const monthComparisonFragment = graphql`
  fragment MonthComparison_report on VatReportResult {
    summary {
      totalVat {
        raw
        currency
      }
    }
    vatPayments {
      id
      userDescription
      minDebitDate
      minEventDate
      totalAmount {
        raw
        currency
      }
    }
  }
`;

const previousMonthQuery = graphql`
  query MonthComparisonPreviousQuery($filters: VatReportFilter!) {
    vatReport(filters: $filters) {
      summary {
        totalVat {
          raw
          currency
        }
      }
    }
  }
`;

/** A difference under one unit is rounding: PCN874 files whole amounts. */
const ROUNDING_TOLERANCE = 1;

const format = (raw: number, currency: string): string =>
  formatAmountWithCurrency(raw, currency as Currency);

/** The first day of the month before `monthDate` (YYYY-MM-DD). */
export function previousMonthDate(monthDate: string): TimelessDateString {
  const [year, month] = monthDate.split('-').map(Number);
  const previous = new Date(Date.UTC(year, month - 2, 1));
  return previous.toISOString().slice(0, 10) as TimelessDateString;
}

/**
 * The month's VAT beside what was paid for it, and on request the month before: a difference
 * stands out before filing. Payments are the charges with the VAT authority whose description
 * names the month (`vatReport.vatPayments`).
 */
export function MonthComparison({
  data,
  filter,
}: {
  data: MonthComparison_report$key;
  filter: VatReportFilter;
}): ReactElement {
  const { summary, vatPayments } = useFragment(monthComparisonFragment, data);
  const openCharge = useOpenChargePanel();
  const [showPrevious, setShowPrevious] = useState(false);
  const [{ data: previous, fetching: previousFetching }] =
    useSectionQuery<MonthComparisonPreviousQuery>(
      previousMonthQuery,
      {
        filters: {
          monthDate: previousMonthDate(filter.monthDate),
          financialEntityId: filter.financialEntityId,
        },
      },
      { pause: !showPrevious },
    );

  const { raw: totalVat, currency } = summary.totalVat;
  // A payment to the authority is money out (negative), a refund money in: both offset totalVat.
  const paid = -vatPayments.reduce((sum, charge) => sum + (charge.totalAmount?.raw ?? 0), 0);
  const difference = totalVat - paid;
  const previousTotal = previous?.vatReport.summary.totalVat;

  return (
    <Card className="p-6">
      <h2 className="text-lg font-semibold">{t('Paid and previous month')}</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">{t('Paid or refunded for this month')}</p>
          {vatPayments.length ? (
            <>
              <p className="text-2xl font-bold">
                <bdi dir="ltr">{format(paid, currency)}</bdi>
              </p>
              <ul className="space-y-0.5 text-xs">
                {vatPayments.map(charge => (
                  <li key={charge.id}>
                    <button
                      type="button"
                      className="text-start underline-offset-2 hover:underline"
                      onClick={(): void => openCharge(charge.id)}
                    >
                      {charge.minDebitDate ?? charge.minEventDate} · {charge.userDescription}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-sm">{t('No payment or refund found yet')}</p>
          )}
        </div>
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">{t('Report minus paid')}</p>
          {vatPayments.length ? (
            <p
              className={`text-2xl font-bold ${
                Math.abs(difference) > ROUNDING_TOLERANCE ? 'text-destructive' : ''
              }`}
            >
              <bdi dir="ltr">{format(difference, currency)}</bdi>
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">—</p>
          )}
        </div>
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">{t("Previous month's total VAT")}</p>
          {previousTotal ? (
            <>
              <p className="text-2xl font-bold">
                <bdi dir="ltr">{format(previousTotal.raw, previousTotal.currency)}</bdi>
              </p>
              <p className="text-xs text-muted-foreground">
                {t('Change: {amount}', {
                  amount: ltr(format(totalVat - previousTotal.raw, currency)),
                })}
              </p>
            </>
          ) : (
            <Button
              variant="outline"
              size="sm"
              disabled={previousFetching}
              onClick={(): void => setShowPrevious(true)}
            >
              {previousFetching ? t('Loading…') : t('Show the previous month')}
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}
