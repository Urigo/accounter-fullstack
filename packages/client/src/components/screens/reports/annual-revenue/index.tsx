import { useCallback, useContext, useEffect, useMemo, useState, type ReactElement } from 'react';
import { Download } from 'lucide-react';
import { graphql } from 'react-relay';
import { Button } from '@/components/ui/button.js';
import { Card } from '@/components/ui/card.js';
import { Currency } from '../../../../gql/graphql.js';
import { useReportYearBounds } from '../../../../hooks/use-report-year-bounds.js';
import { t } from '../../../../i18n/index.js';
import { FiltersContext } from '../../../../providers/filters-context.js';
import type { AnnualRevenueQuery } from '../../../../relay/__generated__/AnnualRevenueQuery.graphql.js';
import { RelayProvider } from '../../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../../relay/section-query.js';
import { AccounterLoader } from '../../../common/index.js';
import { YearPickerInput } from '../../../common/inputs/year-picker-input.js';
import { PageLayout } from '../../../layout/page-layout.js';
import { AnnualRevenueCountry } from './country.js';
import { AnnualRevenueUnattributed } from './unattributed.js';
import { formatCurrency } from './utils.js';

const annualRevenueQuery = graphql`
  query AnnualRevenueQuery($filters: AnnualRevenueReportFilter!) {
    annualRevenueReport(filters: $filters) {
      id
      year
      countries {
        id
        name
        revenueLocal {
          raw
          currency
        }
        revenueDefaultForeign {
          raw
          currency
        }
        clients {
          id
          name
          revenueLocal {
            raw
          }
          revenueDefaultForeign {
            raw
          }
          records {
            id
            date
            description
            reference
            chargeId
            revenueLocal {
              raw
            }
            revenueDefaultForeign {
              raw
            }
          }
        }
        ...Country_annualRevenueCountry
      }
      unattributedRevenueLocal {
        raw
      }
      unattributedRevenueDefaultForeign {
        raw
      }
      unattributedRecords {
        id
        date
        description
        reference
        chargeId
        revenueLocal {
          raw
        }
        revenueDefaultForeign {
          raw
        }
        ...Record_annualRevenueRecord
      }
    }
  }
`;

/** Quotes a text field of the CSV export: names and descriptions can hold commas, quotes or newlines */
const csvField = (value: string | null | undefined): string =>
  `"${(value ?? '').replaceAll('"', '""')}"`;

export const AnnualRevenueReport = (): ReactElement => (
  <RelayProvider>
    <AnnualRevenueReportScreen />
  </RelayProvider>
);

const AnnualRevenueReportScreen = (): ReactElement => {
  const [year, setYear] = useState<number>(new Date().getFullYear() - 1);
  const { minDate, maxDate } = useReportYearBounds({ keepYears: [year] });

  const [{ data, fetching }] = useSectionQuery<AnnualRevenueQuery>(
    annualRevenueQuery,
    {
      filters: {
        year,
      },
    },
    { keepPreviousData: true },
  );

  const { setFiltersContext } = useContext(FiltersContext);

  const description = useMemo(() => {
    return t('Annual Revenue Report for {year}', { year });
  }, [year]);

  const { totalClients, totalRevenueIls, totalRevenueUsd } = useMemo(() => {
    const total = {
      totalClients: 0,
      totalRevenueIls: 0,
      totalRevenueUsd: 0,
    };
    data?.annualRevenueReport?.countries?.map(country => {
      total.totalClients += country.clients.length;
      total.totalRevenueIls += country.revenueLocal.raw;
      total.totalRevenueUsd += country.revenueDefaultForeign.raw;
    });
    // the total includes revenue that could not be attributed to a customer
    total.totalRevenueIls += data?.annualRevenueReport?.unattributedRevenueLocal.raw ?? 0;
    total.totalRevenueUsd += data?.annualRevenueReport?.unattributedRevenueDefaultForeign.raw ?? 0;
    return total;
  }, [data?.annualRevenueReport]);

  const downloadCSV = useCallback(() => {
    const rows: string[] = [];

    // Header
    rows.push('Country,Client,charge ID,Date,Description,Revenue ILS,Revenue USD');
    rows.push(`Annual,,,,TOTAL,${totalRevenueIls.toFixed(2)},${totalRevenueUsd.toFixed(2)}`);

    const countries = [...(data?.annualRevenueReport?.countries ?? [])];

    // Data rows
    countries
      .sort((a, b) => b.revenueDefaultForeign.raw - a.revenueDefaultForeign.raw)
      .map(country => {
        rows.push(
          `${csvField(country.name)},,,,TOTAL,${country.revenueLocal.raw.toFixed(2)},${country.revenueDefaultForeign.raw.toFixed(2)}`,
        );
        country.clients
          .toSorted((a, b) => b.revenueDefaultForeign.raw - a.revenueDefaultForeign.raw)
          .map(client => {
            if (client.records && client.records.length > 0) {
              rows.push(
                `${csvField(country.name)},${csvField(client.name)},,,TOTAL,${client.revenueLocal.raw.toFixed(2)},${client.revenueDefaultForeign.raw.toFixed(2)}`,
              );
              client.records
                .toSorted((a, b) => a.date.localeCompare(b.date))
                .map(record => {
                  rows.push(
                    `${csvField(country.name)},${csvField(client.name)},${record.chargeId},${record.date},${csvField(record.description)},${record.revenueLocal.raw.toFixed(2)},${record.revenueDefaultForeign.raw.toFixed(2)}`,
                  );
                });
            } else {
              rows.push(`${csvField(country.name)},${csvField(client.name)},,,,,`);
            }
          });
      });

    const unattributedRecords = data?.annualRevenueReport?.unattributedRecords ?? [];
    if (unattributedRecords.length > 0) {
      rows.push(
        `Unattributed,,,,TOTAL,${(data?.annualRevenueReport?.unattributedRevenueLocal.raw ?? 0).toFixed(2)},${(data?.annualRevenueReport?.unattributedRevenueDefaultForeign.raw ?? 0).toFixed(2)}`,
      );
      [...unattributedRecords]
        .sort((a, b) => a.date.localeCompare(b.date))
        .map(record => {
          rows.push(
            `Unattributed,,${record.chargeId},${record.date},${csvField(record.description)},${record.revenueLocal.raw.toFixed(2)},${record.revenueDefaultForeign.raw.toFixed(2)}`,
          );
        });
    }

    const csvContent = rows.join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `annual-revenue-${year}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, [year, data, totalRevenueIls, totalRevenueUsd]);

  useEffect(() => {
    setFiltersContext(
      <div className="flex items-center justify-end gap-2">
        <YearPickerInput
          value={new Date(year, 0, 1)}
          onChange={date => date && setYear(date?.getFullYear())}
          minDate={minDate}
          maxDate={maxDate}
        />
        <Button
          onClick={downloadCSV}
          variant="outline"
          size="sm"
          className="flex items-center gap-2 bg-transparent"
        >
          <Download className="h-4 w-4" />
          <span className="hidden sm:inline">{t('Export CSV')}</span>
        </Button>
      </div>,
    );
  }, [year, fetching, setFiltersContext, downloadCSV, minDate, maxDate]);

  const sortedCountries = useMemo(() => {
    return data?.annualRevenueReport.countries.slice().sort((a, b) => {
      return b.revenueDefaultForeign.raw - a.revenueDefaultForeign.raw;
    });
  }, [data]);

  return (
    <PageLayout title={t('Annual Revenue Report')} description={description}>
      {fetching ? (
        <AccounterLoader />
      ) : (
        <div className="min-h-screen bg-background">
          {/* Main Content */}
          <main className="container mx-auto px-2 py-2 max-w-7xl">
            <div className="space-y-2">
              <Card className="border border-border bg-accent/10">
                {/* Country Header */}

                <div className="w-full px-4 py-2 ps-12 transition-colors flex items-center justify-between">
                  <div className="flex items-center gap-2 flex-1">
                    <div className="text-start">
                      <p className="font-semibold text-foreground text-lg">{t('Total Revenue')}</p>
                      <p className="text-sm text-muted-foreground">
                        {totalClients === 1
                          ? t('1 client')
                          : t('{count} clients', { count: totalClients })}
                      </p>
                    </div>
                  </div>

                  <div className="hidden md:grid grid-cols-2 gap-4 text-end flex-shrink-0">
                    <div>
                      <p className="text-sm text-muted-foreground mb-1">ILS</p>
                      <p className="font-semibold text-foreground">
                        <bdi dir="ltr">{formatCurrency(totalRevenueIls, Currency.Ils)}</bdi>
                      </p>
                    </div>
                    <div>
                      <p className="text-sm text-muted-foreground mb-1">USD</p>
                      <p className="font-semibold text-foreground">
                        <bdi dir="ltr">{formatCurrency(totalRevenueUsd, Currency.Usd)}</bdi>
                      </p>
                    </div>
                  </div>
                </div>

                {/* Mobile Revenue Summary */}
                <div className="md:hidden px-2 py-2 bg-accent/5 border-t border-border flex gap-4">
                  <div>
                    <p className="text-xs text-muted-foreground mb-1">ILS</p>
                    <p className="font-semibold text-foreground">
                      <bdi dir="ltr">{formatCurrency(totalRevenueIls, Currency.Ils)}</bdi>
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground mb-1">USD</p>
                    <p className="font-semibold text-foreground">
                      <bdi dir="ltr">{formatCurrency(totalRevenueUsd, Currency.Usd)}</bdi>
                    </p>
                  </div>
                </div>
              </Card>
              {sortedCountries?.map(country => (
                <AnnualRevenueCountry key={country.id} countryData={country} />
              ))}
              {data && data.annualRevenueReport.unattributedRecords.length > 0 && (
                <AnnualRevenueUnattributed
                  revenueIls={data.annualRevenueReport.unattributedRevenueLocal.raw}
                  revenueUsd={data.annualRevenueReport.unattributedRevenueDefaultForeign.raw}
                  records={data.annualRevenueReport.unattributedRecords.map(record => ({
                    id: record.id,
                    data: record,
                  }))}
                />
              )}
            </div>
          </main>
        </div>
      )}
    </PageLayout>
  );
};
