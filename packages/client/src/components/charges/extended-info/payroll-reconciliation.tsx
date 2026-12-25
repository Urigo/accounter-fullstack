import type { ReactElement } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import { graphql } from 'react-relay';
import { Link } from 'react-router';
import {
  ChargePayrollSource,
  ChargePayrollStatus,
  PayrollReconciliationKind,
} from '../../../gql/schema-types.js';
import { formatIls, formatMonth } from '../../../helpers/payroll.js';
import { usePayrollRole } from '../../../hooks/use-payroll-role.js';
import { t } from '../../../i18n/index.js';
import { serverText } from '../../../i18n/server-text.js';
import { cn } from '../../../lib/utils.js';
import type { PayrollReconciliationQuery } from '../../../relay/__generated__/PayrollReconciliationQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { getFinancialEntityHref, ROUTES, type FinancialEntityRef } from '../../../router/routes.js';
import { PayrollErrorAlert } from '../../payroll/payroll-error.js';
import { RunStatusBadge } from '../../payroll/status-badges.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Badge } from '../../ui/badge.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { SalaryChargeReimbursements } from './salary-reimbursements.js';

const payrollQuery = graphql`
  query PayrollReconciliationQuery($chargeId: UUID!) {
    charge(chargeId: $chargeId) {
      __typename
      ... on SalaryCharge {
        payrollRun {
          id
          month
          status
          totals {
            workerCount
            net
          }
        }
        payrollReconciliation {
          balanced
          lines {
            kind
            counterparty {
              id
              name
              __typename
            }
            expected
            paid
            difference
            matched
            deferred
          }
        }
        calculatedPayroll {
          month
          status
          source
          reason
          reconciliation {
            balanced
            lines {
              kind
              counterparty {
                id
                name
                __typename
              }
              expected
              paid
              difference
              matched
              deferred
            }
          }
        }
      }
    }
  }
`;

const KIND_LABELS: Record<PayrollReconciliationKind, string> = {
  [PayrollReconciliationKind.NetSalary]: t('Net salary'),
  [PayrollReconciliationKind.PensionFund]: t('Pension fund'),
  [PayrollReconciliationKind.TrainingFund]: t('Training fund'),
  [PayrollReconciliationKind.Funds]: t('Pension and training funds'),
  [PayrollReconciliationKind.SocialSecurity]: t('Bituach Leumi'),
  [PayrollReconciliationKind.IncomeTax]: t('Income tax'),
  [PayrollReconciliationKind.Unexpected]: t('Unexpected payment'),
};

type SalaryChargeData = Extract<
  PayrollReconciliationQuery['response']['charge'],
  { __typename: 'SalaryCharge' }
>;
type Reconciliation = NonNullable<SalaryChargeData['payrollReconciliation']>;

/** What the salary records say each counterparty gets, against what the transactions paid. */
export function ReconciliationTable({
  reconciliation,
  expectedLabel = 'salary records',
}: {
  reconciliation: Reconciliation;
  /** what the expected amounts come from */
  expectedLabel?: string;
}): ReactElement {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2 text-sm">
        {reconciliation.balanced ? (
          <span
            className="flex items-center gap-1 text-green-800"
            data-testid="reconciliation-balanced"
          >
            <CheckCircle2 className="size-4" />
            {expectedLabel === 'approved run'
              ? t('Every payment matches the approved run')
              : expectedLabel === 'calculated payroll'
                ? t('Every payment matches the calculated payroll')
                : expectedLabel === 'salary records'
                  ? t('Every payment matches the salary records')
                  : t('Every payment matches the {expected}', { expected: expectedLabel })}
          </span>
        ) : (
          <span
            className="flex items-center gap-1 text-red-800"
            data-testid="reconciliation-unbalanced"
          >
            <XCircle className="size-4" />
            {reconciliation.lines.filter(line => !line.matched).length === 1
              ? t('1 line does not match')
              : t('{count} lines do not match', {
                  count: reconciliation.lines.filter(line => !line.matched).length,
                })}
          </span>
        )}
      </div>
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('Paid to')}</TableHead>
              <TableHead>{t('For')}</TableHead>
              <TableHead className="text-end">{t('Expected')}</TableHead>
              <TableHead className="text-end">{t('Paid')}</TableHead>
              <TableHead className="text-end">{t('Difference')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {reconciliation.lines.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-center text-gray-500">
                  {t('No salary records or payments yet')}
                </TableCell>
              </TableRow>
            ) : (
              reconciliation.lines.map(line => (
                <TableRow
                  key={`${line.kind}-${line.counterparty?.id ?? 'none'}`}
                  className={cn(!line.matched && 'bg-red-50 hover:bg-red-100')}
                  data-testid={line.matched ? 'reconciliation-line' : 'reconciliation-mismatch'}
                >
                  <TableCell>
                    {line.counterparty ? (
                      <Link
                        className="text-blue-700 hover:underline"
                        to={getFinancialEntityHref(line.counterparty as FinancialEntityRef)}
                      >
                        {line.counterparty.name}
                      </Link>
                    ) : (
                      <span className="text-gray-500">{t('Unknown')}</span>
                    )}
                  </TableCell>
                  <TableCell>{KIND_LABELS[line.kind] ?? line.kind}</TableCell>
                  <TableCell className="text-end tabular-nums">
                    {formatIls(line.expected)}
                  </TableCell>
                  <TableCell className="text-end tabular-nums">{formatIls(line.paid)}</TableCell>
                  <TableCell
                    className={cn(
                      'text-end tabular-nums',
                      !line.matched && 'font-medium text-red-800',
                    )}
                  >
                    {formatIls(line.difference)}
                  </TableCell>
                  <TableCell>
                    {line.deferred ? (
                      <Badge variant="outline" title={t("Paid with the next month's payroll")}>
                        {t('Next month')}
                      </Badge>
                    ) : line.matched ? (
                      <CheckCircle2 className="size-4 text-green-700" aria-label={t('Matched')} />
                    ) : (
                      <Badge variant="outline" className="border-red-300 text-red-800">
                        {t('Mismatch')}
                      </Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

/** The payroll run behind a salary charge, and the reconciliation of its payments. */
export function SalaryChargePayroll({ chargeId }: { chargeId: string }): ReactElement | null {
  const [{ data, fetching, error }, refetch] = useSectionQuery<PayrollReconciliationQuery>(
    payrollQuery,
    { chargeId },
    { quiet: true },
  );

  if (fetching && !data) {
    return <AccounterBarSpinner />;
  }
  if (error) {
    return <PayrollErrorAlert error={error} subject={t('the payroll reconciliation')} />;
  }
  const charge = data?.charge;
  if (charge?.__typename !== 'SalaryCharge') {
    return null;
  }
  const run = charge.payrollRun;
  const calculated = charge.calculatedPayroll;

  return (
    <div className="flex flex-col gap-3" data-testid="salary-charge-payroll">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {run ? (
          <>
            <span>{t('Filled from the payroll run of')}</span>
            <Link
              className="font-medium text-blue-700 hover:underline"
              to={ROUTES.PAYROLL.MONTH(run.month)}
            >
              {formatMonth(run.month)}
            </Link>
            <RunStatusBadge status={run.status} />
            <span className="text-gray-500">
              {t('{count} employees, net {net}', {
                count: run.totals.workerCount,
                net: formatIls(run.totals.net),
              })}
            </span>
          </>
        ) : calculated.status === ChargePayrollStatus.HasRecords ? (
          <span className="text-gray-500">
            {t('Not linked to a payroll run (imported from a file or entered by hand).')}
          </span>
        ) : (
          <span className="text-gray-500">{t('No salary records yet.')}</span>
        )}
      </div>
      {calculated.status === ChargePayrollStatus.HasRecords ? (
        charge.payrollReconciliation && (
          <ReconciliationTable reconciliation={charge.payrollReconciliation} />
        )
      ) : (
        <CalculatedPayroll calculated={calculated} />
      )}
      <SalaryChargeReimbursements chargeId={chargeId} onChanged={refetch} />
    </div>
  );
}

type Calculated = SalaryChargeData['calculatedPayroll'];

/** What to do about a payroll that matches: only the business owner attaches it to the charge. */
function matchingPayrollText(approved: boolean, isOwner: boolean, month: string): string {
  if (isOwner) {
    return approved
      ? t(
          'The payments match the approved payroll run of {month}. Generating the ledger of this charge writes its salary records.',
          { month },
        )
      : t(
          'The payments match the payroll Accounter calculates for {month}. Generating the ledger of this charge writes its salary records.',
          { month },
        );
  }
  return approved
    ? t(
        'The payments match the approved payroll run of {month}. The business owner attaches it to this charge by generating its ledger, which finalizes the month.',
        { month },
      )
    : t(
        'The payments match the payroll Accounter calculates for {month}. The business owner attaches it to this charge by generating its ledger, which finalizes the month.',
        { month },
      );
}

/**
 * A salary charge with no salary records: the payroll of its month against what it paid. A
 * payroll that matches is attached when the business owner generates the charge's ledger.
 */
export function CalculatedPayroll({ calculated }: { calculated: Calculated }): ReactElement {
  const { isOwner } = usePayrollRole();
  const month = calculated.month ? formatMonth(calculated.month) : null;
  const approved = calculated.source === ChargePayrollSource.ApprovedRun;
  return (
    <div className="flex flex-col gap-2" data-testid="calculated-payroll">
      {calculated.status === ChargePayrollStatus.Matches && (
        <p className="text-sm" data-testid="calculated-payroll-matches">
          {matchingPayrollText(approved, isOwner, month ?? '')}
        </p>
      )}
      {calculated.status === ChargePayrollStatus.Differs && (
        <p className="text-sm text-red-800" data-testid="calculated-payroll-differs">
          {approved
            ? t(
                "The payments do not match the approved payroll run of {month}, so no salary records were written. Fix the workers' facts or the earlier months, or enter the records from the payroll accountant's report.",
                { month: month ?? '' },
              )
            : t(
                "The payments do not match the payroll Accounter calculates for {month}, so no salary records were written. Fix the workers' facts or the earlier months, or enter the records from the payroll accountant's report.",
                { month: month ?? '' },
              )}
        </p>
      )}
      {calculated.status !== ChargePayrollStatus.Matches &&
        calculated.status !== ChargePayrollStatus.Differs &&
        calculated.reason && (
          <p className="text-sm text-gray-600">{serverText(calculated.reason)}</p>
        )}
      {calculated.reconciliation && (
        <ReconciliationTable
          reconciliation={calculated.reconciliation}
          expectedLabel={
            calculated.source === ChargePayrollSource.ApprovedRun
              ? 'approved run'
              : 'calculated payroll'
          }
        />
      )}
    </div>
  );
}
