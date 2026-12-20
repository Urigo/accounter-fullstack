import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { isYearLocked } from '../../ledger/helpers/ledger-lock-date.helper.js';
import { ChargeSpreadProvider } from '../providers/charge-spread.provider.js';
import { ChargesProvider } from '../providers/charges.provider.js';

type SpreadEntry = { year: string; amount?: number | string | null };

const yearOf = (date: string) => date.slice(0, 4);
const entryKey = (entry: SpreadEntry) =>
  `${yearOf(entry.year)}:${entry.amount == null ? '' : Number(entry.amount)}`;

/**
 * The years a spread change adds, removes or changes the amount of. A spread sent again as it is
 * stored changes no year.
 */
export function changedSpreadYears(
  existing: readonly SpreadEntry[],
  next: readonly SpreadEntry[],
): string[] {
  const before = new Set(existing.map(entryKey));
  const after = new Set(next.map(entryKey));
  const years = new Set<string>();
  for (const key of before) if (!after.has(key)) years.add(key.split(':')[0]);
  for (const key of after) if (!before.has(key)) years.add(key.split(':')[0]);
  return [...years].sort();
}

/**
 * The locked years a spread change touches: a year whose 31 December is on or before the ledger
 * lock. The ledger books a spread's share of a year on that 31 December, so it cannot follow such
 * a change.
 */
export function lockedSpreadYears(
  existing: readonly SpreadEntry[],
  next: readonly SpreadEntry[],
  lockDate: TimelessDateString | null | undefined,
): string[] {
  return changedSpreadYears(existing, next).filter(year =>
    isYearLocked(`${year}-12-31` as TimelessDateString, lockDate),
  );
}

/**
 * Refuses, before anything is written, a change to the spread (years of relevance) of any of the
 * charges that touches a year the charge owner's ledger has locked. A correction to a locked year
 * goes through the next open year as a prior-period correction.
 */
export async function refuseSpreadChangeIntoLockedYear(
  injector: Injector,
  chargeIds: readonly string[],
  next: readonly SpreadEntry[],
): Promise<void> {
  for (const chargeId of chargeIds) {
    const charge = await injector.get(ChargesProvider).getChargeByIdLoader.load(chargeId);
    if (!charge) continue;
    const [context, existing] = await Promise.all([
      injector.get(AdminContextProvider).adminContextByOwnerIdLoader.load(charge.owner_id),
      injector.get(ChargeSpreadProvider).getChargeSpreadByChargeIdLoader.load(chargeId),
    ]);
    const locked = lockedSpreadYears(
      (existing ?? []).map(record => ({ year: record.year_of_relevance, amount: record.amount })),
      next,
      context?.ledgerLock,
    );
    if (locked.length) {
      throw new GraphQLError(
        `The ledger is locked up to ${context?.ledgerLock}, so the spread of charge ID="${chargeId}" cannot change for ${locked.join(', ')}. Book a correction to a locked year in the next open year, as a prior-period correction.`,
      );
    }
  }
}
