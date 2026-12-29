import { useContext, useEffect, useMemo, useState, type ReactElement } from 'react';
import { CandlestickChart, Search } from 'lucide-react';
import { useQuery } from 'urql';
import { flexRender, useTable } from '@tanstack/react-table';
import { paginatedTableFeaturesConfig } from '@/lib/table-features.js';
import { SecurityAccountsDocument, SecurityHoldingsScreenDocument } from '../../../gql/graphql.js';
import { t } from '../../../i18n/index.js';
import { FiltersContext } from '../../../providers/filters-context.js';
import { DataTablePagination, TableSkeleton } from '../../common/index.js';
import { PageLayout } from '../../layout/page-layout.js';
import { SecurityAccountSelect } from '../../securities/security-account-select.js';
import { Alert, AlertDescription, AlertTitle } from '../../ui/alert.js';
import { Empty, EmptyDescription, EmptyMedia, EmptyTitle } from '../../ui/empty.js';
import { InputGroup, InputGroupAddon, InputGroupInput } from '../../ui/input-group.js';
import { Label } from '../../ui/label.js';
import { Spinner } from '../../ui/spinner.js';
import { Switch } from '../../ui/switch.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { columns, holdingSearchFields } from './columns.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query SecurityHoldingsScreen($includeClosed: Boolean!, $financialAccountId: UUID) {
    securityHoldings(includeClosed: $includeClosed, financialAccountId: $financialAccountId) {
      id
      security {
        id
        isin
        symbol
        engName
        hebName
        currencyCode
        exchange
        ...SecurityDescriptorFields
        identifiers {
          id
          type
          value
        }
      }
      position {
        id
        quantity
        averageCost {
          raw
          formatted
        }
        totalBought {
          raw
          formatted
        }
        totalSold {
          raw
          formatted
        }
        costBasis {
          id
          amount {
            raw
            formatted
          }
          coveredQuantity
          unknownCostQuantity
        }
        historyStartDate
        lastExecutionDate
      }
    }
  }
`;

// A query of its own so the account picker stays put while the holdings refetch for a new
// selection.
// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query SecurityAccounts {
    securityAccounts {
      id
      name
    }
  }
`;

/** What an empty list says, which depends on what narrowed it. */
function describeEmpty(
  includeClosed: boolean,
  accountName: string | undefined,
): { title: string; description: string } {
  if (accountName) {
    return includeClosed
      ? {
          title: t('No securities in {name}', { name: accountName }),
          description: t(
            'No trades in this account have been ingested. Choose "All accounts" to see the others.',
          ),
        }
      : {
          title: t('No open positions'),
          description: t(
            '{name} holds nothing right now. Turn on "Show closed positions" to see what it sold out of, or choose "All accounts".',
            { name: accountName },
          ),
        };
  }
  return includeClosed
    ? {
        title: t('No securities yet'),
        description: t('Securities appear here once trades naming them have been ingested.'),
      }
    : {
        title: t('No open positions'),
        description: t(
          'Nothing is currently held. Turn on "Show closed positions" to see securities that were sold out.',
        ),
      };
}

export const Securities = (): ReactElement => {
  const [includeClosed, setIncludeClosed] = useState(false);
  const [search, setSearch] = useState('');
  const [accountId, setAccountId] = useState<string | null>(null);
  const [{ data: accountsData }] = useQuery({ query: SecurityAccountsDocument });
  const [{ data, fetching, error }] = useQuery({
    query: SecurityHoldingsScreenDocument,
    variables: { includeClosed, financialAccountId: accountId },
  });
  const accounts = useMemo(() => accountsData?.securityAccounts ?? [], [accountsData]);
  const accountName = accounts.find(account => account.id === accountId)?.name;
  const emptyState = describeEmpty(includeClosed, accountName);
  const { setFiltersContext } = useContext(FiltersContext);

  const holdings = useMemo(() => data?.securityHoldings ?? [], [data?.securityHoldings]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) {
      return holdings;
    }
    return holdings.filter(holding =>
      holdingSearchFields(holding).some(field => field?.toLowerCase().includes(needle)),
    );
  }, [holdings, search]);

  const table = useTable({
    features: paginatedTableFeaturesConfig,
    data: filtered,
    columns,
    getRowId: row => row.id,
    initialState: {
      // The biggest live positions first — the reason to open this screen.
      sorting: [{ id: 'quantity', desc: true }],
      pagination: { pageIndex: 0, pageSize: 100 },
    },
  });

  // `useTable` hands back a fresh object on every render and `getPageOptions()` a fresh array, so
  // neither can be an effect dependency: the effect would re-run on every render, and setting the
  // filters context re-renders this screen, looping forever ("Maximum update depth exceeded").
  // The pagination bar only reads these primitives, so depend on them instead.
  const { pageIndex, pageSize } = table.state.pagination;
  const pageCount = table.getPageCount();

  useEffect(() => {
    setFiltersContext(
      <div className="flex items-center justify-end gap-10 space-x-2 py-4">
        <DataTablePagination table={table} />
      </div>,
    );
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `table` is a fresh object on every render (see above)
  }, [setFiltersContext, pageIndex, pageSize, pageCount]);

  return (
    <PageLayout
      title={t('Securities ({count})', { count: filtered.length })}
      description={
        accountName
          ? t('What {name} holds, added up from its scraped executions', { name: accountName })
          : t('What you hold, added up from the scraped executions')
      }
      headerActions={
        <div className="flex flex-row flex-wrap items-center gap-4">
          {fetching && <Spinner />}
          <InputGroup className="max-w-xs">
            <InputGroupInput
              placeholder={t('Search name, symbol, ISIN…')}
              value={search}
              onChange={e => {
                setSearch(e.target.value);
                // Narrowing the set would otherwise strand the reader on a page that no
                // longer exists.
                table.setPageIndex(0);
              }}
              className="ps-10"
            />
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
          </InputGroup>
          <SecurityAccountSelect
            accounts={accounts}
            value={accountId}
            onChange={selected => {
              setAccountId(selected);
              table.setPageIndex(0);
            }}
          />
          <div className="flex flex-row items-center gap-2">
            <Switch
              id="include-closed"
              checked={includeClosed}
              onCheckedChange={checked => {
                setIncludeClosed(checked);
                table.setPageIndex(0);
              }}
            />
            <Label htmlFor="include-closed" className="whitespace-nowrap">
              {t('Show closed positions')}
            </Label>
          </div>
        </div>
      }
    >
      {error ? (
        <Alert variant="destructive">
          <AlertTitle>{t('Could not load securities')}</AlertTitle>
          <AlertDescription>{error.message}</AlertDescription>
        </Alert>
      ) : fetching ? (
        <div className="rounded-md border p-4">
          <TableSkeleton columns={columns.length} rows={10} />
        </div>
      ) : holdings.length === 0 ? (
        <Empty className="py-8 sm:py-12">
          <EmptyMedia>
            <CandlestickChart className="size-8 sm:size-10 text-muted-foreground" />
          </EmptyMedia>
          <EmptyTitle>{emptyState.title}</EmptyTitle>
          <EmptyDescription>{emptyState.description}</EmptyDescription>
        </Empty>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                {table.getHeaderGroups().map(headerGroup => (
                  <TableRow key={headerGroup.id}>
                    {headerGroup.headers.map(header => (
                      <TableHead key={header.id}>
                        {header.isPlaceholder
                          ? null
                          : flexRender(header.column.columnDef.header, header.getContext())}
                      </TableHead>
                    ))}
                  </TableRow>
                ))}
              </TableHeader>
              <TableBody>
                {table.getRowModel().rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={columns.length} className="text-center py-8">
                      {t('No securities match this search')}
                    </TableCell>
                  </TableRow>
                ) : (
                  table.getRowModel().rows.map(row => (
                    <TableRow key={row.id}>
                      {row.getVisibleCells().map(cell => (
                        <TableCell key={cell.id}>
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
          {/* The same caveat the security page states per security, said once for the screen. */}
          <p className="text-xs text-gray-400">
            {t(
              "Holdings are added up from the scraped executions, not read from a balance the bank reports. Anything held before a security's first scraped trade is therefore not counted, and a change in units with no execution behind it — a split, say — is invisible. Amounts are in each security's own trade currency and are never converted, so they do not compare across currencies.",
            )}
          </p>
        </div>
      )}
    </PageLayout>
  );
};
