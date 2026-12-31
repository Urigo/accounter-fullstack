import type { GraphQLResolveInfo } from 'graphql';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { fetchAllFilteredCharges } from '../../charges/helpers/filtered-charges.helper.js';
import { getChargeLedgerValidation } from '../../charges/helpers/ledger-validation-status.helper.js';
import { isUnsettledYearEndCharge } from '../../charges/helpers/year-end-charge-slot.helper.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';
import { isLedgerDateLocked } from './ledger-lock-date.helper.js';

/** Charges whose ledgers are generated at once by the check. Bounded: each takes DB connections. */
const READINESS_CONCURRENCY = 10;

export type LedgerLockBlockerReason =
  'NO_LEDGER' | 'STALE_LEDGER' | 'GENERATION_FAILED' | 'ESTIMATE';

export type LedgerLockReadiness = {
  date: TimelessDateString;
  /** the lock date the check was made against */
  currentLock: TimelessDateString | null;
  checkedChargesCount: number;
  blockers: { charge: IGetChargesByIdsResult; reason: LedgerLockBlockerReason }[];
};

/**
 * Whether the ledger can be locked up to `date`: every charge of the request's business with a date
 * on or before it, and one on or after the current lock date, must have a stored ledger that a
 * fresh generation agrees with. A charge blocks when
 * - NO_LEDGER: it has no stored records and a generation would write some dated up to `date`;
 * - STALE_LEDGER: a stored record dated on or before `date` is not what the generation produces, or
 *   a generated one dated there is not stored. That includes a correction a regeneration would post
 *   beside records the current lock froze. Differences dated after `date` stay open and do not
 *   block;
 * - GENERATION_FAILED: generating its ledger fails, reports errors or does not balance;
 * - ESTIMATE: it is a year-end charge whose period has not ended, or that lacks a required input. Its
 *   ledger can be what a generation produces and still not be the year's final entry.
 * Year-end financial charges that exist are otherwise charges like any other here.
 *
 * Costly: it generates the ledger of every candidate charge, a bounded number at a time. It only
 * reads, so it runs before the lock's transaction, not inside it.
 */
export async function checkLedgerLockReadiness(
  date: TimelessDateString,
  context: GraphQLModules.Context,
  info: GraphQLResolveInfo,
): Promise<LedgerLockReadiness> {
  const { injector } = context;
  const { ledgerLock, ownerId } = await injector
    .get(AdminContextProvider)
    .getVerifiedAdminContext();
  const currentLock = ledgerLock ?? null;

  const readiness: LedgerLockReadiness = {
    date,
    currentLock,
    checkedChargesCount: 0,
    blockers: [],
  };
  if (currentLock && date <= currentLock) {
    return readiness;
  }

  const charges = await fetchAllFilteredCharges(injector, {
    filters: { byOwners: [ownerId], toAnyDate: date, fromAnyDate: currentLock ?? undefined },
  });
  readiness.checkedChargesCount = charges.length;

  for (let index = 0; index < charges.length; index += READINESS_CONCURRENCY) {
    await Promise.all(
      charges.slice(index, index + READINESS_CONCURRENCY).map(async charge => {
        const { status, differences } = await getChargeLedgerValidation(charge, context, info);
        if (status === 'INVALID') {
          readiness.blockers.push({ charge, reason: 'GENERATION_FAILED' });
          return;
        }
        const differsUpToDate =
          status === 'DIFF' &&
          !!differences &&
          [...differences.unmatchedStoredRecords, ...differences.unmatchedGeneratedRecords].some(
            record => isLedgerDateLocked(date, record.invoice_date, record.value_date),
          );
        if (differsUpToDate) {
          readiness.blockers.push({
            charge,
            reason: differences.storedRecordsCount > 0 ? 'STALE_LEDGER' : 'NO_LEDGER',
          });
        } else if (await isUnsettledYearEndCharge(charge, date, context, info)) {
          readiness.blockers.push({ charge, reason: 'ESTIMATE' });
        }
      }),
    );
  }

  readiness.blockers.sort((a, b) => a.charge.id.localeCompare(b.charge.id));
  return readiness;
}
