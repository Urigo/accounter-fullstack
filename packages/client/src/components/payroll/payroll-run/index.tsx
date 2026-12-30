import { useCallback, type ReactElement } from 'react';
import { AlertTriangle, Receipt, ShieldAlert } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { Link, useNavigate, useParams } from 'react-router';
import { PayrollRunStatus } from '../../../gql/schema-types.js';
import { behindPreview, formatIls, formatMonth, payrollMonthOf } from '../../../helpers/payroll.js';
import { usePayrollRole } from '../../../hooks/use-payroll-role.js';
import { ltr, t } from '../../../i18n/index.js';
import { serverText } from '../../../i18n/server-text.js';
import type { PayrollRun_totals$key } from '../../../relay/__generated__/PayrollRun_totals.graphql.js';
import type { PayrollRunPreviewQuery } from '../../../relay/__generated__/PayrollRunPreviewQuery.graphql.js';
import type { PayrollRunQuery } from '../../../relay/__generated__/PayrollRunQuery.graphql.js';
import type { PayrollRunSalaryChargesQuery } from '../../../relay/__generated__/PayrollRunSalaryChargesQuery.graphql.js';
import { RelayProvider } from '../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { ROUTES } from '../../../router/routes.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../ui/alert.js';
import { Card, CardContent, CardHeader, CardTitle } from '../../ui/card.js';
import { EmployerSettingsButton } from '../employer-settings.js';
import { PayrollErrorAlert } from '../payroll-error.js';
import { MonthStepper } from '../period-pickers.js';
import { RunLifecycle, RunStatusBadge } from '../status-badges.js';
import { EarlierMonthsAlert } from './earlier-months-alert.js';
import { LateMonthsAlert } from './late-months-alert.js';
import { RunActions } from './run-actions.js';
import { RunComments } from './run-comments.js';
import { RunFiles } from './run-files.js';
import { PayrollSummaryTable } from './summary-table.js';

const totalsFragment = graphql`
  fragment PayrollRun_totals on PayrollTotals {
    workerCount
    gross
    net
    netToPay
    employerCost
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

const salaryChargesQuery = graphql`
  query PayrollRunSalaryChargesQuery($month: String!) {
    payrollMonthSalaryCharges(month: $month) {
      id
    }
  }
`;

const runQuery = graphql`
  query PayrollRunQuery($month: String!) {
    payrollRun(month: $month) {
      status
      rulesVersion
      totals {
        gross
        ...PayrollRun_totals
        ...SummaryTable_totals
      }
      payslips {
        workerId
        ytd {
          months
        }
        ...SummaryTable_payslips
      }
      previousMonthDiff {
        ...SummaryTable_previousMonth
      }
      skippedWorkers {
        worker {
          id
          name
        }
        reason
      }
      ...RunActions_run
      ...RunComments_run
      ...RunFiles_run
    }
  }
`;

const previewQuery = graphql`
  query PayrollRunPreviewQuery($month: String!) {
    payrollPreview(month: $month) {
      totals {
        gross
        ...PayrollRun_totals
        ...SummaryTable_totals
      }
      payslips {
        workerId
        ytd {
          months
        }
        ...SummaryTable_payslips
      }
      previousMonthDiff {
        ...SummaryTable_previousMonth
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
        vacationDays
        sickDays
        reserveDays
        worker {
          id
          name
        }
      }
      ...EarlierMonthsAlert_preview
      ...LateMonthsAlert_preview
    }
  }
`;

export function PayrollScreen(): ReactElement {
  return (
    <RelayProvider>
      <PayrollMonthScreen />
    </RelayProvider>
  );
}

function PayrollMonthScreen(): ReactElement {
  const params = useParams<{ month: string }>();
  const navigate = useNavigate();
  const month = payrollMonthOf(params.month);
  const { isOwner, canReview } = usePayrollRole();

  const [runResult, refetchRun] = useSectionQuery<PayrollRunQuery>(
    runQuery,
    { month },
    { quiet: true },
  );
  const run = runResult.data?.payrollRun;
  const finalized = run?.status === PayrollRunStatus.Finalized;
  // A finalized month is history: nothing left to preview.
  const [previewResult, refetchPreview] = useSectionQuery<PayrollRunPreviewQuery>(
    previewQuery,
    { month },
    { pause: (runResult.fetching && !runResult.data) || finalized, quiet: true },
  );
  const preview = finalized ? undefined : previewResult.data?.payrollPreview;
  const [chargesResult] = useSectionQuery<PayrollRunSalaryChargesQuery>(
    salaryChargesQuery,
    { month },
    { pause: !canReview },
  );
  const salaryCharges = chargesResult.data?.payrollMonthSalaryCharges ?? [];

  const refresh = useCallback(() => {
    void refetchRun();
    if (!finalized) {
      void refetchPreview();
    }
  }, [refetchRun, refetchPreview, finalized]);

  const source = run ?? preview;
  const totals = useFragment<PayrollRun_totals$key>(totalsFragment, source?.totals);

  const { grossDiffers, leavesOutStoredMonth } = behindPreview(run, preview);

  const loading = runResult.fetching && !runResult.data;
  // Said for a stored run too: what the page warns of before it is finalized is in the preview.
  const previewError = finalized ? undefined : previewResult.error;

  return (
    <PageLayout
      title={t('Payroll — {month}', { month: formatMonth(month) })}
      description={
        run
          ? t('Stored run, rules {version}', { version: run.rulesVersion ?? t('unknown') })
          : t(
              'Preview: calculated now from the employees’ terms and month inputs. Nothing is stored until a run is created.',
            )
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
              {salaryCharges.length > 1
                ? t('Salary charge {number}', { number: index + 1 })
                : t('Salary charge')}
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

      <PayrollErrorAlert error={runResult.error} subject={t('the payroll run')} />
      <PayrollErrorAlert error={previewError} subject={t('the payroll preview')} />

      {(grossDiffers || leavesOutStoredMonth) && (
        <Alert className="border-amber-300 bg-amber-50" data-testid="run-out-of-date">
          <AlertTriangle className="size-4" />
          <AlertTitle>{t('The run is out of date')}</AlertTitle>
          <AlertDescription className="space-y-2">
            {grossDiffers && (
              <p>
                {t(
                  'Calculated now, the month’s gross is {now}, not {stored}. Recalculate the run before approving it.',
                  {
                    now: ltr(formatIls(preview?.totals.gross)),
                    stored: ltr(formatIls(run?.totals.gross)),
                  },
                )}
              </p>
            )}
            {leavesOutStoredMonth && (
              <p>
                {t(
                  'An earlier month of the tax year was stored after the run was calculated, so its year-to-date amounts leave that month out. Recalculate the run before approving or finalizing it.',
                )}
              </p>
            )}
          </AlertDescription>
        </Alert>
      )}

      {preview && <EarlierMonthsAlert preview={preview} hasRun={!!run} />}
      {/* A run that is still without the month does not make up for it until it is recalculated. */}
      {preview && !leavesOutStoredMonth && <LateMonthsAlert preview={preview} />}

      {preview && preview.unapprovedInputs.length > 0 && (
        <Alert className="border-amber-300 bg-amber-50" data-testid="unapproved-inputs">
          <ShieldAlert className="size-4" />
          <AlertTitle>
            {preview.unapprovedInputs.length > 1
              ? t('{count} employees have days waiting for approval', {
                  count: preview.unapprovedInputs.length,
                })
              : t('1 employee has days waiting for approval')}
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
                  :{' '}
                  {t(
                    '{vacation} vacation, {sick} sick, {reserve} reserve duty. Not counted until approved.',
                    {
                      vacation: input.vacationDays,
                      sick: input.sickDays,
                      reserve: input.reserveDays,
                    },
                  )}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      {source && source.skippedWorkers.length > 0 && (
        <Alert data-testid="skipped-workers">
          <AlertTriangle className="size-4" />
          <AlertTitle>{t('Left out of this month')}</AlertTitle>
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
                  : {serverText(skipped.reason)}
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
            <Stat label={t('Employees')} value={String(totals.workerCount)} />
            <Stat label={t('Gross')} value={ltr(formatIls(totals.gross))} />
            <Stat
              label={t('Net to pay')}
              value={ltr(formatIls(totals.netToPay))}
              note={
                Math.abs(totals.netToPay - totals.net) >= 0.01
                  ? t('Net {net}, after reimbursements and voluntary deductions', {
                      net: ltr(formatIls(totals.net)),
                    })
                  : undefined
              }
            />
            <Stat label={t('Employer cost')} value={ltr(formatIls(totals.employerCost))} />
          </div>

          <PayrollSummaryTable
            month={month}
            payslips={source.payslips}
            totals={source.totals}
            previousMonth={source.previousMonthDiff}
          />

          <div className="grid gap-4 lg:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t('Form 102 (Bituach Leumi and tax)')}</CardTitle>
              </CardHeader>
              <CardContent className="text-sm">
                {totals.form102 ? (
                  <dl className="grid grid-cols-2 gap-y-1" data-testid="form-102">
                    <dt className="text-gray-500">{t('Employees')}</dt>
                    <dd className="text-end rtl:text-start tabular-nums">
                      {totals.form102.employeeCount}
                      {totals.form102.controllingShareholderCount > 0 &&
                        ` (${t('{count} controlling', { count: totals.form102.controllingShareholderCount })})`}
                    </dd>
                    <dt className="text-gray-500">{t('NI base')}</dt>
                    <dd className="text-end rtl:text-start tabular-nums">
                      <bdi dir="ltr">{formatIls(totals.form102.nationalInsuranceBase)}</bdi>
                    </dd>
                    <dt className="text-gray-500">{t('NI employee')}</dt>
                    <dd className="text-end rtl:text-start tabular-nums">
                      <bdi dir="ltr">{formatIls(totals.form102.nationalInsuranceEmployee)}</bdi>
                    </dd>
                    <dt className="text-gray-500">{t('NI employer')}</dt>
                    <dd className="text-end rtl:text-start tabular-nums">
                      <bdi dir="ltr">{formatIls(totals.form102.nationalInsuranceEmployer)}</bdi>
                    </dd>
                    <dt className="text-gray-500">{t('Health')}</dt>
                    <dd className="text-end rtl:text-start tabular-nums">
                      <bdi dir="ltr">{formatIls(totals.form102.healthInsurance)}</bdi>
                    </dd>
                    <dt className="font-medium">{t('To Bituach Leumi')}</dt>
                    <dd className="text-end rtl:text-start font-medium tabular-nums">
                      <bdi dir="ltr">{formatIls(totals.form102.totalContributions)}</bdi>
                    </dd>
                    <dt className="font-medium">{t('Income tax withheld')}</dt>
                    <dd className="text-end rtl:text-start font-medium tabular-nums">
                      <bdi dir="ltr">{formatIls(totals.form102.incomeTax)}</bdi>
                    </dd>
                  </dl>
                ) : (
                  <p className="text-gray-500">{t('Not calculated for this month.')}</p>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t('Funds')}</CardTitle>
              </CardHeader>
              <CardContent className="text-sm">
                <dl className="grid grid-cols-2 gap-y-1">
                  <dt className="text-gray-500">{t('Pension (employee)')}</dt>
                  <dd className="text-end rtl:text-start tabular-nums">
                    <bdi dir="ltr">{formatIls(totals.pensionEmployee)}</bdi>
                  </dd>
                  <dt className="text-gray-500">{t('Pension (employer)')}</dt>
                  <dd className="text-end rtl:text-start tabular-nums">
                    <bdi dir="ltr">{formatIls(totals.pensionEmployer)}</bdi>
                  </dd>
                  <dt className="text-gray-500">{t('Severance')}</dt>
                  <dd className="text-end rtl:text-start tabular-nums">
                    <bdi dir="ltr">{formatIls(totals.severance)}</bdi>
                  </dd>
                  <dt className="text-gray-500">{t('Training fund (employee)')}</dt>
                  <dd className="text-end rtl:text-start tabular-nums">
                    <bdi dir="ltr">{formatIls(totals.trainingFundEmployee)}</bdi>
                  </dd>
                  <dt className="text-gray-500">{t('Training fund (employer)')}</dt>
                  <dd className="text-end rtl:text-start tabular-nums">
                    <bdi dir="ltr">{formatIls(totals.trainingFundEmployer)}</bdi>
                  </dd>
                  <dt className="font-medium">{t('To the funds')}</dt>
                  <dd className="text-end rtl:text-start font-medium tabular-nums">
                    <bdi dir="ltr">
                      {formatIls(
                        totals.pensionEmployee +
                          totals.pensionEmployer +
                          totals.severance +
                          totals.trainingFundEmployee +
                          totals.trainingFundEmployer,
                      )}
                    </bdi>
                  </dd>
                </dl>
                <Link
                  className="mt-3 inline-block text-blue-700 hover:underline"
                  to={ROUTES.PENSIONS(Number(month.slice(0, 4)))}
                >
                  {t('Deposits of the year')}
                </Link>
              </CardContent>
            </Card>
            <RunFiles month={month} run={run ?? null} isOwner={isOwner} onChange={refresh} />
          </div>

          {run && canReview && <RunComments month={month} run={run} onChange={refresh} />}

          <p className="text-sm text-gray-500">
            <Link className="text-blue-700 hover:underline" to={ROUTES.PAYROLL.AUDIT(month, month)}>
              {t('Audit this month')}
            </Link>{' '}
            {t(
              'against the rules (minimum wage, mandatory pension, credit points, Bituach Leumi bands).',
            )}
          </p>
        </>
      ) : previewError || runResult.error ? null : (
        <p className="text-gray-500">
          {t('Nothing to show for {month}.', { month: formatMonth(month) })}
        </p>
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
