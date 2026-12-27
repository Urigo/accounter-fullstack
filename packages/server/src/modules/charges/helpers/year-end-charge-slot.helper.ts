import type { GraphQLResolveInfo } from 'graphql';
import type { Injector } from 'graphql-modules';
import { getLogger } from '../../../observability/log.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import type { AdminContext } from '../../admin-context/types.js';
import { isLedgerDateLocked } from '../../ledger/helpers/ledger-lock-date.helper.js';
import { isChargeLocked } from '../../ledger/helpers/ledger-lock.js';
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
  /** Stored records a fresh generation does not produce, that a regeneration would remove (STALE) */
  surplusRecordsCount: number;
  /** Records a fresh generation produces that are not stored, that a regeneration would add (STALE) */
  missingRecordsCount: number;
};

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
  const [row] = await injector
    .get(ChargesProvider)
    .getYearEndFinancialChargesByChargeIds([charge.id]);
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
 *   charge has nothing to book).
 * - STALE: the generation succeeds and differs. For a charge the ledger lock froze, the difference
 *   is what `regenerateLedgerRecords` would post after the lock date.
 * - FAILED: the generation fails, reports errors or does not balance.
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
  };
  if (!slot.charge) {
    return assessment;
  }
  const validation = await getChargeLedgerValidation(slot.charge, context, info);
  switch (validation.status) {
    case 'VALID':
      return { ...assessment, status: 'DONE' };
    case 'DIFF':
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
