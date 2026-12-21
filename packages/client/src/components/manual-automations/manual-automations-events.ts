import {
  ManualAutomationStep,
  ManualAutomationStepState,
  type RunManualAutomationsMutation,
} from '../../gql/graphql.js';

export type ManualAutomationsRunEvent =
  RunManualAutomationsMutation['runManualAutomations']['events'][number];

type EventOf<T extends ManualAutomationsRunEvent['__typename']> = Extract<
  ManualAutomationsRunEvent,
  { __typename: T }
>;

export type FlaggedFee = EventOf<'ForeignFeeTransactionFlagged'>;
export type MergedCharges = EventOf<'ChargesMergedByReference'>;
export type FilledDebitDate = EventOf<'CreditcardDebitDateFilled'>;
export type DeelCharge = EventOf<'DeelChargeSynced'>;
export type AssignedCounterparty = EventOf<'TransferOrderCounterpartyAssigned'>;
export type FilledBusinessDetails = EventOf<'BusinessDetailsFilledFromTransferOrder'>;
export type BusinessDetailsOverride = EventOf<'BusinessDetailsOverrideProposed'>;

/** A step that has not reported any status yet is `PENDING`. */
export type AutomationStepView = {
  state: ManualAutomationStepState | 'PENDING';
  affectedCount: number | null;
  errors: readonly string[];
  /** What the step reports about its items that needs no action and is no failure */
  notes: readonly string[];
};

export type ManualAutomationsRunView = {
  steps: Record<ManualAutomationStep, AutomationStepView>;
  flaggedFees: FlaggedFee[];
  mergedCharges: MergedCharges[];
  /** SWIFT fee charges merged into the charges of their transfers */
  swiftMerges: MergedCharges[];
  /** Bank transfer fee charges merged into the charges of their transfers */
  transferFeeMerges: MergedCharges[];
  /** Securities withholding corrections gathered into one charge each */
  dividendCorrectionMerges: MergedCharges[];
  /** Invoice charges merged into the charges of the bank transfers that name them */
  transferDocumentMerges: MergedCharges[];
  /** Transactions that got their counterparty from the beneficiary of their bank transfer order */
  assignedCounterparties: AssignedCounterparty[];
  /** Businesses whose empty address, or placeholder country, was filled from a bank transfer order */
  filledBusinessDetails: FilledBusinessDetails[];
  /** Businesses whose own details differ from their bank transfer order's, waiting for a person */
  businessDetailsOverrides: BusinessDetailsOverride[];
  filledDebitDates: FilledDebitDate[];
  deelCharges: DeelCharge[];
  /** Bank transfer charges merged into the charges of the Deel payments they paid */
  deelPaymentMerges: MergedCharges[];
};

/** Steps in execution order, as the server runs them. */
export const AUTOMATION_STEPS = [
  ManualAutomationStep.FlagForeignFees,
  ManualAutomationStep.MergeChargesByReference,
  ManualAutomationStep.MergeSwiftCharges,
  ManualAutomationStep.MergeTransferFeeCharges,
  ManualAutomationStep.AssignTransferOrderCounterparties,
  ManualAutomationStep.MergeTransferOrderDocuments,
  ManualAutomationStep.FillBusinessDetailsFromTransferOrders,
  ManualAutomationStep.FillCreditcardDebitDates,
  ManualAutomationStep.MergeDividendCorrectionCharges,
  ManualAutomationStep.FetchDeelDocuments,
  ManualAutomationStep.MergeDeelPaymentCharges,
] as const;

const PENDING_STEP: AutomationStepView = {
  state: 'PENDING',
  affectedCount: null,
  errors: [],
  notes: [],
};

/** Folds the streamed events into the latest state of each step and the changes it made. */
export function groupAutomationEvents(
  events: readonly ManualAutomationsRunEvent[],
): ManualAutomationsRunView {
  const view: ManualAutomationsRunView = {
    steps: {
      [ManualAutomationStep.FlagForeignFees]: PENDING_STEP,
      [ManualAutomationStep.MergeChargesByReference]: PENDING_STEP,
      [ManualAutomationStep.MergeSwiftCharges]: PENDING_STEP,
      [ManualAutomationStep.MergeTransferFeeCharges]: PENDING_STEP,
      [ManualAutomationStep.AssignTransferOrderCounterparties]: PENDING_STEP,
      [ManualAutomationStep.MergeTransferOrderDocuments]: PENDING_STEP,
      [ManualAutomationStep.FillBusinessDetailsFromTransferOrders]: PENDING_STEP,
      [ManualAutomationStep.FillCreditcardDebitDates]: PENDING_STEP,
      [ManualAutomationStep.MergeDividendCorrectionCharges]: PENDING_STEP,
      [ManualAutomationStep.FetchDeelDocuments]: PENDING_STEP,
      [ManualAutomationStep.MergeDeelPaymentCharges]: PENDING_STEP,
    },
    flaggedFees: [],
    mergedCharges: [],
    swiftMerges: [],
    transferFeeMerges: [],
    dividendCorrectionMerges: [],
    transferDocumentMerges: [],
    assignedCounterparties: [],
    filledBusinessDetails: [],
    businessDetailsOverrides: [],
    filledDebitDates: [],
    deelCharges: [],
    deelPaymentMerges: [],
  };

  // The merge steps report a merge with the same event; it belongs to the step running at the time
  let runningStep: ManualAutomationStep | null = null;
  for (const event of events) {
    switch (event.__typename) {
      case 'ManualAutomationStepStatus':
        runningStep = event.state === ManualAutomationStepState.Running ? event.step : null;
        view.steps[event.step] = {
          state: event.state,
          affectedCount: event.affectedCount ?? null,
          errors: event.errors ?? [],
          notes: event.notes ?? [],
        };
        break;
      case 'ForeignFeeTransactionFlagged':
        view.flaggedFees.push(event);
        break;
      case 'ChargesMergedByReference':
        if (runningStep === ManualAutomationStep.MergeSwiftCharges) {
          view.swiftMerges.push(event);
        } else if (runningStep === ManualAutomationStep.MergeTransferFeeCharges) {
          view.transferFeeMerges.push(event);
        } else if (runningStep === ManualAutomationStep.MergeDividendCorrectionCharges) {
          view.dividendCorrectionMerges.push(event);
        } else if (runningStep === ManualAutomationStep.MergeTransferOrderDocuments) {
          view.transferDocumentMerges.push(event);
        } else if (runningStep === ManualAutomationStep.MergeDeelPaymentCharges) {
          view.deelPaymentMerges.push(event);
        } else {
          view.mergedCharges.push(event);
        }
        break;
      case 'TransferOrderCounterpartyAssigned':
        view.assignedCounterparties.push(event);
        break;
      case 'BusinessDetailsFilledFromTransferOrder':
        view.filledBusinessDetails.push(event);
        break;
      case 'BusinessDetailsOverrideProposed':
        view.businessDetailsOverrides.push(event);
        break;
      case 'CreditcardDebitDateFilled':
        view.filledDebitDates.push(event);
        break;
      case 'DeelChargeSynced':
        view.deelCharges.push(event);
        break;
    }
  }

  return view;
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

/**
 * One-line outcome of a run, e.g.
 * "3 charges merged · 5 fees flagged · 12 debit dates filled · 2 Deel charges pulled".
 */
export function summarizeAutomationEvents(events: readonly ManualAutomationsRunEvent[]): {
  failed: boolean;
  withErrors: boolean;
  description: string;
} {
  const {
    steps,
    flaggedFees,
    mergedCharges,
    swiftMerges,
    transferFeeMerges,
    transferDocumentMerges,
    dividendCorrectionMerges,
    assignedCounterparties,
    filledBusinessDetails,
    businessDetailsOverrides,
    filledDebitDates,
    deelCharges,
    deelPaymentMerges,
  } = groupAutomationEvents(events);
  const states = AUTOMATION_STEPS.map(step => steps[step].state);
  // count the charges that were folded into others, not the merge groups
  const mergedAwayCount = [
    ...mergedCharges,
    ...swiftMerges,
    ...transferFeeMerges,
    ...transferDocumentMerges,
    ...dividendCorrectionMerges,
    ...deelPaymentMerges,
  ].reduce((sum, merge) => sum + merge.mergedCharges.length, 0);

  return {
    failed: states.includes(ManualAutomationStepState.Failed),
    withErrors: states.includes(ManualAutomationStepState.CompletedWithErrors),
    description: [
      `${plural(mergedAwayCount, 'charge')} merged`,
      `${plural(flaggedFees.length, 'fee')} flagged`,
      // only a business that sends foreign transfers has these: no zero counts for the others
      ...(assignedCounterparties.length > 0
        ? [
            `${plural(assignedCounterparties.length, 'counterparty', 'counterparties')} set from transfer orders`,
          ]
        : []),
      ...(filledBusinessDetails.length > 0
        ? [
            `${plural(filledBusinessDetails.length, 'business address', 'business addresses')} filled`,
          ]
        : []),
      ...(businessDetailsOverrides.length > 0
        ? [
            `${plural(businessDetailsOverrides.length, 'business address', 'business addresses')} to review`,
          ]
        : []),
      `${plural(filledDebitDates.length, 'debit date')} filled`,
      // a business without Deel never ran the pull, so "0 pulled" would be misleading
      ...(steps[ManualAutomationStep.FetchDeelDocuments].state ===
      ManualAutomationStepState.NotConfigured
        ? []
        : [`${plural(deelCharges.length, 'Deel charge')} pulled`]),
    ].join(' · '),
  };
}
