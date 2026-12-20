import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { useQuery } from 'urql';
import { SortCodeSelect } from '@/components/common/inputs/sort-code-select.js';
import { useClassifyEntities } from '@/hooks/use-classify-entities.js';
import {
  AnnualAuditSortCodeChecksDocument,
  AnnualAuditSortCodeEntityKind,
  AnnualAuditStepStatus,
  type AnnualAuditSortCodeChecksQuery,
} from '../../../../../gql/graphql.js';
import { ROUTES } from '../../../../../router/routes.js';
import { Alert, AlertDescription, AlertTitle } from '../../../../ui/alert.js';
import { Badge } from '../../../../ui/badge.js';
import { Button } from '../../../../ui/button.js';
import { CardContent } from '../../../../ui/card.js';
import { Collapsible, CollapsibleContent } from '../../../../ui/collapsible.js';
import { Spinner } from '../../../../ui/spinner.js';
import { ApprovalControl, gqlStatusToStepStatus } from '../approval-control.js';
import { BaseStepCard, type BaseStepProps, type StepStatus } from '../step-base.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query AnnualAuditSortCodeChecks($ownerId: UUID!, $year: Int!) {
    annualAuditSortCodeChecks(ownerId: $ownerId, year: $year) {
      id
      missingSortCode {
        id
        name
        kind
        sortCode
      }
      missingIrsCode {
        id
        name
        kind
        sortCode
      }
    }
  }
`;

type CheckedEntity =
  AnnualAuditSortCodeChecksQuery['annualAuditSortCodeChecks']['missingSortCode'][number];

interface Step05aProps extends BaseStepProps {
  year: number;
  adminBusinessId?: string;
}

function entityHref(entity: CheckedEntity): string {
  return entity.kind === AnnualAuditSortCodeEntityKind.TaxCategory
    ? ROUTES.TAX_CATEGORIES.DETAIL(entity.id)
    : ROUTES.BUSINESSES.DETAIL(entity.id);
}

function kindLabel(entity: CheckedEntity): string {
  return entity.kind === AnnualAuditSortCodeEntityKind.TaxCategory ? 'Tax category' : 'Business';
}

/**
 * The status the data implies: done once every business and tax category in the year's ledger has
 * a sort code. A missing IRS code is reported but does not hold the step back.
 */
export function deriveSortCodeStepStatus({
  adminBusinessId,
  fetching,
  failed,
  missingSortCodeCount,
}: {
  adminBusinessId?: string;
  fetching: boolean;
  failed: boolean;
  missingSortCodeCount: number | undefined;
}): StepStatus {
  if (!adminBusinessId) return 'blocked';
  if (fetching && missingSortCodeCount === undefined) return 'loading';
  if (failed || missingSortCodeCount === undefined) return 'blocked';
  return missingSortCodeCount === 0 ? 'completed' : 'pending';
}

/**
 * The reports group the books by sort code and IRS code, so every tax category and business in
 * the audited year's ledger has to carry them before they are generated. The step lists the ones
 * with no sort code, each with a sort code picker and a link to its page, and is done when none is
 * left. The ones with a sort code but no IRS code are listed too, without holding the step back.
 * An accountant can still set the status by hand, with a note.
 */
export function Step05aValidateCodes({
  adminBusinessId,
  year,
  ...props
}: Step05aProps): ReactElement {
  const { id, onStatusChange, manualData } = props;
  const [isExpanded, setIsExpanded] = useState(true);
  const [overriddenStatus, setOverriddenStatus] = useState<StepStatus | undefined>(undefined);
  const [savingIds, setSavingIds] = useState<ReadonlySet<string>>(() => new Set());
  const { classify } = useClassifyEntities();

  const [{ data, fetching, error }, refetchChecks] = useQuery({
    query: AnnualAuditSortCodeChecksDocument,
    variables: { ownerId: adminBusinessId!, year },
    pause: !adminBusinessId,
  });

  const checks = data?.annualAuditSortCodeChecks;
  const missingSortCode = checks?.missingSortCode;
  const missingIrsCode = checks?.missingIrsCode ?? [];

  const status = deriveSortCodeStepStatus({
    adminBusinessId,
    fetching,
    failed: !!error,
    missingSortCodeCount: missingSortCode?.length,
  });

  const persistedStepRecord = useMemo(() => {
    if (!Array.isArray(manualData)) return undefined;
    return manualData.find(record => record.stepId === id);
  }, [manualData, id]);

  useEffect(() => {
    const persistedStatus = persistedStepRecord?.status;
    if (persistedStatus) {
      setOverriddenStatus(gqlStatusToStepStatus(persistedStatus as AnnualAuditStepStatus));
    }
  }, [persistedStepRecord]);

  const finalStatus = overriddenStatus ?? status;
  const statusMismatch = overriddenStatus && overriddenStatus !== status;

  useEffect(() => {
    onStatusChange?.(id, finalStatus);
  }, [finalStatus, onStatusChange, id]);

  const setSortCode = useCallback(
    async (entity: CheckedEntity, sortCode: number | null) => {
      if (sortCode == null) return;
      setSavingIds(previous => new Set(previous).add(entity.id));
      const isTaxCategory = entity.kind === AnnualAuditSortCodeEntityKind.TaxCategory;
      const result = await classify({
        field: 'sortCode',
        code: sortCode,
        businessIds: isTaxCategory ? [] : [entity.id],
        taxCategoryIds: isTaxCategory ? [entity.id] : [],
      });
      if (result.failedIds.length > 0) {
        toast.error('Error', {
          description: `The sort code of ${entity.name} was not saved: ${result.error ?? 'unknown error'}`,
        });
      }
      refetchChecks({ requestPolicy: 'network-only' });
      setSavingIds(previous => {
        const next = new Set(previous);
        next.delete(entity.id);
        return next;
      });
    },
    [classify, refetchChecks],
  );

  const reviewLinks = [
    { label: 'Review Tax Categories', href: ROUTES.TAX_CATEGORIES.USED_IN_YEAR(year) },
    { label: 'Review Businesses', href: ROUTES.BUSINESSES.FILTERED({ usedInYear: year }) },
    { label: 'Classification', href: ROUTES.CLASSIFICATION },
  ];

  return (
    <BaseStepCard
      {...props}
      status={finalStatus}
      statusIndicator={
        fetching ? (
          <Spinner />
        ) : (
          <>
            {missingSortCode && (
              <Badge variant={missingSortCode.length > 0 ? 'outline' : 'secondary'}>
                {missingSortCode.length} without a sort code
              </Badge>
            )}
            {statusMismatch && (
              <Badge variant="outline" className="text-xs border-blue-200 text-blue-700">
                Manual override
              </Badge>
            )}
          </>
        )
      }
      isExpanded={isExpanded}
      onToggleExpanded={() => setIsExpanded(previous => !previous)}
    >
      {adminBusinessId && (
        <Collapsible open={isExpanded}>
          <CollapsibleContent>
            <CardContent className="pt-0 border-t space-y-4">
              <p className="mt-3 text-xs text-muted-foreground">
                The businesses and tax categories that are an account of a ledger record of {year}.
                The annual reports group the books by sort code, so every one of them needs a sort
                code; the step is done when this list is empty.
              </p>

              {error && (
                <Alert variant="destructive">
                  <AlertTitle>The sort code check could not be loaded</AlertTitle>
                  <AlertDescription>{error.message}</AlertDescription>
                </Alert>
              )}

              {missingSortCode && (
                <section aria-label="Missing sort codes" className="space-y-2">
                  <h4 className="text-sm font-medium">
                    Without a sort code ({missingSortCode.length})
                  </h4>
                  {missingSortCode.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      Every business and tax category in the {year} ledger has a sort code.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {missingSortCode.map(entity => (
                        <li
                          key={entity.id}
                          data-entity-id={entity.id}
                          className="flex flex-wrap items-center justify-between gap-3 p-2 rounded-lg border bg-background"
                        >
                          <div className="flex items-center gap-2">
                            <a
                              href={entityHref(entity)}
                              target="_blank"
                              rel="noreferrer"
                              className="text-sm font-medium hover:underline"
                            >
                              {entity.name}
                            </a>
                            <Badge variant="secondary" className="text-xs">
                              {kindLabel(entity)}
                            </Badge>
                          </div>
                          <div className="flex items-center gap-2">
                            {savingIds.has(entity.id) && <Spinner />}
                            <SortCodeSelect
                              ownerId={adminBusinessId}
                              value={null}
                              placeholder="Set sort code"
                              disabled={savingIds.has(entity.id)}
                              triggerClassName="w-64"
                              onChange={sortCode => void setSortCode(entity, sortCode)}
                            />
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}

              {missingIrsCode.length > 0 && (
                <section aria-label="Missing IRS codes" className="space-y-2">
                  <h4 className="text-sm font-medium">
                    With a sort code but no IRS code ({missingIrsCode.length})
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    Neither the account nor its sort code has an IRS code, so the annual reports
                    leave its balance out. This does not hold the step back. Set a default IRS code
                    on the sort code, or an IRS code on the account itself.
                  </p>
                  <ul className="space-y-1">
                    {missingIrsCode.map(entity => (
                      <li key={entity.id} data-entity-id={entity.id} className="text-sm">
                        <a
                          href={entityHref(entity)}
                          target="_blank"
                          rel="noreferrer"
                          className="hover:underline"
                        >
                          {entity.name}
                        </a>{' '}
                        <span className="text-xs text-muted-foreground">
                          ({kindLabel(entity)}, sort code {entity.sortCode})
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <div className="flex flex-wrap items-center gap-3">
                {reviewLinks.map(link => (
                  <Button key={link.href} variant="outline" size="sm" asChild>
                    <a href={link.href} target="_blank" rel="noreferrer">
                      <ExternalLink size={16} className="mr-1.5" />
                      {link.label}
                    </a>
                  </Button>
                ))}
              </div>
            </CardContent>
            <div className="px-6 pb-4 pt-2 border-t">
              <ApprovalControl
                ownerId={adminBusinessId}
                year={year}
                stepId={id}
                initialStatus={
                  (persistedStepRecord?.status as AnnualAuditStepStatus | undefined) ?? undefined
                }
                initialNotes={persistedStepRecord?.notes ?? null}
                onSaved={savedStatus => setOverriddenStatus(savedStatus)}
              />
            </div>
          </CollapsibleContent>
        </Collapsible>
      )}
    </BaseStepCard>
  );
}
