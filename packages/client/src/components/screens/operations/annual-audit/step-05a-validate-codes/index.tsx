import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { useQuery } from 'urql';
import { SortCodeSelect } from '@/components/common/inputs/sort-code-select.js';
import { formatStringifyAmount } from '@/helpers/numbers.js';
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
      status
      missingSortCode {
        id
        name
        kind
        sortCode
        yearBalance
        closingBalance
        blocking
      }
      missingIrsCode {
        id
        name
        kind
        sortCode
        yearBalance
        closingBalance
        blocking
      }
      defaultTaxCategory {
        id
        taxCategoryId
        name
        ledgerRecordCount
        chargeIds
        yearBalance
        closingBalance
        blocking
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

/** How many of the default category's charges are linked one by one; its ledger page has all */
const DEFAULT_CATEGORY_CHARGE_LINKS = 20;

/**
 * The status the data implies, as the server decides it (`annualAuditSortCodeChecks.status`): done
 * when nothing blocks.
 */
export function deriveSortCodeStepStatus({
  adminBusinessId,
  fetching,
  failed,
  serverStatus,
}: {
  adminBusinessId?: string;
  fetching: boolean;
  failed: boolean;
  serverStatus: AnnualAuditStepStatus | undefined;
}): StepStatus {
  if (!adminBusinessId) return 'blocked';
  if (fetching && serverStatus === undefined) return 'loading';
  if (failed || serverStatus === undefined) return 'blocked';
  return serverStatus === AnnualAuditStepStatus.Completed ? 'completed' : 'pending';
}

/** Debits minus credits of the year, and up to its end (the balance form 6111 files) */
function Balances({
  yearBalance,
  closingBalance,
}: {
  yearBalance: number;
  closingBalance: number;
}): ReactElement {
  return (
    <span className="text-xs tabular-nums text-muted-foreground" title="Debits minus credits">
      Year {formatStringifyAmount(yearBalance)} · Closing {formatStringifyAmount(closingBalance)}
    </span>
  );
}

function BlockingBadge({ blocking }: { blocking: boolean }): ReactElement {
  return blocking ? (
    <Badge variant="destructive" className="text-xs">
      Blocks
    </Badge>
  ) : (
    <Badge variant="outline" className="text-xs">
      Warning
    </Badge>
  );
}

/**
 * The reports group the books by sort code and IRS code, so every tax category and business in
 * the audited year's ledger has to carry them before they are generated. The step lists:
 *
 * - the accounts with no sort code, each with a sort code picker and a link to its page (blocking);
 * - the accounts with a sort code but no IRS code the 6111 report can resolve (blocking when they
 *   have a year balance);
 * - the postings to the default ("not categorised") tax category, which is never offered a sort
 *   code: its charges need a real category (blocking when it has a year balance).
 *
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
  const defaultTaxCategory = checks?.defaultTaxCategory;

  const status = deriveSortCodeStepStatus({
    adminBusinessId,
    fetching,
    failed: !!error,
    serverStatus: checks?.status,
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
                The businesses and tax categories that are an account of a ledger record of {year},
                or carry a balance into its end, with their balance for the year and up to its end
                (debits minus credits). The annual reports group the books by sort code and IRS
                code; the step is done when nothing below blocks.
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
                            <Balances
                              yearBalance={entity.yearBalance}
                              closingBalance={entity.closingBalance}
                            />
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

              {defaultTaxCategory && (
                <section aria-label="Default tax category" className="space-y-2">
                  <h4 className="flex items-center gap-2 text-sm font-medium">
                    {defaultTaxCategory.ledgerRecordCount} ledger{' '}
                    {defaultTaxCategory.ledgerRecordCount === 1 ? 'record posts' : 'records post'}{' '}
                    to the default category
                    <BlockingBadge blocking={defaultTaxCategory.blocking} />
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    {defaultTaxCategory.name} is where a charge lands when it has no category, so it
                    gets no sort code: give these charges their real tax category instead.{' '}
                    {defaultTaxCategory.blocking
                      ? 'Its balance is not zero, so the step is not done.'
                      : 'Its postings net to zero; accept it only if it is a deliberate clearing account.'}{' '}
                    <Balances
                      yearBalance={defaultTaxCategory.yearBalance}
                      closingBalance={defaultTaxCategory.closingBalance}
                    />
                  </p>
                  <div className="flex flex-wrap gap-2 text-xs">
                    {defaultTaxCategory.chargeIds
                      .slice(0, DEFAULT_CATEGORY_CHARGE_LINKS)
                      .map((chargeId, index) => (
                        <a
                          key={chargeId}
                          href={ROUTES.CHARGES.DETAIL(chargeId)}
                          target="_blank"
                          rel="noreferrer"
                          className="hover:underline"
                        >
                          Charge {index + 1}
                        </a>
                      ))}
                    <a
                      href={ROUTES.TAX_CATEGORIES.DETAIL_LEDGER(defaultTaxCategory.taxCategoryId)}
                      target="_blank"
                      rel="noreferrer"
                      className="font-medium hover:underline"
                    >
                      {defaultTaxCategory.chargeIds.length > DEFAULT_CATEGORY_CHARGE_LINKS
                        ? `All ${defaultTaxCategory.chargeIds.length} charges in its ledger`
                        : 'Its ledger'}
                    </a>
                  </div>
                </section>
              )}

              {missingIrsCode.length > 0 && (
                <section aria-label="Missing IRS codes" className="space-y-2">
                  <h4 className="text-sm font-medium">
                    With a sort code but no IRS code ({missingIrsCode.length})
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    Neither the account nor its sort code has an IRS code, so form 6111 leaves its
                    closing balance out. An account with a closing balance holds the step back,
                    whether it had postings this year or not; one that closes at zero is a warning.
                    Set a default IRS code on the sort code, or an IRS code on the account itself.
                  </p>
                  <ul className="space-y-1">
                    {missingIrsCode.map(entity => (
                      <li
                        key={entity.id}
                        data-entity-id={entity.id}
                        className="flex flex-wrap items-center gap-2 text-sm"
                      >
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
                        <Balances
                          yearBalance={entity.yearBalance}
                          closingBalance={entity.closingBalance}
                        />
                        <BlockingBadge blocking={entity.blocking} />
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
