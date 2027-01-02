/**
 * What the authority's own movement codes mean.
 *
 * The codes are stored as the authority gives them. The comparison does not work on codes but
 * on meanings: a payment is looked for in the bank, an offset is paired with a movement on
 * another account, a fine exists at the authority only. This list turns one into the other.
 *
 * Only the codes of the VAT account's detailed movements are listed. Whoever loads a snapshot
 * of another account states the meaning of each row, and a code that is on no list is OTHER.
 */
import type { AuthorityEventMeaning } from './rows.helper.js';
import type { AuthorityAccountKind } from './views.helper.js';

const VAT_EVENT_CODES: Record<string, AuthorityEventMeaning> = {
  /** output tax of a periodic report */
  '201': 'CHARGE',
  '202': 'CHARGE',
  /** an amended report */
  '211': 'ADJUSTMENT',
  /** an assessment the authority set */
  '220': 'ADJUSTMENT',
  /** a fine for a late report */
  '260': 'FINE',
  /** a refund used against a debt in another file */
  '290': 'OFFSET',
  /** a refund paid to the bank account */
  '291': 'REFUND',
  /** input tax credited by a periodic report */
  '600': 'CREDIT',
  /** a payment */
  '610': 'PAYMENT',
  /** the charge that stands against a refund */
  '681': 'CHARGE',
};

const EVENT_CODES: Partial<Record<AuthorityAccountKind, Record<string, AuthorityEventMeaning>>> = {
  VAT: VAT_EVENT_CODES,
};

/** The meaning of a code on an account, or null when the code is on no list. */
export function meaningOfEventCode(
  accountKind: AuthorityAccountKind,
  eventCode: string | null | undefined,
): AuthorityEventMeaning | null {
  if (!eventCode) return null;
  return EVENT_CODES[accountKind]?.[eventCode.trim()] ?? null;
}

/** Movements that should have a movement in the bank next to them. */
export function expectsBankMovement(meaning: AuthorityEventMeaning): boolean {
  return meaning === 'PAYMENT' || meaning === 'REFUND';
}

/** Movements that exist at the authority only, until somebody books them. */
export function existsAtAuthorityOnly(meaning: AuthorityEventMeaning): boolean {
  return meaning === 'FINE' || meaning === 'INTEREST';
}
