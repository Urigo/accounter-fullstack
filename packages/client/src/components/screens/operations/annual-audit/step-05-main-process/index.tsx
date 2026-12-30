import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { ExternalLink } from 'lucide-react';
import { AnnualAuditReportType } from '@/gql/schema-types.js';
import type { TimelessDateString } from '@/helpers/index.js';
import { useSetAnnualAuditWorkingTemplate } from '@/hooks/use-set-annual-audit-working-template.js';
import { ROUTES } from '@/router/routes.js';
import { t, tc } from '../../../../../i18n/index.js';
import type { AnnualAuditQuery } from '../../../../../relay/__generated__/AnnualAuditQuery.graphql.js';
import { Collapsible } from '../../../../ui/collapsible.js';
import { ApprovalControl } from '../approval-control.js';
import { balanceSheetHref, profitAndLossHref } from '../report-links.js';
import { BaseStepCard, type BaseStepProps, type StepAction } from '../step-base.js';
import { StepDetails } from '../step-details.js';
import { savedStep } from '../step-statuses.js';
import { selectableTemplateOptions, TemplateSelect } from '../template-select.js';
import { findStepEvidence, parseFinalTemplates, parseWorkingTemplates } from '../template-slots.js';
import { useReportTemplates } from '../use-report-templates.js';

interface Step05Props extends BaseStepProps {
  year: number;
  adminBusinessId?: string;
  /** The steps saved for the year before, whose final templates (step 09) are the baseline */
  previousYearSteps: AnnualAuditQuery['response']['previousYear'] | undefined;
}

interface SlotRowProps {
  label: string;
  reportType: AnnualAuditReportType;
  baselineYear: number;
  baselineName: string | null;
  workingName: string | null;
  templates: ReadonlyArray<{ name: string; isLocked: boolean }>;
  hrefFor: (templateName: string) => string;
  onWorkingChange: (reportType: AnnualAuditReportType, templateName: string | null) => void;
  onOpen: () => void;
  saving: boolean;
}

function SlotRow({
  label,
  reportType,
  baselineYear,
  baselineName,
  workingName,
  templates,
  hrefFor,
  onWorkingChange,
  onOpen,
  saving,
}: SlotRowProps): ReactElement {
  const options = useMemo(
    () => selectableTemplateOptions(templates, [workingName]),
    [templates, workingName],
  );

  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2" data-testid={`slot-${reportType}`}>
      <div className="w-32 text-sm font-medium">{label}</div>
      <div className="flex w-72 items-center gap-1 truncate text-sm">
        <span className="text-muted-foreground">
          {t('Baseline ({year}):', { year: baselineYear })}
        </span>
        {baselineName ? (
          <a
            href={hrefFor(baselineName)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 underline-offset-2 hover:underline"
            data-testid={`baseline-link-${reportType}`}
          >
            {baselineName}
            <ExternalLink className="size-3" />
          </a>
        ) : (
          <span className="italic text-muted-foreground">{t('none locked')}</span>
        )}
      </div>
      <div className="flex items-center gap-2">
        <span className="text-sm text-muted-foreground">{t('Working:')}</span>
        <TemplateSelect
          value={workingName}
          options={options}
          placeholder={baselineName ? t('Same as baseline') : t('Select a working template…')}
          clearLabel={baselineName ? t('Back to baseline') : t('Clear')}
          onChange={name => onWorkingChange(reportType, name)}
          onOpen={onOpen}
          disabled={saving}
          ariaLabel={t('Working {label} template', { label })}
        />
        {workingName && (
          <a
            href={hrefFor(workingName)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-sm underline-offset-2 hover:underline"
            data-testid={`working-link-${reportType}`}
          >
            {tc('action', 'Open')}
            <ExternalLink className="size-3" />
          </a>
        )}
      </div>
    </div>
  );
}

export function Step05MainProcess(props: Step05Props): ReactElement {
  const { adminBusinessId, id, onStatusChange, year, savedSteps, previousYearSteps } = props;
  const { status = 'pending', approval } = savedStep(savedSteps, id);
  const [isExpanded, setIsExpanded] = useState(false);
  const { fetching: saving, setWorkingTemplate } = useSetAnnualAuditWorkingTemplate();
  const { templates, refetch: refetchTemplates } = useReportTemplates();

  const baseline = useMemo(
    () => parseFinalTemplates(findStepEvidence(previousYearSteps, '9')),
    [previousYearSteps],
  );
  // This year's working templates live on this step's own status row
  const working = useMemo(
    () => parseWorkingTemplates(findStepEvidence(savedSteps, id)),
    [savedSteps, id],
  );

  const onWorkingChange = useCallback(
    async (reportType: AnnualAuditReportType, templateName: string | null) => {
      if (!adminBusinessId) return;
      await setWorkingTemplate({
        input: { ownerId: adminBusinessId, year, templateName, reportType },
      });
    },
    [adminBusinessId, year, setWorkingTemplate],
  );

  // The template list may change in another tab (a new working copy saved), so re-read it on open
  const onPickerOpen = useCallback(() => void refetchTemplates(), [refetchTemplates]);

  // Report status changes to parent
  useEffect(() => {
    onStatusChange?.(id, status);
  }, [status, onStatusChange, id]);

  const bsHref = useCallback(
    (name: string) => balanceSheetHref(adminBusinessId, year, name),
    [adminBusinessId, year],
  );
  const pnlHref = useCallback(
    (name: string) => profitAndLossHref(adminBusinessId, year, name),
    [adminBusinessId, year],
  );

  const actions = useMemo((): StepAction[] => {
    // Each report opens its working template, or last year's final one until a working one is set
    const bsTemplate = working.balanceSheetTemplateName ?? baseline.balanceSheetTemplateName;
    const pnlTemplate = working.profitAndLossTemplateName ?? baseline.profitAndLossTemplateName;

    const dynamicReportActions: StepAction[] = [];
    if (bsTemplate) {
      dynamicReportActions.push({
        label: t('Balance Sheet'),
        href: bsHref(bsTemplate),
        openInNewTab: true,
      });
    }
    if (pnlTemplate) {
      dynamicReportActions.push({
        label: t('Profit and Loss'),
        href: pnlHref(pnlTemplate),
        openInNewTab: true,
      });
    }
    if (dynamicReportActions.length === 0) {
      dynamicReportActions.push({
        label: t('Create Dynamic Report Template'),
        href: ROUTES.REPORTS.DYNAMIC_REPORT(),
        openInNewTab: true,
      });
    }

    return [
      ...dynamicReportActions,
      {
        label: t('Trial Balance'),
        href: ROUTES.REPORTS.TRIAL_BALANCE({
          ownerIds: adminBusinessId ? [adminBusinessId] : undefined,
          // From 1 January, so that income and expense accounts show the audited year alone and
          // the earlier years' result is in retained earnings.
          fromDate: `${year}-01-01` as TimelessDateString,
          toDate: `${year}-12-31` as TimelessDateString,
          isShowZeroedAccounts: true,
        }),
      },
      { label: t('Review Tax Report'), href: ROUTES.REPORTS.TAX(year) },
    ];
  }, [year, adminBusinessId, working, baseline, bsHref, pnlHref]);

  return (
    <BaseStepCard
      {...props}
      status={status}
      isExpanded={isExpanded}
      onToggleExpanded={() => setIsExpanded(prev => !prev)}
      actions={actions}
    >
      {adminBusinessId && (
        <>
          <div className="space-y-3 px-6 pb-4" data-testid="report-templates">
            <SlotRow
              label={t('Balance Sheet')}
              reportType={AnnualAuditReportType.BalanceSheet}
              baselineYear={year - 1}
              baselineName={baseline.balanceSheetTemplateName}
              workingName={working.balanceSheetTemplateName}
              templates={templates}
              hrefFor={bsHref}
              onWorkingChange={onWorkingChange}
              onOpen={onPickerOpen}
              saving={saving}
            />
            <SlotRow
              label={t('Profit and Loss')}
              reportType={AnnualAuditReportType.ProfitAndLoss}
              baselineYear={year - 1}
              baselineName={baseline.profitAndLossTemplateName}
              workingName={working.profitAndLossTemplateName}
              templates={templates}
              hrefFor={pnlHref}
              onWorkingChange={onWorkingChange}
              onOpen={onPickerOpen}
              saving={saving}
            />
          </div>
          <Collapsible open={isExpanded}>
            <StepDetails open={isExpanded}>
              <div className="px-6 pb-4 pt-2 border-t">
                <ApprovalControl ownerId={adminBusinessId} year={year} stepId={id} {...approval} />
              </div>
            </StepDetails>
          </Collapsible>
        </>
      )}
    </BaseStepCard>
  );
}
