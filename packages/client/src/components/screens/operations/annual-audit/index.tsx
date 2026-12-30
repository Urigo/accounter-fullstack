import { useCallback, useContext, useEffect, useRef, useState, type ReactElement } from 'react';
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
import { graphql } from 'react-relay';
import { useNavigate, useParams } from 'react-router';
import { ROUTES } from '@/router/routes.js';
import { requestErrorMessage } from '../../../../helpers/response-error.js';
import { t } from '../../../../i18n/index.js';
import { serverText } from '../../../../i18n/server-text.js';
import { FiltersContext } from '../../../../providers/filters-context.js';
import { UserContext } from '../../../../providers/user-context.js';
import type { AnnualAuditQuery } from '../../../../relay/__generated__/AnnualAuditQuery.graphql.js';
import { RelayProvider } from '../../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../../relay/section-query.js';
import { PageLayout } from '../../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import { Button } from '../../../ui/button.js';
import { Card, CardContent, CardHeader, CardTitle } from '../../../ui/card.js';
import { Progress } from '../../../ui/progress.js';
// Import step components
import { auditLinkAction } from './audit-links.js';
import { auditedYear } from './audit-year.js';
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
import { savedStep } from './step-statuses.js';
import { YearPicker } from './year-picker.js';

// What is saved for the steps, which every step reads its own part of. The facts a step checks (the
// setup, the charges, the 6111 report) are queries of their own: each shows as soon as it is known.
const annualAuditQuery = graphql`
  query AnnualAuditQuery($ownerId: UUID!, $year: Int!, $previousYear: Int!) {
    annualAuditStepStatuses(ownerId: $ownerId, year: $year) {
      id
      stepId
      status
      notes
      evidence
    }
    previousYear: annualAuditStepStatuses(ownerId: $ownerId, year: $previousYear) {
      id
      stepId
      evidence
    }
  }
`;

export function AnnualAuditFlow(): ReactElement {
  return (
    <RelayProvider>
      <AnnualAudit />
    </RelayProvider>
  );
}

function AnnualAudit(): ReactElement | null {
  const { setFiltersContext } = useContext(FiltersContext);
  const { userContext } = useContext(UserContext);
  const adminBusinessId = userContext?.context.adminBusinessId;

  const { year: yearFromUrl } = useParams<{ year: string }>();
  const navigate = useNavigate();
  const { year, isValid: isValidYear } = auditedYear(yearFromUrl);
  useEffect(() => {
    if (!isValidYear) {
      navigate(ROUTES.WORKFLOWS.ANNUAL_AUDIT(year), { replace: true });
    }
  }, [isValidYear, navigate, year]);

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

  // `quiet`: the page shows a failure itself
  const [{ data, fetching, error }, refetch] = useSectionQuery<AnnualAuditQuery>(
    annualAuditQuery,
    { ownerId: adminBusinessId ?? '', year, previousYear: year - 1 },
    { pause: !adminBusinessId, quiet: true },
  );
  const savedSteps = data?.annualAuditStepStatuses;

  // steps 0 to 21, and 5a
  const totalSteps = 23;

  const [form901aNote, setForm901aNote] = useState<string | null>(null);

  // What each step last reported. The rest follows from it: the count, and step 7, which is
  // complete with steps 1 and 2.
  const [statuses, setStatuses] = useState<Readonly<Record<string, StepStatus>>>({});
  const handleStatusChange = useCallback((stepId: string, status: StepStatus) => {
    setStatuses(current =>
      current[stepId] === status ? current : { ...current, [stepId]: status },
    );
  }, []);
  // Nothing is counted while no steps are shown: the statuses are of the year before then.
  const completedSteps = data
    ? Object.values(statuses).filter(status => status === 'completed').length
    : 0;
  const step7Status: StepStatus =
    statuses['1'] === 'completed' && statuses['2'] === 'completed' ? 'completed' : 'pending';

  const progressPercentage = (completedSteps / totalSteps) * 100;

  const step1Ref = useRef<HTMLDivElement>(null);
  const step2Ref = useRef<HTMLDivElement>(null);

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

        {fetching && !data && (
          <Card>
            <CardContent className="flex flex-col items-center justify-center gap-3 py-10">
              <AccounterBarSpinner className="text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                {t('Loading annual audit step statuses…')}
              </p>
            </CardContent>
          </Card>
        )}

        {/* Without the saved steps, every one of them would show as if nobody had worked on it */}
        {error && !data && !fetching && (
          <Alert variant="destructive">
            <AlertTitle>{t('Could not load the saved steps')}</AlertTitle>
            <AlertDescription>
              <p>{requestErrorMessage(error)}</p>
              <Button variant="outline" size="sm" className="mt-2" onClick={() => void refetch()}>
                {t('Try again')}
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {/* The steps hold what the user opened and checked: another year or business starts over */}
        {(data || !adminBusinessId) && (
          <div key={`${adminBusinessId}:${year}`} className="space-y-4">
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
              savedSteps={savedSteps}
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
              savedSteps={savedSteps}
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
              savedSteps={savedSteps}
            />

            {/* Step 3 - Opening Balance Verification */}
            <Step03OpeningBalance
              id="3"
              year={year}
              adminBusinessId={adminBusinessId}
              title={t('Verify Opening Balance')}
              description={t('Handle opening balance verification based on user type')}
              onStatusChange={handleStatusChange}
              savedSteps={savedSteps}
            />

            {/* Step 4 - Financial Charges */}
            <Step04FinancialCharges
              id="4"
              title={t('Generate Financial Charges')}
              description={t('Create various financial charges and reserves')}
              icon={<Calculator className="h-4 w-4" />}
              onStatusChange={handleStatusChange}
              savedSteps={savedSteps}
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
              savedSteps={savedSteps}
              previousYearSteps={data?.previousYear}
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
              savedSteps={savedSteps}
            />

            {/* Steps 6 - Shareholders Data */}
            <SimpleStep
              id="6"
              title={t('Add Shareholders Data (1214)')}
              description={t('For 1214 report preparation')}
              icon={<Users className="h-4 w-4" />}
              onStatusChange={handleStatusChange}
              savedSteps={savedSteps}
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
              savedSteps={savedSteps}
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
              savedSteps={savedSteps}
            />

            <Step09SaveTemplate
              id="9"
              title={t('Save Final Dynamic Report Templates')}
              icon={<FileText className="h-4 w-4" />}
              year={year}
              adminBusinessId={adminBusinessId}
              onStatusChange={handleStatusChange}
              savedSteps={savedSteps}
            />

            <Step10ExportTrialBalance
              id="10"
              title={t('Export Year-end Trial Balance')}
              icon={<Download className="h-4 w-4" />}
              year={year}
              adminBusinessId={adminBusinessId}
              onStatusChange={handleStatusChange}
              savedSteps={savedSteps}
              refetchSavedSteps={refetch}
            />

            <Step11DepreciationReport
              id="11"
              title={t('Generate Final Depreciation Report')}
              icon={<FileText className="h-4 w-4" />}
              year={year}
              adminBusinessId={adminBusinessId}
              onStatusChange={handleStatusChange}
              savedSteps={savedSteps}
            />

            <SimpleStep
              id="12"
              title={t('Generate Financial Reports')}
              description={t('With comparison numbers from last year')}
              icon={<FileText className="h-4 w-4" />}
              onStatusChange={handleStatusChange}
              savedSteps={savedSteps}
              // Finalizing the year's statements completes the step on the server
              defaultStatus={
                savedStep(savedSteps, '12').status === 'completed' ? 'completed' : 'pending'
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
              savedSteps={savedSteps}
            />

            <Step14TaxComplianceReport
              id="14"
              title={t('Generate Tax Compliance Reports')}
              icon={<FileText className="h-4 w-4" />}
              year={year}
              adminBusinessId={adminBusinessId}
              onStatusChange={handleStatusChange}
              savedSteps={savedSteps}
            />

            <SimpleStep
              id="15"
              title={t('Generate Tax Compliance Report')}
              description={form901aNote ? serverText(form901aNote) : undefined}
              icon={<FileText className="h-4 w-4" />}
              onStatusChange={handleStatusChange}
              savedSteps={savedSteps}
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
              savedSteps={savedSteps}
            />

            <SimpleStep
              id="17"
              title={t('Generate Dividend Report 1214ב')}
              icon={<FileText className="h-4 w-4" />}
              onStatusChange={handleStatusChange}
              savedSteps={savedSteps}
              actions={[auditLinkAction('DIVIDEND_1214B', t('Generate Dividend Report'), year)]}
            />

            <Step18Form1214
              id="18"
              title={t('Generate 1214 Report')}
              icon={<FileText className="h-4 w-4" />}
              year={year}
              adminBusinessId={adminBusinessId}
              onStatusChange={handleStatusChange}
              savedSteps={savedSteps}
            />

            <SimpleStep
              id="19"
              title={t('Compare Tax Expenses')}
              description={t('Compare 1214 tax expenses with ledger tax expenses')}
              icon={<Calculator className="h-4 w-4" />}
              onStatusChange={handleStatusChange}
              savedSteps={savedSteps}
              actions={[auditLinkAction('COMPARE_TAX_EXPENSES', t('Compare Expenses'), year)]}
            />

            <SimpleStep
              id="20"
              title={t('Signing Process')}
              description={t('Handle signing process and accompanying documents')}
              icon={<FileText className="h-4 w-4" />}
              onStatusChange={handleStatusChange}
              savedSteps={savedSteps}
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
              savedSteps={savedSteps}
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
}
