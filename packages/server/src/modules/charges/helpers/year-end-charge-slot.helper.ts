import type { GraphQLResolveInfo } from 'graphql';
import type { Injector } from 'graphql-modules';
import { getLogger } from '../../../observability/log.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import type { AdminContext } from '../../admin-context/types.js';
import { USER_ERROR_NAMES } from '../../ledger/helpers/ledger-error-text.helper.js';
import { isLedgerDateLocked } from '../../ledger/helpers/ledger-lock-date.helper.js';
import { isChargeLocked } from '../../ledger/helpers/ledger-lock.js';
import { isYearEndEstimate } from '../../ledger/helpers/year-end-estimate.helper.js';
import {
  missingRequiredInputs,
  yearEndInputs,
  type YearEndInput,
} from '../../ledger/helpers/year-end-inputs.helper.js';
import type { IGetLedgerRecordsByChargesIdsResult } from '../../ledger/types.js';
import { ChargesProvider } from '../providers/charges.provider.js';
import type { IGetChargesByIdsResult } from '../types.js';
import {
  FINANCIAL_CHARGE_KINDS,
  financialChargeKindOfValue,
  financialChargePeriodDate,
  type FinancialChargeKind,
} from './financial-charge-lookup.helper.js';
import {
  getChargeLedgerValidation,
  type ChargeLedgerValidation,
} from './ledger-validation-status.helper.js';

const { log } = getLogger(import.meta.url);

/** GraphQL `YearEndFinancialChargeSlot` parent: a slot of a business and period, and its charge */
export type YearEndFinancialChargeSlotProto = {
  ownerId: string;
  kind: FinancialChargeKind;
  /** The slot's period: the revaluation date, or December 31 of the year */
  period: TimelessDateString;
  /** The charge registered for the slot, when there is one */
  charge: IGetChargesByIdsResult | null;
  /** Whether the period's annual audit needs the slot's charge */
  required: boolean;
  /** The ledger lock of the slot's business */
  ledgerLock: TimelessDateString | null;
};

export type YearEndFinancialChargeSlotStatus =
  'MISSING' | 'DONE' | 'STALE' | 'FAILED' | 'NOT_CHECKED';

/** A slot's charge against a fresh generation of its ledger */
export type YearEndFinancialChargeSlotAssessment = {
  status: YearEndFinancialChargeSlotStatus;
  /** Why the generation failed, each a sentence for the user (FAILED) */
  failureReasons: string[];
  /**
   * FAILED with a ledger: the generation produced records and reported errors. The generators
   * store such a ledger, so the charge is not without one; it is incomplete.
   */
  generatedWithErrors: boolean;
  /** Stored records a fresh generation does not produce, that a regeneration would remove (STALE) */
  surplusRecordsCount: number;
  /** Records a fresh generation produces that are not stored, that a regeneration would add (STALE) */
  missingRecordsCount: number;
  /**
   * DONE although the stored ledger differs: the slot is locked, and no account would move by as
   * much as `LOCKED_ROUNDING_TOLERANCE` (see `differsByRoundingOnly`)
   */
  roundingOnly: boolean;
};

/**
 * The most an account may differ, in the local currency, for a locked ledger to count as differing
 * by rounding only: less than one whole unit. Ledgers stored before a calculation moved to whole
 * shekels differ from a fresh generation by agorot, which is no correction to post in an open year.
 */
export const LOCKED_ROUNDING_TOLERANCE = 1;

/**
 * Whether a regeneration would move every account by less than `LOCKED_ROUNDING_TOLERANCE`: the
 * net (debit less credit, local currency) of the records it would add, less that of the stored
 * records it would remove, per account. The dates of the records are not compared.
 */
export function differsByRoundingOnly(
  differences: NonNullable<ChargeLedgerValidation['differences']>,
): boolean {
  const netByAccount = new Map<string, number>();
  const add = (account: string | null, amount: string | number | null, sign: number) => {
    if (account && amount != null) {
      netByAccount.set(account, (netByAccount.get(account) ?? 0) + sign * Number(amount));
    }
  };
  const addRecord = (record: IGetLedgerRecordsByChargesIdsResult, sign: number) => {
    add(record.debit_entity1, record.debit_local_amount1, sign);
    add(record.debit_entity2, record.debit_local_amount2, sign);
    add(record.credit_entity1, record.credit_local_amount1, -sign);
    add(record.credit_entity2, record.credit_local_amount2, -sign);
  };
  for (const record of differences.unmatchedGeneratedRecords) {
    addRecord(record, 1);
  }
  for (const record of differences.unmatchedStoredRecords) {
    addRecord(record, -1);
  }
  return [...netByAccount.values()].every(net => Math.abs(net) < LOCKED_ROUNDING_TOLERANCE);
}

/**
 * Whether the annual audit of a period needs a kind's charge: the exchange revaluation and the tax
 * expenses always, the securities fair value once the business set its fair value adjustment tax
 * category, the others never (a business without fixed assets, employees or deposits has none).
 */
export function isYearEndFinancialChargeRequired(
  kind: FinancialChargeKind,
  adminContext: AdminContext,
): boolean {
  switch (kind) {
    case 'revaluation':
    case 'taxExpenses':
      return true;
    case 'securitiesFairValue':
      return !!adminContext.foreignSecurities.taxCategories
        .FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT;
    default:
      return false;
  }
}

/** The slots of a business for a period (`date`: as `findYearEndFinancialCharges` reads it) */
export function yearEndFinancialChargeSlots(
  ownerId: string,
  adminContext: AdminContext,
  date: TimelessDateString,
  registered: Partial<Record<FinancialChargeKind, IGetChargesByIdsResult>>,
  kinds: readonly FinancialChargeKind[] = FINANCIAL_CHARGE_KINDS,
): YearEndFinancialChargeSlotProto[] {
  return FINANCIAL_CHARGE_KINDS.filter(kind => kinds.includes(kind)).map(kind => ({
    ownerId,
    kind,
    period: financialChargePeriodDate(kind, date),
    charge: registered[kind] ?? null,
    required: isYearEndFinancialChargeRequired(kind, adminContext),
    ledgerLock: adminContext.ledgerLock ?? null,
  }));
}

/** The slot a charge fills, or `null` when it is not a registered year-end financial charge */
export async function yearEndFinancialChargeSlotOfCharge(
  injector: Injector,
  charge: IGetChargesByIdsResult,
): Promise<YearEndFinancialChargeSlotProto | null> {
  const row = await injector
    .get(ChargesProvider)
    .yearEndFinancialChargeByChargeIdLoader.load(charge.id);
  const kind = row && financialChargeKindOfValue(row.kind);
  if (!row || !kind) {
    return null;
  }
  const adminContext = await injector
    .get(AdminContextProvider)
    .adminContextByOwnerIdLoader.load(charge.owner_id);
  if (!adminContext) {
    return null;
  }
  return {
    ownerId: charge.owner_id,
    kind,
    period: row.period as TimelessDateString,
    charge,
    required: isYearEndFinancialChargeRequired(kind, adminContext),
    ledgerLock: adminContext.ledgerLock ?? null,
  };
}

/** What is said in place of an error that was not written for the user */
function unexpectedFailureReason(): string {
  return 'The ledger could not be generated because of an unexpected error';
}

function unbalancedLedgerReason(): string {
  return 'The generated ledger does not balance';
}

/** How the ledger generators wrap an error they caught: its text follows on the next line */
const WRAPPED_FAILURE = /^Failed to generate ledger records for charge ID="[^"]*"\n([\s\S]*)$/;
/**
 * A caught error that was not written for the user, as `String(error)` prints it: an `Error`, a
 * `TypeError`, the database's `error` and the like lead with their name. A `GraphQLError`, which
 * is how the server words an error for the user, prints its message alone.
 */
const INTERNAL_ERROR = /^[A-Za-z]*[Ee]rror\b/;
/** The errors that lead with their name and are written for the user all the same */
const USER_ERROR = new RegExp(`^(?:${USER_ERROR_NAMES.join('|')}): ([\\s\\S]+)$`);

/**
 * Why a ledger generation failed, as sentences a user may read.
 *
 * A generator answers a failure either with a message of its own ("Vacation reserves tax category
 * is not set"), or with whatever it caught, wrapped. A caught `GraphQLError` was written for the
 * user and is passed on. Anything else caught (an error of the code, the database or a library)
 * is replaced by a general sentence, so nothing internal is shown; it is logged instead.
 */
export function ledgerFailureReasons(
  failure: ChargeLedgerValidation['failure'],
  chargeId: string,
): string[] {
  switch (failure?.kind) {
    case 'errors':
      return failure.errors;
    case 'unbalanced':
      return [unbalancedLedgerReason()];
    case 'message': {
      const caught = failure.message.match(WRAPPED_FAILURE)?.[1];
      if (caught === undefined) {
        return [failure.message];
      }
      const userError = caught.match(USER_ERROR)?.[1];
      if (userError) {
        return [userError];
      }
      if (caught && !INTERNAL_ERROR.test(caught)) {
        return [caught];
      }
      log('warn', 'year-end-charge-ledger-generation-failed', { chargeId, failure: caught });
      return [unexpectedFailureReason()];
    }
    default:
      return [unexpectedFailureReason()];
  }
}

/**
 * A slot's status, from its charge's ledger: the stored records against a fresh generation, as
 * `Charge.metadata.invalidLedger` compares them.
 *
 * - MISSING: no charge is registered for the slot.
 * - DONE: the stored ledger is what a generation produces now (an empty one included, when the
 *   charge has nothing to book). Also a locked slot whose ledger differs by rounding only.
 * - STALE: the generation succeeds and differs. For a charge the ledger lock froze, the difference
 *   is what `regenerateLedgerRecords` would post after the lock date.
 * - FAILED: the generation fails or does not balance, or it produces a ledger and reports errors
 *   (`generatedWithErrors`).
 * - NOT_CHECKED: the charge is of another business than the one the request works in.
 *
 * Costly for a slot with a charge: it generates the charge's ledger. It writes nothing.
 */
export async function assessYearEndFinancialChargeSlot(
  slot: YearEndFinancialChargeSlotProto,
  context: GraphQLModules.Context,
  info: GraphQLResolveInfo,
): Promise<YearEndFinancialChargeSlotAssessment> {
  const assessment: YearEndFinancialChargeSlotAssessment = {
    status: 'MISSING',
    failureReasons: [],
    surplusRecordsCount: 0,
    missingRecordsCount: 0,
    roundingOnly: false,
    generatedWithErrors: false,
  };
  if (!slot.charge) {
    return assessment;
  }
  const validation = await getChargeLedgerValidation(slot.charge, context, info);
  switch (validation.status) {
    case 'VALID':
      return { ...assessment, status: 'DONE' };
    case 'DIFF':
      // only under the lock: an open charge that differs by rounding is simply regenerated
      if (
        validation.differences &&
        differsByRoundingOnly(validation.differences) &&
        (await isYearEndFinancialChargeSlotLocked(slot, context.injector))
      ) {
        return { ...assessment, status: 'DONE', roundingOnly: true };
      }
      return {
        ...assessment,
        status: 'STALE',
        surplusRecordsCount: validation.differences?.unmatchedStoredRecords.length ?? 0,
        missingRecordsCount: validation.differences?.unmatchedGeneratedRecords.length ?? 0,
      };
    case 'INVALID':
      return {
        ...assessment,
        status: 'FAILED',
        failureReasons: ledgerFailureReasons(validation.failure, slot.charge.id),
        generatedWithErrors: validation.failure?.kind === 'errors',
      };
    default:
      return { ...assessment, status: 'NOT_CHECKED' };
  }
}

const assessments = new WeakMap<
  YearEndFinancialChargeSlotProto,
  Promise<YearEndFinancialChargeSlotAssessment>
>();

/** `assessYearEndFinancialChargeSlot`, once per slot object: its fields share one generation */
export function yearEndFinancialChargeSlotAssessment(
  slot: YearEndFinancialChargeSlotProto,
  context: GraphQLModules.Context,
  info: GraphQLResolveInfo,
): Promise<YearEndFinancialChargeSlotAssessment> {
  let assessment = assessments.get(slot);
  if (!assessment) {
    assessment = assessYearEndFinancialChargeSlot(slot, context, info);
    assessments.set(slot, assessment);
  }
  return assessment;
}

/**
 * Whether the ledger lock covers the slot: its period is on or before the lock date, or its charge
 * reaches into the locked period. A locked slot's charge cannot be generated, and regenerating its
 * ledger does not change the frozen records: it posts corrections after the lock date.
 */
export async function isYearEndFinancialChargeSlotLocked(
  slot: YearEndFinancialChargeSlotProto,
  injector: Injector,
): Promise<boolean> {
  if (isLedgerDateLocked(slot.ledgerLock, slot.period)) {
    return true;
  }
  return !!slot.charge && isChargeLocked(slot.charge, injector, slot.ledgerLock ?? undefined);
}

const slotInputs = new WeakMap<YearEndFinancialChargeSlotProto, Promise<YearEndInput[]>>();

/**
 * What the slot's entry is computed from and whether it is there (see `yearEndInputs`), once per
 * slot object. Read for a slot with a charge too: its data may have gone missing since.
 */
export function yearEndFinancialChargeSlotInputs(
  slot: YearEndFinancialChargeSlotProto,
  context: GraphQLModules.Context,
  info: GraphQLResolveInfo,
): Promise<YearEndInput[]> {
  let inputs = slotInputs.get(slot);
  if (!inputs) {
    inputs = context.injector
      .get(AdminContextProvider)
      .adminContextByOwnerIdLoader.load(slot.ownerId)
      .then(adminContext => (adminContext ? yearEndInputs(slot, adminContext, context, info) : []));
    slotInputs.set(slot, inputs);
  }
  return inputs;
}

/**
 * Whether an existing year-end charge is still an estimate, which a lock up to `lockDate` must not
 * freeze: its period has not ended, or data it needs at the period's end is still missing, so its
 * stored ledger can be no better than what an estimate was computed from. Only for a period that
 * the lock would newly close; false for any other charge.
 */
export async function isUnsettledYearEndCharge(
  charge: IGetChargesByIdsResult,
  lockDate: TimelessDateString,
  context: GraphQLModules.Context,
  info: GraphQLResolveInfo,
): Promise<boolean> {
  const slot = await yearEndFinancialChargeSlotOfCharge(context.injector, charge);
  if (!slot || slot.period > lockDate || isLedgerDateLocked(slot.ledgerLock, slot.period)) {
    return false;
  }
  return (
    isYearEndEstimate(slot.period) ||
    missingRequiredInputs(await yearEndFinancialChargeSlotInputs(slot, context, info)).length > 0
  );
}
