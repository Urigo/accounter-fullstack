/**
 * The movements an authority shows on a file, each with what stands next to it in the books.
 *
 * - A payment or a refund should be a movement in the bank.
 * - An offset should be a movement of the opposite amount on another file of the business.
 * - A fine or interest exists at the authority only, until somebody books it.
 * - The rest (the charge of a report, an input tax credit, an amended report) is the authority's
 *   record of a report. Nothing stands next to a single row of those: reports are compared
 *   period by period.
 */
import type { StoredEvent } from './current-rows.helper.js';
import {
  subjectKeys,
  unmatchedAmount,
  type Difference,
  type StoredResolution,
} from './differences.helper.js';
import { existsAtAuthorityOnly, expectsBankMovement } from './event-codes.helper.js';
import { matchMovements, type BankMovement } from './matching.helper.js';

export type EventMatchKind = 'BANK' | 'OFFSET' | 'NOT_EXPECTED' | 'NONE';

export interface EventComparison {
  event: StoredEvent;
  matchKind: EventMatchKind;
  bankMovementId: string | null;
  /** the fingerprint of the row on another file this offset stands against */
  offsetWith: string | null;
  difference: Difference;
}

export interface BankOnlyMovement {
  bankMovementId: string;
  difference: Difference;
}

export interface EventsComparison {
  rows: EventComparison[];
  bankOnly: BankOnlyMovement[];
}

/** A transfer this close to the export may not be registered at the authority yet. */
export const REGISTRATION_LAG_DAYS = 7;

const matched = (subjectKey: string): Difference => ({
  subjectKey,
  status: 'MATCH',
  difference: 0,
  resolution: null,
  reopened: false,
});

const notCompared = (subjectKey: string, resolution?: StoredResolution): Difference => ({
  subjectKey,
  status: 'NOT_COMPARED',
  difference: null,
  resolution: resolution ?? null,
  reopened: false,
});

const dateOf = (event: StoredEvent): string | null => event.valueDate ?? event.registrationDate;

const shiftDays = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

export function compareEvents({
  events,
  bankMovements,
  offsetPairs,
  resolutions,
  coveredFrom,
  coveredTo,
}: {
  /** the movements of the file, each once */
  events: readonly StoredEvent[];
  /** the bank's movements with this authority; null when the bank could not be searched */
  bankMovements: readonly BankMovement[] | null;
  /** for an offset row, the fingerprint of the row it stands against on another file */
  offsetPairs: ReadonlyMap<string, string>;
  resolutions: ReadonlyMap<string, StoredResolution>;
  /** the dates the authority's movements cover; outside them the bank is not held to account */
  coveredFrom: string | null;
  coveredTo: string | null;
}): EventsComparison {
  const money = events.filter(event => expectsBankMovement(event.meaning) && dateOf(event));
  const matching = bankMovements
    ? matchMovements(
        money.map(event => ({
          key: event.fingerprint,
          date: dateOf(event)!,
          amount: event.amount,
        })),
        bankMovements,
      )
    : null;
  const bankOf = new Map<string, string>();
  for (const match of matching?.matches ?? []) {
    for (const key of match.eventKeys) bankOf.set(key, match.bankMovementId);
  }

  const rows = events.map((event): EventComparison => {
    const subjectKey = subjectKeys.event(event.fingerprint);
    const resolution = resolutions.get(subjectKey);
    const row = { event, bankMovementId: null, offsetWith: null } as const;

    if (expectsBankMovement(event.meaning)) {
      const bankMovementId = bankOf.get(event.fingerprint);
      if (bankMovementId) {
        return { ...row, matchKind: 'BANK', bankMovementId, difference: matched(subjectKey) };
      }
      return {
        ...row,
        matchKind: 'NONE',
        difference: matching
          ? unmatchedAmount({ subjectKey, amount: event.amount, resolution })
          : notCompared(subjectKey, resolution),
      };
    }
    if (event.meaning === 'OFFSET') {
      const offsetWith = offsetPairs.get(event.fingerprint);
      if (offsetWith) {
        return { ...row, matchKind: 'OFFSET', offsetWith, difference: matched(subjectKey) };
      }
      return {
        ...row,
        matchKind: 'NONE',
        difference: unmatchedAmount({ subjectKey, amount: event.amount, resolution }),
      };
    }
    if (existsAtAuthorityOnly(event.meaning)) {
      return {
        ...row,
        matchKind: 'NONE',
        difference: unmatchedAmount({ subjectKey, amount: event.amount, resolution }),
      };
    }
    return { ...row, matchKind: 'NOT_EXPECTED', difference: notCompared(subjectKey, resolution) };
  });

  const bankById = new Map((bankMovements ?? []).map(movement => [movement.id, movement]));
  const latestHeldToAccount = coveredTo ? shiftDays(coveredTo, -REGISTRATION_LAG_DAYS) : null;
  const bankOnly: BankOnlyMovement[] = [];
  for (const id of matching?.unmatchedBankMovementIds ?? []) {
    const movement = bankById.get(id);
    if (!movement || !coveredFrom || !latestHeldToAccount) continue;
    if (movement.date < coveredFrom || movement.date > latestHeldToAccount) continue;
    const subjectKey = subjectKeys.bankMovement(id);
    bankOnly.push({
      bankMovementId: id,
      // The authority shows nothing for it, so the difference is the whole movement.
      difference: unmatchedAmount({
        subjectKey,
        amount: -movement.amount,
        resolution: resolutions.get(subjectKey),
      }),
    });
  }

  return { rows, bankOnly };
}
