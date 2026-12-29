import { lazy, Suspense, useContext, useMemo, useState, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { Alert, AlertDescription } from '@/components/ui/alert.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Toggle } from '@/components/ui/toggle.js';
import { Currency } from '../../../gql/graphql.js';
import { formatTimelessDateString, type TimelessDateString } from '../../../helpers/dates.js';
import { t } from '../../../i18n/index.js';
import { serverText } from '../../../i18n/server-text.js';
import { UserContext } from '../../../providers/user-context.js';
import type { ChartsSectionClientQuery } from '../../../relay/__generated__/ChartsSectionClientQuery.graphql.js';
import type { ChartsSectionLedgerQuery } from '../../../relay/__generated__/ChartsSectionLedgerQuery.graphql.js';
import { prefetchSectionQuery, useSectionQuery } from '../../../relay/section-query.js';
import { useOwnerScopeIds } from '../../financial-entity/use-owner-scope-ids.js';
import { prefetchAll } from '../../financial-entity/use-prefetch-tabs.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { compareContracted, paymentTimes } from './client-billing.js';
import { chargedLines, mainForeignCurrency } from './ledger-totals.js';

// The chart library is about 320 KB: it is loaded when the tab opens, not with the page.
const BusinessYearlyChart = lazy(() =>
  import('./yearly-chart.js').then(module => ({ default: module.BusinessYearlyChart })),
);
const BusinessCategoriesChart = lazy(() =>
  import('./categories-chart.js').then(module => ({ default: module.BusinessCategoriesChart })),
);
const ClientContractedChart = lazy(() =>
  import('./contracted-chart.js').then(module => ({ default: module.ClientContractedChart })),
);
const ClientPaymentTimesChart = lazy(() =>
  import('./payment-times-chart.js').then(module => ({ default: module.ClientPaymentTimesChart })),
);

const ledgerQuery = graphql`
  query ChartsSectionLedgerQuery($filters: BusinessTransactionsFilter) {
    businessTransactionsFromLedgerRecords(filters: $filters) {
      ... on BusinessTransactionsFromLedgerRecordsSuccessfulResult {
        __typename
        businessTransactions {
          invoiceDate
          amount {
            raw
          }
          foreignAmount {
            raw
            currency
          }
          counterAccount {
            __typename
            id
            name
            sortCode {
              id
              key
            }
          }
        }
      }
      ... on CommonError {
        __typename
        message
      }
    }
  }
`;

const clientQuery = graphql`
  query ChartsSectionClientQuery($clientId: UUID!, $documents: DocumentsFilters!) {
    contractsByClient(clientId: $clientId) {
      id
      startDate
      endDate
      amount {
        raw
        currency
      }
      billingCycle
      isActive
    }
    documentsByFilters(filters: $documents) {
      __typename
      id
      documentType
      ... on FinancialDocument {
        date
        amount {
          raw
          currency
        }
        vat {
          raw
        }
        creditor {
          __typename
          id
        }
        debtor {
          __typename
          id
        }
        charge {
          __typename
          id
          transactions {
            __typename
            id
            effectiveDate
            eventDate
            isFee
            amount {
              raw
            }
          }
        }
      }
    }
  }
`;

function ledgerVariables(
  businessId: string,
  ownerIds: string[] | undefined,
): ChartsSectionLedgerQuery['variables'] {
  return { filters: { businessIDs: [businessId], ownerIds } };
}

/** Whole years of documents read for the client charts, before the current one */
const DOCUMENT_YEARS = 2;

function clientVariables(
  clientId: string,
  ownerIds: string[] | undefined,
): ChartsSectionClientQuery['variables'] {
  return {
    clientId,
    documents: {
      businessIDs: [clientId],
      ownerIDs: ownerIds,
      fromDate: `${new Date().getFullYear() - DOCUMENT_YEARS}-01-01` as TimelessDateString,
      type: ['INVOICE', 'INVOICE_RECEIPT', 'CREDIT_INVOICE', 'PROFORMA'],
    },
  };
}

/** Fetches what the tab shows before it opens (see `prefetchSectionQuery`). */
export function prefetchChartsSection(
  businessId: string,
  isClient: boolean,
  ownerIds: string[] | undefined,
): Promise<unknown> | null {
  return prefetchAll(
    prefetchSectionQuery<ChartsSectionLedgerQuery>(
      ledgerQuery,
      ledgerVariables(businessId, ownerIds),
    ),
    isClient
      ? prefetchSectionQuery<ChartsSectionClientQuery>(
          clientQuery,
          clientVariables(businessId, ownerIds),
        )
      : null,
  );
}

/** As tall as a chart with its caption, so the page does not jump when it arrives */
const ChartSkeleton = (): ReactElement => <Skeleton className="h-80 w-full" />;

function LedgerCharts({ businessId }: { businessId: string }): ReactElement {
  const ownerIds = useOwnerScopeIds();
  const { userContext } = useContext(UserContext);
  const localCurrency = (userContext?.context.defaultLocalCurrency ?? Currency.Ils) as Currency;
  const [showOriginal, setShowOriginal] = useState(false);
  const [{ data, fetching, error }] = useSectionQuery<ChartsSectionLedgerQuery>(
    ledgerQuery,
    ledgerVariables(businessId, ownerIds),
  );

  const result = data?.businessTransactionsFromLedgerRecords;
  const lines =
    result?.__typename === 'BusinessTransactionsFromLedgerRecordsSuccessfulResult'
      ? result.businessTransactions
      : null;
  const foreignCurrency = useMemo(
    () => (lines ? (mainForeignCurrency(lines, localCurrency) as Currency | null) : null),
    [lines, localCurrency],
  );
  const inOriginal = showOriginal && foreignCurrency !== null;
  const charged = useMemo(
    () => chargedLines(lines ?? [], inOriginal ? foreignCurrency : null),
    [lines, inOriginal, foreignCurrency],
  );
  const currency = inOriginal ? foreignCurrency : localCurrency;

  if (fetching && !data) {
    return <AccounterBarSpinner />;
  }
  if (!lines) {
    return (
      <Alert variant="destructive">
        <AlertDescription>
          {result?.__typename === 'CommonError'
            ? serverText(result.message)
            : (error?.message ?? t('The ledger could not be loaded'))}
        </AlertDescription>
      </Alert>
    );
  }
  if (charged.lines.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t('Year over year')}</CardTitle>
          <CardDescription>
            {t('Nothing in the ledger books this business as income or as an expense yet.')}
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <>
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
          <CardTitle>{t('Year over year')}</CardTitle>
          {foreignCurrency && (
            <Toggle
              variant="outline"
              size="sm"
              pressed={inOriginal}
              onPressedChange={setShowOriginal}
            >
              {t('In {currency}', { currency: foreignCurrency })}
            </Toggle>
          )}
        </CardHeader>
        <CardContent>
          <Suspense fallback={<ChartSkeleton />}>
            <BusinessYearlyChart charged={charged} currency={currency} />
          </Suspense>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t('By tax category')}</CardTitle>
        </CardHeader>
        <CardContent>
          <Suspense fallback={<ChartSkeleton />}>
            <BusinessCategoriesChart charged={charged} currency={currency} />
          </Suspense>
        </CardContent>
      </Card>
    </>
  );
}

function ClientCharts({ clientId }: { clientId: string }): ReactElement | null {
  const ownerIds = useOwnerScopeIds();
  const [{ data, fetching, error }] = useSectionQuery<ChartsSectionClientQuery>(
    clientQuery,
    clientVariables(clientId, ownerIds),
  );
  const today = formatTimelessDateString(new Date());
  const comparisons = useMemo(
    () =>
      data
        ? compareContracted({
            contracts: data.contractsByClient,
            documents: data.documentsByFilters,
            clientId,
            today,
          })
        : [],
    [data, clientId, today],
  );
  const times = useMemo(
    () => (data ? paymentTimes(data.documentsByFilters, clientId, today) : null),
    [data, clientId, today],
  );

  if (fetching && !data) {
    return <AccounterBarSpinner />;
  }
  if (!data) {
    return (
      <Alert variant="destructive">
        <AlertDescription>
          {error?.message ?? t("The client's contracts and documents could not be loaded")}
        </AlertDescription>
      </Alert>
    );
  }
  return (
    <>
      {comparisons.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t('Contracted and invoiced')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-8">
            <Suspense fallback={<ChartSkeleton />}>
              {comparisons.map(comparison => (
                <ClientContractedChart
                  key={comparison.currency}
                  comparison={comparison}
                  currentMonth={today.slice(0, 7)}
                />
              ))}
            </Suspense>
          </CardContent>
        </Card>
      )}
      {times && times.bills.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t('Days to pay')}</CardTitle>
          </CardHeader>
          <CardContent>
            <Suspense fallback={<ChartSkeleton />}>
              <ClientPaymentTimesChart times={times} />
            </Suspense>
          </CardContent>
        </Card>
      )}
    </>
  );
}

interface Props {
  businessId: string;
  isClient: boolean;
}

/**
 * The business over the years: what it charges us or is charged, year against year and by tax
 * category, and for a client what its contracts say to bill and how long it takes to pay.
 */
export function ChartsSection({ businessId, isClient }: Props): ReactElement {
  return (
    <div className="flex flex-col gap-4">
      <LedgerCharts businessId={businessId} />
      {isClient && <ClientCharts clientId={businessId} />}
    </div>
  );
}
