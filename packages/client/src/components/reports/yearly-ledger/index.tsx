import { useContext, useEffect, useMemo, useState, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { flexRender, useTable, type ColumnDef, type Row } from '@tanstack/react-table';
import {
  paginatedTableFeaturesConfig,
  type PaginatedTableFeaturesConfig,
} from '@/lib/table-features.js';
import { Currency } from '../../../gql/graphql.js';
import { getCurrencyFormatter } from '../../../helpers/index.js';
import { useReportYearBounds } from '../../../hooks/use-report-year-bounds.js';
import { ltr, t } from '../../../i18n/index.js';
import { FiltersContext } from '../../../providers/filters-context.js';
import type {
  YearlyLedgerQuery,
  YearlyLedgerQuery$data,
} from '../../../relay/__generated__/YearlyLedgerQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { DataTablePagination } from '../../common/index.js';
import { YearPickerInput } from '../../common/inputs/year-picker-input.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../ui/alert.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { YearlyLedgerXlsxButton } from '../shared/report-xlsx-button.js';
import { DownloadCSV, unclassifiedAccountsWithOpening } from './download-csv.js';

const yearlyLedgerQuery = graphql`
  query YearlyLedgerQuery($year: Int!) {
    yearlyLedgerReport(year: $year) {
      id
      year
      retainedEarningsAccount {
        id
      }
      priorYearsResult {
        raw
      }
      financialEntitiesInfo {
        entity {
          id
          name
          sortCode {
            id
            key
          }
        }
        openingBalance {
          raw
        }
        totalCredit {
          raw
        }
        totalDebit {
          raw
        }
        closingBalance {
          raw
        }
        records {
          id
          amount {
            raw
            formatted
          }
          invoiceDate
          valueDate
          description
          reference
          counterParty {
            id
            name
          }
          balance
        }
      }
      ...DownloadCsv_report
    }
  }
`;

const formatter = getCurrencyFormatter(Currency.Ils);

type EntityInfo = YearlyLedgerQuery$data['yearlyLedgerReport']['financialEntitiesInfo'][number];

type RowType = EntityInfo['records'][number] &
  Pick<
    EntityInfo,
    'openingBalance' | 'closingBalance' | 'totalCredit' | 'totalDebit' | 'entity'
  > & {
    /** Stands in for an account that has an opening balance and no movement in the year. */
    noMovement?: true;
  };

const columns: ColumnDef<PaginatedTableFeaturesConfig, RowType>[] = [
  {
    id: 'placeholder',
    header: '',
    cell: () => null,
  },
  {
    id: 'counterparty',
    accessorKey: 'counterparty',
    header: t('Counterparty'),
    cell: ({ row }) => {
      return <div className="font-medium">{row.original.counterParty?.name}</div>;
    },
  },
  {
    id: 'invoiceDate',
    accessorKey: 'invoiceDate',
    header: t('Invoice Date'),
    cell: ({ row }) => {
      return <div className="font-medium">{row.original.invoiceDate}</div>;
    },
  },
  {
    id: 'valueDate',
    accessorKey: 'valueDate',
    header: t('Value Date'),
    cell: ({ row }) => {
      return <div className="font-medium">{row.original.valueDate}</div>;
    },
  },
  {
    id: 'reference',
    accessorKey: 'reference',
    header: t('Reference'),
  },
  {
    id: 'description',
    accessorKey: 'description',
    header: t('Description'),
  },
  {
    id: 'debit',
    header: t('Debit'),
    cell: ({ row }) => {
      const amount = row.original.amount.raw;

      return amount < 0 ? (
        <div className="font-medium">
          <bdi dir="ltr">{formatter.format(amount * -1)}</bdi>
        </div>
      ) : null;
    },
  },
  {
    id: 'credit',
    header: t('Credit'),
    cell: ({ row }) => {
      const amount = row.original.amount.raw;

      return amount >= 0 ? (
        <div className="font-medium">
          <bdi dir="ltr">{formatter.format(amount)}</bdi>
        </div>
      ) : null;
    },
  },
  {
    id: 'balance',
    accessorKey: 'balance',
    header: t('Balance'),
    cell: ({ row }) => (
      <div className="font-medium">
        <bdi dir="ltr">{formatter.format(row.getValue('balance'))}</bdi>
      </div>
    ),
  },
];

export const YearlyLedgerReport = (): ReactElement => {
  const { setFiltersContext } = useContext(FiltersContext);
  const [year, setYear] = useState<number>(new Date().getFullYear() - 1);
  const { minDate, maxDate } = useReportYearBounds({ keepYears: [year] });

  // fetch data
  const [{ data, fetching }] = useSectionQuery<YearlyLedgerQuery>(
    yearlyLedgerQuery,
    {
      year,
    },
    { keepPreviousData: true },
  );

  const reportData = data?.yearlyLedgerReport;
  const {
    financialEntitiesInfo,
    year: reportYear,
    priorYearsResult,
    retainedEarningsAccount,
  } = reportData ?? {};

  const unclassified = useMemo(
    () => unclassifiedAccountsWithOpening(financialEntitiesInfo ?? []),
    [financialEntitiesInfo],
  );

  const records = useMemo(() => {
    return (
      financialEntitiesInfo?.flatMap(i => {
        const { entity, openingBalance, closingBalance, totalCredit, totalDebit } = i;
        const cardFields = { entity, openingBalance, closingBalance, totalCredit, totalDebit };
        if (i.records.length === 0) {
          // One row keeps the card in the table, so its opening and closing rows are shown. Its
          // cells are not rendered; it carries the date the opening balance is as of.
          const openingDate = `${reportYear}-01-01` as RowType['invoiceDate'];
          const placeholder: RowType = {
            ...cardFields,
            id: `${entity.id}-no-movement`,
            amount: { raw: 0, formatted: '' },
            invoiceDate: openingDate,
            valueDate: openingDate,
            description: null,
            reference: null,
            counterParty: null,
            balance: openingBalance.raw,
            noMovement: true,
          };
          return [placeholder];
        }
        const rows: RowType[] = i.records.map(r => ({ ...cardFields, ...r }));
        return rows;
      }) ?? []
    );
  }, [financialEntitiesInfo, reportYear]);

  const table = useTable({
    features: paginatedTableFeaturesConfig,
    data: records,
    columns,
    initialState: {
      pagination: {
        pageIndex: 0,
        pageSize: 100,
      },
    },
  });

  // `useTable` hands back a fresh object on every render, so it must not be an effect dependency:
  // the effect would re-run on every render, and setting the filters context re-renders this
  // screen, looping forever ("Maximum update depth exceeded"). Depend instead on the pagination
  // primitives the bar actually reads.
  const { pageIndex, pageSize } = table.state.pagination;
  const pageCount = table.getPageCount();

  useEffect(() => {
    setFiltersContext(
      <div className="flex items-center justify-end gap-10 space-x-2 py-4">
        <div className="flex items-center justify-between px-2">
          <DataTablePagination table={table} />
        </div>
        <div className="flex items-center justify-end gap-2">
          <YearPickerInput
            value={new Date(year, 0, 1)}
            onChange={date => date && setYear(date?.getFullYear())}
            minDate={minDate}
            maxDate={maxDate}
          />
          <DownloadCSV data={reportData} year={year} />
          <YearlyLedgerXlsxButton year={year} />
        </div>
      </div>,
    );
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `table` is a fresh object on every render (see above)
  }, [
    year,
    fetching,
    setFiltersContext,
    reportData,
    pageIndex,
    pageSize,
    pageCount,
    minDate,
    maxDate,
  ]);

  return (
    <PageLayout title={t('Yearly Ledger Report')}>
      {fetching ? (
        <AccounterBarSpinner className="self-center" />
      ) : reportData ? (
        <div className="flex flex-col gap-4 rounded-md border">
          {unclassified.length > 0 && (
            <Alert variant="destructive" className="m-2 w-auto">
              <AlertTitle>
                {t('{count} accounts with an opening balance have no sort code', {
                  count: unclassified.length,
                })}
              </AlertTitle>
              <AlertDescription>
                {t(
                  'They are carried forward as balance-sheet accounts. Give each a sort code: a profit and loss account should open at zero.',
                )}{' '}
                {unclassified.map(info => info.entity.name).join(', ')}
              </AlertDescription>
            </Alert>
          )}
          <Table>
            <TableHeader>
              {table.getHeaderGroups().map(headerGroup => (
                <TableRow key={headerGroup.id}>
                  {headerGroup.headers.map(header => {
                    return (
                      <TableHead key={header.id}>
                        {header.isPlaceholder
                          ? null
                          : flexRender(header.column.columnDef.header, header.getContext())}
                      </TableHead>
                    );
                  })}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {table.getRowModel().rows.map((row, i) => {
                const prevRow = table.getRowModel().rows[i - 1];
                const nextRow = table.getRowModel().rows[i + 1];
                const isFirstOfEntity =
                  !prevRow || prevRow.original.entity.id !== row.original.entity.id;
                const isLastOfEntity =
                  !nextRow || nextRow.original.entity.id !== row.original.entity.id;
                return (
                  <>
                    {isFirstOfEntity && i !== 0 && (
                      <TableRow className="border-y-2 border-t-gray-300 border-b-gray-500">
                        <TableCell />
                      </TableRow>
                    )}
                    {isFirstOfEntity && <EntityOpeningRows row={row} />}
                    {row.original.noMovement ? (
                      <TableRow key={row.id}>
                        <TableCell />
                        <TableCell colSpan={row.getVisibleCells().length - 1}>
                          <div className="text-muted-foreground">
                            {t('No movements in the year')}
                          </div>
                        </TableCell>
                      </TableRow>
                    ) : (
                      <TableRow key={row.id}>
                        {row.getVisibleCells().map(cell => (
                          <TableCell key={cell.id}>
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </TableCell>
                        ))}
                      </TableRow>
                    )}
                    {isLastOfEntity && <EntityClosingRows row={row} />}
                  </>
                );
              })}
              {/* After the last card, as on the trial balance: on the last page only. */}
              {/* on the retained earnings account's card when the business has one set */}
              {priorYearsResult && !retainedEarningsAccount && !table.getCanNextPage() && (
                <PriorYearsResultRows amount={priorYearsResult.raw} />
              )}
            </TableBody>
          </Table>
        </div>
      ) : (
        <div className="rounded-md border h-24 text-center">{t('No results.')}</div>
      )}
    </PageLayout>
  );
};

function EntityOpeningRows({ row }: { row: Row<PaginatedTableFeaturesConfig, RowType> }) {
  return (
    <>
      <TableRow key={`${row.id}-opening1`} className="bg-gray-300">
        <TableCell>
          <div className="font-medium">{row.original.entity.name}</div>
        </TableCell>
        <TableCell>
          <div className="font-medium">{row.original.entity.sortCode?.key}</div>
        </TableCell>
        <TableCell />
        <TableCell />
        <TableCell />
        <TableCell />
        <TableCell />
        <TableCell />
        <TableCell />
      </TableRow>
      <TableRow key={`${row.id}-opening2`} className="bg-gray-200">
        <TableCell />
        <TableCell>
          <div className="font-medium">{t('Opening Balance')}</div>
        </TableCell>
        <TableCell />
        <TableCell />
        <TableCell />
        <TableCell />
        <TableCell />
        <TableCell />
        <TableCell>
          <div className="font-medium">
            <bdi dir="ltr">{formatter.format(row.original.openingBalance.raw)}</bdi>
          </div>
        </TableCell>
      </TableRow>
    </>
  );
}

/**
 * The result of the profit and loss accounts from the earlier years. Those cards open at zero, so
 * this line carries what they accumulated: it opens and closes the year at the same amount, and
 * with it the opening balances of the report add up to zero.
 */
function PriorYearsResultRows({ amount }: { amount: number }) {
  return (
    <>
      <TableRow className="border-y-2 border-t-gray-300 border-b-gray-500">
        <TableCell />
      </TableRow>
      <TableRow className="bg-gray-300">
        <TableCell colSpan={9}>
          <div className="font-medium">{t('Retained earnings (prior years)')}</div>
        </TableCell>
      </TableRow>
      <TableRow className="bg-gray-200">
        <TableCell />
        <TableCell colSpan={7}>
          <div className="font-medium">{t('Opening Balance')}</div>
        </TableCell>
        <TableCell>
          <div className="font-medium">
            <bdi dir="ltr">{formatter.format(amount)}</bdi>
          </div>
        </TableCell>
      </TableRow>
      <TableRow className="bg-gray-200">
        <TableCell colSpan={8}>
          <div className="font-medium">{t('Total')}</div>
        </TableCell>
        <TableCell>
          <div className="font-medium">
            <bdi dir="ltr">{formatter.format(amount)}</bdi>
          </div>
        </TableCell>
      </TableRow>
    </>
  );
}

function EntityClosingRows({ row }: { row: Row<PaginatedTableFeaturesConfig, RowType> }) {
  return (
    <>
      <TableRow key={`${row.id}-totals1`} className="bg-gray-200">
        <TableCell>
          <div className="font-medium">{t('Total')}</div>
        </TableCell>
        <TableCell>
          <div className="font-medium">{row.original.entity.name}</div>
        </TableCell>
        <TableCell />
        <TableCell />
        <TableCell />
        <TableCell />
        <TableCell />
        <TableCell>
          <div className="font-medium">
            {t('{amount} Debit', { amount: ltr(formatter.format(row.original.totalDebit.raw)) })}
          </div>
        </TableCell>
        <TableCell />
      </TableRow>
      <TableRow key={`${row.id}-totals2`} className="bg-gray-200">
        <TableCell />
        <TableCell />
        <TableCell />
        <TableCell />
        <TableCell />
        <TableCell />
        <TableCell />
        <TableCell>
          <div className="font-medium">
            {t('{amount} Credit', { amount: ltr(formatter.format(row.original.totalCredit.raw)) })}
          </div>
        </TableCell>
        <TableCell>
          <div className="font-medium">
            <bdi dir="ltr">{formatter.format(row.original.closingBalance.raw)}</bdi>
          </div>
        </TableCell>
      </TableRow>
      <TableRow key={`${row.id}-totals3`} className="bg-gray-200">
        <TableCell />
        <TableCell />
        <TableCell />
        <TableCell />
        <TableCell />
        <TableCell />
        <TableCell />
        <TableCell>
          <div className="font-medium">
            {t('{amount} Diff', {
              amount: ltr(
                formatter.format(row.original.totalCredit.raw - row.original.totalDebit.raw),
              ),
            })}
          </div>
        </TableCell>
        <TableCell />
      </TableRow>
    </>
  );
}
