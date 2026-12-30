import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { useQuery } from 'urql';
import { useSetAnnualAuditStep09Status } from '@/hooks/use-set-annual-audit-step09-status.js';
import {
  AnnualAuditStepStatus,
  Step09SaveTemplateStatusDocument,
} from '../../../../../gql/graphql.js';
import { AnnualAuditReportType } from '../../../../../gql/schema-types.js';
import { t } from '../../../../../i18n/index.js';
import type { Step09SaveTemplateQuery } from '../../../../../relay/__generated__/Step09SaveTemplateQuery.graphql.js';
import { useSectionQuery } from '../../../../../relay/section-query.js';
import { Button } from '../../../../ui/button.js';
import { BaseStepCard, type BaseStepProps, type StepStatus } from '../step-base.js';
import { selectableTemplateOptions, TemplateSelect } from '../template-select.js';
import {
  findStepEvidence,
  parseLockedTemplates,
  parseWorkingTemplates,
} from '../template-slots.js';

const templatesQuery = graphql`
  query Step09SaveTemplateQuery {
    allDynamicReports {
      id
      name
      isLocked
    }
  }
`;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query Step09SaveTemplateStatus($ownerId: UUID!, $year: Int!) {
    annualAuditStepStatuses(ownerId: $ownerId, year: $year) {
      id
      stepId
      status
      evidence
    }
  }
`;

interface Step09Props extends BaseStepProps {
  year: number;
  adminBusinessId?: string;
}

const WORKING_TAG = t('working');

interface FinalSlotProps {
  label: string;
  reportType: AnnualAuditReportType;
  finalName: string | null;
  workingName: string | null;
  templates: ReadonlyArray<{ name: string; isLocked: boolean }>;
  /** Names this year's step 09 already locks — they stay selectable in both pickers */
  lockedNames: ReadonlyArray<string | null>;
  onSelect: (reportType: AnnualAuditReportType, templateName: string) => void;
  saving: boolean;
}

function FinalSlot({
  label,
  reportType,
  finalName,
  workingName,
  templates,
  lockedNames,
  onSelect,
  saving,
}: FinalSlotProps): ReactElement {
  const options = useMemo(
    () =>
      selectableTemplateOptions(
        templates,
        lockedNames,
        workingName ? { [workingName]: WORKING_TAG } : {},
      ),
    [templates, lockedNames, workingName],
  );

  let placeholder = t('Select a report template…');
  if (workingName) {
    // A working template locked by another year is hidden like any locked one: say why
    placeholder = options.some(option => option.name === workingName)
      ? t('Working: {name}', { name: workingName })
      : t('Working: {name} (locked by another year)', { name: workingName });
  }

  return (
    <div
      className="flex flex-wrap items-center gap-x-4 gap-y-2"
      data-testid={`final-${reportType}`}
    >
      <div className="w-32 text-sm font-medium">{label}</div>
      <TemplateSelect
        value={finalName}
        options={options}
        placeholder={placeholder}
        onChange={name => {
          if (name) onSelect(reportType, name);
        }}
        disabled={saving}
        ariaLabel={t('Final {label} template', { label })}
      />
      {finalName && (
        <span className="text-sm text-muted-foreground">
          {t('Locked: {name}', { name: finalName })}
        </span>
      )}
    </div>
  );
}

export function Step09SaveTemplate(props: Step09Props) {
  const [status, setStatus] = useState<StepStatus>('pending');
  const { adminBusinessId, id, onStatusChange, year, manualData, refetchManualData } = props;
  const { fetching: saving, setStep09Status } = useSetAnnualAuditStep09Status();

  const [{ data: statusData, fetching: fetchingStatus }, refetchStatus] = useQuery({
    query: Step09SaveTemplateStatusDocument,
    variables: { ownerId: adminBusinessId!, year },
    pause: !adminBusinessId,
  });

  const [{ data: templatesData, fetching: fetchingTemplates }, refetchTemplates] =
    useSectionQuery<Step09SaveTemplateQuery>(templatesQuery, {});

  // Report status changes to parent
  useEffect(() => onStatusChange?.(id, status), [status, onStatusChange, id]);

  const step09Record = useMemo(
    () => statusData?.annualAuditStepStatuses.find(s => s.stepId === id),
    [statusData, id],
  );

  // What this year actually locks, per report: a report not locked yet stays empty in its picker
  const final = useMemo(() => parseLockedTemplates(step09Record?.evidence), [step09Record]);
  // Working templates are picked in step 05, which shares the page's step-status query
  const working = useMemo(
    () => parseWorkingTemplates(findStepEvidence(manualData, '5')),
    [manualData],
  );

  const bothLocked = !!final.balanceSheetTemplateName && !!final.profitAndLossTemplateName;

  // Update status badge
  useEffect(() => {
    if (!adminBusinessId) {
      setStatus('blocked');
    } else if (fetchingStatus || fetchingTemplates || saving) {
      setStatus('loading');
    } else if (step09Record?.status === AnnualAuditStepStatus.Completed && bothLocked) {
      setStatus('completed');
    } else if (step09Record?.status === AnnualAuditStepStatus.InProgress) {
      setStatus('in-progress');
    } else {
      setStatus('pending');
    }
  }, [adminBusinessId, fetchingStatus, fetchingTemplates, saving, step09Record, bothLocked]);

  const templates = useMemo(() => templatesData?.allDynamicReports ?? [], [templatesData]);
  const lockedNames = useMemo(
    () => [final.balanceSheetTemplateName, final.profitAndLossTemplateName],
    [final],
  );

  const afterSave = useCallback(() => {
    refetchStatus({ requestPolicy: 'network-only' });
    // Locking changes which templates are selectable
    void refetchTemplates();
    refetchManualData?.();
  }, [refetchStatus, refetchTemplates, refetchManualData]);

  const onTemplateSelected = useCallback(
    async (reportType: AnnualAuditReportType, templateName: string) => {
      if (!adminBusinessId) return;
      const saved = await setStep09Status({
        input: { ownerId: adminBusinessId, year, templateName, reportType },
      });
      // A failed save already showed its error; nothing changed to refetch
      if (saved) afterSave();
    },
    [adminBusinessId, year, setStep09Status, afterSave],
  );

  // One click to lock what was worked on, for whichever reports differ from what's locked. A
  // working template locked elsewhere (e.g. another year's final) is left out, as the pickers do.
  const pendingWorking = useMemo(() => {
    const lockable = (name: string) =>
      lockedNames.includes(name) || templates.some(t => t.name === name && !t.isLocked);
    const pending: Array<{ reportType: AnnualAuditReportType; templateName: string }> = [];
    if (
      working.balanceSheetTemplateName &&
      working.balanceSheetTemplateName !== final.balanceSheetTemplateName &&
      lockable(working.balanceSheetTemplateName)
    ) {
      pending.push({
        reportType: AnnualAuditReportType.BalanceSheet,
        templateName: working.balanceSheetTemplateName,
      });
    }
    if (
      working.profitAndLossTemplateName &&
      working.profitAndLossTemplateName !== final.profitAndLossTemplateName &&
      lockable(working.profitAndLossTemplateName)
    ) {
      pending.push({
        reportType: AnnualAuditReportType.ProfitAndLoss,
        templateName: working.profitAndLossTemplateName,
      });
    }
    return pending;
  }, [working, final, lockedNames, templates]);

  const lockWorkingTemplates = useCallback(async () => {
    if (!adminBusinessId || pendingWorking.length === 0) return;
    const [first, second] = pendingWorking;
    let savedAny = false;
    if (second && first.templateName === second.templateName) {
      // Same template for both reports: one call, no reportType
      savedAny = !!(await setStep09Status({
        input: { ownerId: adminBusinessId, year, templateName: first.templateName },
      }));
    } else {
      for (const { reportType, templateName } of pendingWorking) {
        const saved = await setStep09Status({
          input: { ownerId: adminBusinessId, year, templateName, reportType },
        });
        // Stop at the first failure (its error is already shown)
        if (!saved) break;
        savedAny = true;
      }
    }
    if (savedAny) afterSave();
  }, [adminBusinessId, year, pendingWorking, setStep09Status, afterSave]);

  const description = useMemo(() => {
    if (status !== 'completed') {
      return t(
        'Select the final Balance Sheet and Profit and Loss templates to lock for this fiscal year',
      );
    }
    if (final.balanceSheetTemplateName === final.profitAndLossTemplateName) {
      return t('Final template: {name}', { name: String(final.balanceSheetTemplateName) });
    }
    return t('Final templates: Balance Sheet {balanceSheet} · Profit and Loss {profitAndLoss}', {
      balanceSheet: String(final.balanceSheetTemplateName),
      profitAndLoss: String(final.profitAndLossTemplateName),
    });
  }, [status, final]);

  return (
    <BaseStepCard {...props} status={status} description={description}>
      {adminBusinessId && !fetchingTemplates && !fetchingStatus && (
        <div className="space-y-3 px-6 pb-4">
          <FinalSlot
            label={t('Balance Sheet')}
            reportType={AnnualAuditReportType.BalanceSheet}
            finalName={final.balanceSheetTemplateName}
            workingName={working.balanceSheetTemplateName}
            templates={templates}
            lockedNames={lockedNames}
            onSelect={onTemplateSelected}
            saving={saving}
          />
          <FinalSlot
            label={t('Profit and Loss')}
            reportType={AnnualAuditReportType.ProfitAndLoss}
            finalName={final.profitAndLossTemplateName}
            workingName={working.profitAndLossTemplateName}
            templates={templates}
            lockedNames={lockedNames}
            onSelect={onTemplateSelected}
            saving={saving}
          />
          {pendingWorking.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              disabled={saving}
              onClick={lockWorkingTemplates}
              data-testid="lock-working-templates"
            >
              {pendingWorking.length === 1
                ? t('Lock working template')
                : t('Lock working templates')}
            </Button>
          )}
        </div>
      )}
    </BaseStepCard>
  );
}
