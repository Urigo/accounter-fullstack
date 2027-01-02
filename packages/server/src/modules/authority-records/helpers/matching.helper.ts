/**
 * Pairs the money movements an authority shows with the movements in the bank.
 *
 * A payment the authority registered should be a transfer out of the bank, and a refund it paid
 * should be a transfer in. Both carry the same sign here: an authority's payment row is negative
 * (it lowers what the business owes) and the bank's row is negative (money left the account).
 *
 * The authority registers a transfer a few days after it left the bank, and one transfer can
 * cover several rows at the authority (a payment split between topics), so a bank movement is
 * first paired with one row of the same amount, and then with a few rows that add up to it.
 */
import { AUTHORITY_TOLERANCE } from './checks.helper.js';
import { round2 } from './rows.helper.js';

export interface AuthorityMoneyMovement {
  /** the movement's fingerprint */
  key: string;
  date: string;
  amount: number;
}

export interface BankMovement {
  id: string;
  date: string;
  amount: number;
}

export interface MovementMatch {
  bankMovementId: string;
  /** the authority rows this bank movement covers */
  eventKeys: string[];
}

export interface MovementMatching {
  matches: MovementMatch[];
  unmatchedEventKeys: string[];
  unmatchedBankMovementIds: string[];
}

/** How far apart the bank's date and the authority's can be. */
export const MATCH_WINDOW_DAYS = 10;
/** The most authority rows one bank movement is split into. */
const MAX_ROWS_PER_TRANSFER = 5;
/** Subsets are searched among the nearest rows only, which keeps the search small. */
const MAX_CANDIDATES = 14;

const DAY = 24 * 60 * 60 * 1000;

const daysApart = (a: string, b: string): number =>
  Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY;

const close = (a: number, b: number): boolean => Math.abs(round2(a - b)) <= AUTHORITY_TOLERANCE;

/** A few of `candidates` that add up to `target`, or null. Smallest groups are tried first. */
function subsetAddingUpTo(
  candidates: readonly AuthorityMoneyMovement[],
  target: number,
): AuthorityMoneyMovement[] | null {
  const pool = candidates.slice(0, MAX_CANDIDATES);
  for (let size = 2; size <= Math.min(MAX_ROWS_PER_TRANSFER, pool.length); size++) {
    const found = pick(pool, 0, size, target, []);
    if (found) return found;
  }
  return null;
}

function pick(
  pool: readonly AuthorityMoneyMovement[],
  from: number,
  left: number,
  target: number,
  chosen: AuthorityMoneyMovement[],
): AuthorityMoneyMovement[] | null {
  if (left === 0) {
    return close(
      chosen.reduce((sum, movement) => sum + movement.amount, 0),
      target,
    )
      ? [...chosen]
      : null;
  }
  for (let index = from; index <= pool.length - left; index++) {
    chosen.push(pool[index]);
    const found = pick(pool, index + 1, left - 1, target, chosen);
    chosen.pop();
    if (found) return found;
  }
  return null;
}

export function matchMovements(
  events: readonly AuthorityMoneyMovement[],
  bankMovements: readonly BankMovement[],
  windowDays: number = MATCH_WINDOW_DAYS,
): MovementMatching {
  const openEvents = new Map(events.map(event => [event.key, event]));
  const openBank = new Map(bankMovements.map(movement => [movement.id, movement]));
  const matches: MovementMatch[] = [];

  // One row for one transfer: the nearest in time of those with the same amount.
  const byDate = [...bankMovements].sort(
    (a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id),
  );
  for (const movement of byDate) {
    let nearest: AuthorityMoneyMovement | null = null;
    for (const event of openEvents.values()) {
      if (!close(event.amount, movement.amount)) continue;
      const apart = daysApart(event.date, movement.date);
      if (apart > windowDays) continue;
      if (
        !nearest ||
        apart < daysApart(nearest.date, movement.date) ||
        (apart === daysApart(nearest.date, movement.date) && event.key < nearest.key)
      ) {
        nearest = event;
      }
    }
    if (nearest) {
      matches.push({ bankMovementId: movement.id, eventKeys: [nearest.key] });
      openEvents.delete(nearest.key);
      openBank.delete(movement.id);
    }
  }

  // Several rows for one transfer.
  for (const movement of byDate) {
    if (!openBank.has(movement.id)) continue;
    const candidates = [...openEvents.values()]
      .filter(
        event =>
          Math.sign(event.amount) === Math.sign(movement.amount) &&
          daysApart(event.date, movement.date) <= windowDays,
      )
      .sort(
        (a, b) =>
          daysApart(a.date, movement.date) - daysApart(b.date, movement.date) ||
          a.key.localeCompare(b.key),
      );
    const group = subsetAddingUpTo(candidates, movement.amount);
    if (group) {
      matches.push({ bankMovementId: movement.id, eventKeys: group.map(event => event.key) });
      for (const event of group) openEvents.delete(event.key);
      openBank.delete(movement.id);
    }
  }

  return {
    matches,
    unmatchedEventKeys: [...openEvents.keys()],
    unmatchedBankMovementIds: [...openBank.keys()],
  };
}

/**
 * Pairs the offsets between two files: a refund on one file that the authority used against a
 * debt on another shows as two rows of opposite amounts around the same day, and no money moves
 * in the bank. Returns, for each offset row, the key of the row it stands against.
 */
export function pairOffsets(
  offsets: ReadonlyArray<AuthorityMoneyMovement & { accountId: string }>,
  windowDays: number = MATCH_WINDOW_DAYS,
): Map<string, string> {
  const pairs = new Map<string, string>();
  const sorted = [...offsets].sort(
    (a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key),
  );
  for (const offset of sorted) {
    if (pairs.has(offset.key)) continue;
    const other = sorted.find(
      candidate =>
        !pairs.has(candidate.key) &&
        candidate.key !== offset.key &&
        candidate.accountId !== offset.accountId &&
        close(candidate.amount, -offset.amount) &&
        daysApart(candidate.date, offset.date) <= windowDays,
    );
    if (other) {
      pairs.set(offset.key, other.key);
      pairs.set(other.key, offset.key);
    }
  }
  return pairs;
}
