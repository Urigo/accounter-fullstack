import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { AlertCircle, AlertTriangle, Building2, ExternalLink, Info } from 'lucide-react';
import { graphql } from 'react-relay';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible.js';
import type { AnnualAuditSetupArea, AnnualAuditSetupSeverity } from '@/gql/schema-types.js';
import { requestErrorMessage } from '@/helpers/response-error.js';
import { t } from '../../../../../i18n/index.js';
import { serverText } from '../../../../../i18n/server-text.js';
import type { Step00CompanySetupQuery } from '../../../../../relay/__generated__/Step00CompanySetupQuery.graphql.js';
import { useSectionQuery } from '../../../../../relay/section-query.js';
import { Badge } from '../../../../ui/badge.js';
import { Spinner } from '../../../../ui/spinner.js';
import { BaseStepCard, type BaseStepProps, type StepStatus } from '../step-base.js';
import { SETUP_TARGET_LABELS, setupTargetHref } from './setup-links.js';

const setupChecksQuery = graphql`
  query Step00CompanySetupQuery($ownerId: UUID!, $year: Int!) {
    annualAuditSetupChecks(ownerId: $ownerId, year: $year) {
      id
      status
      items {
        id
        checkId
        area
        severity
        message
        target
        details
      }
    }
  }
`;

type SetupCheck = Step00CompanySetupQuery['response']['annualAuditSetupChecks']['items'][number];

/** The areas in the order the forms need them, each with its heading. */
export const SETUP_AREAS: ReadonlyArray<{ area: AnnualAuditSetupArea; label: string }> = [
  { area: 'IDENTITY', label: t('Company identity') },
  { area: 'REPRESENTATIVE', label: t('Tax representative') },
  { area: 'YEARLY_IDS', label: t('Yearly tax IDs') },
  { area: 'PROFILE_1214', label: t('Form 1214 profile') },
  { area: 'REGIMES', label: t('Tax rate and incentive regimes') },
  { area: 'SHAREHOLDERS', label: t('Shareholders') },
  { area: 'FORM_973', label: t('Form 973') },
  { area: 'FORM_901A', label: t('Form 901א') },
];

const SEVERITY_RANK: Record<AnnualAuditSetupSeverity, number> = { ERROR: 0, WARNING: 1, INFO: 2 };

export interface SetupAreaGroup {
  area: AnnualAuditSetupArea;
  label: string;
  items: SetupCheck[];
}

/**
 * The checks grouped by area: areas with errors first, then with warnings, then the rest, each in
 * the order of {@link SETUP_AREAS}; within an area errors first. Empty areas are left out.
 */
export function groupSetupChecks(items: readonly SetupCheck[]): SetupAreaGroup[] {
  const groups = SETUP_AREAS.map(({ area, label }) => ({
    area,
    label,
    items: items
      .filter(item => item.area === area)
      .toSorted((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]),
  })).filter(group => group.items.length > 0);
  const worst = (group: SetupAreaGroup) => SEVERITY_RANK[group.items[0].severity];
  return groups
    .map((group, index) => ({ group, index }))
    .sort((a, b) => worst(a.group) - worst(b.group) || a.index - b.index)
    .map(({ group }) => group);
}

function SeverityIcon({ severity }: { severity: AnnualAuditSetupSeverity }): ReactElement {
  switch (severity) {
    case 'ERROR':
      return <AlertCircle className="h-4 w-4 shrink-0 text-red-600" aria-label={t('Error')} />;
    case 'WARNING':
      return (
        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" aria-label={t('Warning')} />
      );
    case 'INFO':
      return <Info className="h-4 w-4 shrink-0 text-gray-400" aria-label={t('Note')} />;
  }
}

function SetupCheckRow({
  check,
  year,
  ownerId,
}: {
  check: SetupCheck;
  year: number;
  ownerId: string;
}): ReactElement {
  const href = setupTargetHref(check.target, { year, ownerId });
  return (
    <li className="flex items-start gap-2 py-1.5" data-check-id={check.checkId}>
      <SeverityIcon severity={check.severity} />
      <div className="flex-1 text-sm">
        <span>{serverText(check.message)}</span>
        {check.details.length > 0 && (
          <ul className="mt-1 list-disc ps-5 text-xs text-muted-foreground">
            {check.details.map(detail => (
              <li key={detail}>{serverText(detail)}</li>
            ))}
          </ul>
        )}
      </div>
      {href && (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="flex shrink-0 items-center gap-1 text-xs text-blue-700 underline underline-offset-2"
        >
          <ExternalLink className="h-3 w-3" />
          {SETUP_TARGET_LABELS[check.target]}
        </a>
      )}
    </li>
  );
}

interface Step00Props extends BaseStepProps {
  year: number;
  adminBusinessId?: string;
  /** Told what the checks say when form 901א is not required, for the form's own step to show */
  onForm901aNote?: (note: string | null) => void;
}

/** Not a fact to fix: the step where form 901א is produced shows it instead (`onForm901aNote`). */
const FORM_901A_NOT_REQUIRED = 'form901a.notRequired';

/**
 * Step 0: the company and year facts the annual forms (1214, 1342, 6111, 901א, 973) share. Lists
 * every fact that is missing, invalid or inconsistent for the audited year (computed by the server,
 * `annualAuditSetupChecks`), grouped by area, each with a link to where it is edited. The step is
 * completed when no check is an error; warnings and notes do not hold it back.
 */
export function Step00CompanySetup({
  year,
  adminBusinessId,
  onForm901aNote,
  ...props
}: Step00Props): ReactElement {
  const { id, onStatusChange } = props;
  // `quiet`: the step shows a failure itself
  const [{ data, fetching, error }, recheck] = useSectionQuery<Step00CompanySetupQuery>(
    setupChecksQuery,
    { ownerId: adminBusinessId ?? '', year },
    { pause: !adminBusinessId, quiet: true },
  );
  const [isExpanded, setIsExpanded] = useState(true);

  const result = data?.annualAuditSetupChecks;
  const status: StepStatus = fetching
    ? 'loading'
    : result?.status === 'COMPLETED'
      ? 'completed'
      : 'pending';

  useEffect(() => {
    onStatusChange?.(id, status);
  }, [id, status, onStatusChange]);

  const form901aNote =
    result?.items.find(item => item.checkId === FORM_901A_NOT_REQUIRED)?.message ?? null;
  useEffect(() => {
    onForm901aNote?.(form901aNote);
  }, [form901aNote, onForm901aNote]);

  const groups = useMemo(
    () =>
      groupSetupChecks(
        (result?.items ?? []).filter(item => item.checkId !== FORM_901A_NOT_REQUIRED),
      ),
    [result],
  );
  const counts = useMemo(() => {
    const items = result?.items ?? [];
    return {
      errors: items.filter(item => item.severity === 'ERROR').length,
      warnings: items.filter(item => item.severity === 'WARNING').length,
    };
  }, [result]);

  return (
    <BaseStepCard
      {...props}
      status={status}
      icon={<Building2 className="h-4 w-4" />}
      statusIndicator={
        fetching ? (
          <Spinner />
        ) : result ? (
          <div className="flex gap-1">
            {counts.errors > 0 && (
              <Badge variant="destructive" className="text-xs">
                {counts.errors === 1 ? t('1 error') : t('{count} errors', { count: counts.errors })}
              </Badge>
            )}
            {counts.warnings > 0 && (
              <Badge variant="outline" className="text-xs border-amber-300 text-amber-800">
                {counts.warnings === 1
                  ? t('1 warning')
                  : t('{count} warnings', { count: counts.warnings })}
              </Badge>
            )}
          </div>
        ) : undefined
      }
      actions={[
        {
          label: t('Recheck'),
          onClick: () => void recheck(),
          disabled: fetching || !adminBusinessId,
        },
      ]}
      isExpanded={isExpanded}
      onToggleExpanded={() => setIsExpanded(prev => !prev)}
    >
      <Collapsible open={isExpanded}>
        <CollapsibleContent>
          <div className="px-6 pb-4 pt-2 border-t space-y-4">
            {error && (
              <Alert variant="destructive">
                <AlertTitle>{t('Could not check the company and year setup')}</AlertTitle>
                <AlertDescription>{requestErrorMessage(error)}</AlertDescription>
              </Alert>
            )}
            {result && counts.errors === 0 && counts.warnings === 0 && (
              <p className="text-sm text-green-700">
                {t('Every company and year fact the annual forms need is in place.')}
              </p>
            )}
            {adminBusinessId &&
              groups.map(group => (
                <section key={group.area} aria-label={group.label}>
                  <h4 className="text-sm font-semibold">{group.label}</h4>
                  <ul className="divide-y">
                    {group.items.map(check => (
                      <SetupCheckRow
                        key={check.id}
                        check={check}
                        year={year}
                        ownerId={adminBusinessId}
                      />
                    ))}
                  </ul>
                </section>
              ))}
            {fetching && !result && (
              <div className="flex items-center justify-center gap-2 py-2 text-sm text-muted-foreground">
                <Spinner /> {t('Checking the company and year setup…')}
              </div>
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </BaseStepCard>
  );
}
