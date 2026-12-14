import type { ReactElement } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useQuery } from 'urql';
import {
  ChargePayrollSource,
  ChargePayrollStatus,
  PayrollReconciliationKind,
  SalaryChargePayrollDocument,
  type SalaryChargePayrollQuery,
} from '../../../gql/graphql.js';
import { formatIls, formatMonth } from '../../../helpers/payroll.js';
import { cn } from '../../../lib/utils.js';
import { getFinancialEntityHref, ROUTES } from '../../../router/routes.js';
import { PayrollErrorAlert } from '../../payroll/payroll-error.js';
import { RunStatusBadge } from '../../payroll/status-badges.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Badge } from '../../ui/badge.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { SalaryChargeReimbursements } from './salary-reimbursements.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query SalaryChargePayroll($chargeId: UUID!) {
    charge(chargeId: $chargeId) {
      id
      __typename
      ... on SalaryCharge {
        payrollRun {
          id
          month
          status
          finalizedAt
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
  [PayrollReconciliationKind.NetSalary]: 'Net salary',
  [PayrollReconciliationKind.PensionFund]: 'Pension fund',
  [PayrollReconciliationKind.TrainingFund]: 'Training fund',
  [PayrollReconciliationKind.Funds]: 'Pension and training funds',
  [PayrollReconciliationKind.SocialSecurity]: 'Bituach Leumi',
  [PayrollReconciliationKind.IncomeTax]: 'Income tax',
  [PayrollReconciliationKind.Unexpected]: 'Unexpected payment',
};

type SalaryChargeData = Extract<SalaryChargePayrollQuery['charge'], { __typename: 'SalaryCharge' }>;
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
            Every payment matches the {expectedLabel}
          </span>
        ) : (
          <span
            className="flex items-center gap-1 text-red-800"
            data-testid="reconciliation-unbalanced"
          >
            <XCircle className="size-4" />
            {reconciliation.lines.filter(line => !line.matched).length} line
            {reconciliation.lines.filter(line => !line.matched).length === 1 ? '' : 's'} do not
            match
          </span>
        )}
      </div>
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Paid to</TableHead>
              <TableHead>For</TableHead>
              <TableHead className="text-right">Expected</TableHead>
              <TableHead className="text-right">Paid</TableHead>
              <TableHead className="text-right">Difference</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {reconciliation.lines.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-center text-gray-500">
                  No salary records or payments yet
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
                        to={getFinancialEntityHref(line.counterparty)}
                      >
                        {line.counterparty.name}
                      </Link>
                    ) : (
                      <span className="text-gray-500">Unknown</span>
                    )}
                  </TableCell>
                  <TableCell>{KIND_LABELS[line.kind] ?? line.kind}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatIls(line.expected)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatIls(line.paid)}</TableCell>
                  <TableCell
                    className={cn(
                      'text-right tabular-nums',
                      !line.matched && 'font-medium text-red-800',
                    )}
                  >
                    {formatIls(line.difference)}
                  </TableCell>
                  <TableCell>
                    {line.deferred ? (
                      <Badge variant="outline" title="Paid with the next month's payroll">
                        Next month
                      </Badge>
                    ) : line.matched ? (
                      <CheckCircle2 className="size-4 text-green-700" aria-label="Matched" />
                    ) : (
                      <Badge variant="outline" className="border-red-300 text-red-800">
                        Mismatch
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
  const [{ data, fetching, error }, refetch] = useQuery({
    query: SalaryChargePayrollDocument,
    variables: { chargeId },
  });

  if (fetching && !data) {
    return <AccounterBarSpinner />;
  }
  if (error) {
    return <PayrollErrorAlert error={error} subject="the payroll reconciliation" />;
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
            <span>Filled from the payroll run of</span>
            <Link
              className="font-medium text-blue-700 hover:underline"
              to={ROUTES.PAYROLL.MONTH(run.month)}
            >
              {formatMonth(run.month)}
            </Link>
            <RunStatusBadge status={run.status} />
            <span className="text-gray-500">
              {run.totals.workerCount} employees, net {formatIls(run.totals.net)}
            </span>
          </>
        ) : calculated.status === ChargePayrollStatus.HasRecords ? (
          <span className="text-gray-500">
            Not linked to a payroll run (imported from a file or entered by hand).
          </span>
        ) : (
          <span className="text-gray-500">No salary records yet.</span>
        )}
      </div>
      {calculated.status === ChargePayrollStatus.HasRecords ? (
        charge.payrollReconciliation && (
          <ReconciliationTable reconciliation={charge.payrollReconciliation} />
        )
      ) : (
        <CalculatedPayroll calculated={calculated} />
      )}
      <SalaryChargeReimbursements
        chargeId={chargeId}
        onChanged={() => refetch({ requestPolicy: 'network-only' })}
      />
    </div>
  );
}

type Calculated = SalaryChargeData['calculatedPayroll'];

/**
 * A salary charge with no salary records: the payroll of its month against what it paid. A
 * payroll that matches is attached when the charge's ledger is generated.
 */
function CalculatedPayroll({ calculated }: { calculated: Calculated }): ReactElement {
  const month = calculated.month ? formatMonth(calculated.month) : null;
  const what =
    calculated.source === ChargePayrollSource.ApprovedRun
      ? `the approved payroll run of ${month}`
      : `the payroll Accounter calculates for ${month}`;
  return (
    <div className="flex flex-col gap-2" data-testid="calculated-payroll">
      {calculated.status === ChargePayrollStatus.Matches && (
        <p className="text-sm">
          The payments match {what}. Generating the ledger of this charge writes its salary records.
        </p>
      )}
      {calculated.status === ChargePayrollStatus.Differs && (
        <p className="text-sm text-red-800" data-testid="calculated-payroll-differs">
          The payments do not match {what}, so no salary records were written. Fix the workers&apos;
          facts or the earlier months, or enter the records from the payroll accountant&apos;s
          report.
        </p>
      )}
      {calculated.status !== ChargePayrollStatus.Matches &&
        calculated.status !== ChargePayrollStatus.Differs &&
        calculated.reason && <p className="text-sm text-gray-600">{calculated.reason}</p>}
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
