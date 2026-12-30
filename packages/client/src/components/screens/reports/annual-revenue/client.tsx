'use client';

import { useMemo, useState, type ReactElement } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { Currency } from '@/gql/graphql.js';
import { t } from '../../../../i18n/index.js';
import type {
  Client_annualRevenueClient$data,
  Client_annualRevenueClient$key,
} from '../../../../relay/__generated__/Client_annualRevenueClient.graphql.js';
import { AnnualRevenueRecord } from './record.js';
import { formatCurrency } from './utils.js';

const annualRevenueClientFragment = graphql`
  fragment Client_annualRevenueClient on AnnualRevenueReportCountryClient {
    id
    name
    revenueLocal {
      raw
      formatted
      currency
    }
    revenueDefaultForeign {
      raw
      formatted
      currency
    }
    records {
      id
      date
      ...Record_annualRevenueRecord
    }
  }
`;

type Client = {
  id: string;
  name: string;
  revenueILS: number;
  revenueUSD: number;
  records: Array<{
    id: string;
    data: Client_annualRevenueClient$data['records'][number];
  }>;
};

function clientFromFragment(fragment: Client_annualRevenueClient$data): Client {
  return {
    id: fragment.id,
    name: fragment.name,
    revenueILS: fragment.revenueLocal.raw,
    revenueUSD: fragment.revenueDefaultForeign.raw,
    records: fragment.records.map(t => ({
      id: t.id,
      data: t,
    })),
  };
}

export const AnnualRevenueClient = ({
  clientData,
}: {
  clientData: Client_annualRevenueClient$key;
}): ReactElement => {
  const [expanded, setExpanded] = useState<boolean>(false);

  const clientFragment = useFragment(annualRevenueClientFragment, clientData);
  const client = clientFromFragment(clientFragment);

  const toggleClient = () => {
    setExpanded(prev => !prev);
  };

  const sortedRecords = useMemo(() => {
    return client.records.slice().sort((a, b) => a.data.date.localeCompare(b.data.date));
  }, [client.records]);

  return (
    <div>
      {/* Client Header */}
      <button
        onClick={toggleClient}
        className="w-full flex items-center justify-between p-2 bg-background rounded-lg border border-border/50 hover:bg-accent/5 transition-colors"
      >
        <div className="flex items-center gap-3 flex-1">
          {expanded ? (
            <ChevronDown className="size-4 text-muted-foreground flex-shrink-0" />
          ) : (
            <ChevronRight className="size-4 text-muted-foreground flex-shrink-0 rtl:rotate-180" />
          )}
          <div className="text-start">
            <p className="font-medium text-foreground text-sm">{client.name}</p>
            <p className="text-xs text-muted-foreground">
              {client.records?.length === 1
                ? t('1 record')
                : t('{count} records', { count: client.records?.length || 0 })}
            </p>
          </div>
        </div>

        <div className="hidden md:grid grid-cols-2 gap-4 text-end flex-shrink-0">
          <div>
            <p className="text-xs text-muted-foreground">
              <bdi dir="ltr">{formatCurrency(client.revenueILS, Currency.Ils)}</bdi>
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">
              <bdi dir="ltr">{formatCurrency(client.revenueUSD, Currency.Usd)}</bdi>
            </p>
          </div>
        </div>

        <div className="md:hidden ms-4 text-end">
          <p className="text-xs font-medium text-foreground">
            <bdi dir="ltr">{formatCurrency(client.revenueILS, Currency.Ils)}</bdi>
          </p>
          <p className="text-xs text-muted-foreground">
            <bdi dir="ltr">{formatCurrency(client.revenueUSD, Currency.Usd)}</bdi>
          </p>
        </div>
      </button>

      {/* Expanded Records */}
      {expanded && sortedRecords && (
        <div className="mt-3 ms-2 space-y-3 border-s-2 border-border/50 ps-2">
          {sortedRecords.map(record => (
            <AnnualRevenueRecord key={record.id} recordData={record.data} />
          ))}
        </div>
      )}
    </div>
  );
};
