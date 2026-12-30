import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type {
  ManualAutomationStep,
  ManualAutomationStepState,
  ManualAutomationStepStatus,
  MergedChargeSnapshot,
  TransferOrderMatchReason,
} from '../../../__generated__/types.js';
import { SecurityTradeType } from '../../../shared/enums.js';
import { formatFinancialAmount } from '../../../shared/helpers/amount.js';
import { countryCodeFromName } from '../../../shared/helpers/country-codes.js';
import {
  addDaysToTimelessDate,
  minTimelessDate,
  utcDateToTimelessDate,
} from '../../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { degradeChargesAccountantApproval } from '../../accountant-approval/helpers/degrade-charges.helper.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import {
  chargesEmptiedByMove,
  deleteChargesIfEmpty,
} from '../../charges/helpers/delete-empty-charges.helper.js';
import { mergeChargesExecutor } from '../../charges/helpers/merge-charges.helper.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';
import { syncDeelDocuments } from '../../deel/helpers/sync-deel-documents.helper.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { CASH_SETTLEMENT_WINDOW_DAYS } from '../../foreign-securities/helpers/match-security-executions.helper.js';
import {
  pairIncomeCorrections,
  postingDate,
} from '../../foreign-securities/helpers/security-cancellations.helper.js';
import { ForeignSecuritiesProvider } from '../../foreign-securities/providers/foreign-securities.provider.js';
import { findChargesWithFrozenRecords } from '../../ledger/helpers/ledger-lock.js';
import { ProviderCredentialsProvider } from '../../provider-credentials/providers/provider-credentials.provider.js';
import { ChargeTagsProvider } from '../../tags/providers/charge-tags.provider.js';
import {
  matchBusinessByBeneficiary,
  withBusiness,
} from '../../transactions/helpers/beneficiary-matching.helper.js';
import type { OwnTransfer } from '../../transactions/helpers/own-transfer.helper.js';
import { OwnTransfersProvider } from '../../transactions/providers/own-transfers.provider.js';
import { TransactionsProvider } from '../../transactions/providers/transactions.provider.js';
import { TransferOrdersProvider } from '../../transactions/providers/transfer-orders.provider.js';
import { ManualAutomationsProvider } from '../providers/manual-automations.provider.js';
import type { IGetReferenceMergeCandidatesResult } from '../types.js';
import {
  addressFingerprint,
  planBusinessDetailsFromTransferOrder,
  type BusinessAddressDetails,
} from './business-details-from-transfer-order.helper.js';
import { loadDeelPaymentMergeCandidates } from './load-deel-payment-candidates.helper.js';
import {
  buildMergeChargesByTransactionReferencePlan,
  type MergeChargePlan,
  type TransactionCounterparty,
} from './merge-charges-by-reference.helper.js';
import { buildDeelPaymentMergePlans } from './merge-deel-payments.helper.js';
import {
  buildDividendCorrectionPlans,
  type DividendCorrectionPlan,
} from './merge-dividend-correction-charges.helper.js';
import { buildInvoicePaymentMergePlans } from './merge-invoice-payments.helper.js';
import { buildOwnTransferPlans, type EqualTransferPlans } from './merge-own-transfers.helper.js';
import { buildSwiftMergePlans } from './merge-swift-charges.helper.js';
import { buildTransferFeeMergePlans } from './merge-transfer-fee-charges.helper.js';
import { buildTransferOrderDocumentMergePlans } from './merge-transfer-order-documents.helper.js';
import type { TransferCharge } from './pair-equal-transfers.helper.js';

export type ManualAutomationEventProto =
  | ({ __typename: 'ManualAutomationStepStatus' } & ManualAutomationStepStatus)
  | { __typename: 'ForeignFeeTransactionFlagged'; transaction: string }
  | {
      __typename: 'ChargesMergedByReference';
      reference: string;
      baseCharge: IGetChargesByIdsResult;
      mergedCharges: MergedChargeSnapshot[];
    }
  | { __typename: 'OwnTransferCounterpartySet'; transaction: string; counterparty: string }
  | { __typename: 'CreditcardDebitDateFilled'; transaction: string; debitDate: TimelessDateString }
  | {
      __typename: 'DeelChargeSynced';
      charge: IGetChargesByIdsResult;
      isNew: boolean;
      invoiceCount: number;
    }
  | {
      __typename: 'TransferOrderCounterpartyAssigned';
      transaction: string;
      counterparty: string;
      beneficiaryName: string;
      reason: TransferOrderMatchReason;
    }
  | {
      __typename: 'BusinessDetailsFilledFromTransferOrder';
      business: string;
      address: string | null;
      city: string | null;
      zipCode: string | null;
      country: string | null;
    }
  | {
      __typename: 'BusinessDetailsOverrideProposed';
      business: string;
      ownerId: string;
      current: BusinessAddressDetails;
      proposed: BusinessAddressDetails;
    };

/** The fields of a merged charge's transactions that its snapshot is built from. */
type SnapshotTransaction = Pick<
  IGetReferenceMergeCandidatesResult,
  'charge_id' | 'event_date' | 'currency' | 'amount' | 'source_description'
>;

type StepOutcome = {
  affectedCount: number;
  errors: string[];
  /** What a person should know about the step's items, which needs no action and is no failure */
  notes?: string[];
  /** Overrides the end state, which otherwise follows from `errors` */
  state?: Extract<ManualAutomationStepState, 'NOT_CONFIGURED'>;
};

type StepRunner = (
  injector: Injector,
  ownerId: string,
) => AsyncGenerator<ManualAutomationEventProto, StepOutcome, undefined>;

function stepStatus(
  step: ManualAutomationStep,
  state: ManualAutomationStepState,
  outcome?: Partial<StepOutcome>,
): ManualAutomationEventProto {
  return {
    __typename: 'ManualAutomationStepStatus',
    step,
    state,
    affectedCount: outcome?.affectedCount ?? null,
    errors: outcome?.errors?.length ? outcome.errors : null,
    notes: outcome?.notes?.length ? outcome.notes : null,
  };
}

/**
 * A cause whose message is written for users: a `GraphQLError`, or a plain `Error` thrown by our
 * own helpers. Subclasses (pg's `DatabaseError`, `ZodError`, `TypeError`, …) carry internals such
 * as table and constraint names or raw validation dumps, so they stay in the server logs.
 */
function isDisplayableCause(error: unknown): error is Error {
  return (
    error instanceof GraphQLError ||
    (error instanceof Error && Object.getPrototypeOf(error) === Error.prototype)
  );
}

/**
 * The error's message, followed by the message of its deepest displayable cause: wrapping helpers
 * (e.g. "Error fetching Deel invoices") keep the useful detail in the cause. The walk stops at the
 * first cause that isn't displayable; the full error is logged by the caller.
 */
function errorMessage(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'Unknown error';
  }
  let shownCause: Error | null = null;
  let current: Error = error;
  while (isDisplayableCause(current.cause)) {
    shownCause = current.cause;
    current = current.cause;
  }
  return shownCause ? `${error.message}: ${shownCause.message}` : error.message;
}

/**
 * Runs the manual automation steps in order, yielding a status event when each step starts and ends, and
 * an event for every change a step makes. A failed step skips the steps after it; a step that
 * completes with item-level errors, or that is not configured for the business, does not.
 */
export async function* runManualAutomations(
  injector: Injector,
  ownerId: string,
): AsyncGenerator<ManualAutomationEventProto, void, undefined> {
  const steps: [ManualAutomationStep, StepRunner][] = [
    ['FLAG_FOREIGN_FEES', flagForeignFees],
    ['MERGE_CHARGES_BY_REFERENCE', mergeChargesByReference],
    ['MERGE_SWIFT_CHARGES', mergeSwiftCharges],
    // after the merge by reference, which takes the fees that share their transfer's reference
    ['MERGE_TRANSFER_FEE_CHARGES', mergeTransferFeeCharges],
    // after the fee merges: a deposit fits its withdrawal once its fee is in its charge
    ['MERGE_OWN_ACCOUNT_TRANSFERS', mergeOwnAccountTransfers],
    ['MERGE_INVOICE_PAYMENTS', mergeInvoicePayments],
    ['ASSIGN_TRANSFER_ORDER_COUNTERPARTIES', assignTransferOrderCounterparties],
    // after the assignment, so the invoices are checked against the counterparty it set
    ['MERGE_TRANSFER_ORDER_DOCUMENTS', mergeTransferOrderDocuments],
    // after the assignment, so the businesses it just matched get their details too
    ['FILL_BUSINESS_DETAILS_FROM_TRANSFER_ORDERS', fillBusinessDetailsFromTransferOrders],
    ['FILL_CREDITCARD_DEBIT_DATES', fillCreditcardDebitDates],
    // after the merge by reference, which may already have put parts of a correction together.
    // Placed after the general fix-ups, so a failure in this securities-only step never skips them
    ['MERGE_DIVIDEND_CORRECTION_CHARGES', mergeDividendCorrectionCharges],
    // the Deel steps come after the fix-ups, so a Deel failure (API, credentials, unknown
    // contract) never blocks them
    ['FETCH_DEEL_DOCUMENTS', fetchDeelDocuments],
    // after the pull, so the receipts it files are matched in the same run. A failed pull skips it
    ['MERGE_DEEL_PAYMENT_CHARGES', mergeDeelPaymentCharges],
  ];

  let failed = false;
  for (const [step, run] of steps) {
    if (failed) {
      yield stepStatus(step, 'SKIPPED');
      continue;
    }

    yield stepStatus(step, 'RUNNING');
    try {
      const outcome = yield* run(injector, ownerId);
      yield stepStatus(
        step,
        outcome.state ?? (outcome.errors.length ? 'COMPLETED_WITH_ERRORS' : 'SUCCEEDED'),
        outcome,
      );
    } catch (error) {
      failed = true;
      console.error(`Manual automation step ${step} failed:`, error);
      yield stepStatus(step, 'FAILED', { errors: [errorMessage(error)] });
    }
  }
}

async function* flagForeignFees(
  injector: Injector,
  ownerId: string,
): AsyncGenerator<ManualAutomationEventProto, StepOutcome, undefined> {
  const flagged = await injector
    .get(ManualAutomationsProvider)
    .flagForeignFeeTransactions({ ownerId });
  const transactionsProvider = injector.get(TransactionsProvider);
  for (const { id } of flagged) {
    transactionsProvider.transactionByIdLoader.clear(id);
    yield { __typename: 'ForeignFeeTransactionFlagged', transaction: id };
  }
  return { affectedCount: flagged.length, errors: [] };
}

async function* mergeChargesByReference(
  injector: Injector,
  ownerId: string,
): AsyncGenerator<ManualAutomationEventProto, StepOutcome, undefined> {
  const { candidates, chargeById, plans, errors } = await loadReferenceMergePlans(
    injector,
    ownerId,
  );
  return yield* executeMergePlans(injector, plans, candidates, chargeById, errors);
}

/** Merges each charge that holds only a SWIFT fee into the charge of its transfer. */
async function* mergeSwiftCharges(
  injector: Injector,
  ownerId: string,
): AsyncGenerator<ManualAutomationEventProto, StepOutcome, undefined> {
  const candidates = await injector.get(ManualAutomationsProvider).getSwiftMergeCandidates({
    ownerId,
  });
  const plans = buildSwiftMergePlans(candidates);
  const chargeById = await loadCharges(
    injector,
    plans.flatMap(plan => [plan.baseChargeId, ...plan.chargeIdsToMerge]),
  );
  // One row per fee and candidate transfer: keep each fee once for the snapshots
  const fees = [...new Map(candidates.map(candidate => [candidate.id, candidate])).values()];
  return yield* executeMergePlans(injector, plans, fees, chargeById, []);
}

/**
 * Merges each charge that holds only a bank transfer fee into the charge of the same-day transfer
 * it was charged for. See `buildTransferFeeMergePlans` for how the transfer is picked and when a
 * fee is left alone.
 */
async function* mergeTransferFeeCharges(
  injector: Injector,
  ownerId: string,
): AsyncGenerator<ManualAutomationEventProto, StepOutcome, undefined> {
  const rows = await injector.get(ManualAutomationsProvider).getTransferFeeMergeCandidates({
    ownerId,
  });
  const plans = buildTransferFeeMergePlans(rows);
  const chargeById = await loadCharges(
    injector,
    plans.flatMap(plan => [plan.baseChargeId, ...plan.chargeIdsToMerge]),
  );
  return yield* executeMergePlans(injector, plans, rows, chargeById, []);
}

/**
 * Merges the two sides of each transfer between the owner's own accounts into the withdrawal's
 * charge (the deposit's, if only that one has a description), and gives both their counterparty.
 * See `buildOwnTransferPlans` for what is certain enough, and how equal transfers are paired.
 * A charge with a locked ledger record is the one that is kept, unless that would lose the other
 * one's description or tags; transfers between two such charges are left as they are.
 */
async function* mergeOwnAccountTransfers(
  injector: Injector,
  ownerId: string,
): AsyncGenerator<ManualAutomationEventProto, StepOutcome, undefined> {
  const transfers = (await injector.get(OwnTransfersProvider).getTransfers(ownerId)).filter(
    ({ withdrawalChargeId, depositChargeId, candidate }) =>
      withdrawalChargeId !== depositChargeId ||
      !candidate.withdrawal_business_id ||
      !candidate.deposit_business_id,
  );
  const chargeIdsOf = (transfer: OwnTransfer) => [
    transfer.withdrawalChargeId,
    transfer.depositChargeId,
  ];
  const chargeById = await loadCharges(injector, transfers.flatMap(chargeIdsOf));
  const frozenIds = await findFrozenCharges(injector, chargeById);
  const { plans, equalTransfers, counterparties, skipped } = buildOwnTransferPlans(
    transfers,
    await loadTransferCharges(injector, chargeById),
    frozenIds,
  );

  const chargeIdByTransaction = new Map(
    transfers.flatMap(transfer => [
      [transfer.withdrawalId, transfer.withdrawalChargeId],
      [transfer.depositId, transfer.depositChargeId],
    ]),
  );
  const errors = [...skipped];
  let assignedCount = 0;
  for (const counterparty of counterparties) {
    const { transactionId, businessId } = counterparty;
    try {
      await injector.get(TenantAwareDBClient).transaction(async () => {
        await setCounterparties(injector, [counterparty]);
        await degradeChargesAccountantApproval(injector, [
          chargeIdByTransaction.get(transactionId),
        ]);
      });
    } catch (error) {
      errors.push(
        `Failed to set the counterparty of transaction ID=${transactionId}: ${errorMessage(error)}`,
      );
      continue;
    }
    assignedCount++;
    yield {
      __typename: 'OwnTransferCounterpartySet',
      transaction: transactionId,
      counterparty: businessId,
    };
  }

  const equalPlans: MergeChargePlan[] = [];
  const notes: string[] = [];
  for (const group of equalTransfers) {
    try {
      await moveFees(injector, group.feeMoves);
    } catch (error) {
      const references = group.plans.map(plan => `"${plan.reference}"`).join(', ');
      errors.push(
        `Failed to spread out the bank fees of the withdrawals ${references}, so they were not merged: ${errorMessage(error)}`,
      );
      continue;
    }
    equalPlans.push(...group.plans);
    notes.push(...group.notes);
  }

  // One row per pair: keep each transaction once for the snapshots
  const transactions = new Map<string, SnapshotTransaction>(
    transfers.flatMap(({ withdrawalId, depositId, candidate }) => [
      [
        withdrawalId,
        {
          charge_id: candidate.withdrawal_charge_id,
          event_date: candidate.withdrawal_date,
          currency: candidate.currency,
          amount: candidate.withdrawal_amount,
          source_description: candidate.withdrawal_description,
        },
      ],
      [
        depositId,
        {
          charge_id: candidate.deposit_charge_id,
          event_date: candidate.deposit_date,
          currency: candidate.currency,
          amount: candidate.deposit_amount,
          source_description: candidate.deposit_description,
        },
      ],
    ]),
  );
  const outcome = yield* executeMergePlans(
    injector,
    [...plans, ...equalPlans].map(plan =>
      // a frozen charge is kept: it cannot be merged, and the other one has no description to lose
      frozenIds.has(plan.baseChargeId) ? plan : keepDescribedCharge(plan, chargeById),
    ),
    [...transactions.values()],
    chargeById,
    errors,
    executeMergePlanInTransaction,
  );
  return { ...outcome, affectedCount: outcome.affectedCount + assignedCount, notes };
}

/** What each charge holds, by its id, as pairing equal transfers needs it. */
async function loadTransferCharges(
  injector: Injector,
  chargeById: ReadonlyMap<string, IGetChargesByIdsResult>,
): Promise<Map<string, TransferCharge>> {
  const { transactionsByChargeIDLoader } = injector.get(TransactionsProvider);
  const { getTagsByChargeIDLoader } = injector.get(ChargeTagsProvider);
  return new Map(
    await Promise.all(
      [...chargeById.values()].map(async (charge): Promise<[string, TransferCharge]> => {
        const [transactions, tags] = await Promise.all([
          transactionsByChargeIDLoader.load(charge.id),
          getTagsByChargeIDLoader.load(charge.id),
        ]);
        return [
          charge.id,
          {
            transactions,
            isDescribed: !!charge.user_description?.trim(),
            isTagged: tags.length > 0,
          },
        ];
      }),
    ),
  );
}

/** Moves the fees and re-flags the charges they leave and reach, in one transaction. */
async function moveFees(injector: Injector, feeMoves: EqualTransferPlans['feeMoves']) {
  if (feeMoves.length === 0) {
    return;
  }
  await injector.get(TenantAwareDBClient).transaction(async () => {
    for (const { transactionId, toChargeId } of feeMoves) {
      await injector.get(TransactionsProvider).updateTransactions({
        transactionIds: [transactionId],
        chargeId: toChargeId,
      });
    }
    await degradeChargesAccountantApproval(
      injector,
      feeMoves.flatMap(({ fromChargeId, toChargeId }) => [fromChargeId, toChargeId]),
    );
  });
}

/** Merges the other way around when only the charge to be merged has a description to keep. */
function keepDescribedCharge(
  plan: MergeChargePlan,
  chargeById: ReadonlyMap<string, IGetChargesByIdsResult>,
): MergeChargePlan {
  const [mergedChargeId, ...others] = plan.chargeIdsToMerge;
  const isDescribed = (id: string) => !!chargeById.get(id)?.user_description?.trim();
  if (others.length > 0 || isDescribed(plan.baseChargeId) || !isDescribed(mergedChargeId)) {
    return plan;
  }
  return { ...plan, baseChargeId: mergedChargeId, chargeIdsToMerge: [plan.baseChargeId] };
}

/**
 * Merges each incoming payment that names an invoice the owner issued into the invoice's charge, and
 * gives it the invoice's customer as its counterparty. See `buildInvoicePaymentMergePlans` for when
 * a payment is left alone. A payment whose own charge has a locked ledger record is left as it is;
 * an invoice of a locked year still takes its payment.
 */
async function* mergeInvoicePayments(
  injector: Injector,
  ownerId: string,
): AsyncGenerator<ManualAutomationEventProto, StepOutcome, undefined> {
  const candidates = await injector.get(ManualAutomationsProvider).getInvoicePaymentCandidates({
    ownerId,
  });
  const chargeById = await loadCharges(
    injector,
    candidates.flatMap(candidate => [candidate.charge_id, candidate.invoice_charge_id]),
  );
  const { plans, skipped } = buildInvoicePaymentMergePlans(
    candidates,
    await findFrozenCharges(injector, chargeById),
  );
  // One row per payment and invoice: keep each payment once for the snapshots
  const payments = new Map(candidates.map(candidate => [candidate.id, candidate]));
  return yield* executeMergePlans(
    injector,
    plans,
    [...payments.values()],
    chargeById,
    skipped,
    executeMergePlanInTransaction,
  );
}

/** The ids of the charges with a frozen ledger record: they cannot be merged into another one. */
async function findFrozenCharges(
  injector: Injector,
  chargeById: ReadonlyMap<string, IGetChargesByIdsResult>,
): Promise<Set<string>> {
  const { ledgerLock } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  return findChargesWithFrozenRecords(chargeById.keys(), injector, ledgerLock);
}

async function setCounterparties(
  injector: Injector,
  counterparties: readonly TransactionCounterparty[],
) {
  for (const { transactionId, businessId } of counterparties) {
    await injector.get(TransactionsProvider).updateTransactions({
      transactionIds: [transactionId],
      businessId,
    });
  }
}

/** The earliest day looked at when no ledger lock bounds the search */
const EARLIEST_CORRECTION_DATE = '2000-01-01';

/**
 * Puts each correction of the tax withheld on a dividend or interest payment (the payment cancelled
 * and paid again, both posted on one day) into one charge, with the commission movements of both,
 * and flags the refunded commission as a fee. A correction once merged into the original payment's
 * charge is moved out of it. See `buildDividendCorrectionPlans` for what goes in and when a
 * correction is left alone. Corrections posted on or before the ledger lock, and corrections that
 * would change a locked ledger record, are left as they are. The correction's cash is debited on
 * the original payment's day, so its charges often reach into a locked year without a record there.
 */
async function* mergeDividendCorrectionCharges(
  injector: Injector,
  ownerId: string,
): AsyncGenerator<ManualAutomationEventProto, StepOutcome, undefined> {
  const securities = injector.get(ForeignSecuritiesProvider);
  const { ledgerLock } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  // by posting date: a correction keeps the trade date of the payment it corrects
  const executions = await securities.getOwnerExecutionsByPostingDates({
    ownerId,
    fromDate: ledgerLock ? addDaysToTimelessDate(ledgerLock, 1) : EARLIEST_CORRECTION_DATE,
    toDate: utcDateToTimelessDate(new Date()),
    tradeTypes: [SecurityTradeType.DividendPayment, SecurityTradeType.InterestPayment],
  });
  const postingDates = new Set(
    pairIncomeCorrections(executions).map(({ cancellation }) => postingDate(cancellation)),
  );
  if (postingDates.size === 0) {
    return { affectedCount: 0, errors: [] };
  }

  // the days the cash and the commissions of a correction can have moved on, as the matcher allows
  const window = new Set<TimelessDateString>();
  for (const date of postingDates) {
    for (let day = -CASH_SETTLEMENT_WINDOW_DAYS; day <= CASH_SETTLEMENT_WINDOW_DAYS; day++) {
      window.add(addDaysToTimelessDate(date, day));
    }
  }
  const transactions = await injector
    .get(ManualAutomationsProvider)
    .getDividendCorrectionTransactions({ ownerId, dates: [...window] });
  const accountTuples = await securities.getAccountTuples([
    ...new Set(transactions.map(transaction => transaction.account_id)),
  ]);
  const { plans, skipped } = buildDividendCorrectionPlans(
    // the original payment a correction cancels was posted long before it, and stays out
    executions.filter(execution => window.has(postingDate(execution))),
    transactions,
    accountTuples,
  );
  const chargeById = await loadCharges(
    injector,
    plans.flatMap(plan => [
      ...(plan.baseChargeId ? [plan.baseChargeId] : []),
      ...plan.chargeIdsToMerge,
      ...plan.splitChargeIds,
    ]),
  );

  const errors = [...skipped];
  let affectedCount = 0;
  for (const plan of plans) {
    const involvedIds = [
      ...(plan.baseChargeId ? [plan.baseChargeId] : []),
      ...plan.chargeIdsToMerge,
      ...plan.splitChargeIds,
    ];
    // Charges the plan deletes: those merged, and those that moving the correction out empties. A
    // locked record can stay where it is in the base charge and in a charge that keeps other
    // movements.
    const deletedIds = [
      ...plan.chargeIdsToMerge,
      ...(plan.splitChargeIds.length > 0
        ? await chargesEmptiedByMove(
            plan.splitChargeIds,
            { transactionIds: plan.transactionIdsToMove },
            injector,
          )
        : []),
    ];
    const frozenIds = await findChargesWithFrozenRecords(deletedIds, injector, ledgerLock);
    const blockingId = involvedIds.find(id => !chargeById.has(id) || frozenIds.has(id));
    if (blockingId) {
      errors.push(
        `Left the correction "${plan.reference}" as it is: charge ID=${blockingId} has locked ledger records or was not found`,
      );
      continue;
    }

    // Snapshot before merging: the merged charges are deleted by the merge
    const mergedCharges = buildMergedChargeSnapshots(
      plan.chargeIdsToMerge,
      transactions,
      chargeById,
    );
    let baseCharge: IGetChargesByIdsResult | undefined;
    try {
      baseCharge = await executeDividendCorrectionPlan(injector, ownerId, plan, chargeById);
    } catch (error) {
      errors.push(`Failed to gather the correction "${plan.reference}": ${errorMessage(error)}`);
      continue;
    }

    if (plan.chargeIdsToMerge.length === 0 && plan.transactionIdsToMove.length === 0) {
      // only the refunded commission was flagged as a fee
      continue;
    }
    affectedCount++;
    if (!baseCharge) {
      errors.push(
        `Gathered the correction "${plan.reference}", but its charge could not be loaded`,
      );
      continue;
    }
    yield {
      __typename: 'ChargesMergedByReference',
      reference:
        plan.splitChargeIds.length > 0
          ? `${plan.reference} (moved out of charge ${plan.splitChargeIds.map(id => `ID=${id}`).join(', ')}: regenerate its ledger)`
          : plan.reference,
      baseCharge,
      mergedCharges,
    };
  }

  return { affectedCount, errors };
}

/**
 * Carries out one correction plan in one transaction: opens the charge it goes into when there is
 * none to keep, moves the correction's movements out of the charges that keep other movements,
 * flags the refunded commission as a fee, merges the charges that hold nothing else, and re-flags
 * every charge it touched for accountant review. If any step fails, nothing is kept. A charge the
 * moves leave empty is deleted afterwards.
 */
async function executeDividendCorrectionPlan(
  injector: Injector,
  ownerId: string,
  plan: DividendCorrectionPlan,
  chargeById: Map<string, IGetChargesByIdsResult>,
): Promise<IGetChargesByIdsResult | undefined> {
  const transactionsProvider = injector.get(TransactionsProvider);
  const chargesProvider = injector.get(ChargesProvider);
  const { baseChargeId, degraded } = await injector
    .get(TenantAwareDBClient)
    .transaction(async () => {
      let baseChargeId = plan.baseChargeId;
      if (!baseChargeId) {
        const charge = await chargesProvider.generateCharge({
          ownerId,
          type: 'FOREIGN_SECURITIES',
        });
        if (!charge) {
          throw new Error('Failed to open a charge for it');
        }
        baseChargeId = charge.id;
      }
      if (plan.transactionIdsToMove.length > 0) {
        await transactionsProvider.updateTransactions({
          transactionIds: plan.transactionIdsToMove,
          chargeId: baseChargeId,
        });
      }
      if (plan.transactionIdsToFlagAsFee.length > 0) {
        await transactionsProvider.updateTransactions({
          transactionIds: plan.transactionIdsToFlagAsFee,
          isFee: true,
        });
      }
      if (plan.chargeIdsToMerge.length > 0) {
        await mergeChargesExecutor(plan.chargeIdsToMerge, baseChargeId, injector);
      }
      // the merged charges are deleted by now, so only the others can be degraded; they are
      // passed too, as records moved out of them
      const degraded = await degradeChargesAccountantApproval(injector, [
        baseChargeId,
        ...plan.chargeIdsToMerge,
        ...plan.splitChargeIds,
      ]);
      return { baseChargeId, degraded };
    });

  if (plan.splitChargeIds.length > 0) {
    // a charge that held movements of this correction and of others only is empty once all moved
    await deleteChargesIfEmpty(plan.splitChargeIds, injector, { keepChargeIds: [baseChargeId] });
  }
  const baseCharge =
    degraded.get(baseChargeId) ?? (await chargesProvider.getChargeByIdLoader.load(baseChargeId));
  if (baseCharge) {
    chargeById.set(baseChargeId, baseCharge);
  }
  return baseCharge;
}

/**
 * Merges each charge that holds a Deel payment receipt with the charge of the bank transfer that
 * paid it, keeping the receipt's charge. Only one-to-one matches are merged; the ambiguous ones are
 * reported as errors (see `buildDeelPaymentMergePlans`).
 */
async function* mergeDeelPaymentCharges(
  injector: Injector,
  ownerId: string,
): AsyncGenerator<ManualAutomationEventProto, StepOutcome, undefined> {
  const credentials = await injector.get(ProviderCredentialsProvider).getDeelCredentials();
  if (!credentials?.apiToken) {
    return { affectedCount: 0, errors: [], state: 'NOT_CONFIGURED' };
  }

  const { receipts, transfers, transferTransactions } = await loadDeelPaymentMergeCandidates(
    injector,
    ownerId,
  );
  const { plans, skipped } = buildDeelPaymentMergePlans(receipts, transfers);
  const chargeById = await loadCharges(
    injector,
    plans.flatMap(plan => [plan.baseChargeId, ...plan.chargeIdsToMerge]),
  );
  return yield* executeMergePlans(
    injector,
    plans,
    transferTransactions,
    chargeById,
    skipped,
    executeMergePlanInTransaction,
  );
}

/**
 * Merges the charges of the invoices a bank transfer names (by serial number, in its reference or
 * payment details) into the charge of the transfer, when they add up to the amount sent. See
 * `buildTransferOrderDocumentMergePlans` for when a transfer is left alone.
 */
async function* mergeTransferOrderDocuments(
  injector: Injector,
  ownerId: string,
): AsyncGenerator<ManualAutomationEventProto, StepOutcome, undefined> {
  const provider = injector.get(ManualAutomationsProvider);
  const orders = await provider.getTransferOrdersForDocumentMatch({ ownerId });
  if (orders.length === 0) {
    return { affectedCount: 0, errors: [] };
  }
  const documents = await provider.getUnpaidDocumentsForTransferMatch({ ownerId });
  const { plans, skipped } = buildTransferOrderDocumentMergePlans(
    orders,
    documents.flatMap(document =>
      document.charge_id && document.serial_number
        ? [
            {
              ...document,
              charge_id: document.charge_id,
              serial_number: document.serial_number,
              currency_code: document.currency_code ?? null,
            },
          ]
        : [],
    ),
  );
  const chargeById = await loadCharges(
    injector,
    plans.flatMap(plan => [plan.baseChargeId, ...plan.chargeIdsToMerge]),
  );
  // The merged charges hold documents only: describe them by their documents
  const documentRows: SnapshotTransaction[] = documents.flatMap(document =>
    document.charge_id && document.document_date && document.currency_code
      ? [
          {
            charge_id: document.charge_id,
            event_date: document.document_date as TimelessDateString,
            currency: document.currency_code,
            amount: String(-(document.total_amount ?? 0)),
            source_description: `Document ${document.serial_number}`,
          },
        ]
      : [],
  );
  return yield* executeMergePlans(injector, plans, documentRows, chargeById, skipped);
}

type MergePlanExecutor = (
  injector: Injector,
  plan: MergeChargePlan,
  chargeById: Map<string, IGetChargesByIdsResult>,
) => Promise<{ baseCharge: IGetChargesByIdsResult | undefined; approvalError?: string }>;

/** Runs merge plans one by one, yielding each merge; a failed plan is reported, not thrown. */
async function* executeMergePlans(
  injector: Injector,
  plans: readonly MergeChargePlan[],
  transactions: readonly SnapshotTransaction[],
  chargeById: Map<string, IGetChargesByIdsResult>,
  errors: readonly string[],
  executePlan: MergePlanExecutor = executeReferenceMergePlan,
): AsyncGenerator<ManualAutomationEventProto, StepOutcome, undefined> {
  const stepErrors = [...errors];
  let mergedCount = 0;

  for (const plan of plans) {
    // Snapshot before merging: the merged charges are deleted by the merge
    const mergedCharges = buildMergedChargeSnapshots(
      plan.chargeIdsToMerge,
      transactions,
      chargeById,
    );
    let merge: Awaited<ReturnType<MergePlanExecutor>>;
    try {
      merge = await executePlan(injector, plan, chargeById);
    } catch (error) {
      stepErrors.push(
        `Failed to merge reference "${plan.reference}" into charge ID=${plan.baseChargeId}: ${errorMessage(error)}`,
      );
      continue;
    }

    mergedCount++;
    if (merge.approvalError) {
      stepErrors.push(merge.approvalError);
    }
    if (!merge.baseCharge) {
      stepErrors.push(
        `Merged reference "${plan.reference}", but charge ID=${plan.baseChargeId} could not be loaded`,
      );
      continue;
    }
    yield {
      __typename: 'ChargesMergedByReference',
      reference: plan.reference,
      baseCharge: merge.baseCharge,
      mergedCharges,
    };
  }

  return { affectedCount: mergedCount, errors: stepErrors };
}

/**
 * Links the bank transfer orders to the transactions of their statement rows (for statement rows
 * that arrived after their orders), then gives each linked transaction without a counterparty the
 * business its beneficiary is, when exactly one fits (see `matchBusinessByBeneficiary`).
 */
async function* assignTransferOrderCounterparties(
  injector: Injector,
  ownerId: string,
): AsyncGenerator<ManualAutomationEventProto, StepOutcome, undefined> {
  const transferOrders = injector.get(TransferOrdersProvider);
  await transferOrders.linkTransferOrdersToTransactions(ownerId);
  // Saved beneficiaries learn their business from the transfers already assigned, so that later
  // transfers to them (even a first one under a new name) follow
  await transferOrders.fillSavedBeneficiaryBusinessesFromHistory(ownerId);
  const orders = await transferOrders.getUnassignedLinkedTransferOrders(ownerId);
  if (orders.length === 0) {
    return { affectedCount: 0, errors: [] };
  }

  const [history, businesses, savedBeneficiaries] = await Promise.all([
    transferOrders.getBeneficiaryHistory(ownerId),
    injector.get(BusinessesProvider).getAllBusinesses(),
    transferOrders.getSavedBeneficiaryBusinesses(ownerId),
  ]);
  const transactionsProvider = injector.get(TransactionsProvider);
  const errors: string[] = [];
  let assignedCount = 0;

  for (const order of orders) {
    const transactionId = order.transaction_id;
    if (!transactionId) {
      continue;
    }
    const match = matchBusinessByBeneficiary(
      {
        name: order.beneficiary_name,
        account: order.beneficiary_account,
        beneficiaryId: order.beneficiary_id,
      },
      history,
      businesses,
      withBusiness(savedBeneficiaries),
    );
    if (!match) {
      continue;
    }

    try {
      await transactionsProvider.updateTransactions({
        transactionIds: [transactionId],
        businessId: match.businessId,
        accountId: null,
        chargeId: null,
        debitDate: null,
        isFee: null,
      });
    } catch (error) {
      errors.push(
        `Failed to set the counterparty of transaction ID=${transactionId} (transfer order ${order.order_number} to "${order.beneficiary_name}"): ${errorMessage(error)}`,
      );
      continue;
    }
    assignedCount++;
    try {
      await degradeChargesAccountantApproval(injector, [order.charge_id]);
    } catch (error) {
      errors.push(
        `Set the counterparty of transaction ID=${transactionId}, but failed to flag its charge for accountant review: ${errorMessage(error)}`,
      );
    }
    yield {
      __typename: 'TransferOrderCounterpartyAssigned',
      transaction: transactionId,
      counterparty: match.businessId,
      beneficiaryName: order.beneficiary_name,
      reason: match.reason,
    };
  }

  transferOrders.clearBeneficiaryHistory(ownerId);
  if (assignedCount > 0) {
    await transferOrders.fillSavedBeneficiaryBusinessesFromHistory(ownerId);
  }
  return { affectedCount: assignedCount, errors };
}

/**
 * Fills the details of each counterparty business from the latest transfer order that paid it: an
 * empty address is filled, and the placeholder country replaced, on the spot. A typed address or a
 * real country that differs from the bank's is never replaced here: the step proposes the bank's
 * details instead, for a person to confirm, since the person who typed them may know better.
 */
async function* fillBusinessDetailsFromTransferOrders(
  injector: Injector,
  ownerId: string,
): AsyncGenerator<ManualAutomationEventProto, StepOutcome, undefined> {
  const transferOrders = injector.get(TransferOrdersProvider);
  const [candidates, ignored] = await Promise.all([
    transferOrders.getBusinessEnrichmentCandidates(ownerId),
    injector.get(ManualAutomationsProvider).getAddressSuggestionDismissals(ownerId),
  ]);
  const businessesProvider = injector.get(BusinessesProvider);
  const errors: string[] = [];
  let filledCount = 0;

  for (const candidate of candidates) {
    const { fill, override, paddedAddress } = planBusinessDetailsFromTransferOrder(
      {
        address: candidate.business_address,
        city: candidate.business_city,
        zipCode: candidate.business_zip_code,
        country: candidate.business_country,
      },
      {
        street: candidate.beneficiary_street,
        buildingNumber: candidate.beneficiary_building_number,
        city: candidate.beneficiary_city,
        zipCode: candidate.beneficiary_zip_code,
        // the countries table holds ISO names; banks write "UNITED STATES" or "U.S.A."
        countryCode:
          candidate.beneficiary_country_code ?? countryCodeFromName(candidate.beneficiary_country),
      },
    );
    try {
      if (fill) {
        const updated = await transferOrders.fillBusinessDetailsFromTransferOrder({
          businessId: candidate.business_id,
          paddedAddress,
          address: fill.address ?? null,
          city: fill.city ?? null,
          zipCode: fill.zipCode ?? null,
          country: fill.country ?? null,
        });
        if (updated) {
          businessesProvider.invalidateBusinessById(candidate.business_id);
          filledCount++;
          yield {
            __typename: 'BusinessDetailsFilledFromTransferOrder',
            business: candidate.business_id,
            address: updated.address,
            city: updated.city,
            zipCode: updated.zip_code,
            country: updated.country,
          };
        }
      }
      // a bank address a person chose to ignore for this business is not offered again
      if (
        override &&
        !ignored.get(candidate.business_id)?.has(addressFingerprint(override.proposed))
      ) {
        yield {
          __typename: 'BusinessDetailsOverrideProposed',
          business: candidate.business_id,
          ownerId: candidate.owner_id,
          current: override.current,
          proposed: override.proposed,
        };
      }
    } catch (error) {
      errors.push(
        `Failed to fill the details of business ID=${candidate.business_id} from transfer order ${candidate.order_id}: ${errorMessage(error)}`,
      );
    }
  }

  return { affectedCount: filledCount, errors };
}

async function* fillCreditcardDebitDates(
  injector: Injector,
  ownerId: string,
): AsyncGenerator<ManualAutomationEventProto, StepOutcome, undefined> {
  const filled = await injector
    .get(ManualAutomationsProvider)
    .calculateCreditcardDebitDate({ ownerId });
  const transactionsProvider = injector.get(TransactionsProvider);
  let filledCount = 0;
  for (const { id, debit_date_override } of filled) {
    transactionsProvider.transactionByIdLoader.clear(id);
    if (!debit_date_override) {
      continue;
    }
    filledCount++;
    yield {
      __typename: 'CreditcardDebitDateFilled',
      transaction: id,
      debitDate: debit_date_override,
    };
  }
  return { affectedCount: filledCount, errors: [] };
}

// The sync runs for the admin context's owner, the same one the run gets, so it takes no ownerId
async function* fetchDeelDocuments(
  injector: Injector,
): AsyncGenerator<ManualAutomationEventProto, StepOutcome, undefined> {
  const credentials = await injector.get(ProviderCredentialsProvider).getDeelCredentials();
  if (!credentials?.apiToken) {
    return { affectedCount: 0, errors: [], state: 'NOT_CONFIGURED' };
  }

  // The sync only knows which charges are left once it cleans up empty ones at the end, so its
  // changes are reported together, after it is done
  const { charges, bookingIssues, notes } = await syncDeelDocuments(injector);
  for (const { charge, isNew, invoiceCount } of charges) {
    yield { __typename: 'DeelChargeSynced', charge, isNew, invoiceCount };
  }
  // credits the tenant's settings ask to book but the sync could not are left for a person to book;
  // the fee invoices waiting for their receipt need nothing
  return { affectedCount: charges.length, errors: bookingIssues, notes };
}

async function loadReferenceMergePlans(injector: Injector, ownerId: string) {
  const candidates = await injector.get(ManualAutomationsProvider).getReferenceMergeCandidates({
    ownerId,
  });

  const chargeById = await loadCharges(
    injector,
    candidates.map(candidate => candidate.charge_id),
  );
  const { plans, errors } = buildMergeChargesByTransactionReferencePlan({
    candidates,
    chargeById,
  });

  return { candidates, chargeById, plans, errors };
}

async function loadCharges(
  injector: Injector,
  chargeIds: readonly string[],
): Promise<Map<string, IGetChargesByIdsResult>> {
  const charges = await injector
    .get(ChargesProvider)
    .getChargeByIdLoader.loadMany([...new Set(chargeIds)])
    .then(
      res => res.filter(charge => charge && !(charge instanceof Error)) as IGetChargesByIdsResult[],
    );
  return new Map(charges.map(charge => [charge.id, charge]));
}

/**
 * Merges the plan's charges into its base charge and re-flags the base charge for accountant
 * review. Throws only when the merge itself fails, so nothing was merged. A failed re-flag comes
 * back as `approvalError`: the merge is already committed by then, and must still be reported.
 */
async function executeReferenceMergePlan(
  injector: Injector,
  { reference, baseChargeId, chargeIdsToMerge }: MergeChargePlan,
  chargeById: Map<string, IGetChargesByIdsResult>,
): Promise<{ baseCharge: IGetChargesByIdsResult | undefined; approvalError?: string }> {
  await mergeChargesExecutor(chargeIdsToMerge, baseChargeId, injector);
  try {
    const degradedCharges = await degradeChargesAccountantApproval(injector, [baseChargeId]);
    const degradedBaseCharge = degradedCharges.get(baseChargeId);
    if (degradedBaseCharge) {
      // keep the cached charge in sync with its fresh (PENDING) state
      chargeById.set(baseChargeId, degradedBaseCharge);
    }
  } catch (error) {
    return {
      baseCharge: chargeById.get(baseChargeId),
      approvalError: `Merged reference "${reference}" into charge ID=${baseChargeId}, but failed to flag it for accountant review: ${errorMessage(error)}`,
    };
  }
  return { baseCharge: chargeById.get(baseChargeId) };
}

/**
 * Sets the plan's counterparties, merges its charges into its base charge and re-flags the charges
 * for accountant review in one transaction: if any fails, none is kept, and the plan is reported as
 * not merged.
 */
async function executeMergePlanInTransaction(
  injector: Injector,
  { baseChargeId, chargeIdsToMerge, counterparties = [] }: MergeChargePlan,
  chargeById: Map<string, IGetChargesByIdsResult>,
): Promise<{ baseCharge: IGetChargesByIdsResult | undefined }> {
  const degradedCharges = await injector.get(TenantAwareDBClient).transaction(async () => {
    await setCounterparties(injector, counterparties);
    await mergeChargesExecutor(chargeIdsToMerge, baseChargeId, injector);
    // the merged charges are deleted by now, so only the base charge can be degraded; they are
    // passed too, as records moved out of them
    return degradeChargesAccountantApproval(injector, [baseChargeId, ...chargeIdsToMerge]);
  });
  const degradedBaseCharge = degradedCharges.get(baseChargeId);
  if (degradedBaseCharge) {
    // keep the cached charge in sync with its fresh (PENDING) state
    chargeById.set(baseChargeId, degradedBaseCharge);
  }
  return { baseCharge: chargeById.get(baseChargeId) };
}

/**
 * Describes charges that are about to be merged (and deleted), from their matched transactions.
 */
export function buildMergedChargeSnapshots(
  chargeIds: readonly string[],
  candidates: readonly SnapshotTransaction[],
  chargeById: ReadonlyMap<string, IGetChargesByIdsResult>,
): MergedChargeSnapshot[] {
  return chargeIds.map(id => {
    const transactions = candidates.filter(candidate => candidate.charge_id === id);

    const earliestDate = minTimelessDate(...transactions.map(({ event_date }) => event_date));

    const currencies = new Set(transactions.map(transaction => transaction.currency));
    const amount =
      currencies.size === 1
        ? formatFinancialAmount(
            transactions.reduce((sum, transaction) => sum + Number(transaction.amount), 0),
            transactions[0].currency,
          )
        : null;

    const description =
      chargeById.get(id)?.user_description?.trim() ||
      transactions.find(transaction => transaction.source_description?.trim())
        ?.source_description ||
      null;

    return {
      id,
      description,
      date: earliestDate,
      amount,
    };
  });
}
