'use client';

import { useState, type ReactElement } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { Card } from '@/components/ui/card.js';
import { Currency } from '@/gql/graphql.js';
import { t } from '../../../../i18n/index.js';
import type {
  Country_annualRevenueCountry$data,
  Country_annualRevenueCountry$key,
} from '../../../../relay/__generated__/Country_annualRevenueCountry.graphql.js';
import { AnnualRevenueClient } from './client.js';
import { formatCurrency } from './utils.js';

const annualRevenueCountryFragment = graphql`
  fragment Country_annualRevenueCountry on AnnualRevenueReportCountry {
    id
    code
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
    clients {
      id
      revenueDefaultForeign {
        raw
      }
      ...Client_annualRevenueClient
    }
  }
`;

type Country = {
  code: string;
  name: string;
  revenues: { ILS: number; USD: number };
  clients: Array<{
    id: string;
    data: Country_annualRevenueCountry$data['clients'][number];
  }>;
};

function countryFromFragment(fragment: Country_annualRevenueCountry$data): Country {
  return {
    code: fragment.code,
    name: fragment.name,
    revenues: {
      ILS: fragment.revenueLocal.raw,
      USD: fragment.revenueDefaultForeign.raw,
    },
    clients: fragment.clients.map(c => ({
      id: c.id,
      data: c,
    })),
  };
}

export const AnnualRevenueCountry = ({
  countryData,
}: {
  countryData: Country_annualRevenueCountry$key;
}): ReactElement => {
  const [expanded, setExpanded] = useState<boolean>(false);

  const countryFragment = useFragment(annualRevenueCountryFragment, countryData);
  const country = countryFromFragment(countryFragment);

  const toggleCountry = () => {
    setExpanded(prev => !prev);
  };

  const totalClientsRevenue = { ILS: country.revenues.ILS, USD: country.revenues.USD };

  const sortedClients = country.clients
    .slice()
    .sort((a, b) => b.data.revenueDefaultForeign.raw - a.data.revenueDefaultForeign.raw);

  return (
    <Card key={country.code} className="border border-border">
      {/* Country Header */}
      <button
        onClick={() => toggleCountry()}
        className="w-full px-4 py-2 hover:bg-accent/5 transition-colors flex items-center justify-between"
      >
        <div className="flex items-center gap-2 flex-1">
          {expanded ? (
            <ChevronDown className="size-5 text-muted-foreground flex-shrink-0" />
          ) : (
            <ChevronRight className="size-5 text-muted-foreground flex-shrink-0 rtl:rotate-180" />
          )}
          <div className="text-start">
            <p className="font-semibold text-foreground text-lg">{country.name}</p>
            <p className="text-sm text-muted-foreground">
              {country.clients.length === 1
                ? t('1 client')
                : t('{count} clients', { count: country.clients.length })}
            </p>
          </div>
        </div>

        <div className="hidden md:grid grid-cols-2 gap-4 text-end flex-shrink-0">
          <div>
            <p className="text-sm text-muted-foreground mb-1">ILS</p>
            <p className="font-semibold text-foreground">
              <bdi dir="ltr">{formatCurrency(country.revenues.ILS, Currency.Ils)}</bdi>
            </p>
          </div>
          <div>
            <p className="text-sm text-muted-foreground mb-1">USD</p>
            <p className="font-semibold text-foreground">
              <bdi dir="ltr">{formatCurrency(country.revenues.USD, Currency.Usd)}</bdi>
            </p>
          </div>
        </div>
      </button>

      {/* Mobile Revenue Summary */}
      <div className="md:hidden px-2 py-2 bg-accent/5 border-t border-border flex gap-4">
        <div>
          <p className="text-xs text-muted-foreground mb-1">ILS</p>
          <p className="font-semibold text-foreground">
            <bdi dir="ltr">{formatCurrency(country.revenues.ILS, Currency.Ils)}</bdi>
          </p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground mb-1">USD</p>
          <p className="font-semibold text-foreground">
            <bdi dir="ltr">{formatCurrency(country.revenues.USD, Currency.Usd)}</bdi>
          </p>
        </div>
      </div>

      {/* Expanded Clients List */}
      {expanded && (
        <div className="border-t border-border">
          <div className="space-y-2 p-3 bg-muted/30">
            {sortedClients.map(client => (
              <AnnualRevenueClient key={client.id} clientData={client.data} />
            ))}

            {/* Clients Subtotal */}
            <div className="pt-2 border-t border-border/50 mt-4">
              <div className="flex items-center justify-between p-2">
                <p className="font-semibold text-foreground text-sm">{t('Clients Subtotal')}</p>
                <div className="hidden md:grid grid-cols-2 gap-4 text-end">
                  <div>
                    <p className="font-semibold text-foreground">
                      <bdi dir="ltr">{formatCurrency(totalClientsRevenue.ILS, Currency.Ils)}</bdi>
                    </p>
                  </div>
                  <div>
                    <p className="font-semibold text-foreground">
                      <bdi dir="ltr">{formatCurrency(totalClientsRevenue.USD, Currency.Usd)}</bdi>
                    </p>
                  </div>
                </div>
                <div className="md:hidden ms-4 text-end">
                  <p className="text-sm font-semibold text-foreground">
                    <bdi dir="ltr">{formatCurrency(totalClientsRevenue.ILS, Currency.Ils)}</bdi>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    <bdi dir="ltr">{formatCurrency(totalClientsRevenue.USD, Currency.Usd)}</bdi>
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
};
