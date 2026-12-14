import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type {
  ManualAutomationStep,
  ManualAutomationStepState,
  ManualAutomationStepStatus,
  MergedChargeSnapshot,
  TransferOrderMatchReason,
} from '../../../__generated__/types.js';
import { ChargeTypeEnum } from '../../../shared/enums.js';
import { formatFinancialAmount } from '../../../shared/helpers/amount.js';
import { countryCodeFromName } from '../../../shared/helpers/country-codes.js';
import { minTimelessDate } from '../../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { degradeChargesAccountantApproval } from '../../accountant-approval/helpers/degrade-charges.helper.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { forgetDerivedChargeType, getChargeType } from '../../charges/helpers/charge-type.js';
import {
  getChargeBusinesses,
  getChargeDocumentsMeta,
} from '../../charges/helpers/common.helper.js';
import { mergeChargesExecutor } from '../../charges/helpers/merge-charges.helper.js';
import { forgetChargeValidation } from '../../charges/helpers/validate.helper.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';
import { syncDeelDocuments } from '../../deel/helpers/sync-deel-documents.helper.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { ProviderCredentialsProvider } from '../../provider-credentials/providers/provider-credentials.provider.js';
import {
  matchBusinessByBeneficiary,
  withBusiness,
} from '../../transactions/helpers/beneficiary-matching.helper.js';
import type { StatementKey } from '../../transactions/helpers/creditcard-statement-matcher.helper.js';
import { autoLinkCreditCardStatements } from '../../transactions/helpers/link-creditcard-statements.helper.js';
import {
  CreditCardStatementsProvider,
  type BankTransactionRow,
} from '../../transactions/providers/creditcard-statements.provider.js';
import { TransactionsProvider } from '../../transactions/providers/transactions.provider.js';
import { TransferOrdersProvider } from '../../transactions/providers/transfer-orders.provider.js';
import type { ResolvedCreditCardStatement } from '../../transactions/types.js';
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
} from './merge-charges-by-reference.helper.js';
import { buildDeelPaymentMergePlans } from './merge-deel-payments.helper.js';
import { buildSwiftMergePlans } from './merge-swift-charges.helper.js';
import { buildTransferFeeMergePlans } from './merge-transfer-fee-charges.helper.js';
import { buildTransferOrderDocumentMergePlans } from './merge-transfer-order-documents.helper.js';

export type ManualAutomationEventProto =
  | ({ __typename: 'ManualAutomationStepStatus' } & ManualAutomationStepStatus)
  | { __typename: 'ForeignFeeTransactionFlagged'; transaction: string }
  | {
      __typename: 'ChargesMergedByReference';
      reference: string;
      baseCharge: IGetChargesByIdsResult;
      mergedCharges: MergedChargeSnapshot[];
    }
  | { __typename: 'CreditcardDebitDateFilled'; transaction: string; debitDate: TimelessDateString }
  | {
      __typename: 'CreditcardStatementsLinked';
      bankTransaction: string;
      method: 'REFERENCE' | 'AMOUNT';
      statements: ResolvedCreditCardStatement[];
      /** The charge, when the link re-flagged it for accountant review */
      degradedCharge: IGetChargesByIdsResult | null;
    }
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
    ['ASSIGN_TRANSFER_ORDER_COUNTERPARTIES', assignTransferOrderCounterparties],
    // after the assignment, so the invoices are checked against the counterparty it set
    ['MERGE_TRANSFER_ORDER_DOCUMENTS', mergeTransferOrderDocuments],
    // after the assignment, so the businesses it just matched get their details too
    ['FILL_BUSINESS_DETAILS_FROM_TRANSFER_ORDERS', fillBusinessDetailsFromTransferOrders],
    ['FILL_CREDITCARD_DEBIT_DATES', fillCreditcardDebitDates],
    // after the debit dates are filled, so card statements are complete
    ['LINK_CREDITCARD_STATEMENTS', linkCreditcardStatements],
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
          await businessesProvider.invalidateBusinessById(candidate.business_id);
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
  // a reference or card name only counts on a debit to one of the owner's card issuers
  const { financialAccounts } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  const filled = await injector.get(ManualAutomationsProvider).calculateCreditcardDebitDate({
    ownerId,
    creditCardBusinessIds: [...financialAccounts.creditCardIds],
  });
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

/**
 * Persists confident bank-debit ⇄ card-statement links (also the history backfill).
 *
 * Stored links drive the ledger and the charge type, so a link that changes how a charge is booked
 * re-flags the charge for accountant review. Links that only record what the ledger already did (a
 * charge that already was a card debit, now linked to the card account its reference resolved to)
 * do not, so the first backfill doesn't re-flag the whole card history. That is decided before the
 * links are written, from the charge as it was.
 */
async function* linkCreditcardStatements(
  injector: Injector,
  ownerId: string,
): AsyncGenerator<ManualAutomationEventProto, StepOutcome, undefined> {
  const { financialAccounts } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  const linking = autoLinkCreditCardStatements(injector, {
    ownerId,
    creditCardBusinessIds: financialAccounts.creditCardIds,
    assessLink: (bankRow, links) => creditcardLinksChangeAccounting(injector, bankRow, links),
  });
  const errors: string[] = [];
  let next = await linking.next();
  while (!next.done) {
    const { bankTransactionId, chargeId, method, statements, changesAccounting } = next.value;
    let degradedCharge: IGetChargesByIdsResult | null = null;
    // the charge's type and missing info may have changed with the link
    forgetDerivedChargeType(injector, chargeId);
    forgetChargeValidation(injector, chargeId);
    if (changesAccounting) {
      try {
        const degraded = await degradeChargesAccountantApproval(injector, [chargeId]);
        degradedCharge = degraded.get(chargeId) ?? null;
      } catch (error) {
        errors.push(
          `Linked bank transaction ID=${bankTransactionId} to its card statements, but failed to flag charge ID=${chargeId} for accountant review: ${errorMessage(error)}`,
        );
      }
    }
    yield {
      __typename: 'CreditcardStatementsLinked',
      bankTransaction: bankTransactionId,
      method,
      statements,
      degradedCharge,
    };
    next = await linking.next();
  }
  return {
    affectedCount: next.value.linkedCount,
    errors: [...next.value.errors, ...errors],
  };
}

/**
 * Whether linking an approved charge's bank debit to these card statements changes how the charge
 * is booked. A link only records what the ledger already did when all of these hold, and then the
 * charge is not re-flagged:
 * - the charge already was a card debit;
 * - it has no relevant documents, and its main business is one of the owner's internal wallets
 *   (the conditions under which the ledger booked an unlinked debit against a card account);
 * - the linked card account is exactly the account the ledger booked it against: the owner's
 *   only financial account numbered as the debit's reference.
 * Charges that are not approved have nothing to re-flag.
 */
export async function creditcardLinksChangeAccounting(
  injector: Injector,
  bankRow: Pick<BankTransactionRow, 'id' | 'charge_id'>,
  links: readonly StatementKey[],
): Promise<boolean> {
  const charge = await injector.get(ChargesProvider).getChargeByIdLoader.load(bankRow.charge_id);
  if (!charge || charge.accountant_status !== 'APPROVED') {
    return false;
  }

  const [chargeType, { mainBusinessId }, { invoiceCount, receiptCount }, adminContext] =
    await Promise.all([
      getChargeType(charge, injector),
      getChargeBusinesses(charge, injector),
      getChargeDocumentsMeta(charge, injector),
      injector.get(AdminContextProvider).getVerifiedAdminContext(),
    ]);
  if (chargeType !== ChargeTypeEnum.CreditcardBankCharge) {
    return true;
  }
  const bookedByReference =
    invoiceCount + receiptCount === 0 &&
    !!mainBusinessId &&
    adminContext.financialAccounts.internalWalletsIds.includes(mainBusinessId);
  if (!bookedByReference) {
    return true;
  }

  const legacyAccountIds = await injector
    .get(CreditCardStatementsProvider)
    .getLegacyReferenceAccountIdsByBankTransactionIdLoader.load(bankRow.id);
  const linkedAccountIds = new Set(links.map(link => link.cardAccountId));
  const keepsLegacyAccount =
    legacyAccountIds.length === 1 &&
    linkedAccountIds.size === 1 &&
    linkedAccountIds.has(legacyAccountIds[0]);
  return !keepsLegacyAccount;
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
  const { charges, bookingIssues } = await syncDeelDocuments(injector);
  for (const { charge, isNew, invoiceCount } of charges) {
    yield { __typename: 'DeelChargeSynced', charge, isNew, invoiceCount };
  }
  // credits the tenant's settings ask to book but the sync could not are left for a person to book
  return { affectedCount: charges.length, errors: bookingIssues };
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
 * Merges the plan's charges into its base charge and re-flags the charges for accountant review in
 * one transaction: if either fails, neither is kept, and the plan is reported as not merged.
 */
async function executeMergePlanInTransaction(
  injector: Injector,
  { baseChargeId, chargeIdsToMerge }: MergeChargePlan,
  chargeById: Map<string, IGetChargesByIdsResult>,
): Promise<{ baseCharge: IGetChargesByIdsResult | undefined }> {
  const degradedCharges = await injector.get(TenantAwareDBClient).transaction(async () => {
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
