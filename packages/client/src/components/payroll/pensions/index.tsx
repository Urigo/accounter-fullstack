import { useMemo, useState, type ReactElement } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from 'urql';
import { PayrollPensionOverviewDocument } from '../../../gql/graphql.js';
import { formatIls } from '../../../helpers/payroll.js';
import { t, tc } from '../../../i18n/index.js';
import { ROUTES } from '../../../router/routes.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Badge } from '../../ui/badge.js';
import { Button } from '../../ui/button.js';
import { Card, CardContent, CardHeader, CardTitle } from '../../ui/card.js';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '../../ui/table.js';
import { PayrollErrorAlert } from '../payroll-error.js';
import { YearStepper } from '../period-pickers.js';
import { DepositsTable, type PensionOverviewWorker } from './deposits-table.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query PayrollPensionOverview($year: Int!) {
    pensionOverview(year: $year) {
      id
      year
      workers {
        worker {
          id
          name
        }
        pensionAccount {
          id
          fundId
          fundName
          policyNumber
          employeeRate
          employerRate
          severanceRate
          section14
        }
        trainingFundAccount {
          id
          fundId
          fundName
          policyNumber
          employeeRate
          employerRate
        }
        months {
          month
          source
          pensionFundId
          trainingFundId
          pensionEmployee
          pensionEmployer
          severance
          trainingFundEmployee
          trainingFundEmployer
          total
        }
        totals {
          pensionEmployee
          pensionEmployer
          severance
          trainingFundEmployee
          trainingFundEmployer
          total
        }
        missingMonths
      }
      totals {
        pensionEmployee
        pensionEmployer
        severance
        trainingFundEmployee
        trainingFundEmployer
        total
      }
    }
  }
`;

type FundTotal = {
  fundId: string;
  name: string;
  kind: 'Pension' | 'Training fund';
  employee: number;
  employer: number;
  severance: number;
  months: Set<string>;
};

/** Sums of deposits per fund, from the months' fund ids; names come from the workers' accounts. */
export function totalsPerFund(workers: PensionOverviewWorker[]): FundTotal[] {
  const names = new Map<string, string>();
  for (const { pensionAccount, trainingFundAccount } of workers) {
    if (pensionAccount?.fundId && pensionAccount.fundName) {
      names.set(pensionAccount.fundId, pensionAccount.fundName);
    }
    if (trainingFundAccount?.fundId && trainingFundAccount.fundName) {
      names.set(trainingFundAccount.fundId, trainingFundAccount.fundName);
    }
  }
  const totals = new Map<string, FundTotal>();
  const add = (
    fundId: string | null | undefined,
    kind: FundTotal['kind'],
    month: string,
    employee: number,
    employer: number,
    severance: number,
  ): void => {
    if (employee === 0 && employer === 0 && severance === 0) {
      return;
    }
    const key = `${kind}:${fundId ?? 'none'}`;
    const total = totals.get(key) ?? {
      fundId: fundId ?? '',
      name: fundId ? (names.get(fundId) ?? t('Unknown fund')) : t('No fund set'),
      kind,
      employee: 0,
      employer: 0,
      severance: 0,
      months: new Set<string>(),
    };
    total.employee += employee;
    total.employer += employer;
    total.severance += severance;
    total.months.add(month);
    totals.set(key, total);
  };
  for (const { months } of workers) {
    for (const deposit of months) {
      add(
        deposit.pensionFundId,
        'Pension',
        deposit.month,
        deposit.pensionEmployee,
        deposit.pensionEmployer,
        deposit.severance,
      );
      add(
        deposit.trainingFundId,
        'Training fund',
        deposit.month,
        deposit.trainingFundEmployee,
        deposit.trainingFundEmployer,
        0,
      );
    }
  }
  return [...totals.values()].sort(
    (a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name),
  );
}

function parseYear(value: string | null): number {
  const year = Number(value);
  return Number.isInteger(year) && year > 1990 && year < 2100 ? year : new Date().getFullYear();
}

export function Pensions(): ReactElement {
  const [searchParams, setSearchParams] = useSearchParams();
  const year = parseYear(searchParams.get('year'));
  const [{ data, fetching, error }] = useQuery({
    query: PayrollPensionOverviewDocument,
    variables: { year },
  });
  const [open, setOpen] = useState<Set<string>>(new Set());
  const overview = data?.pensionOverview;
  const workers = useMemo(() => overview?.workers ?? [], [overview?.workers]);
  const funds = useMemo(() => totalsPerFund(workers), [workers]);
  const missingCount = workers.reduce((count, worker) => count + worker.missingMonths.length, 0);

  return (
    <PageLayout
      title={t('Pensions & training funds')}
      description={t(
        'Deposits of every employee by month, from finalized payroll runs and salary records.',
      )}
      headerActions={
        <YearStepper
          year={year}
          onChange={next =>
            setSearchParams(
              previous => {
                const params = new URLSearchParams(previous);
                params.set('year', String(next));
                return params;
              },
              { replace: true },
            )
          }
        />
      }
    >
      <PayrollErrorAlert error={error} subject={t('the pension overview')} />
      {fetching && !data ? (
        <div className="flex justify-center">
          <AccounterBarSpinner />
        </div>
      ) : overview ? (
        <>
          <div className="grid gap-4 md:grid-cols-4">
            <Summary label={t('Total deposits')} value={formatIls(overview.totals.total)} />
            <Summary
              label={t('Pension (employee + employer)')}
              value={formatIls(overview.totals.pensionEmployee + overview.totals.pensionEmployer)}
            />
            <Summary label={t('Severance')} value={formatIls(overview.totals.severance)} />
            <Summary
              label={t('Missing months')}
              value={String(missingCount)}
              tone={missingCount > 0 ? 'bad' : 'good'}
            />
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('Totals per fund')}</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('Fund')}</TableHead>
                    <TableHead>{t('Kind')}</TableHead>
                    <TableHead className="text-end">{t('Months')}</TableHead>
                    <TableHead className="text-end">{t('Employee')}</TableHead>
                    <TableHead className="text-end">{t('Employer')}</TableHead>
                    <TableHead className="text-end">{t('Severance')}</TableHead>
                    <TableHead className="text-end">{t('Total')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {funds.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center text-gray-500">
                        {t('No deposits in {year}', { year })}
                      </TableCell>
                    </TableRow>
                  ) : (
                    funds.map(fund => (
                      <TableRow key={`${fund.kind}-${fund.fundId}`} data-testid="fund-total">
                        <TableCell>{fund.name}</TableCell>
                        <TableCell>
                          {fund.kind === 'Pension' ? t('Pension') : t('Training fund')}
                        </TableCell>
                        <TableCell className="text-end tabular-nums">{fund.months.size}</TableCell>
                        <TableCell className="text-end tabular-nums">
                          {formatIls(fund.employee)}
                        </TableCell>
                        <TableCell className="text-end tabular-nums">
                          {formatIls(fund.employer)}
                        </TableCell>
                        <TableCell className="text-end tabular-nums">
                          {formatIls(fund.severance)}
                        </TableCell>
                        <TableCell className="text-end font-medium tabular-nums">
                          {formatIls(fund.employee + fund.employer + fund.severance)}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8" />
                  <TableHead>{t('Employee')}</TableHead>
                  <TableHead>{t('Pension fund')}</TableHead>
                  <TableHead>{t('Training fund')}</TableHead>
                  <TableHead className="text-end">{t('Pension')}</TableHead>
                  <TableHead className="text-end">{t('Severance')}</TableHead>
                  <TableHead className="text-end">{t('Training fund')}</TableHead>
                  <TableHead className="text-end">{t('Total')}</TableHead>
                  <TableHead>{t('Missing')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {workers.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="py-6 text-center text-gray-500">
                      {t('No employees with deposits in {year}', { year })}
                    </TableCell>
                  </TableRow>
                ) : (
                  workers.map(entry => {
                    const isOpen = open.has(entry.worker.id);
                    return (
                      <WorkerRows
                        key={entry.worker.id}
                        year={year}
                        entry={entry}
                        isOpen={isOpen}
                        toggle={() =>
                          setOpen(previous => {
                            const next = new Set(previous);
                            if (isOpen) {
                              next.delete(entry.worker.id);
                            } else {
                              next.add(entry.worker.id);
                            }
                            return next;
                          })
                        }
                      />
                    );
                  })
                )}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell />
                  <TableCell colSpan={3}>{t('Total')}</TableCell>
                  <TableCell className="text-end tabular-nums">
                    {formatIls(overview.totals.pensionEmployee + overview.totals.pensionEmployer)}
                  </TableCell>
                  <TableCell className="text-end tabular-nums">
                    {formatIls(overview.totals.severance)}
                  </TableCell>
                  <TableCell className="text-end tabular-nums">
                    {formatIls(
                      overview.totals.trainingFundEmployee + overview.totals.trainingFundEmployer,
                    )}
                  </TableCell>
                  <TableCell className="text-end tabular-nums">
                    {formatIls(overview.totals.total)}
                  </TableCell>
                  <TableCell />
                </TableRow>
              </TableFooter>
            </Table>
          </div>
        </>
      ) : null}
    </PageLayout>
  );
}

function WorkerRows({
  year,
  entry,
  isOpen,
  toggle,
}: {
  year: number;
  entry: PensionOverviewWorker;
  isOpen: boolean;
  toggle: () => void;
}): ReactElement {
  const { worker, pensionAccount, trainingFundAccount, totals, missingMonths } = entry;
  return (
    <>
      <TableRow data-testid="pension-worker">
        <TableCell>
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            aria-expanded={isOpen}
            aria-label={
              isOpen
                ? t('Hide the deposits of {name}', { name: worker.name })
                : t('Show the deposits of {name}', { name: worker.name })
            }
            onClick={toggle}
          >
            {isOpen ? <ChevronDown /> : <ChevronRight className="rtl:rotate-180" />}
          </Button>
        </TableCell>
        <TableCell>
          <Link
            to={ROUTES.WORKERS.DETAIL(worker.id, 'pension')}
            className="font-medium text-blue-700 hover:underline"
          >
            {worker.name}
          </Link>
        </TableCell>
        <TableCell className="text-sm">
          {pensionAccount ? (
            <>
              {pensionAccount.fundName ?? '—'}
              {pensionAccount.policyNumber && (
                <span className="block text-xs text-gray-500">{pensionAccount.policyNumber}</span>
              )}
            </>
          ) : (
            <span className="text-amber-700">{tc('empty', 'None')}</span>
          )}
        </TableCell>
        <TableCell className="text-sm">{trainingFundAccount?.fundName ?? '—'}</TableCell>
        <TableCell className="text-end tabular-nums">
          {formatIls(totals.pensionEmployee + totals.pensionEmployer)}
        </TableCell>
        <TableCell className="text-end tabular-nums">{formatIls(totals.severance)}</TableCell>
        <TableCell className="text-end tabular-nums">
          {formatIls(totals.trainingFundEmployee + totals.trainingFundEmployer)}
        </TableCell>
        <TableCell className="text-end font-medium tabular-nums">
          {formatIls(totals.total)}
        </TableCell>
        <TableCell>
          {missingMonths.length > 0 ? (
            <Badge variant="outline" className="border-red-300 text-red-800">
              {missingMonths.length > 1
                ? t('{count} months', { count: missingMonths.length })
                : t('1 month')}
            </Badge>
          ) : (
            <span className="text-sm text-gray-400">—</span>
          )}
        </TableCell>
      </TableRow>
      {isOpen && (
        <TableRow>
          <TableCell colSpan={9} className="bg-gray-50 whitespace-normal">
            <DepositsTable year={year} worker={entry} />
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

function Summary({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: 'good' | 'bad';
}): ReactElement {
  return (
    <Card>
      <CardHeader className="pb-1">
        <CardTitle className="text-sm font-normal text-gray-500">{label}</CardTitle>
      </CardHeader>
      <CardContent
        className={`text-2xl font-semibold tabular-nums ${tone === 'bad' ? 'text-red-700' : tone === 'good' ? 'text-green-700' : ''}`}
      >
        {value}
      </CardContent>
    </Card>
  );
}
