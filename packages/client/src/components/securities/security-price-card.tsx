import { lazy, Suspense, useMemo, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { formatTimelessDateString, type TimelessDateString } from '../../helpers/dates.js';
import { t } from '../../i18n/index.js';
import type { SecurityPriceCardQuery } from '../../relay/__generated__/SecurityPriceCardQuery.graphql.js';
import { useSectionQuery } from '../../relay/section-query.js';
import { priceHistory, type EnteredPrice, type Trade } from './security-price-points.js';

// The chart library is large, and most businesses are not securities.
const SecurityPriceChart = lazy(() =>
  import('./security-price-chart.js').then(module => ({ default: module.SecurityPriceChart })),
);

const securityPriceCardQuery = graphql`
  query SecurityPriceCardQuery($businessId: UUID!, $from: TimelessDate!, $to: TimelessDate!) {
    business(id: $businessId) {
      __typename
      id
      ... on LtdFinancialEntity {
        securityInfo {
          id
          marketPriceHistory(from: $from, to: $to) {
            id
            date
            securityKey
            unitPrice {
              raw
              currency
            }
          }
        }
      }
    }
  }
`;

interface Props {
  businessId: string;
  /** The first day of the chart: the first trade; a year ago when there is none */
  since: string | null;
  /** Year-end prices entered by hand, for a security the bank has no market prices of */
  enteredPrices: readonly EnteredPrice[];
  trades: readonly Trade[];
  /** What the units held cost, and how many units that covers */
  costBasis: { amount: { raw: number; currency: string }; coveredQuantity: number } | null;
}

/** The security's price since the first trade, with the trades on it. Nothing when it has neither. */
export function SecurityPriceCard({
  businessId,
  since,
  enteredPrices,
  trades,
  costBasis,
}: Props): ReactElement | null {
  const today = new Date();
  const to = formatTimelessDateString(today);
  const yearAgo = formatTimelessDateString(
    new Date(today.getFullYear() - 1, today.getMonth(), today.getDate()),
  );
  const [{ data, fetching }] = useSectionQuery<SecurityPriceCardQuery>(securityPriceCardQuery, {
    businessId,
    from: (since ?? yearAgo) as TimelessDateString,
    to,
  });
  const marketPrices = data?.business?.securityInfo?.marketPriceHistory;
  const history = useMemo(
    () => priceHistory({ marketPrices: marketPrices ?? [], enteredPrices, trades }),
    [marketPrices, enteredPrices, trades],
  );

  if (!fetching && !history) {
    return null;
  }
  const costPerUnit =
    costBasis && costBasis.coveredQuantity > 0 && costBasis.amount.currency === history?.currency
      ? costBasis.amount.raw / costBasis.coveredQuantity
      : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Price and trades')}</CardTitle>
      </CardHeader>
      <CardContent>
        {fetching || !history ? (
          <Skeleton className="h-80 w-full" />
        ) : (
          <Suspense fallback={<Skeleton className="h-80 w-full" />}>
            <SecurityPriceChart history={history} costPerUnit={costPerUnit} />
          </Suspense>
        )}
      </CardContent>
    </Card>
  );
}
