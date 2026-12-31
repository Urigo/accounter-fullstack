import { useCallback, useMemo, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { requestErrorMessage } from '../../../helpers/response-error.js';
import { useUrlFilterState } from '../../../hooks/use-url-filter-state.js';
import { t } from '../../../i18n/index.js';
import type { PriceIndexCalculatorLinkageQuery } from '../../../relay/__generated__/PriceIndexCalculatorLinkageQuery.graphql.js';
import type { PriceIndexCalculatorSeriesQuery } from '../../../relay/__generated__/PriceIndexCalculatorSeriesQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { normalizeFilter } from '../../../router/routes.js';
import { PageLayout } from '../../layout/page-layout.js';
import { CalculatorForm } from './calculator-form.js';
import {
  calculatorInputSchema,
  CPI_CALCULATOR_PARAM,
  defaultCalculatorInput,
  periodRange,
  type CalculatorInput,
} from './helpers.js';
import { IndexTrendChart } from './index-trend-chart.js';
import { LinkageResult } from './linkage-result.js';

const priceIndexCalculatorLinkageQuery = graphql`
  query PriceIndexCalculatorLinkageQuery(
    $amount: Float!
    $from: PriceIndexPointInput!
    $to: PriceIndexPointInput!
  ) {
    priceIndexLinkage(type: CONSUMER_PRICE_INDEX, amount: $amount, from: $from, to: $to) {
      amount
      linkedAmount
      linkageDifference
      ratio
      changePercent
      fromIndex {
        period
        value
        base
        valueInLatestBase
        latestBase
        publishedOn
      }
      toIndex {
        period
        value
        base
        valueInLatestBase
        latestBase
        publishedOn
      }
    }
  }
`;

const priceIndexCalculatorSeriesQuery = graphql`
  query PriceIndexCalculatorSeriesQuery($fromPeriod: String!, $toPeriod: String!) {
    priceIndexValues(type: CONSUMER_PRICE_INDEX, fromPeriod: $fromPeriod, toPeriod: $toPeriod) {
      period
      valueInLatestBase
      latestBase
      monthlyChangePercent
      yearlyChangePercent
    }
  }
`;

export const PriceIndexCalculator = (): ReactElement => {
  const [filter, setFilter] = useUrlFilterState<CalculatorInput>(
    CPI_CALCULATOR_PARAM,
    calculatorInputSchema,
  );
  // The URL holds either a whole valid calculation or none (see `decodeFilters`)
  const input = useMemo<CalculatorInput>(
    () => ({ ...defaultCalculatorInput(), ...filter }),
    [filter],
  );

  const [{ data, fetching, error }] = useSectionQuery<PriceIndexCalculatorLinkageQuery>(
    priceIndexCalculatorLinkageQuery,
    {
      amount: input.amount,
      from: { date: input.fromDate, mode: input.fromMode },
      to: { date: input.toDate, mode: input.toMode },
    },
    { keepPreviousData: true },
  );
  const linkage = error ? undefined : data?.priceIndexLinkage;

  const [fromPeriod, toPeriod] = linkage
    ? periodRange(linkage.fromIndex.period, linkage.toIndex.period)
    : ['', ''];
  const [{ data: seriesData, fetching: seriesFetching }] =
    useSectionQuery<PriceIndexCalculatorSeriesQuery>(
      priceIndexCalculatorSeriesQuery,
      { fromPeriod, toPeriod },
      { pause: !linkage, keepPreviousData: true },
    );

  const onSubmit = useCallback(
    (values: CalculatorInput) => setFilter(normalizeFilter(values)),
    [setFilter],
  );

  return (
    <PageLayout
      title={t('CPI Linkage Calculator')}
      description={t('Link an amount to the Israeli consumer price index between two dates')}
    >
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-5">
        <CalculatorForm
          className="lg:col-span-2"
          value={input}
          onSubmit={onSubmit}
          fetching={fetching}
        />
        <LinkageResult
          className="lg:col-span-3"
          linkage={linkage}
          input={input}
          fetching={fetching}
          errorMessage={error && requestErrorMessage(error)}
        />
      </div>
      {linkage && (
        <IndexTrendChart
          values={seriesData?.priceIndexValues}
          fetching={seriesFetching}
          endpoints={[
            {
              label: t('From'),
              period: linkage.fromIndex.period,
              valueInLatestBase: linkage.fromIndex.valueInLatestBase,
            },
            {
              label: t('To'),
              period: linkage.toIndex.period,
              valueInLatestBase: linkage.toIndex.valueInLatestBase,
            },
          ]}
        />
      )}
    </PageLayout>
  );
};
