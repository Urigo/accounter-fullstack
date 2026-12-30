import { useMemo, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { Link, useSearchParams } from 'react-router';
import { PayrollAuditSeverity } from '../../../gql/schema-types.js';
import { auditedMonths, formatIls, formatMonth } from '../../../helpers/payroll.js';
import { t } from '../../../i18n/index.js';
import { serverText } from '../../../i18n/server-text.js';
import { cn } from '../../../lib/utils.js';
import type { AuditPayrollQuery } from '../../../relay/__generated__/AuditPayrollQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { ROUTES } from '../../../router/routes.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Card, CardContent, CardHeader, CardTitle } from '../../ui/card.js';
import { Checkbox } from '../../ui/checkbox.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { PayrollErrorAlert } from '../payroll-error.js';
import { PayrollMonthInput } from '../period-pickers.js';
import { SeverityBadge } from '../status-badges.js';
import { Form126Card } from './form-126-card.js';

const auditQuery = graphql`
  query AuditPayrollQuery($fromMonth: String!, $toMonth: String!) {
    payrollAudit(fromMonth: $fromMonth, toMonth: $toMonth) {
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

type Finding = AuditPayrollQuery['response']['payrollAudit']['findings'][number];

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
export function groupFindings(findings: readonly Finding[]): WorkerFindings[] {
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
  const { fromMonth, toMonth } = auditedMonths(searchParams);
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

  const [{ data, fetching, error }] = useSectionQuery<AuditPayrollQuery>(
    auditQuery,
    { fromMonth, toMonth },
    { pause: fromMonth > toMonth, keepPreviousData: true, quiet: true },
  );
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
      title={t('Payroll audit')}
      description={t(
        'Stored payroll history re-checked against the rules: minimum wage, mandatory pension, credit points, Bituach Leumi bands, cumulative tax and year totals.',
      )}
    >
      <div className="flex flex-wrap items-end gap-4">
        <PayrollMonthInput
          id="audit-from"
          label={t('From')}
          month={fromMonth}
          onChange={month => setParam('from', month)}
        />
        <PayrollMonthInput
          id="audit-to"
          label={t('To')}
          month={toMonth}
          onChange={month => setParam('to', month)}
        />
        <fieldset className="flex items-center gap-4 pb-2">
          <legend className="sr-only">{t('Severity')}</legend>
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
        <p className="text-sm text-red-700">{t('The first month is after the last one.')}</p>
      )}
      <PayrollErrorAlert error={error} subject={t('the audit')} />

      {fetching && !data ? (
        <div className="flex justify-center">
          <AccounterBarSpinner />
        </div>
      ) : audit ? (
        <>
          <p className="text-sm text-gray-500">
            {audit.checkedMonths.length === 1
              ? t('1 month with payroll checked, rules {version}.', { version: audit.rulesVersion })
              : t('{count} months with payroll checked, rules {version}.', {
                  count: audit.checkedMonths.length,
                  version: audit.rulesVersion,
                })}
          </p>
          {groups.length === 0 ? (
            <Card>
              <CardContent className="py-8 text-center text-gray-500">
                {findings.length === 0
                  ? t('No findings. The stored payroll follows the rules.')
                  : t('No findings of the chosen severities.')}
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
                        <TableHead className="w-36">{t('Month')}</TableHead>
                        <TableHead className="w-28">{t('Charge')}</TableHead>
                        <TableHead className="w-24">{t('Severity')}</TableHead>
                        <TableHead>{t('Finding')}</TableHead>
                        <TableHead className="text-end rtl:text-start">{t('Expected')}</TableHead>
                        <TableHead className="text-end rtl:text-start">{t('Actual')}</TableHead>
                        <TableHead className="text-end rtl:text-start">{t('Difference')}</TableHead>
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
                                    {t('Salary charge')}
                                  </Link>
                                )}
                              </TableCell>
                              <TableCell>
                                <SeverityBadge severity={finding.severity} />
                              </TableCell>
                              <TableCell className="whitespace-normal">
                                {serverText(finding.message)}
                                <span className="ms-2 font-mono text-xs text-gray-400">
                                  {finding.code}
                                </span>
                              </TableCell>
                              <TableCell className="text-end rtl:text-start tabular-nums">
                                <bdi dir="ltr">
                                  {finding.expected == null ? '—' : formatIls(finding.expected)}
                                </bdi>
                              </TableCell>
                              <TableCell className="text-end rtl:text-start tabular-nums">
                                <bdi dir="ltr">
                                  {finding.actual == null ? '—' : formatIls(finding.actual)}
                                </bdi>
                              </TableCell>
                              <TableCell
                                className={cn(
                                  'text-end rtl:text-start tabular-nums',
                                  difference != null &&
                                    Math.abs(difference) >= 0.01 &&
                                    'text-red-700',
                                )}
                              >
                                <bdi dir="ltr">
                                  {difference == null ? '—' : formatIls(difference)}
                                </bdi>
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
