import { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Calculator,
  Download,
  Eye,
  FileText,
  ListChecks,
  Lock,
  Settings,
  Upload,
  Users,
} from 'lucide-react';
import { useNavigate, useParams } from 'react-router';
import { useQuery } from 'urql';
import { AnnualAuditStepsStatusDocument } from '@/gql/graphql.js';
import { ROUTES } from '@/router/routes.js';
import { t } from '../../../../i18n/index.js';
import { serverText } from '../../../../i18n/server-text.js';
import { FiltersContext } from '../../../../providers/filters-context.js';
import { UserContext } from '../../../../providers/user-context.js';
import { PageLayout } from '../../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../../ui/accounter-spinner.js';
import { Button } from '../../../ui/button.js';
import { Card, CardContent, CardHeader, CardTitle } from '../../../ui/card.js';
import { Progress } from '../../../ui/progress.js';
// Import step components
import { auditLinkAction } from './audit-links.js';
import { Step00CompanySetup } from './step-00-company-setup/index.js';
import { Step01ValidateCharges } from './step-01-validate-charges/index.js';
import { Step02LedgerChanges } from './step-02-ledger-changes/index.js';
import { Step03OpeningBalance } from './step-03-opening-balance/index.js';
import { Step04FinancialCharges } from './step-04-financial-charges/index.js';
import { Step05MainProcess } from './step-05-main-process/index.js';
import { Step05aValidateCodes } from './step-05a-validate-codes/index.js';
import { Step08LedgerLock } from './step-08-ledger-lock/index.js';
import { Step09SaveTemplate } from './step-09-save-template/index.js';
import { Step10ExportTrialBalance } from './step-10-export-trial-balance/index.js';
import { Step11DepreciationReport } from './step-11-depreciation-report/index.js';
import { Step13TaxReport } from './step-13-tax-report/index.js';
import { Step14TaxComplianceReport } from './step-14-tax-compliance-report/index.js';
import { Step16Shaam6111 } from './step-16-shaam-6111/index.js';
import { Step18Form1214 } from './step-18-form-1214/index.js';
import type { StepStatus } from './step-base.js';
import { SimpleStep } from './step-simple.js';
import { isLoadingStepStatuses } from './step-statuses-loading.js';
import { YearPicker } from './year-picker.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query AnnualAuditStepsStatus($ownerId: UUID!, $year: Int!) {
    annualAuditStepStatuses(ownerId: $ownerId, year: $year) {
      id
      stepId
      status
      notes
      evidence
    }
  }
`;

export const AnnualAuditFlow = (): ReactNode => {
  const { setFiltersContext } = useContext(FiltersContext);
  const { userContext } = useContext(UserContext);
  const adminBusinessId = userContext?.context.adminBusinessId;

  const { year: yearFromUrl } = useParams<{ year: string }>();
  const navigate = useNavigate();
  const currentFullYear = new Date().getFullYear();
  const defaultYear = currentFullYear - 1;
  const parsedYear = yearFromUrl ? Number(yearFromUrl) : defaultYear;
  const isValidYear =
    !Number.isNaN(parsedYear) && parsedYear >= 2000 && parsedYear <= currentFullYear;
  const year = isValidYear ? parsedYear : defaultYear;
  useEffect(() => {
    if (!isValidYear) {
      navigate(ROUTES.WORKFLOWS.ANNUAL_AUDIT(defaultYear), { replace: true });
    }
  }, [isValidYear, navigate, defaultYear]);

  const changeYear = useCallback(
    (newYear: number) => {
      if (newYear !== year) {
        navigate(ROUTES.WORKFLOWS.ANNUAL_AUDIT(newYear));
      }
    },
    [year, navigate],
  );

  useEffect(() => {
    setFiltersContext(
      <div className="flex flex-row gap-x-5">
        <YearPicker value={year} onChange={changeYear} />
      </div>,
    );
  }, [year, setFiltersContext, changeYear]);

  const [{ data, fetching, operation }, refetchStepStatuses] = useQuery({
    query: AnnualAuditStepsStatusDocument,
    variables: { ownerId: adminBusinessId!, year },
    pause: !adminBusinessId,
  });
  // No urql cache is installed, so a step that writes shared step data asks for a fresh copy
  const refetchManualData = useCallback(
    () => refetchStepStatuses({ requestPolicy: 'network-only' }),
    [refetchStepStatuses],
  );
  const showLoadingCard = isLoadingStepStatuses({
    adminBusinessId,
    fetching,
    hasData: !!data,
    loadedYear: operation?.variables.year,
    year,
  });

  // steps 0 to 21, and 5a
  const totalSteps = 23;

  // Track step statuses to avoid double counting
  const stepStatusesRef = useRef<Map<string, StepStatus>>(new Map());
  const [completedSteps, setCompletedSteps] = useState(0);
  const [form901aNote, setForm901aNote] = useState<string | null>(null);
  const [step7Status, setStep7Status] = useState<StepStatus>('pending');

  const calculateStep7Status = useCallback(() => {
    const step1Status = stepStatusesRef.current.get('1');
    const step2Status = stepStatusesRef.current.get('2');
    const step7NewStatus =
      step1Status === 'completed' && step2Status === 'completed' ? 'completed' : 'pending';
    const step7CurrentStatus = stepStatusesRef.current.get('7');
    if (step7CurrentStatus === step7NewStatus) {
      // No change in status, do nothing
      return;
    }
    stepStatusesRef.current.set('7', step7NewStatus);
    setStep7Status(step7NewStatus);
  }, []);

  const handleStatusChange = useCallback(
    (stepId: string, status: StepStatus) => {
      const previousStatus = stepStatusesRef.current.get(stepId);

      // Only update if status actually changed
      if (previousStatus !== status) {
        stepStatusesRef.current.set(stepId, status);

        // Recalculate completed steps count
        const completedCount = Array.from(stepStatusesRef.current.values()).filter(
          s => s === 'completed',
        ).length;

        setCompletedSteps(completedCount);
      }

      if (stepId === '1' || stepId === '2') {
        calculateStep7Status();
      }
    },
    [calculateStep7Status],
  );

  const progressPercentage = (completedSteps / totalSteps) * 100;

  const step1Ref = useRef<HTMLDivElement>(null);
  const step2Ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    calculateStep7Status();
  }, [calculateStep7Status]);

  if (!isValidYear) {
    return null;
  }

  return (
    <PageLayout
      title={t('Annual Audit Flow - {year}', { year })}
      description={t('Complete audit process for annual financial reporting and compliance')}
    >
      <div className="container mx-auto p-6 max-w-6xl">
        <div className="mb-8">
          <Card className="mb-6">
            <CardHeader>
              <CardTitle className="text-lg">{t('Progress Overview')}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                <div className="flex justify-between text-sm">
                  <span>{t('Completed Steps')}</span>
                  <span>
                    {t('{completed} of {total}', { completed: completedSteps, total: totalSteps })}
                  </span>
                </div>
                <Progress value={progressPercentage} className="h-2" />
                <div className="text-xs text-muted-foreground">
                  {t('{percent}% Complete', { percent: progressPercentage.toFixed(1) })}
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {showLoadingCard ? (
          <Card>
            <CardContent className="flex flex-col items-center justify-center gap-3 py-10">
              <AccounterBarSpinner className="text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                {t('Loading annual audit step statuses…')}
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            {/* Step 0 - Company and year setup: the facts the annual forms share */}
            <Step00CompanySetup
              id="0"
              year={year}
              adminBusinessId={adminBusinessId}
              title={t('Company and Year Setup')}
              description={t(
                'Company identity, tax IDs, regimes and shareholders the annual forms share',
              )}
              onStatusChange={handleStatusChange}
              manualData={data?.annualAuditStepStatuses}
              onForm901aNote={setForm901aNote}
            />

            {/* Step 1 - Charges Validation */}
            <Step01ValidateCharges
              id="1"
              ref={step1Ref}
              year={year}
              adminBusinessId={adminBusinessId}
              title={t('Validate All Charges')}
              description={t(
                'Ensure all charges of the year were reviewed, handle pending charges',
              )}
              onStatusChange={handleStatusChange}
              manualData={data?.annualAuditStepStatuses}
              refetchManualData={refetchManualData}
            />

            {/* Step 2 - Pending Ledger Changes */}
            <Step02LedgerChanges
              id="2"
              ref={step2Ref}
              year={year}
              adminBusinessId={adminBusinessId}
              title={t('Check Pending Ledger Changes')}
              description={t('Ensure no pending ledger changes exist')}
              onStatusChange={handleStatusChange}
              manualData={data?.annualAuditStepStatuses}
              refetchManualData={refetchManualData}
            />

            {/* Step 3 - Opening Balance Verification */}
            <Step03OpeningBalance
              id="3"
              year={year}
              adminBusinessId={adminBusinessId}
              title={t('Verify Opening Balance')}
              description={t('Handle opening balance verification based on user type')}
              onStatusChange={handleStatusChange}
              manualData={data?.annualAuditStepStatuses}
              refetchManualData={refetchManualData}
            />

            {/* Step 4 - Financial Charges */}
            <Step04FinancialCharges
              id="4"
              title={t('Generate Financial Charges')}
              description={t('Create various financial charges and reserves')}
              icon={<Calculator className="h-4 w-4" />}
              onStatusChange={handleStatusChange}
              manualData={data?.annualAuditStepStatuses}
              refetchManualData={refetchManualData}
              year={year}
              adminBusinessId={adminBusinessId}
            />

            {/* Step 5 - Audit Main Process */}
            <Step05MainProcess
              id="5"
              title={t('Audit Main Process')}
              description={t('Task management system for comprehensive audit checks')}
              icon={<FileText className="h-4 w-4" />}
              onStatusChange={handleStatusChange}
              manualData={data?.annualAuditStepStatuses}
              refetchManualData={refetchManualData}
              year={year}
              adminBusinessId={adminBusinessId}
            />

            {/* Step 5a - Sort codes and IRS codes. A letter id, so the saved statuses of the
                steps after it keep their ids */}
            <Step05aValidateCodes
              id="5a"
              title={t('Validate Tax Categories & Business Codes')}
              description={t(
                'Ensure every tax category and business has the correct sort code and IRS code',
              )}
              icon={<ListChecks className="h-4 w-4" />}
              year={year}
              adminBusinessId={adminBusinessId}
              onStatusChange={handleStatusChange}
              manualData={data?.annualAuditStepStatuses}
              refetchManualData={refetchManualData}
            />

            {/* Steps 6 - Shareholders Data */}
            <SimpleStep
              id="6"
              title={t('Add Shareholders Data (1214)')}
              description={t('For 1214 report preparation')}
              icon={<Users className="h-4 w-4" />}
              onStatusChange={handleStatusChange}
              manualData={data?.annualAuditStepStatuses}
              actions={[
                auditLinkAction('MANAGE_SHAREHOLDERS', t('Manage Shareholders'), year, {
                  openInNewTab: true,
                }),
              ]}
            />

            {/* Steps 7 - Revalidate Charges And Ledger */}
            <SimpleStep
              id="7"
              title={t('Revalidate Pending Items')}
              description={t('Ensure no charges approval or ledger regeneration pending')}
              icon={<Eye className="h-4 w-4" />}
              onStatusChange={handleStatusChange}
              manualData={data?.annualAuditStepStatuses}
              defaultStatus={step7Status}
              actions={[
                {
                  label: t('Check Pending Approvals'),
                  onClick: () => {
                    step1Ref.current?.scrollIntoView({
                      behavior: 'smooth',
                      block: 'start',
                    });
                  },
                },
                {
                  label: t('Ledger Status'),
                  onClick: () => {
                    step2Ref.current?.scrollIntoView({
                      behavior: 'smooth',
                      block: 'start',
                    });
                  },
                },
              ]}
            />

            {/* Steps 8 - Ledger Lock */}
            <Step08LedgerLock
              id="8"
              title={t('Lock Ledger')}
              description={t(
                'Lock the ledger up to year-end. To post audit adjustments later, reopen it with a reason (logged).',
              )}
              year={year}
              icon={<Lock className="h-4 w-4" />}
              onStatusChange={handleStatusChange}
              manualData={data?.annualAuditStepStatuses}
            />

            <Step09SaveTemplate
              id="9"
              title={t('Save Final Dynamic Report Templates')}
              icon={<FileText className="h-4 w-4" />}
              year={year}
              adminBusinessId={adminBusinessId}
              onStatusChange={handleStatusChange}
              manualData={data?.annualAuditStepStatuses}
              refetchManualData={refetchManualData}
            />

            <Step10ExportTrialBalance
              id="10"
              title={t('Export Year-end Trial Balance')}
              icon={<Download className="h-4 w-4" />}
              year={year}
              adminBusinessId={adminBusinessId}
              onStatusChange={handleStatusChange}
              manualData={data?.annualAuditStepStatuses}
              refetchManualData={refetchManualData}
            />

            <Step11DepreciationReport
              id="11"
              title={t('Generate Final Depreciation Report')}
              icon={<FileText className="h-4 w-4" />}
              year={year}
              adminBusinessId={adminBusinessId}
              onStatusChange={handleStatusChange}
              manualData={data?.annualAuditStepStatuses}
            />

            <SimpleStep
              id="12"
              title={t('Generate Financial Reports')}
              description={t('With comparison numbers from last year')}
              icon={<FileText className="h-4 w-4" />}
              onStatusChange={handleStatusChange}
              manualData={data?.annualAuditStepStatuses}
              // Finalizing the year's statements completes the step on the server
              defaultStatus={
                data?.annualAuditStepStatuses.some(
                  step => step.stepId === '12' && step.status === 'COMPLETED',
                )
                  ? 'completed'
                  : 'pending'
              }
              actions={[auditLinkAction('FINANCIAL_REPORTS', t('Generate Reports'), year)]}
            />

            <Step13TaxReport
              id="13"
              title={t('Generate Tax Report')}
              icon={<FileText className="h-4 w-4" />}
              year={year}
              adminBusinessId={adminBusinessId}
              onStatusChange={handleStatusChange}
              manualData={data?.annualAuditStepStatuses}
            />

            <Step14TaxComplianceReport
              id="14"
              title={t('Generate Tax Compliance Reports')}
              icon={<FileText className="h-4 w-4" />}
              year={year}
              adminBusinessId={adminBusinessId}
              onStatusChange={handleStatusChange}
              manualData={data?.annualAuditStepStatuses}
            />

            <SimpleStep
              id="15"
              title={t('Generate Tax Compliance Report')}
              description={form901aNote ? serverText(form901aNote) : undefined}
              icon={<FileText className="h-4 w-4" />}
              onStatusChange={handleStatusChange}
              manualData={data?.annualAuditStepStatuses}
              actions={[
                auditLinkAction('FORM_973', t('Generate 973'), year),
                auditLinkAction('FORM_901A', t('Generate 901א'), year),
              ]}
            />

            <Step16Shaam6111
              id="16"
              title={t('Generate 6111 Report')}
              icon={<FileText className="h-4 w-4" />}
              year={year}
              adminBusinessId={adminBusinessId}
              onStatusChange={handleStatusChange}
              manualData={data?.annualAuditStepStatuses}
            />

            <SimpleStep
              id="17"
              title={t('Generate Dividend Report 1214ב')}
              icon={<FileText className="h-4 w-4" />}
              onStatusChange={handleStatusChange}
              manualData={data?.annualAuditStepStatuses}
              actions={[auditLinkAction('DIVIDEND_1214B', t('Generate Dividend Report'), year)]}
            />

            <Step18Form1214
              id="18"
              title={t('Generate 1214 Report')}
              icon={<FileText className="h-4 w-4" />}
              year={year}
              adminBusinessId={adminBusinessId}
              onStatusChange={handleStatusChange}
              manualData={data?.annualAuditStepStatuses}
            />

            <SimpleStep
              id="19"
              title={t('Compare Tax Expenses')}
              description={t('Compare 1214 tax expenses with ledger tax expenses')}
              icon={<Calculator className="h-4 w-4" />}
              onStatusChange={handleStatusChange}
              manualData={data?.annualAuditStepStatuses}
              actions={[auditLinkAction('COMPARE_TAX_EXPENSES', t('Compare Expenses'), year)]}
            />

            <SimpleStep
              id="20"
              title={t('Signing Process')}
              description={t('Handle signing process and accompanying documents')}
              icon={<FileText className="h-4 w-4" />}
              onStatusChange={handleStatusChange}
              manualData={data?.annualAuditStepStatuses}
              actions={[
                auditLinkAction('SIGNING_PREPARE', t('Prepare Documents'), year),
                auditLinkAction('SIGNING_DIGITAL', t('Digital Signing'), year),
              ]}
            />

            <SimpleStep
              id="21"
              title={t('File Annual Report')}
              description={t('Submit annual report to companies government office')}
              icon={<Upload className="h-4 w-4" />}
              onStatusChange={handleStatusChange}
              manualData={data?.annualAuditStepStatuses}
              actions={[
                auditLinkAction('FILING_PREPARE', t('Prepare Filing'), year),
                auditLinkAction('FILING_SUBMIT', t('Submit Report'), year),
              ]}
            />
          </div>
        )}

        <div className="mt-8 p-4 bg-muted rounded-lg">
          <h3 className="font-semibold mb-2">{t('Quick Actions')}</h3>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm">
              <Download className="h-4 w-4 me-2" />
              {t('Export Progress Report')}
            </Button>
            <Button variant="outline" size="sm">
              <Settings className="h-4 w-4 me-2" />
              {t('Configure Workflow')}
            </Button>
            <Button variant="outline" size="sm">
              <Eye className="h-4 w-4 me-2" />
              {t('View All Reports')}
            </Button>
          </div>
        </div>
      </div>
    </PageLayout>
  );
};
