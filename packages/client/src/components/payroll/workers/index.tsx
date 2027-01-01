import { useCallback, useMemo, useState, type ReactElement } from 'react';
import { ArrowUpDown, Search } from 'lucide-react';
import { graphql } from 'react-relay';
import { Link, useSearchParams } from 'react-router';
import { flexRender, useTable, type ColumnDef, type SortingState } from '@tanstack/react-table';
import { tableFeaturesConfig, type TableFeaturesConfig } from '@/lib/table-features.js';
import { PayrollFundKind, WorkerEmploymentType } from '../../../gql/schema-types.js';
import {
  EMPLOYMENT_TYPE_LABELS,
  EMPLOYMENT_TYPES,
  formatIls,
  formatNumber,
  formatPercent,
} from '../../../helpers/payroll.js';
import { usePayrollRole } from '../../../hooks/use-payroll-role.js';
import { t, tc } from '../../../i18n/index.js';
import type { WorkersQuery } from '../../../relay/__generated__/WorkersQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { ROUTES } from '../../../router/routes.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Badge } from '../../ui/badge.js';
import { Button } from '../../ui/button.js';
import { Input } from '../../ui/input.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs.js';
import { PayrollErrorAlert } from '../payroll-error.js';
import { CreateWorkerDialog, PROVIDER_LABELS } from './create-worker-dialog.js';

const workersQuery = graphql`
  query WorkersQuery {
    workers {
      id
      name
      employmentType
      nationalId
      email
      startDate
      endDate
      active
      provider
      deelContractId
      currency
      controllingShareholder
      hasLogin
      invitationPending
      terms {
        id
        baseSalary
        currency
        jobPercentage
        payBasis
      }
      fundAccounts {
        id
        kind
        fundName
      }
      taxProfile {
        id
        authorityCreditPoints
      }
    }
  }
`;

type WorkerRow = WorkersQuery['response']['workers'][number];

/** `?kind=` values: one per employment type, and `all` */
const KIND_PARAM = 'kind';
const STATUS_PARAM = 'status';
const SEARCH_PARAM = 'q';

type StatusFilter = 'active' | 'ended' | 'all';
const STATUS_LABELS: Record<StatusFilter, string> = {
  active: t('Active'),
  ended: t('Ended'),
  all: t('All'),
};

function parseKind(value: string | null): WorkerEmploymentType | 'all' {
  return EMPLOYMENT_TYPES.includes(value as WorkerEmploymentType)
    ? (value as WorkerEmploymentType)
    : 'all';
}

function parseStatus(value: string | null): StatusFilter {
  return value === 'ended' || value === 'all' ? value : 'active';
}

function sortableHeader(label: string) {
  return function Header({
    column,
  }: {
    column: { toggleSorting: (desc?: boolean) => void; getIsSorted: () => false | 'asc' | 'desc' };
  }): ReactElement {
    return (
      <Button
        variant="ghost"
        className="-ms-3"
        onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
      >
        {label}
        <ArrowUpDown className="size-3.5" />
      </Button>
    );
  };
}

const pensionFundOf = (worker: WorkerRow): string | null =>
  worker.fundAccounts.find(account => account.kind === PayrollFundKind.Pension)?.fundName ?? null;

function SelfServiceBadge({ worker }: { worker: WorkerRow }): ReactElement | null {
  if (worker.hasLogin) {
    return <Badge variant="secondary">{t('Self-service')}</Badge>;
  }
  if (worker.invitationPending) {
    return <Badge variant="outline">{t('Invited')}</Badge>;
  }
  return null;
}

/** Columns for the kind shown: Israeli employees carry payroll facts, the others their contract. */
function workerColumns(
  kind: WorkerEmploymentType | 'all',
): ColumnDef<TableFeaturesConfig, WorkerRow>[] {
  const name: ColumnDef<TableFeaturesConfig, WorkerRow> = {
    id: 'name',
    accessorKey: 'name',
    header: sortableHeader(t('Name')),
    cell: ({ row }) => (
      <div className="flex flex-col gap-1">
        <Link
          to={ROUTES.WORKERS.DETAIL(row.original.id)}
          className="font-medium text-blue-700 hover:underline"
        >
          {row.original.name}
        </Link>
        <div className="flex gap-1">
          {row.original.controllingShareholder && (
            <Badge variant="outline" title={t('Controlling shareholder (בעל שליטה)')}>
              {t('Controlling')}
            </Badge>
          )}
          <SelfServiceBadge worker={row.original} />
        </div>
      </div>
    ),
  };
  const kindColumn: ColumnDef<TableFeaturesConfig, WorkerRow> = {
    id: 'kind',
    accessorKey: 'employmentType',
    header: sortableHeader(t('Kind')),
    cell: ({ row }) => EMPLOYMENT_TYPE_LABELS[row.original.employmentType],
  };
  const dates: ColumnDef<TableFeaturesConfig, WorkerRow> = {
    id: 'startDate',
    accessorKey: 'startDate',
    header: sortableHeader(t('Employed')),
    cell: ({ row }) => (
      <div className="flex flex-col text-sm tabular-nums">
        <span>{row.original.startDate}</span>
        {row.original.endDate ? (
          <span className="text-gray-500">{t('until {date}', { date: row.original.endDate })}</span>
        ) : null}
      </div>
    ),
  };
  const status: ColumnDef<TableFeaturesConfig, WorkerRow> = {
    id: 'status',
    accessorKey: 'active',
    header: t('Status'),
    cell: ({ row }) =>
      row.original.active ? (
        <Badge variant="outline" className="border-transparent bg-green-100 text-green-900">
          {t('Active')}
        </Badge>
      ) : (
        <Badge variant="outline" className="border-transparent bg-gray-100 text-gray-600">
          {t('Ended')}
        </Badge>
      ),
  };

  const israeli: ColumnDef<TableFeaturesConfig, WorkerRow>[] = [
    {
      id: 'nationalId',
      accessorKey: 'nationalId',
      header: tc('national', 'ID'),
      cell: ({ row }) => <span className="tabular-nums">{row.original.nationalId ?? '—'}</span>,
    },
    {
      id: 'baseSalary',
      accessorFn: row => row.terms?.baseSalary ?? null,
      header: sortableHeader(t('Base salary')),
      cell: ({ row }) => (
        <div className="flex flex-col tabular-nums">
          <span>
            <bdi dir="ltr">{formatIls(row.original.terms?.baseSalary)}</bdi>
          </span>
          {row.original.terms && row.original.terms.jobPercentage !== 100 && (
            <span className="text-xs text-gray-500">
              {t('{percent} job', { percent: formatPercent(row.original.terms.jobPercentage) })}
            </span>
          )}
        </div>
      ),
    },
    {
      id: 'pensionFund',
      accessorFn: pensionFundOf,
      header: t('Pension fund'),
      cell: ({ row }) =>
        pensionFundOf(row.original) ?? <span className="text-amber-700">{t('Not set')}</span>,
    },
    {
      id: 'creditPoints',
      accessorFn: row => row.taxProfile?.authorityCreditPoints ?? null,
      header: t('Credit points'),
      cell: ({ row }) =>
        row.original.taxProfile ? (
          <span className="tabular-nums">
            {formatNumber(row.original.taxProfile.authorityCreditPoints)}
          </span>
        ) : (
          <span className="text-amber-700">{t('No Form 101')}</span>
        ),
    },
  ];

  const contract: ColumnDef<TableFeaturesConfig, WorkerRow>[] = [
    {
      id: 'provider',
      accessorKey: 'provider',
      header: t('Paid through'),
      cell: ({ row }) => PROVIDER_LABELS[row.original.provider] ?? row.original.provider,
    },
    {
      id: 'contract',
      accessorKey: 'deelContractId',
      header: t('Contract'),
      cell: ({ row }) => (
        <span className="font-mono text-xs">{row.original.deelContractId ?? '—'}</span>
      ),
    },
    {
      id: 'currency',
      accessorKey: 'currency',
      header: t('Currency'),
      cell: ({ row }) => row.original.currency ?? '—',
    },
  ];

  if (kind === WorkerEmploymentType.IsraeliEmployee) {
    return [name, ...israeli, dates, status];
  }
  if (kind === 'all') {
    return [
      name,
      kindColumn,
      {
        id: 'details',
        header: t('Details'),
        cell: ({ row }) =>
          row.original.employmentType === WorkerEmploymentType.IsraeliEmployee ? (
            <span className="tabular-nums">
              <bdi dir="ltr">{formatIls(row.original.terms?.baseSalary)}</bdi>
              {pensionFundOf(row.original) ? ` · ${pensionFundOf(row.original)}` : ''}
            </span>
          ) : (
            <span>
              {PROVIDER_LABELS[row.original.provider]}
              {row.original.currency ? ` · ${row.original.currency}` : ''}
            </span>
          ),
      },
      dates,
      status,
    ];
  }
  return [name, ...contract, dates, status];
}

/** Whether a worker matches the free-text search: name, national id, email or contract. */
function matchesSearch(worker: WorkerRow, search: string): boolean {
  const needle = search.trim().toLowerCase();
  if (!needle) {
    return true;
  }
  return [worker.name, worker.nationalId, worker.email, worker.deelContractId].some(value =>
    value?.toLowerCase().includes(needle),
  );
}

export function Workers(): ReactElement {
  const [{ data, fetching, error }, refetch] = useSectionQuery<WorkersQuery>(
    workersQuery,
    {},
    { quiet: true },
  );
  const { isOwner } = usePayrollRole();
  const [searchParams, setSearchParams] = useSearchParams();
  const kind = parseKind(searchParams.get(KIND_PARAM));
  const status = parseStatus(searchParams.get(STATUS_PARAM));
  const search = searchParams.get(SEARCH_PARAM) ?? '';

  const setParam = useCallback(
    (key: string, value: string | null): void => {
      setSearchParams(
        previous => {
          const next = new URLSearchParams(previous);
          if (value) {
            next.set(key, value);
          } else {
            next.delete(key);
          }
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const workers = useMemo(() => data?.workers ?? [], [data?.workers]);
  const byStatus = useMemo(
    () =>
      workers.filter(
        worker => status === 'all' || (status === 'active' ? worker.active : !worker.active),
      ),
    [workers, status],
  );
  const counts = useMemo(() => {
    const result = new Map<WorkerEmploymentType | 'all', number>([['all', byStatus.length]]);
    for (const worker of byStatus) {
      result.set(worker.employmentType, (result.get(worker.employmentType) ?? 0) + 1);
    }
    return result;
  }, [byStatus]);
  const rows = useMemo(
    () =>
      byStatus.filter(
        worker =>
          (kind === 'all' || worker.employmentType === kind) && matchesSearch(worker, search),
      ),
    [byStatus, kind, search],
  );

  const columns = useMemo(() => workerColumns(kind), [kind]);
  const [sorting, setSorting] = useState<SortingState>([{ id: 'name', desc: false }]);
  const table = useTable({
    features: tableFeaturesConfig,
    data: rows,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
  });

  return (
    <PageLayout
      title={t('Workers')}
      description={t(
        'Everyone the business pays: Israeli employees, workers employed through Deel or another provider, contractors and consultants.',
      )}
      headerActions={
        isOwner ? (
          <CreateWorkerDialog
            defaultType={kind === 'all' ? WorkerEmploymentType.IsraeliEmployee : kind}
            onCreated={refetch}
          />
        ) : undefined
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          value={kind}
          onValueChange={value => setParam(KIND_PARAM, value === 'all' ? null : value)}
        >
          <TabsList>
            <TabsTrigger value="all">
              {t('All ({count})', { count: counts.get('all') ?? 0 })}
            </TabsTrigger>
            {EMPLOYMENT_TYPES.map(type => (
              <TabsTrigger key={type} value={type}>
                {t('{label} ({count})', {
                  label: EMPLOYMENT_TYPE_LABELS[type],
                  count: counts.get(type) ?? 0,
                })}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="absolute top-2.5 start-2 size-4 text-gray-400" />
            <Input
              aria-label={t('Search workers')}
              placeholder={t('Name, ID, email, contract')}
              className="w-64 ps-8"
              value={search}
              onChange={event => setParam(SEARCH_PARAM, event.target.value || null)}
            />
          </div>
          <Tabs
            value={status}
            onValueChange={value => setParam(STATUS_PARAM, value === 'active' ? null : value)}
          >
            <TabsList>
              {(Object.keys(STATUS_LABELS) as StatusFilter[]).map(value => (
                <TabsTrigger key={value} value={value}>
                  {STATUS_LABELS[value]}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
      </div>

      <PayrollErrorAlert error={error} subject={t('the workers')} />

      {fetching && !data ? (
        <div className="flex justify-center">
          <AccounterBarSpinner />
        </div>
      ) : (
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
                  <TableCell colSpan={columns.length} className="py-8 text-center text-gray-500">
                    {workers.length === 0 ? t('No workers yet') : t('No workers match the filters')}
                  </TableCell>
                </TableRow>
              ) : (
                table.getRowModel().rows.map(row => (
                  <TableRow key={row.id} data-testid="worker-row">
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
      )}
    </PageLayout>
  );
}
