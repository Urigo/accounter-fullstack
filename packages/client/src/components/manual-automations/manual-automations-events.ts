import {
  ManualAutomationStep,
  ManualAutomationStepState,
  type RunManualAutomationsMutation,
} from '../../gql/graphql.js';
import { t } from '../../i18n/index.js';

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
export type OwnTransferCounterparty = EventOf<'OwnTransferCounterpartySet'>;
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
  /** Bank deposits merged into the Payoneer withdrawals they came from */
  ownTransferMerges: MergedCharges[];
  /** Sides of transfers between own accounts that got their counterparty without a merge */
  ownTransferCounterparties: OwnTransferCounterparty[];
  /** Incoming payments merged into the charges of the invoices they name */
  invoicePaymentMerges: MergedCharges[];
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
  ManualAutomationStep.MergeOwnAccountTransfers,
  ManualAutomationStep.MergeInvoicePayments,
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
      [ManualAutomationStep.MergeOwnAccountTransfers]: PENDING_STEP,
      [ManualAutomationStep.MergeInvoicePayments]: PENDING_STEP,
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
    ownTransferMerges: [],
    ownTransferCounterparties: [],
    invoicePaymentMerges: [],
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
        } else if (runningStep === ManualAutomationStep.MergeOwnAccountTransfers) {
          view.ownTransferMerges.push(event);
        } else if (runningStep === ManualAutomationStep.MergeInvoicePayments) {
          view.invoicePaymentMerges.push(event);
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
      case 'OwnTransferCounterpartySet':
        view.ownTransferCounterparties.push(event);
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

/** Picks the sentence for the count; each is translated as a whole, since the noun changes. */
function pick(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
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
    ownTransferMerges,
    ownTransferCounterparties,
    invoicePaymentMerges,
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
    ...ownTransferMerges,
    ...invoicePaymentMerges,
    ...transferDocumentMerges,
    ...dividendCorrectionMerges,
    ...deelPaymentMerges,
  ].reduce((sum, merge) => sum + merge.mergedCharges.length, 0);

  return {
    failed: states.includes(ManualAutomationStepState.Failed),
    withErrors: states.includes(ManualAutomationStepState.CompletedWithErrors),
    description: [
      pick(
        mergedAwayCount,
        t('1 charge merged'),
        t('{count} charges merged', { count: mergedAwayCount }),
      ),
      pick(
        flaggedFees.length,
        t('1 fee flagged'),
        t('{count} fees flagged', { count: flaggedFees.length }),
      ),
      // only a business that sends foreign transfers has these: no zero counts for the others
      ...(ownTransferCounterparties.length > 0
        ? [
            pick(
              ownTransferCounterparties.length,
              t('1 counterparty set on transfers between your accounts'),
              t('{count} counterparties set on transfers between your accounts', {
                count: ownTransferCounterparties.length,
              }),
            ),
          ]
        : []),
      ...(assignedCounterparties.length > 0
        ? [
            pick(
              assignedCounterparties.length,
              t('1 counterparty set from transfer orders'),
              t('{count} counterparties set from transfer orders', {
                count: assignedCounterparties.length,
              }),
            ),
          ]
        : []),
      ...(filledBusinessDetails.length > 0
        ? [
            pick(
              filledBusinessDetails.length,
              t('1 business address filled'),
              t('{count} business addresses filled', { count: filledBusinessDetails.length }),
            ),
          ]
        : []),
      ...(businessDetailsOverrides.length > 0
        ? [
            pick(
              businessDetailsOverrides.length,
              t('1 business address to review'),
              t('{count} business addresses to review', { count: businessDetailsOverrides.length }),
            ),
          ]
        : []),
      pick(
        filledDebitDates.length,
        t('1 debit date filled'),
        t('{count} debit dates filled', { count: filledDebitDates.length }),
      ),
      // a business without Deel never ran the pull, so "0 pulled" would be misleading
      ...(steps[ManualAutomationStep.FetchDeelDocuments].state ===
      ManualAutomationStepState.NotConfigured
        ? []
        : [
            pick(
              deelCharges.length,
              t('1 Deel charge pulled'),
              t('{count} Deel charges pulled', { count: deelCharges.length }),
            ),
          ]),
    ].join(' · '),
  };
}
