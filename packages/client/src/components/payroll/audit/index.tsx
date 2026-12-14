import { useMemo, type ReactElement } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from 'urql';
import {
  PayrollAuditDocument,
  PayrollAuditSeverity,
  type PayrollAuditQuery,
} from '../../../gql/graphql.js';
import {
  addMonths,
  defaultPayrollMonth,
  formatIls,
  formatMonth,
  isPayrollMonth,
  type PayrollMonth,
} from '../../../helpers/payroll.js';
import { cn } from '../../../lib/utils.js';
import { ROUTES } from '../../../router/routes.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Card, CardContent, CardHeader, CardTitle } from '../../ui/card.js';
import { Checkbox } from '../../ui/checkbox.js';
import { Input } from '../../ui/input.js';
import { Label } from '../../ui/label.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { PayrollErrorAlert } from '../payroll-error.js';
import { SeverityBadge } from '../status-badges.js';
import { Form126Card } from './form-126-card.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query PayrollAudit($fromMonth: String!, $toMonth: String!) {
    payrollAudit(fromMonth: $fromMonth, toMonth: $toMonth) {
      id
      fromMonth
      toMonth
      rulesVersion
      checkedMonths
      findings {
        id
        workerId
        worker {
          id
          name
        }
        month
        code
        severity
        message
        expected
        actual
        salaryCharge {
          id
        }
      }
    }
  }
`;

type Finding = PayrollAuditQuery['payrollAudit']['findings'][number];

const SEVERITIES = [
  PayrollAuditSeverity.Error,
  PayrollAuditSeverity.Warning,
  PayrollAuditSeverity.Info,
];
const SEVERITY_ORDER = new Map(SEVERITIES.map((severity, index) => [severity, index]));

export type WorkerFindings = {
  workerId: string;
  name: string;
  months: { month: string; findings: Finding[] }[];
  counts: Record<PayrollAuditSeverity, number>;
};

/** Findings by employee (most errors first), then by month, the most severe first. */
export function groupFindings(findings: Finding[]): WorkerFindings[] {
  const byWorker = new Map<string, WorkerFindings>();
  for (const finding of findings) {
    const group = byWorker.get(finding.workerId) ?? {
      workerId: finding.workerId,
      name: finding.worker.name,
      months: [],
      counts: {
        [PayrollAuditSeverity.Error]: 0,
        [PayrollAuditSeverity.Warning]: 0,
        [PayrollAuditSeverity.Info]: 0,
      },
    };
    group.counts[finding.severity] += 1;
    let month = group.months.find(entry => entry.month === finding.month);
    if (!month) {
      month = { month: finding.month, findings: [] };
      group.months.push(month);
    }
    month.findings.push(finding);
    byWorker.set(finding.workerId, group);
  }
  const groups = [...byWorker.values()];
  for (const group of groups) {
    group.months.sort((a, b) => b.month.localeCompare(a.month));
    for (const month of group.months) {
      month.findings.sort(
        (a, b) => (SEVERITY_ORDER.get(a.severity) ?? 9) - (SEVERITY_ORDER.get(b.severity) ?? 9),
      );
    }
  }
  return groups.sort(
    (a, b) =>
      b.counts[PayrollAuditSeverity.Error] - a.counts[PayrollAuditSeverity.Error] ||
      b.counts[PayrollAuditSeverity.Warning] - a.counts[PayrollAuditSeverity.Warning] ||
      a.name.localeCompare(b.name),
  );
}

function parseSeverities(value: string | null): Set<PayrollAuditSeverity> {
  if (!value) {
    return new Set(SEVERITIES);
  }
  return new Set(
    value
      .split(',')
      .filter((item): item is PayrollAuditSeverity =>
        SEVERITIES.includes(item as PayrollAuditSeverity),
      ),
  );
}

export function PayrollAuditScreen(): ReactElement {
  const [searchParams, setSearchParams] = useSearchParams();
  const defaultTo = defaultPayrollMonth();
  const toParam = searchParams.get('to');
  const fromParam = searchParams.get('from');
  const toMonth: PayrollMonth = isPayrollMonth(toParam) ? toParam : defaultTo;
  const fromMonth: PayrollMonth = isPayrollMonth(fromParam) ? fromParam : addMonths(toMonth, -11);
  const severities = parseSeverities(searchParams.get('severity'));

  const setParam = (key: string, value: string | null): void =>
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

  const [{ data, fetching, error }] = useQuery({
    query: PayrollAuditDocument,
    variables: { fromMonth, toMonth },
    pause: fromMonth > toMonth,
  });
  const audit = data?.payrollAudit;
  const findings = useMemo(() => audit?.findings ?? [], [audit?.findings]);
  const counts = useMemo(() => {
    const result = new Map<PayrollAuditSeverity, number>();
    for (const finding of findings) {
      result.set(finding.severity, (result.get(finding.severity) ?? 0) + 1);
    }
    return result;
  }, [findings]);
  const groups = useMemo(
    () => groupFindings(findings.filter(finding => severities.has(finding.severity))),
    [findings, severities],
  );

  return (
    <PageLayout
      title="Payroll audit"
      description="Stored payroll history re-checked against the rules: minimum wage, mandatory pension, credit points, Bituach Leumi bands, cumulative tax and year totals."
    >
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="audit-from">From</Label>
          <Input
            id="audit-from"
            type="month"
            className="w-40"
            value={fromMonth}
            onChange={event =>
              isPayrollMonth(event.target.value) && setParam('from', event.target.value)
            }
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="audit-to">To</Label>
          <Input
            id="audit-to"
            type="month"
            className="w-40"
            value={toMonth}
            onChange={event =>
              isPayrollMonth(event.target.value) && setParam('to', event.target.value)
            }
          />
        </div>
        <fieldset className="flex items-center gap-4 pb-2">
          <legend className="sr-only">Severity</legend>
          {SEVERITIES.map(severity => (
            <label key={severity} className="flex items-center gap-1.5 text-sm">
              <Checkbox
                checked={severities.has(severity)}
                onCheckedChange={checked => {
                  const next = new Set(severities);
                  if (checked === true) {
                    next.add(severity);
                  } else {
                    next.delete(severity);
                  }
                  setParam(
                    'severity',
                    next.size === SEVERITIES.length ? null : [...next].join(',') || 'NONE',
                  );
                }}
              />
              <SeverityBadge severity={severity} />
              <span className="text-gray-500 tabular-nums">{counts.get(severity) ?? 0}</span>
            </label>
          ))}
        </fieldset>
      </div>

      {fromMonth > toMonth && (
        <p className="text-sm text-red-700">The first month is after the last one.</p>
      )}
      <PayrollErrorAlert error={error} subject="the audit" />

      {fetching && !data ? (
        <div className="flex justify-center">
          <AccounterBarSpinner />
        </div>
      ) : audit ? (
        <>
          <p className="text-sm text-gray-500">
            {audit.checkedMonths.length} month{audit.checkedMonths.length === 1 ? '' : 's'} with
            payroll checked, rules {audit.rulesVersion}.
          </p>
          {groups.length === 0 ? (
            <Card>
              <CardContent className="py-8 text-center text-gray-500">
                {findings.length === 0
                  ? 'No findings. The stored payroll follows the rules.'
                  : 'No findings of the chosen severities.'}
              </CardContent>
            </Card>
          ) : (
            groups.map(group => (
              <Card key={group.workerId} data-testid="audit-worker">
                <CardHeader className="pb-2">
                  <CardTitle className="flex flex-wrap items-center gap-3 text-base">
                    <Link
                      className="text-blue-700 hover:underline"
                      to={ROUTES.WORKERS.DETAIL(group.workerId)}
                    >
                      {group.name}
                    </Link>
                    {SEVERITIES.filter(severity => group.counts[severity] > 0).map(severity => (
                      <span key={severity} className="flex items-center gap-1 text-sm font-normal">
                        <SeverityBadge severity={severity} />
                        {group.counts[severity]}
                      </span>
                    ))}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-36">Month</TableHead>
                        <TableHead className="w-28">Charge</TableHead>
                        <TableHead className="w-24">Severity</TableHead>
                        <TableHead>Finding</TableHead>
                        <TableHead className="text-right">Expected</TableHead>
                        <TableHead className="text-right">Actual</TableHead>
                        <TableHead className="text-right">Difference</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {group.months.flatMap(({ month, findings: monthFindings }) =>
                        monthFindings.map((finding, index) => {
                          const difference =
                            finding.expected == null || finding.actual == null
                              ? null
                              : finding.actual - finding.expected;
                          return (
                            <TableRow key={finding.id} data-testid="audit-finding">
                              <TableCell>
                                {index === 0 && (
                                  <Link
                                    className="text-blue-700 hover:underline"
                                    to={ROUTES.PAYROLL.MONTH(month)}
                                  >
                                    {formatMonth(month)}
                                  </Link>
                                )}
                              </TableCell>
                              <TableCell>
                                {index === 0 && finding.salaryCharge && (
                                  <Link
                                    className="text-blue-700 hover:underline"
                                    to={ROUTES.CHARGES.DETAIL(finding.salaryCharge.id)}
                                  >
                                    Salary charge
                                  </Link>
                                )}
                              </TableCell>
                              <TableCell>
                                <SeverityBadge severity={finding.severity} />
                              </TableCell>
                              <TableCell className="whitespace-normal">
                                {finding.message}
                                <span className="ml-2 font-mono text-xs text-gray-400">
                                  {finding.code}
                                </span>
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {finding.expected == null ? '—' : formatIls(finding.expected)}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {finding.actual == null ? '—' : formatIls(finding.actual)}
                              </TableCell>
                              <TableCell
                                className={cn(
                                  'text-right tabular-nums',
                                  difference != null &&
                                    Math.abs(difference) >= 0.01 &&
                                    'text-red-700',
                                )}
                              >
                                {difference == null ? '—' : formatIls(difference)}
                              </TableCell>
                            </TableRow>
                          );
                        }),
                      )}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            ))
          )}
        </>
      ) : null}

      <Form126Card initialYear={Number(toMonth.slice(0, 4))} />
    </PageLayout>
  );
}
