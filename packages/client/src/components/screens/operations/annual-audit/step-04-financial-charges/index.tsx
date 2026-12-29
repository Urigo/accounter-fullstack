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
import { useRegenerateLedgerRecords } from '@/hooks/use-regenerate-ledger-records.js';
import { serverText } from '@/i18n/server-text.js';
import { ROUTES } from '@/router/routes.js';
import {
  AnnualAuditStepStatus,
  AnnualFinancialChargesDocument,
  AnnualFinancialChargeSlotsDocument,
  AnnualSecuritiesFairValueChargeStatusDocument,
  YearEndFinancialChargeKind,
  YearEndFinancialChargeStatus,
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
import { StepDetails } from '../step-details.js';
import {
  EstimatedYearEndInputs,
  MissingYearEndInputs,
  useYearEndInputs,
  YearEndInputsList,
} from './year-end-inputs.js';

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
        locked
        ...SecuritiesFairValueChargeStatusFields
      }
    }
  }
`;

// Where each charge stands, judged by its ledger against a fresh generation. A query of its own: it
// generates the ledger of every charge, so the list shows before it answers. The securities fair
// value slot is left out: its own status query above measures the same, with more to say
// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query AnnualFinancialChargeSlots(
    $ownerId: UUID
    $year: TimelessDate!
    $kinds: [YearEndFinancialChargeKind!]
  ) {
    annualFinancialCharges(ownerId: $ownerId, year: $year) {
      id
      slots(kinds: $kinds) {
        id
        kind
        charge {
          id
        }
        status
        locked
        differsByRoundingOnly
        generatedWithErrors
        failureReasons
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

/**
 * Where an existing charge stands, by its ledger against a fresh generation:
 * - `done`: the stored ledger is what would be generated now
 * - `stale`: it differs, and regenerating brings it up to date
 * - `locked-differs`: it differs and the year is locked, so a regeneration would post corrections
 *   after the lock date; the step does not offer it
 * - `failed`: generating the ledger fails
 * - `unchecked`: not compared (another business's charge, or the check itself failed)
 * - `checking`: the comparison is running
 */
export type LedgerState = 'done' | 'stale' | 'locked-differs' | 'failed' | 'unchecked' | 'checking';

type ChargeState = {
  exists: boolean;
  required: boolean;
  unassigned: readonly unknown[];
  /** Where the charge's ledger stands; `null` without a charge, and for the securities fair value */
  ledger: LedgerState | null;
  /** The booked charge no longer matches the current data (securities fair value only) */
  outOfDate: boolean;
  /** Out of date in a locked year, where it cannot be regenerated (securities fair value only) */
  lockedOutOfDate: boolean;
  /** Its ledger failed with records: generated and stored, but with errors */
  generatedWithErrors: boolean;
  /** The booked charge is not known to be final: out of date, incomplete or not checked yet */
  notFinal: boolean;
  /** A required input is missing, so the charge cannot be generated */
  inputsMissing: boolean;
  /** The period has not ended, so the charge is an estimate and not final */
  estimate: boolean;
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

/** The kinds whose ledger the slots query checks: all but the securities fair value */
const SLOT_KINDS = Object.values(YearEndFinancialChargeKind).filter(
  kind => kind !== YearEndFinancialChargeKind.SecuritiesFairValue,
);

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
  const { adminBusinessId, id, onStatusChange, year, refetchManualData } = props;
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

  const { fetching: regenerating, regenerateLedgerRecords } = useRegenerateLedgerRecords();
  const slotsVariables = useMemo(
    () => ({ ownerId: adminBusinessId, year: yearEndDate, kinds: SLOT_KINDS }),
    [adminBusinessId, yearEndDate],
  );
  const [{ data: slotsData, fetching: slotsFetching, error: slotsError }, refetchSlotsQuery] =
    useQuery({
      query: AnnualFinancialChargeSlotsDocument,
      variables: slotsVariables,
      pause: !adminBusinessId,
      context: SUPPRESS_ERROR_TOAST_CONTEXT,
    });
  const refetchSlots = useCallback(
    () => refetchSlotsQuery({ requestPolicy: 'network-only' }),
    [refetchSlotsQuery],
  );

  const {
    byKind: inputsByKind,
    checking: inputsChecking,
    error: inputsError,
    refetch: refetchInputs,
  } = useYearEndInputs(adminBusinessId, yearEndDate);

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
      // the slot's status counts only when it was read for the charge the step shows
      const slot = slotsData?.annualFinancialCharges.slots.find(
        candidate => SLOT_OF_KIND[candidate.kind] === item.key,
      );
      const slotRead = !!chargeId && slot?.charge?.id === chargeId;
      let ledger: LedgerState | null = null;
      if (chargeId && !checked) {
        if (slotsFetching) {
          ledger = 'checking';
        } else if (!slot || !slotRead) {
          ledger = slotsError || slotsData ? 'unchecked' : 'checking';
        } else if (slot.status === YearEndFinancialChargeStatus.Done) {
          ledger = 'done';
        } else if (slot.status === YearEndFinancialChargeStatus.Stale) {
          ledger = slot.locked ? 'locked-differs' : 'stale';
        } else if (slot.status === YearEndFinancialChargeStatus.Failed) {
          ledger = 'failed';
        } else {
          ledger = 'unchecked';
        }
      }
      const inputs = inputsByKind.get(KIND_OF_SLOT[item.key]);
      return {
        ...item,
        inputs: inputs?.inputs ?? [],
        // a required input is missing: the server refuses to generate the charge
        inputsMissing: !!inputs?.blocked,
        estimate: !!inputs?.estimate,
        required:
          typeof item.required === 'function' ? !!result && item.required(result) : item.required,
        chargeId,
        exists: !!chargeId,
        unassigned,
        ledger,
        locked: !!slotRead && !!slot?.locked,
        failureReasons: slotRead ? (slot?.failureReasons ?? []) : [],
        // failed with a ledger: generated and stored, but with errors, so incomplete
        generatedWithErrors: ledger === 'failed' && !!slot?.generatedWithErrors,
        // the securities fair value charge of a locked year no longer matches the current data
        lockedOutOfDate:
          checked && !!fairValueStatus && !fairValueStatus.upToDate && fairValueStatus.locked,
        // a locked ledger a fresh generation differs from by rounding alone: done, and said
        roundingOnly: ledger === 'done' && !!slot?.differsByRoundingOnly,
        outOfDate: checked && !!fairValueStatus && !fairValueStatus.upToDate,
        notFinal: checked && !fairValueStatus?.final,
        checking: checked && fairValueChecking,
      };
    });
  }, [
    data,
    fairValueChecking,
    fairValueStatus,
    inputsByKind,
    slotsData,
    slotsError,
    slotsFetching,
  ]);

  const ledgersChecking = chargeRows.some(item => item.ledger === 'checking');
  // the charges of a locked year whose ledger differs: the approval that accepts them says so
  const lockedDiffering = useMemo(
    () =>
      chargeRows
        .filter(item => item.ledger === 'locked-differs' || item.lockedOutOfDate)
        .map(item => item.label),
    [chargeRows],
  );
  // the charges of a locked year whose ledger cannot be generated at all, or only with errors
  const lockedFailing = useMemo(
    () =>
      chargeRows.filter(item => item.ledger === 'failed' && item.locked).map(item => item.label),
    [chargeRows],
  );
  // another charge whose ledger is not settled: the tax expenses are computed from them all
  const othersUnfinished = chargeRows.some(
    item =>
      item.key !== 'taxExpensesCharge' &&
      (item.ledger === 'stale' ||
        item.ledger === 'failed' ||
        item.ledger === 'locked-differs' ||
        item.outOfDate),
  );
  // the charges that are only an estimate so far: approving the step now says so too
  const estimates = useMemo(
    () => chargeRows.filter(item => item.exists && item.estimate).map(item => item.label),
    [chargeRows],
  );
  const completionNote =
    [
      estimates.length > 0
        ? t('Estimates, as the year had not ended: {charges}.', { charges: estimates.join(', ') })
        : null,
      lockedDiffering.length > 0
        ? t('The locked ledger differs from a fresh generation of: {charges}.', {
            charges: lockedDiffering.join(', '),
          })
        : null,
      lockedFailing.length > 0
        ? t('A fresh generation of the locked ledger fails or reports errors for: {charges}.', {
            charges: lockedFailing.join(', '),
          })
        : null,
    ]
      .filter(Boolean)
      .join(' ') || null;
  // an approval given before the charges were checked would record none of the above
  const approvalBlockedReason =
    ledgersChecking || fairValueChecking
      ? t(
          'The charges are still being checked: wait for the check before marking the step as done.',
        )
      : null;

  useEffect(() => {
    if (!adminBusinessId) {
      setStatus('blocked');
      return;
    }

    if (
      fetching ||
      generatingCharge ||
      assigningCharge ||
      regenerating ||
      fairValueChecking ||
      inputsChecking ||
      ledgersChecking
    ) {
      setStatus('loading');
      return;
    }

    if (error || !data?.annualFinancialCharges) {
      setStatus('blocked');
      return;
    }

    // a charge is done by its ledger, not by existing: one that is out of date, failed, not
    // checked, leaves out a holding with no price, lacks a required input or is an estimate is not
    const isDone = (item: (typeof chargeRows)[number]) =>
      item.exists &&
      !item.notFinal &&
      !item.inputsMissing &&
      !item.estimate &&
      (item.ledger === null || item.ledger === 'done');
    const requiredRows = chargeRows.filter(item => item.required);
    const requiredCompleted = requiredRows.filter(isDone).length;
    // an optional charge that exists has to be done too
    const hasUnfinished = chargeRows.some(item => item.exists && !isDone(item));
    // a charge waiting to be assigned leaves the step open, required slot or not
    const hasUnassigned = chargeRows.some(item => item.unassigned.length > 0);

    if (
      requiredCompleted === requiredRows.length &&
      !hasUnfinished &&
      !hasUnassigned &&
      !inputsError
    ) {
      setStatus('completed');
    } else if (chargeRows.some(item => item.exists) || hasUnassigned) {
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
    inputsChecking,
    inputsError,
    ledgersChecking,
    regenerating,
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
        // a new charge changes what the others are computed from (the tax expenses, above all)
        refetchSlots();
      }
      // also when it was refused: an input may have gone missing since the list was read
      refetchInputs();
    },
    [
      adminBusinessId,
      generateFinancialCharge,
      refetchFinancialCharges,
      refetchInputs,
      refetchSlots,
      yearEndDate,
    ],
  );

  const onRegenerateClicked = useCallback(
    async (chargeId: string) => {
      const results = await regenerateLedgerRecords([chargeId]);
      if (results) {
        // every charge is read again: one charge's ledger feeds the others'
        refetchSlots();
      }
      refetchInputs();
    },
    [refetchInputs, refetchSlots, regenerateLedgerRecords],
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
        refetchSlots();
        refetchInputs();
      }
    },
    [
      assignYearEndFinancialCharge,
      refetchFinancialCharges,
      refetchInputs,
      refetchSlots,
      yearEndDate,
    ],
  );

  const getChargeStatusIcon = (item: ChargeState) => {
    // candidates of an empty slot, or duplicates of a filled one: either way not done
    if (item.checking || item.ledger === 'checking') {
      return <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />;
    }
    if (
      item.unassigned.length > 0 ||
      (item.exists && (item.notFinal || item.inputsMissing || item.estimate)) ||
      (item.ledger !== null && item.ledger !== 'done')
    ) {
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
    if (item.exists && item.lockedOutOfDate) {
      return <Badge variant="destructive">{t('Differs from the locked ledger')}</Badge>;
    }
    if (item.exists && item.outOfDate) {
      return <Badge variant="destructive">{t('Out of date')}</Badge>;
    }
    if (
      item.exists &&
      item.estimate &&
      !item.checking &&
      !item.inputsMissing &&
      (item.ledger === null || item.ledger === 'done')
    ) {
      return <Badge variant="outline">{t('Estimate')}</Badge>;
    }
    if (item.exists && item.notFinal && !item.checking) {
      return <Badge variant="outline">{t('Incomplete')}</Badge>;
    }
    if (item.exists && item.inputsMissing && (item.ledger === null || item.ledger === 'done')) {
      return <Badge variant="outline">{t('Inputs missing')}</Badge>;
    }
    switch (item.ledger) {
      case 'checking':
        return <Badge variant="outline">{t('Checking')}</Badge>;
      case 'stale':
        return <Badge variant="destructive">{t('Out of date')}</Badge>;
      case 'locked-differs':
        return <Badge variant="destructive">{t('Differs from the locked ledger')}</Badge>;
      case 'failed':
        return (
          <Badge variant="destructive">
            {item.generatedWithErrors ? t('Generated with errors') : t('Failed')}
          </Badge>
        );
      case 'unchecked':
        return <Badge variant="outline">{t('Not checked')}</Badge>;
      case 'done':
        return <Badge variant="default">{t('Up to date')}</Badge>;
      default:
        break;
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

  // The step card and this form show what was read with the page: read it again
  const onApprovalSaved = useCallback(
    (savedStatus: StepStatus) => {
      setOverriddenStatus(savedStatus);
      refetchManualData?.();
    },
    [refetchManualData],
  );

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
          <StepDetails open={isExpanded}>
            <CardContent className="pt-0 border-t">
              <p className="mt-3 text-xs text-muted-foreground">
                {t(
                  'Each charge is booked on 31/12 of the year, and its ledger also includes any misc expenses added to it. Open a charge to see how it is calculated and what it books to.',
                )}
              </p>
              {chargeRows.some(item => item.estimate) && (
                <p className="mt-2 text-xs text-amber-800">
                  {t(
                    '{year} has not ended, so a charge generated now is an estimate: what is only known at the end of the year is taken at its latest known value. Regenerate the charges after the year ends; until then the step stays open.',
                    { year },
                  )}
                </p>
              )}
              {inputsError && (
                <div className="mt-2 flex items-center gap-2 text-xs text-orange-700">
                  <span>
                    {t('Could not check what the charges are computed from: {message}', {
                      message: serverText(inputsError.message),
                    })}
                  </span>
                  <Button variant="outline" size="sm" onClick={refetchInputs}>
                    {t('Check again')}
                  </Button>
                </div>
              )}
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
                          <div className="flex shrink-0 gap-1">
                            {/* never for a locked year: there a regeneration posts corrections
                                after the lock date, which is not this step's to do */}
                            {(item.ledger === 'stale' ||
                              (item.ledger === 'failed' && !item.locked)) && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => onRegenerateClicked(item.chargeId!)}
                                disabled={
                                  regenerating || item.inputsMissing || status === 'loading'
                                }
                              >
                                {t('Regenerate')}
                              </Button>
                            )}
                            <Button variant="outline" size="sm" asChild>
                              <a href={ROUTES.CHARGES.DETAIL(item.chargeId)}>{t('View')}</a>
                            </Button>
                          </div>
                        ) : item.unassigned.length > 0 ? null : (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => onGenerateClicked(item.generateType)}
                            disabled={
                              generatingCharge || item.inputsMissing || status === 'loading'
                            }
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

                      <MissingYearEndInputs
                        inputs={item.inputs}
                        year={year}
                        onCheckAgain={refetchInputs}
                      />
                      <EstimatedYearEndInputs inputs={item.inputs} year={year} />
                      {item.roundingOnly && (
                        <p
                          className="pt-2 ps-6 text-xs text-muted-foreground"
                          data-testid={`rounding-only-${item.key}`}
                        >
                          {t('The locked ledger differs by rounding only.')}
                        </p>
                      )}
                      {item.ledger === 'stale' && (
                        <p className="pt-2 ps-6 text-xs text-orange-700">
                          {t(
                            'The stored ledger of this charge is not what would be generated now: the data it is computed from changed. Regenerate it to bring it up to date.',
                          )}
                        </p>
                      )}
                      {item.ledger === 'locked-differs' && (
                        <p className="pt-2 ps-6 text-xs text-orange-700">
                          {t(
                            'The year is locked, and the stored ledger of this charge is not what would be generated now. Its locked records cannot change: regenerating it would post the difference as new records on the day after the lock date. Open the charge to see the difference. To accept the year as it was reported, approve the step below; the approval note will record the difference.',
                          )}
                        </p>
                      )}
                      {item.ledger === 'failed' && (
                        <div className="pt-2 ps-6 text-xs text-orange-700">
                          <p>
                            {item.generatedWithErrors
                              ? t(
                                  'The ledger of this charge is generated with errors, so it is incomplete:',
                                )
                              : t('The ledger of this charge could not be generated:')}
                          </p>
                          <ul className="list-disc ps-4">
                            {item.failureReasons.map(reason => (
                              <li key={reason}>{serverText(reason)}</li>
                            ))}
                          </ul>
                          {item.locked && (
                            <p className="pt-1">
                              {t(
                                'The year is locked, so the ledger of this charge is not regenerated from here. To accept the year as it was reported, approve the step below; the approval note will record this.',
                              )}
                            </p>
                          )}
                        </div>
                      )}
                      {item.ledger === 'unchecked' && (
                        <div className="pt-2 ps-6 flex items-center gap-2 text-xs text-orange-700">
                          <span>
                            {slotsError
                              ? t('Could not check the ledger of this charge: {message}', {
                                  message: slotsError.message,
                                })
                              : t(
                                  'The ledger of this charge was not checked. If it belongs to another business than the one you work in, switch to that business.',
                                )}
                          </span>
                          <Button variant="outline" size="sm" onClick={refetchSlots}>
                            {t('Check again')}
                          </Button>
                        </div>
                      )}
                      {item.key === 'taxExpensesCharge' && item.exists && othersUnfinished && (
                        <p className="pt-2 ps-6 text-xs text-muted-foreground">
                          {t(
                            'The tax expenses are computed from the ledgers of the other charges, so this charge is checked again once they are up to date.',
                          )}
                        </p>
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
                        <div className="pt-2 ps-6">
                          <YearEndInputsList inputs={item.inputs} year={year} />
                        </div>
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
                  completionNote={completionNote}
                  completionBlockedReason={approvalBlockedReason}
                  onSaved={onApprovalSaved}
                />
              </div>
            )}
          </StepDetails>
        </Collapsible>
      )}
    </BaseStepCard>
  );
}
