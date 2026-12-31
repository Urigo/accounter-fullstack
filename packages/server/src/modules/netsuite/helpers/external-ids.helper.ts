/**
 * What NetSuite knows the records by that Accounter makes. A record that is sent again under the
 * same external id is updated, so nothing is ever there twice.
 */

/** The records Accounter makes in NetSuite can be told apart by the start of their external id */
export const EXTERNAL_ID_PREFIX = 'accounter-';

type WithExternalId = { externalId: string | null };

const UUID = String.raw`[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}`;

/**
 * What a line of a NetSuite transaction is known by here. NetSuite gives the lines new numbers
 * whenever a transaction is sent again, which Accounter does, for this business or for another one
 * that uses the same NetSuite account. A line of those is known by its place among the others.
 */
export function lineKey(
  { id, transactionId, externalId }: WithExternalId & { id: string; transactionId: string },
  place: number,
): string {
  return externalId?.startsWith(EXTERNAL_ID_PREFIX) ? `${transactionId}:place-${place}` : id;
}

export function travelRecordExternalId(tripId: string, employeeId: string): string {
  return `${EXTERNAL_ID_PREFIX}trip-${tripId}-${employeeId}`;
}

/**
 * Whether Accounter made the Travel Record for this trip, also when the traveller was another person
 * here then, as before a merge
 */
export function isTravelRecordOf(tripId: string, { externalId }: WithExternalId): boolean {
  return externalId?.startsWith(travelRecordExternalId(tripId, '')) ?? false;
}

/** The trip and the traveller that Accounter made a Travel Record for; null for any other record */
export function travellerOfExternalId(
  externalId: string | null,
): { tripId: string; employeeId: string } | null {
  const wanted = `^${travelRecordExternalId(`(${UUID})`, `(${UUID})`)}$`;
  const [, tripId, employeeId] = new RegExp(wanted).exec(externalId ?? '') ?? [];
  return tripId && employeeId ? { tripId, employeeId } : null;
}

/**
 * Entries that move what a trip cost, one for each traveller: the part above the tax ceilings to an
 * account of its own, or all of it to another company of the group.
 */
export type EntryPurpose = 'EXCESS' | 'RECHARGE';

/** How the external ids of the entries for a purpose start: those of one trip, or all of them */
export function startOfEntryIds(purpose: EntryPurpose, tripId?: string): string {
  return `${EXTERNAL_ID_PREFIX}${purpose.toLowerCase()}-${tripId ? `${tripId}-` : ''}`;
}

/**
 * Whether it is an entry for the purpose, or a line of one: of the given trip, or of any trip of any
 * business that uses the same NetSuite account
 */
export function isEntryFor(
  purpose: EntryPurpose,
  { externalId }: WithExternalId,
  tripId?: string,
): boolean {
  return externalId?.startsWith(startOfEntryIds(purpose, tripId)) ?? false;
}

/**
 * The trip whose costs an entry moves, of whichever business that uses the same NetSuite account;
 * null for any other transaction
 */
export function tripMovedBy({ externalId }: WithExternalId): string | null {
  const [, tripId] =
    new RegExp(`^${EXTERNAL_ID_PREFIX}(?:excess|recharge)-(${UUID})-`).exec(externalId ?? '') ?? [];
  return tripId ?? null;
}

/**
 * What the costs are known by here that an entry moved, before the account of each: by the Travel
 * Record of the traveller. The entry itself gets another id after somebody voided it, or when the
 * traveller became another person in the business that made it.
 */
export function movedCostsKey(
  line: WithExternalId & { travelRecordId: string | null },
): string | null {
  const tripId = tripMovedBy(line);
  const purpose = isEntryFor('EXCESS', line) ? 'EXCESS' : 'RECHARGE';
  return tripId && `${startOfEntryIds(purpose, tripId)}travel-${line.travelRecordId}`;
}

/** An entry that came after a voided one has its number behind the id of the first: `…`, `…-2` */
function numbered(externalId: string): { first: string; number: number } {
  const [, first, number] = /^(.*-[\da-f]{12})(?:-(\d+))?$/.exec(externalId) ?? [];
  return first ? { first, number: Number(number ?? 1) } : { first: externalId, number: 1 };
}

/** The external id of the first entry, of the one with this id and those that came after it */
export function firstEntryId(externalId: string): string {
  return numbered(externalId).first;
}

/** The external id of the entry that comes after the one with this id */
export function nextEntryId(externalId: string): string {
  const { first, number } = numbered(externalId);
  return `${first}-${number + 1}`;
}
