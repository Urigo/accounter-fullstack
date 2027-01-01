import { useEffect, useMemo, type ReactElement } from 'react';
import { formatLongDate, type TimelessDateString } from '../../../../../helpers/dates.js';
import { t } from '../../../../../i18n/index.js';
import { ROUTES } from '../../../../../router/routes.js';
import { type BaseStepProps } from '../step-base.js';
import { StepWithLink } from '../step-with-link.js';
import { findStepEvidence } from '../template-slots.js';

interface Step10Props extends BaseStepProps {
  year: number;
  adminBusinessId?: string;
  /** Reads the saved steps again */
  refetchSavedSteps?: () => Promise<void>;
}

/** When the year-end trial balance was last exported, as step 10's evidence has it. */
export function parseLastExport(evidence: string | null): Date | null {
  if (!evidence) return null;
  try {
    const { lastExportedAt } = JSON.parse(evidence) as { lastExportedAt?: unknown };
    const date = typeof lastExportedAt === 'string' ? new Date(lastExportedAt) : null;
    return date && !Number.isNaN(date.getTime()) ? date : null;
  } catch {
    return null;
  }
}

export function Step10ExportTrialBalance({
  adminBusinessId,
  year,
  refetchSavedSteps,
  ...props
}: Step10Props): ReactElement {
  const fromDate = `${year}-01-01` as TimelessDateString;
  const toDate = `${year}-12-31` as TimelessDateString;

  // A 1 January from date makes the report show opening and closing balances: balance-sheet
  // accounts carry their balance forward, profit and loss accounts open at zero.
  const trialBalanceHref = useMemo(
    () =>
      ROUTES.REPORTS.TRIAL_BALANCE({
        fromDate,
        toDate,
        ownerIds: adminBusinessId ? [adminBusinessId] : undefined,
      }),
    [fromDate, toDate, adminBusinessId],
  );

  const lastExport = useMemo(
    () => parseLastExport(findStepEvidence(props.savedSteps, '10')),
    [props.savedSteps],
  );

  // The report opens in a browser tab of its own: coming back from it may bring a new export date.
  useEffect(() => {
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') {
        void refetchSavedSteps?.();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refetchSavedSteps]);

  return (
    <StepWithLink
      {...props}
      stepId="10"
      adminBusinessId={adminBusinessId}
      year={year}
      description={t(
        "Download the year-end trial balance CSV (opening balance, the year's debit and credit, closing balance per account) for future validations",
      )}
      links={[{ label: t('Open Trial Balance Report'), href: trialBalanceHref }]}
      footer={
        <p className="text-sm text-muted-foreground" data-testid="last-trial-balance-export">
          {lastExport
            ? t('Last exported on {date}', { date: formatLongDate(lastExport) })
            : t('No export recorded yet')}
        </p>
      }
    />
  );
}
