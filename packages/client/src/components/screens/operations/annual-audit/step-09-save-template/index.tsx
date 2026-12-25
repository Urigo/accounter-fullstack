import { useCallback, useEffect, useMemo, type ReactElement } from 'react';
import { useSetAnnualAuditStep09Status } from '@/hooks/use-set-annual-audit-step09-status.js';
import { AnnualAuditReportType } from '../../../../../gql/schema-types.js';
import { t } from '../../../../../i18n/index.js';
import { Button } from '../../../../ui/button.js';
import { BaseStepCard, type BaseStepProps, type StepStatus } from '../step-base.js';
import { savedStep } from '../step-statuses.js';
import { selectableTemplateOptions, TemplateSelect } from '../template-select.js';
import {
  findStepEvidence,
  parseLockedTemplates,
  parseWorkingTemplates,
} from '../template-slots.js';
import { useReportTemplates } from '../use-report-templates.js';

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

export function Step09SaveTemplate(props: Step09Props): ReactElement {
  const { adminBusinessId, id, onStatusChange, year, savedSteps } = props;
  const { fetching: saving, setStep09Status } = useSetAnnualAuditStep09Status();
  const {
    templates,
    fetching: fetchingTemplates,
    refetch: refetchTemplates,
  } = useReportTemplates();

  // What this year actually locks, per report: a report not locked yet stays empty in its picker
  const final = useMemo(
    () => parseLockedTemplates(findStepEvidence(savedSteps, id)),
    [savedSteps, id],
  );
  // Working templates are picked in step 05
  const working = useMemo(
    () => parseWorkingTemplates(findStepEvidence(savedSteps, '5')),
    [savedSteps],
  );

  const savedStatus = savedStep(savedSteps, id).status;
  const bothLocked = !!final.balanceSheetTemplateName && !!final.profitAndLossTemplateName;

  let status: StepStatus = 'pending';
  if (!adminBusinessId) {
    status = 'blocked';
  } else if (fetchingTemplates || saving) {
    status = 'loading';
  } else if (savedStatus === 'completed' && bothLocked) {
    status = 'completed';
  } else if (savedStatus === 'in-progress') {
    status = 'in-progress';
  }

  // Report status changes to parent
  useEffect(() => {
    onStatusChange?.(id, status);
  }, [status, onStatusChange, id]);

  const lockedNames = useMemo(
    () => [final.balanceSheetTemplateName, final.profitAndLossTemplateName],
    [final],
  );

  const onTemplateSelected = useCallback(
    async (reportType: AnnualAuditReportType, templateName: string) => {
      if (!adminBusinessId) return;
      const saved = await setStep09Status({
        input: { ownerId: adminBusinessId, year, templateName, reportType },
      });
      // Locking changes which templates are selectable
      if (saved) void refetchTemplates();
    },
    [adminBusinessId, year, setStep09Status, refetchTemplates],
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
    if (savedAny) void refetchTemplates();
  }, [adminBusinessId, year, pendingWorking, setStep09Status, refetchTemplates]);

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
      {adminBusinessId && !fetchingTemplates && (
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
