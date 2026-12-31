import { useContext, useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { useParams } from 'react-router';
import { useQuery } from 'urql';
import {
  BusinessLedgerRecordsSummeryDocument,
  Currency,
  type BusinessLedgerRecordsSummeryQuery,
  type BusinessTransactionsFilter,
} from '../../gql/graphql.js';
import { useUrlQuery } from '../../hooks/use-url-query.js';
import { t } from '../../i18n/index.js';
import { FiltersContext } from '../../providers/filters-context.js';
import { AccounterLoader, AccounterTable } from '../common/index.js';
import { BusinessExtendedInfo } from './business-extended-info.js';
import { BusinessLedgerRecordsFilters } from './business-ledger-filters.js';

type Props = {
  businessId?: string;
};

export const BusinessLedgerRecordsSingle = ({ businessId }: Props): ReactElement => {
  const { businessId: businessIdFromUrl } = useParams<{ businessId: string }>();
  const { get } = useUrlQuery();
  const { setFiltersContext } = useContext(FiltersContext);
  const id = businessId || businessIdFromUrl;
  const [filter, setFilter] = useState<BusinessTransactionsFilter>(
    get('ledgerRecordsFilters')
      ? {
          ...(JSON.parse(
            decodeURIComponent(get('ledgerRecordsFilters') as string),
          ) as BusinessTransactionsFilter),
          businessIDs: id ? [id] : [],
        }
      : {
          businessIDs: id ? [id] : [],
        },
  );
  const [{ data, fetching }] = useQuery({
    query: BusinessLedgerRecordsSummeryDocument,
    variables: {
      filters: filter,
    },
  });

  useEffect(() => {
    setFiltersContext(<BusinessLedgerRecordsFilters filter={filter} setFilter={setFilter} />);
  }, [data, filter, setFiltersContext, setFilter]);

  const businessTransactionsSum =
    data?.businessTransactionsSumFromLedgerRecords.__typename === 'CommonError'
      ? undefined
      : data?.businessTransactionsSumFromLedgerRecords.businessTransactionsSum;
  const businessLedgerRecordsSum = businessTransactionsSum
    ? [...businessTransactionsSum].sort((a, b) => a.business.name.localeCompare(b.business.name))
    : [];

  return fetching ? (
    <AccounterLoader />
  ) : (
    <AccounterTable
      moreInfo={(item): ReactElement => (
        <BusinessExtendedInfo businessID={item.business.id} filter={filter} />
      )}
      striped
      stickyHeader
      items={businessLedgerRecordsSum}
      columns={[
        {
          title: t('Business Name'),
          value: data => data.business.name,
        },
        {
          title: t('Debit'),
          value: data => <bdi dir="ltr">{data.debit.formatted}</bdi>,
          style: { whiteSpace: 'nowrap' },
        },
        {
          title: t('Credit'),
          value: data => <bdi dir="ltr">{data.credit.formatted}</bdi>,
          style: { whiteSpace: 'nowrap' },
        },
        {
          title: t('Total'),
          value: data =>
            data.total.raw && (data.total.raw < -0.0001 || data.total.raw > 0.0001) ? (
              <mark className={data.total.raw > 0 ? 'bg-green-200' : 'bg-red-200'}>
                <bdi dir="ltr">{data.total.formatted}</bdi>
              </mark>
            ) : (
              <bdi dir="ltr">{data.total.formatted}</bdi>
            ),
          style: { whiteSpace: 'nowrap' },
        },
        ...getCurrencyCells(Currency.Eur),
        ...getCurrencyCells(Currency.Usd),
        ...getCurrencyCells(Currency.Gbp),
        ...getCurrencyCells(Currency.Cad),
        ...getCurrencyCells(Currency.Jpy),
        ...getCurrencyCells(Currency.Aud),
        ...getCurrencyCells(Currency.Sek),
      ]}
    />
  );
};

type BusinessLedgerRecordsSum = Extract<
  BusinessLedgerRecordsSummeryQuery['businessTransactionsSumFromLedgerRecords'],
  { businessTransactionsSum: unknown }
>['businessTransactionsSum'][number];

type CellInfo = {
  title: ReactNode;
  value: (data: BusinessLedgerRecordsSum) => string | ReactNode;
  style?: React.CSSProperties;
};

function getCurrencyCells(currency: Currency): CellInfo[] {
  return [
    {
      title: t('{currency} Debit', { currency }),
      value: data => (
        <bdi dir="ltr">
          {data.foreignCurrenciesSum.find(c => c.currency === currency)?.debit?.formatted}
        </bdi>
      ),
      style: { whiteSpace: 'nowrap' },
    },
    {
      title: t('{currency} Credit', { currency }),
      value: data => (
        <bdi dir="ltr">
          {data.foreignCurrenciesSum.find(c => c.currency === currency)?.credit?.formatted}
        </bdi>
      ),
      style: { whiteSpace: 'nowrap' },
    },
    {
      title: t('{currency} Total', { currency }),
      value: (data): ReactNode => {
        const currencyData = data.foreignCurrenciesSum.find(c => c.currency === currency);
        return currencyData?.total?.raw &&
          (currencyData.total.raw < -0.0001 || currencyData.total.raw > 0.0001) ? (
          <mark className={currencyData.total.raw > 0 ? 'bg-green-200' : 'bg-red-200'}>
            <bdi dir="ltr">{currencyData.total.formatted}</bdi>
          </mark>
        ) : (
          <bdi dir="ltr">{currencyData?.total?.formatted}</bdi>
        );
      },
      style: { whiteSpace: 'nowrap' },
    },
  ];
}
