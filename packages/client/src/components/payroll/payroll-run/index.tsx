import { useCallback, useMemo, type ReactElement } from 'react';
import { AlertTriangle, Receipt, ShieldAlert } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from 'urql';
import {
  PayrollMonthPreviewDocument,
  PayrollMonthRunDocument,
  PayrollMonthSalaryChargesDocument,
  PayrollMonthTotalsFieldsFragmentDoc,
  PayrollRunStatus,
} from '../../../gql/graphql.js';
import { getFragmentData } from '../../../gql/index.js';
import {
  defaultPayrollMonth,
  formatIls,
  formatMonth,
  isPayrollMonth,
  type PayrollMonth,
} from '../../../helpers/payroll.js';
import { usePayrollRole } from '../../../hooks/use-payroll-role.js';
import { ROUTES } from '../../../router/routes.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../ui/alert.js';
import { Card, CardContent, CardHeader, CardTitle } from '../../ui/card.js';
import { EmployerSettingsButton } from '../employer-settings.js';
import { PayrollErrorAlert } from '../payroll-error.js';
import { MonthStepper } from '../period-pickers.js';
import { RunLifecycle, RunStatusBadge } from '../status-badges.js';
import { RunActions } from './run-actions.js';
import { RunComments } from './run-comments.js';
import { RunFiles } from './run-files.js';
import { PayrollSummaryTable, type PayslipDiff } from './summary-table.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment PayrollMonthTotalsFields on PayrollTotals {
    workerCount
    gross
    net
    netToPay
    employerCost
    incomeTax
    nationalInsuranceEmployee
    nationalInsuranceEmployer
    healthInsurance
    pensionEmployee
    pensionEmployer
    severance
    trainingFundEmployee
    trainingFundEmployer
    form102 {
      employeeCount
      controllingShareholderCount
      nationalInsuranceBase
      nationalInsuranceEmployee
      nationalInsuranceEmployer
      healthInsurance
      incomeTax
      totalContributions
    }
  }
`;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query PayrollMonthSalaryCharges($month: String!) {
    payrollMonthSalaryCharges(month: $month) {
      id
    }
  }
`;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query PayrollMonthRun($month: String!) {
    payrollRun(month: $month) {
      id
      month
      status
      rulesVersion
      createdAt
      approvedAt
      finalizedAt
      totals {
        ...PayrollMonthTotalsFields
      }
      payslips {
        id
        workerId
        worker {
          id
          name
        }
        ...PayrollMonthPayslipFields
      }
      skippedWorkers {
        worker {
          id
          name
        }
        reason
      }
      comments {
        id
        authorRole
        workerId
        text
        createdAt
      }
      previousMonthDiff {
        workerId
        previousGross
        previousNet
        previousEmployerCost
      }
      charge {
        id
      }
      files {
        id
        kind
        fileName
        mimeType
        createdAt
      }
    }
  }
`;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query PayrollMonthPreview($month: String!) {
    payrollPreview(month: $month) {
      id
      month
      rulesVersion
      totals {
        gross
        ...PayrollMonthTotalsFields
      }
      payslips {
        id
        workerId
        worker {
          id
          name
        }
        ...PayrollMonthPayslipFields
      }
      skippedWorkers {
        worker {
          id
          name
        }
        reason
      }
      unapprovedInputs {
        id
        status
        vacationDays
        sickDays
        reserveDays
        worker {
          id
          name
        }
      }
      previousMonthDiff {
        workerId
        previousGross
        previousNet
        previousEmployerCost
      }
    }
  }
`;

export function PayrollScreen(): ReactElement {
  const params = useParams<{ month: string }>();
  const navigate = useNavigate();
  const month: PayrollMonth = isPayrollMonth(params.month) ? params.month : defaultPayrollMonth();
  const { isOwner, canReview } = usePayrollRole();

  const [runResult, refetchRun] = useQuery({
    query: PayrollMonthRunDocument,
    variables: { month },
  });
  const run = runResult.data?.payrollRun;
  const finalized = run?.status === PayrollRunStatus.Finalized;
  // A finalized month is history: nothing left to preview.
  const [previewResult, refetchPreview] = useQuery({
    query: PayrollMonthPreviewDocument,
    variables: { month },
    pause: runResult.fetching || finalized,
  });
  const preview = finalized ? undefined : previewResult.data?.payrollPreview;
  const [chargesResult] = useQuery({
    query: PayrollMonthSalaryChargesDocument,
    variables: { month },
    pause: !canReview,
  });
  const salaryCharges = chargesResult.data?.payrollMonthSalaryCharges ?? [];

  const refresh = useCallback(() => {
    refetchRun({ requestPolicy: 'network-only' });
    refetchPreview({ requestPolicy: 'network-only' });
  }, [refetchRun, refetchPreview]);

  const source = run ?? preview;
  const totals = source
    ? getFragmentData(PayrollMonthTotalsFieldsFragmentDoc, source.totals)
    : null;
  const diffs = useMemo(
    () =>
      new Map<string, PayslipDiff>(
        (source?.previousMonthDiff ?? []).map(diff => [diff.workerId, diff]),
      ),
    [source?.previousMonthDiff],
  );

  // A stored run that is not final can fall behind its inputs (an approval, a new terms version).
  const previewDiffers =
    !!run && !finalized && !!preview && Math.abs(preview.totals.gross - (totals?.gross ?? 0)) > 0.5;

  const loading = runResult.fetching && !runResult.data;
  const previewUnavailable = !run && !!previewResult.error;

  return (
    <PageLayout
      title={`Payroll — ${formatMonth(month)}`}
      description={
        run
          ? `Stored run, rules ${run.rulesVersion ?? 'unknown'}`
          : 'Preview: calculated now from the employees’ terms and month inputs. Nothing is stored until a run is created.'
      }
      headerActions={
        <div className="flex flex-wrap items-center gap-2">
          {canReview && <EmployerSettingsButton canEdit={isOwner} />}
          <MonthStepper
            month={month}
            onChange={next => navigate(ROUTES.PAYROLL.MONTH(next), { replace: true })}
          />
        </div>
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <RunLifecycle status={run?.status ?? null} />
          {run && <RunStatusBadge status={run.status} />}
          {salaryCharges.map((charge, index) => (
            <Link
              key={charge.id}
              className="inline-flex items-center gap-1 text-sm text-blue-700 hover:underline"
              to={ROUTES.CHARGES.DETAIL(charge.id)}
            >
              <Receipt className="size-4" />
              {salaryCharges.length > 1 ? `Salary charge ${index + 1}` : 'Salary charge'}
            </Link>
          ))}
        </div>
        <RunActions
          month={month}
          run={run ?? null}
          isOwner={isOwner}
          canReview={canReview}
          hasPreview={!!preview}
          onChange={refresh}
        />
      </div>

      <PayrollErrorAlert error={runResult.error} subject="the payroll run" />
      {previewUnavailable && (
        <PayrollErrorAlert error={previewResult.error} subject="the payroll preview" />
      )}

      {previewDiffers && (
        <Alert className="border-amber-300 bg-amber-50">
          <AlertTriangle className="size-4" />
          <AlertTitle>The run is out of date</AlertTitle>
          <AlertDescription>
            Calculated now, the month’s gross is {formatIls(preview.totals.gross)}, not{' '}
            {formatIls(totals?.gross)}. Recalculate the run before approving it.
          </AlertDescription>
        </Alert>
      )}

      {preview && preview.unapprovedInputs.length > 0 && (
        <Alert className="border-amber-300 bg-amber-50" data-testid="unapproved-inputs">
          <ShieldAlert className="size-4" />
          <AlertTitle>
            {preview.unapprovedInputs.length} employee
            {preview.unapprovedInputs.length > 1 ? 's have' : ' has'} days waiting for approval
          </AlertTitle>
          <AlertDescription>
            <ul>
              {preview.unapprovedInputs.map(input => (
                <li key={input.id}>
                  <Link
                    className="text-blue-700 hover:underline"
                    to={ROUTES.WORKERS.DETAIL(input.worker.id, 'inputs')}
                  >
                    {input.worker.name}
                  </Link>
                  : {input.vacationDays} vacation, {input.sickDays} sick, {input.reserveDays}{' '}
                  reserve duty. Not counted until approved.
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      {source && source.skippedWorkers.length > 0 && (
        <Alert data-testid="skipped-workers">
          <AlertTriangle className="size-4" />
          <AlertTitle>Left out of this month</AlertTitle>
          <AlertDescription>
            <ul>
              {source.skippedWorkers.map(skipped => (
                <li key={skipped.worker.id}>
                  <Link
                    className="text-blue-700 hover:underline"
                    to={ROUTES.WORKERS.DETAIL(skipped.worker.id)}
                  >
                    {skipped.worker.name}
                  </Link>
                  : {skipped.reason}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      {loading ? (
        <div className="flex justify-center">
          <AccounterBarSpinner />
        </div>
      ) : source && totals ? (
        <>
          <div className="grid gap-4 md:grid-cols-4">
            <Stat label="Employees" value={String(totals.workerCount)} />
            <Stat label="Gross" value={formatIls(totals.gross)} />
            <Stat
              label="Net to pay"
              value={formatIls(totals.netToPay)}
              note={
                Math.abs(totals.netToPay - totals.net) >= 0.01
                  ? `Net ${formatIls(totals.net)}, after reimbursements and voluntary deductions`
                  : undefined
              }
            />
            <Stat label="Employer cost" value={formatIls(totals.employerCost)} />
          </div>

          <PayrollSummaryTable
            month={month}
            payslips={source.payslips}
            totals={totals}
            diffs={diffs}
          />

          <div className="grid gap-4 lg:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Form 102 (Bituach Leumi and tax)</CardTitle>
              </CardHeader>
              <CardContent className="text-sm">
                {totals.form102 ? (
                  <dl className="grid grid-cols-2 gap-y-1" data-testid="form-102">
                    <dt className="text-gray-500">Employees</dt>
                    <dd className="text-right tabular-nums">
                      {totals.form102.employeeCount}
                      {totals.form102.controllingShareholderCount > 0 &&
                        ` (${totals.form102.controllingShareholderCount} controlling)`}
                    </dd>
                    <dt className="text-gray-500">NI base</dt>
                    <dd className="text-right tabular-nums">
                      {formatIls(totals.form102.nationalInsuranceBase)}
                    </dd>
                    <dt className="text-gray-500">NI employee</dt>
                    <dd className="text-right tabular-nums">
                      {formatIls(totals.form102.nationalInsuranceEmployee)}
                    </dd>
                    <dt className="text-gray-500">NI employer</dt>
                    <dd className="text-right tabular-nums">
                      {formatIls(totals.form102.nationalInsuranceEmployer)}
                    </dd>
                    <dt className="text-gray-500">Health</dt>
                    <dd className="text-right tabular-nums">
                      {formatIls(totals.form102.healthInsurance)}
                    </dd>
                    <dt className="font-medium">To Bituach Leumi</dt>
                    <dd className="text-right font-medium tabular-nums">
                      {formatIls(totals.form102.totalContributions)}
                    </dd>
                    <dt className="font-medium">Income tax withheld</dt>
                    <dd className="text-right font-medium tabular-nums">
                      {formatIls(totals.form102.incomeTax)}
                    </dd>
                  </dl>
                ) : (
                  <p className="text-gray-500">Not calculated for this month.</p>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Funds</CardTitle>
              </CardHeader>
              <CardContent className="text-sm">
                <dl className="grid grid-cols-2 gap-y-1">
                  <dt className="text-gray-500">Pension (employee)</dt>
                  <dd className="text-right tabular-nums">{formatIls(totals.pensionEmployee)}</dd>
                  <dt className="text-gray-500">Pension (employer)</dt>
                  <dd className="text-right tabular-nums">{formatIls(totals.pensionEmployer)}</dd>
                  <dt className="text-gray-500">Severance</dt>
                  <dd className="text-right tabular-nums">{formatIls(totals.severance)}</dd>
                  <dt className="text-gray-500">Training fund (employee)</dt>
                  <dd className="text-right tabular-nums">
                    {formatIls(totals.trainingFundEmployee)}
                  </dd>
                  <dt className="text-gray-500">Training fund (employer)</dt>
                  <dd className="text-right tabular-nums">
                    {formatIls(totals.trainingFundEmployer)}
                  </dd>
                  <dt className="font-medium">To the funds</dt>
                  <dd className="text-right font-medium tabular-nums">
                    {formatIls(
                      totals.pensionEmployee +
                        totals.pensionEmployer +
                        totals.severance +
                        totals.trainingFundEmployee +
                        totals.trainingFundEmployer,
                    )}
                  </dd>
                </dl>
                <Link
                  className="mt-3 inline-block text-blue-700 hover:underline"
                  to={ROUTES.PENSIONS(Number(month.slice(0, 4)))}
                >
                  Deposits of the year
                </Link>
              </CardContent>
            </Card>
            <RunFiles month={month} run={run ?? null} isOwner={isOwner} onChange={refresh} />
          </div>

          {run && canReview && (
            <RunComments
              month={month}
              comments={run.comments}
              workers={source.payslips.map(payslip => payslip.worker)}
              onChange={refresh}
            />
          )}

          <p className="text-sm text-gray-500">
            <Link className="text-blue-700 hover:underline" to={ROUTES.PAYROLL.AUDIT(month, month)}>
              Audit this month
            </Link>{' '}
            against the rules (minimum wage, mandatory pension, credit points, Bituach Leumi bands).
          </p>
        </>
      ) : previewUnavailable || runResult.error ? null : (
        <p className="text-gray-500">Nothing to show for {formatMonth(month)}.</p>
      )}
    </PageLayout>
  );
}

function Stat({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note?: string;
}): ReactElement {
  return (
    <Card>
      <CardHeader className="pb-1">
        <CardTitle className="text-sm font-normal text-gray-500">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-semibold tabular-nums">{value}</div>
        {note && <p className="text-xs text-gray-500">{note}</p>}
      </CardContent>
    </Card>
  );
}
