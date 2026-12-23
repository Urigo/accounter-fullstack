import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  PlusCircle,
} from 'lucide-react';
import { useQuery } from 'urql';
import { useAssignYearEndFinancialCharge } from '@/hooks/use-assign-year-end-financial-charge.js';
import {
  FinancialChargeEnum,
  useGenerateFinancialCharge,
} from '@/hooks/use-generate-financial-charge.js';
import { ROUTES } from '@/router/routes.js';
import {
  AnnualAuditStepStatus,
  AnnualFinancialChargesDocument,
  AnnualSecuritiesFairValueChargeStatusDocument,
  YearEndFinancialChargeKind,
  type AnnualFinancialChargesQuery,
} from '../../../../../gql/graphql.js';
import type { TimelessDateString } from '../../../../../helpers/dates.js';
import { t } from '../../../../../i18n/index.js';
import { SUPPRESS_ERROR_TOAST_CONTEXT } from '../../../../../providers/urql-error-handler.js';
import { SecuritiesFairValueChargeStatusAlert } from '../../../../charges/securities-fair-value-charge-status.js';
import {
  CHARGE_EXPLANATIONS,
  ChargeExplanationSection,
  useYearEndChargesContext,
  YEAR_END_CHARGE_LABELS,
  type ExplainedChargeKey,
} from '../../../../charges/year-end-charge-explanations.js';
import { Badge } from '../../../../ui/badge.js';
import { Button } from '../../../../ui/button.js';
import { CardContent } from '../../../../ui/card.js';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../../../../ui/collapsible.js';
import { ApprovalControl, gqlStatusToStepStatus } from '../approval-control.js';
import { BaseStepCard, type BaseStepProps, type StepStatus } from '../step-base.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query AnnualFinancialCharges($ownerId: UUID, $year: TimelessDate!) {
    annualFinancialCharges(ownerId: $ownerId, year: $year) {
      id
      revaluationCharge {
        id
      }
      taxExpensesCharge {
        id
      }
      depreciationCharge {
        id
      }
      recoveryReserveCharge {
        id
      }
      vacationReserveCharge {
        id
      }
      bankDepositsRevaluationCharge {
        id
      }
      securitiesFairValueCharge {
        id
      }
      securitiesFairValueChargeRequired
      unassignedCharges {
        id
        kind
        charges {
          id
          userDescription
        }
      }
    }
  }
`;

// The securities fair value charge checked against the current holdings and 31/12 prices. A query
// of its own: it measures every holding, so it is not repeated when another charge is generated,
// and a failure in it leaves the other charges' state alone
// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query AnnualSecuritiesFairValueChargeStatus($ownerId: UUID, $year: TimelessDate!) {
    annualFinancialCharges(ownerId: $ownerId, year: $year) {
      id
      securitiesFairValueCharge {
        id
      }
      securitiesFairValueChargeStatus {
        id
        upToDate
        final
        ...SecuritiesFairValueChargeStatusFields
      }
    }
  }
`;

interface Step04Props extends BaseStepProps {
  year: number;
  adminBusinessId?: string;
}

type ChargeKey = ExplainedChargeKey;

/** The slot each kind fills, to place the charges waiting to be assigned to it */
const SLOT_OF_KIND: Record<YearEndFinancialChargeKind, ChargeKey> = {
  [YearEndFinancialChargeKind.Revaluation]: 'revaluationCharge',
  [YearEndFinancialChargeKind.BankDepositsRevaluation]: 'bankDepositsRevaluationCharge',
  [YearEndFinancialChargeKind.TaxExpenses]: 'taxExpensesCharge',
  [YearEndFinancialChargeKind.Depreciation]: 'depreciationCharge',
  [YearEndFinancialChargeKind.RecoveryReserve]: 'recoveryReserveCharge',
  [YearEndFinancialChargeKind.VacationReserve]: 'vacationReserveCharge',
  [YearEndFinancialChargeKind.SecuritiesFairValue]: 'securitiesFairValueCharge',
};

type ChargeState = {
  exists: boolean;
  required: boolean;
  unassigned: readonly unknown[];
  /** The booked charge no longer matches the current data (securities fair value only) */
  outOfDate: boolean;
  /** The booked charge is not known to be final: out of date, incomplete or not checked yet */
  notFinal: boolean;
  /** Its check against the current data is running */
  checking: boolean;
};

/** Each slot's kind, as `assignYearEndFinancialCharge` names it */
const KIND_OF_SLOT = Object.fromEntries(
  Object.entries(SLOT_OF_KIND).map(([kind, slot]) => [slot, kind]),
) as Record<ChargeKey, YearEndFinancialChargeKind>;

interface ChargeItem {
  key: ChargeKey;
  label: string;
  generateType: FinancialChargeEnum;
  /**
   * Whether the year's step needs the charge: always, never, or as the year's charges answer
   * (a securities fair value charge is needed once the business set up its tax categories)
   */
  required: boolean | ((charges: AnnualFinancialChargesQuery['annualFinancialCharges']) => boolean);
}

const CHARGE_ITEMS: ChargeItem[] = [
  {
    key: 'revaluationCharge',
    label: YEAR_END_CHARGE_LABELS.revaluationCharge,
    generateType: FinancialChargeEnum.Revaluation,
    required: true,
  },
  {
    key: 'taxExpensesCharge',
    label: YEAR_END_CHARGE_LABELS.taxExpensesCharge,
    generateType: FinancialChargeEnum.TaxExpenses,
    required: true,
  },
  {
    key: 'securitiesFairValueCharge',
    label: YEAR_END_CHARGE_LABELS.securitiesFairValueCharge,
    generateType: FinancialChargeEnum.SecuritiesFairValue,
    required: charges => charges.securitiesFairValueChargeRequired,
  },
  {
    key: 'bankDepositsRevaluationCharge',
    label: YEAR_END_CHARGE_LABELS.bankDepositsRevaluationCharge,
    generateType: FinancialChargeEnum.BankDeposits,
    required: false,
  },
  {
    key: 'depreciationCharge',
    label: YEAR_END_CHARGE_LABELS.depreciationCharge,
    generateType: FinancialChargeEnum.Depreciation,
    required: false,
  },
  {
    key: 'recoveryReserveCharge',
    label: YEAR_END_CHARGE_LABELS.recoveryReserveCharge,
    generateType: FinancialChargeEnum.RecoveryReserve,
    required: false,
  },
  {
    key: 'vacationReserveCharge',
    label: YEAR_END_CHARGE_LABELS.vacationReserveCharge,
    generateType: FinancialChargeEnum.VacationReserve,
    required: false,
  },
];

export function Step04FinancialCharges(props: Step04Props) {
  const [status, setStatus] = useState<StepStatus>('loading');
  const [isExpanded, setIsExpanded] = useState(false);
  const [overriddenStatus, setOverriddenStatus] = useState<StepStatus | undefined>(undefined);
  const { adminBusinessId, id, onStatusChange, year } = props;
  const yearEndDate = `${year}-12-31` as TimelessDateString;
  const { fetching: generatingCharge, generateFinancialCharge } = useGenerateFinancialCharge();
  const { fetching: assigningCharge, assignYearEndFinancialCharge } =
    useAssignYearEndFinancialCharge();

  const [{ data, fetching, error }, refetchFinancialCharges] = useQuery({
    query: AnnualFinancialChargesDocument,
    variables: {
      ownerId: adminBusinessId,
      year: yearEndDate,
    },
  });

  const securitiesChargeId = data?.annualFinancialCharges.securitiesFairValueCharge?.id;
  const [
    { data: fairValueData, fetching: fairValueFetching, error: fairValueError },
    refetchFairValueStatus,
  ] = useQuery({
    query: AnnualSecuritiesFairValueChargeStatusDocument,
    variables: { ownerId: adminBusinessId, year: yearEndDate },
    pause: !securitiesChargeId,
    context: SUPPRESS_ERROR_TOAST_CONTEXT,
  });
  const refreshFairValueStatus = useCallback(
    () => refetchFairValueStatus({ requestPolicy: 'network-only' }),
    [refetchFairValueStatus],
  );
  // the status read for the charge the step shows, not one from before it was replaced
  const fairValueChecked =
    !!securitiesChargeId &&
    fairValueData?.annualFinancialCharges.securitiesFairValueCharge?.id === securitiesChargeId;
  const fairValueStatus = fairValueChecked
    ? fairValueData?.annualFinancialCharges.securitiesFairValueChargeStatus
    : undefined;
  const fairValueChecking = !!securitiesChargeId && !fairValueChecked && !fairValueError;
  useEffect(() => {
    // another charge filled the slot since the status was read: read it again
    if (
      securitiesChargeId &&
      fairValueData &&
      !fairValueChecked &&
      !fairValueFetching &&
      !fairValueError
    ) {
      refreshFairValueStatus();
    }
  }, [
    fairValueChecked,
    fairValueData,
    fairValueError,
    fairValueFetching,
    refreshFairValueStatus,
    securitiesChargeId,
  ]);

  // the tax categories and businesses the charges book to, for their explanations. A query of its
  // own: a role that fails to load must not block the step's status
  const { adminContext } = useYearEndChargesContext(adminBusinessId);

  const explanationContext = useMemo(
    () => (adminBusinessId ? { ownerId: adminBusinessId, year, adminContext } : undefined),
    [adminBusinessId, adminContext, year],
  );

  // the charges whose details are shown; all collapsed at first
  const [openCharges, setOpenCharges] = useState<ReadonlySet<ChargeKey>>(() => new Set());
  const setChargeOpen = useCallback((key: ChargeKey, open: boolean) => {
    setOpenCharges(previous => {
      const next = new Set(previous);
      if (open) {
        next.add(key);
      } else {
        next.delete(key);
      }
      return next;
    });
  }, []);

  const persistedStepRecord = useMemo(() => {
    if (!Array.isArray(props.manualData)) return undefined;
    return props.manualData.find(record => record.stepId === id);
  }, [props.manualData, id]);

  const persistedManualStatus = useMemo<StepStatus | undefined>(() => {
    const persistedStatus = persistedStepRecord?.status;
    if (!persistedStatus) return undefined;
    return gqlStatusToStepStatus(persistedStatus as AnnualAuditStepStatus);
  }, [persistedStepRecord]);

  const persistedManualNotes = persistedStepRecord?.notes ?? null;

  // Apply persisted override if it exists
  useEffect(() => {
    if (persistedManualStatus) {
      setOverriddenStatus(persistedManualStatus);
    }
  }, [persistedManualStatus]);

  // Report status changes to parent
  useEffect(() => {
    const finalStatus = overriddenStatus ?? status;
    if (onStatusChange) {
      onStatusChange(id, finalStatus);
    }
  }, [status, overriddenStatus, onStatusChange, id]);

  const chargeRows = useMemo(() => {
    const result = data?.annualFinancialCharges;

    return CHARGE_ITEMS.map(item => {
      const chargeId = result?.[item.key]?.id;
      // charges that look like the slot's charge but are not assigned to it: the slot is empty
      const unassigned =
        result?.unassignedCharges.find(slot => SLOT_OF_KIND[slot.kind] === item.key)?.charges ?? [];
      // only the securities fair value charge is checked against the current data: its holdings
      // and 31/12 prices often change after it is generated. Until the check answers, or when it
      // fails, the charge is not taken as final
      const checked = item.key === 'securitiesFairValueCharge' && !!chargeId;
      return {
        ...item,
        required:
          typeof item.required === 'function' ? !!result && item.required(result) : item.required,
        chargeId,
        exists: !!chargeId,
        unassigned,
        outOfDate: checked && !!fairValueStatus && !fairValueStatus.upToDate,
        notFinal: checked && !fairValueStatus?.final,
        checking: checked && fairValueChecking,
      };
    });
  }, [data, fairValueChecking, fairValueStatus]);

  useEffect(() => {
    if (!adminBusinessId) {
      setStatus('blocked');
      return;
    }

    if (fetching || generatingCharge || assigningCharge || fairValueChecking) {
      setStatus('loading');
      return;
    }

    if (error || !data?.annualFinancialCharges) {
      setStatus('blocked');
      return;
    }

    const requiredRows = chargeRows.filter(item => item.required);
    // a charge that is out of date, or leaves out a holding with no price, is not done
    const requiredCompleted = requiredRows.filter(item => item.exists && !item.notFinal).length;
    // a charge waiting to be assigned leaves the step open, required slot or not
    const hasUnassigned = chargeRows.some(item => item.unassigned.length > 0);

    if (requiredCompleted === requiredRows.length && !hasUnassigned) {
      setStatus('completed');
    } else if (requiredCompleted > 0 || hasUnassigned) {
      setStatus('in-progress');
    } else {
      setStatus('pending');
    }
  }, [
    adminBusinessId,
    assigningCharge,
    chargeRows,
    data,
    error,
    fairValueChecking,
    fetching,
    generatingCharge,
  ]);

  const onGenerateClicked = useCallback(
    async (type: FinancialChargeEnum) => {
      if (!adminBusinessId) {
        return;
      }
      // true also when the server refused it as already existing (stale data, another tab or
      // user): the refetch then shows the existing charge in place of the Generate button
      const chargeExists = await generateFinancialCharge({
        type,
        ownerId: adminBusinessId,
        date: yearEndDate,
      });

      if (chargeExists) {
        await refetchFinancialCharges();
      }
    },
    [adminBusinessId, generateFinancialCharge, refetchFinancialCharges, yearEndDate],
  );

  const onAssignClicked = useCallback(
    async (key: ChargeKey, chargeId: string) => {
      const assigned = await assignYearEndFinancialCharge({
        chargeId,
        kind: KIND_OF_SLOT[key],
        date: yearEndDate,
      });
      if (assigned) {
        await refetchFinancialCharges();
      }
    },
    [assignYearEndFinancialCharge, refetchFinancialCharges, yearEndDate],
  );

  const getChargeStatusIcon = (item: ChargeState) => {
    // candidates of an empty slot, or duplicates of a filled one: either way not done
    if (item.checking) {
      return <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />;
    }
    if (item.unassigned.length > 0 || (item.exists && item.notFinal)) {
      return <AlertCircle className="h-4 w-4 text-orange-600" />;
    }
    if (item.exists) {
      return <CheckCircle2 className="h-4 w-4 text-green-600" />;
    }
    if (item.required) {
      return <AlertCircle className="h-4 w-4 text-orange-600" />;
    }
    return <AlertCircle className="h-4 w-4 text-gray-400" />;
  };

  const getChargeBadge = (item: ChargeState) => {
    if (item.unassigned.length > 0) {
      return <Badge variant="outline">{item.exists ? 'Duplicates' : 'Not assigned'}</Badge>;
    }
    if (item.exists && item.outOfDate) {
      return <Badge variant="destructive">{t('Out of date')}</Badge>;
    }
    if (item.exists && item.notFinal && !item.checking) {
      return <Badge variant="outline">{t('Incomplete')}</Badge>;
    }
    if (item.exists) {
      return <Badge variant="default">{t('Exists')}</Badge>;
    }
    if (item.required) {
      return <Badge variant="outline">{t('Missing')}</Badge>;
    }
    return <Badge variant="secondary">{t('Optional')}</Badge>;
  };
  const finalStatus = overriddenStatus ?? status;
  const statusMismatch = overriddenStatus && overriddenStatus !== status;

  return (
    <BaseStepCard
      {...props}
      status={finalStatus}
      statusIndicator={
        fetching ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : statusMismatch ? (
          <Badge variant="outline" className="text-xs border-blue-200 text-blue-700">
            {t('Manual override')}
          </Badge>
        ) : undefined
      }
      isExpanded={isExpanded}
      onToggleExpanded={() => setIsExpanded(prev => !prev)}
    >
      {adminBusinessId && (
        <Collapsible open={isExpanded}>
          <CollapsibleContent>
            <CardContent className="pt-0 border-t">
              <p className="mt-3 text-xs text-muted-foreground">
                {t(
                  'Each charge is booked on 31/12 of the year, and its ledger also includes any misc expenses added to it. Open a charge to see how it is calculated and what it books to.',
                )}
              </p>
              <div className="space-y-2 mt-2">
                {chargeRows.map(item => {
                  const open = openCharges.has(item.key);
                  return (
                    <Collapsible
                      key={item.key}
                      open={open}
                      onOpenChange={value => setChargeOpen(item.key, value)}
                      className="p-3 rounded-lg border bg-background"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <CollapsibleTrigger asChild>
                          <button
                            type="button"
                            className="flex items-center gap-2 text-start rounded-sm hover:text-foreground/80"
                            aria-label={
                              open
                                ? t('Hide how the {label} is calculated', { label: item.label })
                                : t('Show how the {label} is calculated', { label: item.label })
                            }
                          >
                            {open ? (
                              <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                            ) : (
                              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground rtl:rotate-180" />
                            )}
                            {getChargeStatusIcon(item)}
                            <span className="text-sm font-medium">{item.label}</span>
                            {getChargeBadge(item)}
                          </button>
                        </CollapsibleTrigger>

                        {item.exists && item.chargeId ? (
                          <Button variant="outline" size="sm" asChild>
                            <a href={ROUTES.CHARGES.DETAIL(item.chargeId)}>{t('View')}</a>
                          </Button>
                        ) : item.unassigned.length > 0 ? null : (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => onGenerateClicked(item.generateType)}
                            disabled={generatingCharge || status === 'loading'}
                          >
                            <PlusCircle className="h-4 w-4 me-1" />
                            {t('Generate')}
                          </Button>
                        )}
                      </div>

                      {item.unassigned.length > 0 && (
                        <div className="pt-2 pl-6 space-y-1">
                          <p className="text-xs text-orange-700">
                            {item.exists
                              ? `${item.unassigned.length === 1 ? 'Another charge books' : `${item.unassigned.length} other charges book`} this year's ${item.label.toLowerCase()} too. Delete ${item.unassigned.length === 1 ? 'it' : 'them'}: the charge above stays.`
                              : item.unassigned.length === 1
                                ? "This charge looks like the year's charge, but is not assigned to the slot. Assign it to complete the slot."
                                : `${item.unassigned.length} charges look like the year's charge. Assign the one to keep, then delete the others.`}
                          </p>
                          {item.unassigned.map(charge => (
                            <div
                              key={charge.id}
                              className="flex items-center justify-between gap-2 text-xs"
                            >
                              <span className="truncate">
                                {charge.userDescription ?? charge.id}
                              </span>
                              <div className="flex shrink-0 gap-1">
                                <Button variant="outline" size="sm" asChild>
                                  <a href={ROUTES.CHARGES.DETAIL(charge.id)}>View</a>
                                </Button>
                                {!item.exists && (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => onAssignClicked(item.key, charge.id)}
                                    disabled={assigningCharge || status === 'loading'}
                                  >
                                    Assign
                                  </Button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {item.key === 'securitiesFairValueCharge' &&
                        item.chargeId &&
                        (fairValueStatus ? (
                          <div className="pt-2">
                            <SecuritiesFairValueChargeStatusAlert
                              status={fairValueStatus}
                              chargeId={item.chargeId}
                              year={year}
                              onRegenerated={refreshFairValueStatus}
                            />
                          </div>
                        ) : fairValueError ? (
                          <div className="pt-2 ps-6 flex items-center gap-2 text-xs text-orange-700">
                            <span>
                              {t(
                                'Could not check whether the securities fair value charge is up to date: {message}',
                                { message: fairValueError.message },
                              )}
                            </span>
                            <Button variant="outline" size="sm" onClick={refreshFairValueStatus}>
                              {t('Check again')}
                            </Button>
                          </div>
                        ) : null)}

                      <CollapsibleContent>
                        {explanationContext && (
                          <div className="pt-2 ps-6">
                            <ChargeExplanationSection
                              explanation={CHARGE_EXPLANATIONS[item.key](explanationContext)}
                            />
                          </div>
                        )}
                      </CollapsibleContent>
                    </Collapsible>
                  );
                })}
              </div>
            </CardContent>
            {adminBusinessId && (
              <div className="px-6 pb-4 pt-2 border-t">
                <ApprovalControl
                  ownerId={adminBusinessId}
                  year={year}
                  stepId={id}
                  initialStatus={
                    (persistedStepRecord?.status as AnnualAuditStepStatus | undefined) ?? undefined
                  }
                  initialNotes={persistedManualNotes}
                  onSaved={status => setOverriddenStatus(status)}
                />
              </div>
            )}
          </CollapsibleContent>
        </Collapsible>
      )}
    </BaseStepCard>
  );
}
