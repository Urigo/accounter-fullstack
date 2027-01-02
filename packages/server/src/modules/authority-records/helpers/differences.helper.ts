/**
 * Where a figure of the authority stands against the same figure in the books.
 *
 * A difference stays open until a person decides about it: explains it, books it, or raises it
 * with the authority. The decision is written for one difference. When the amounts move and the
 * difference is no longer the one it was written for, it is open again, with the old decision
 * shown next to it.
 */
import { AUTHORITY_TOLERANCE } from './checks.helper.js';
import { round2 } from './rows.helper.js';

export type AuthorityResolutionKind = 'EXPLAINED' | 'BOOKED' | 'RAISED_WITH_AUTHORITY';

export type AuthorityDifferenceStatus =
  | 'MATCH'
  | 'OPEN'
  | AuthorityResolutionKind
  /** the books have no figure to hold the authority's against */
  | 'NOT_COMPARED';

/** Two differences this close are the same difference. */
const SAME_DIFFERENCE = 0.005;

export interface StoredResolution {
  subjectKey: string;
  kind: AuthorityResolutionKind;
  note: string;
  authorityValue: string | null;
  booksValue: string | null;
  difference: number | null;
  chargeId: string | null;
  resolvedBy: string | null;
  resolvedAt: Date;
}

export interface Difference {
  subjectKey: string;
  status: AuthorityDifferenceStatus;
  /** the authority's figure less the books'; null when there is nothing to compare */
  difference: number | null;
  /** the decision about this subject, whether or not it still holds */
  resolution: StoredResolution | null;
  /** the decision was written for another difference, so the subject is open again */
  reopened: boolean;
}

/** What a subject is known by. It outlives the snapshot the difference was seen in. */
export const subjectKeys = {
  balance: (): string => 'balance:total',
  period: (form: string, periodFrom: string): string => `period:${form}:${periodFrom}`,
  filing: (form: string, taxYear: number): string => `filing:${form}:${taxYear}`,
  event: (fingerprint: string): string => `event:${fingerprint}`,
  bankMovement: (transactionId: string): string => `bank:${transactionId}`,
  fact: (key: string): string => `fact:${key}`,
  notice: (fingerprint: string): string => `notice:${fingerprint}`,
} as const;

export type SubjectKind = 'balance' | 'period' | 'filing' | 'event' | 'bank' | 'fact' | 'notice';

const SUBJECT_KINDS: readonly SubjectKind[] = [
  'balance',
  'period',
  'filing',
  'event',
  'bank',
  'fact',
  'notice',
];

/** The kind of a subject key and the rest of it, or null when the key is not one of ours. */
export function parseSubjectKey(key: string): { kind: SubjectKind; rest: string } | null {
  const separator = key.indexOf(':');
  if (separator < 1) return null;
  const kind = key.slice(0, separator) as SubjectKind;
  const rest = key.slice(separator + 1);
  if (!SUBJECT_KINDS.includes(kind) || !rest) return null;
  return { kind, rest };
}

/**
 * Compares an amount of the authority with the books'.
 *
 * `books` null means the books have no such figure (no payroll was run in Accounter for the
 * month, say): nothing is compared, and nothing is reported as a difference.
 */
export function compareAmounts({
  subjectKey,
  authority,
  books,
  resolution,
}: {
  subjectKey: string;
  authority: number | null;
  books: number | null;
  resolution: StoredResolution | null | undefined;
}): Difference {
  if (authority == null || books == null) {
    return {
      subjectKey,
      status: 'NOT_COMPARED',
      difference: null,
      resolution: resolution ?? null,
      reopened: false,
    };
  }
  const difference = round2(authority - books);
  if (Math.abs(difference) <= AUTHORITY_TOLERANCE) {
    return { subjectKey, status: 'MATCH', difference, resolution: null, reopened: false };
  }
  return withResolution(subjectKey, difference, resolution, stored =>
    stored.difference == null ? false : Math.abs(stored.difference - difference) <= SAME_DIFFERENCE,
  );
}

/**
 * A movement that has nothing next to it on the other side: a fine the books do not know, a
 * bank transfer the authority does not show. The whole amount is the difference.
 */
export function unmatchedAmount({
  subjectKey,
  amount,
  resolution,
}: {
  subjectKey: string;
  amount: number;
  resolution: StoredResolution | null | undefined;
}): Difference {
  const difference = round2(amount);
  return withResolution(subjectKey, difference, resolution, stored =>
    stored.difference == null ? false : Math.abs(stored.difference - difference) <= SAME_DIFFERENCE,
  );
}

/**
 * Compares a detail (an address, a reporting frequency) of the authority with the books'. The
 * values arrive already normalized. A decision holds while both values are the ones it was
 * written for.
 */
export function compareValues({
  subjectKey,
  authority,
  books,
  authorityRaw,
  booksRaw,
  resolution,
}: {
  subjectKey: string;
  authority: string | null;
  books: string | null;
  /** the values as shown, which a decision records */
  authorityRaw: string | null;
  booksRaw: string | null;
  resolution: StoredResolution | null | undefined;
}): Difference {
  if (authority == null || books == null) {
    return {
      subjectKey,
      status: 'NOT_COMPARED',
      difference: null,
      resolution: resolution ?? null,
      reopened: false,
    };
  }
  if (authority === books) {
    return { subjectKey, status: 'MATCH', difference: null, resolution: null, reopened: false };
  }
  return withResolution(
    subjectKey,
    null,
    resolution,
    stored => stored.authorityValue === authorityRaw && stored.booksValue === booksRaw,
  );
}

function withResolution(
  subjectKey: string,
  difference: number | null,
  resolution: StoredResolution | null | undefined,
  holds: (resolution: StoredResolution) => boolean,
): Difference {
  if (!resolution) {
    return { subjectKey, status: 'OPEN', difference, resolution: null, reopened: false };
  }
  if (holds(resolution)) {
    return { subjectKey, status: resolution.kind, difference, resolution, reopened: false };
  }
  return { subjectKey, status: 'OPEN', difference, resolution, reopened: true };
}

/** Whether somebody still has to look at the subject. */
export const needsAttention = (status: AuthorityDifferenceStatus): boolean => status === 'OPEN';

/** How an amount is written into a decision, so that it reads the same every time. */
export const amountText = (amount: number | null): string | null =>
  amount == null ? null : round2(amount).toFixed(2);
