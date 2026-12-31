import { randomUUID } from 'node:crypto';
import type { Injector } from 'graphql-modules';
import type { Currency } from '../../../shared/enums.js';
import { isUniqueViolation } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { NetSuiteRecordBody } from '../../app-providers/netsuite/netsuite-client.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { BusinessTripAttendeesProvider } from '../../business-trips/providers/business-trips-attendees.provider.js';
import { BusinessTripsProvider } from '../../business-trips/providers/business-trips.provider.js';
import type {
  BusinessTripProto,
  IGetBusinessTripsAttendeesByBusinessTripIdsResult,
} from '../../business-trips/types.js';
import {
  NetSuiteExpenseDocumentsProvider,
  type NetSuiteDocumentRow,
} from '../providers/netsuite-expense-documents.provider.js';
import { NetSuiteLinksProvider } from '../providers/netsuite-links.provider.js';
import { NetSuiteProvider } from '../providers/netsuite.provider.js';
import {
  firstEntryId,
  isEntryFor,
  nextEntryId,
  startOfEntryIds,
  type EntryPurpose,
} from './external-ids.helper.js';
import { badInput, notSetUp, onItsWay, type NetSuiteContext } from './netsuite-context.helper.js';
import type { NetSuitePostedLine, NetSuiteTripEntry } from './posted-lines.helper.js';
import {
  isStillInNetSuite,
  pushDocument,
  type NetSuiteDocumentRecord,
} from './send-expenses.helper.js';

/** What stands in NetSuite for one traveller of a trip */
export type TravellerInNetSuite = EntryInNetSuite & {
  attendee: IGetBusinessTripsAttendeesByBusinessTripIdsResult;
  /** null before anything of the trip was sent, or brought in */
  travelRecordId: string | null;
  /**
   * what NetSuite has on the trip in the books of every company, without the entry that charges it
   * to another one. Some may still wait for an approval, see `countsFor`
   */
  lines: NetSuitePostedLine[];
  /** the lines of that entry */
  charge: NetSuitePostedLine[];
};

/** The entry of a traveller for one purpose */
type EntryInNetSuite = {
  /** as it is stored already */
  before: NetSuiteDocumentRow | undefined;
  /** what NetSuite is to know it by */
  externalId: string;
  /** null when NetSuite does not have it, or somebody voided it there */
  netsuiteId: string | null;
};

/** Everything an entry of a trip is made from, for the given travellers or for all of them */
export async function tripInNetSuite(
  injector: Injector,
  { ownerId, accountId }: Pick<NetSuiteContext, 'ownerId' | 'accountId'>,
  {
    tripId,
    purpose,
    employeeIds,
  }: { tripId: string; purpose: EntryPurpose; employeeIds?: readonly string[] | null },
): Promise<{
  trip: BusinessTripProto;
  travellers: TravellerInNetSuite[];
  /** the external ids of all that this business has in NetSuite for the trip */
  sentIds: ReadonlySet<string>;
}> {
  const trip = await injector.get(BusinessTripsProvider).getBusinessTripsByIdLoader.load(tripId);
  if (trip?.owner_id !== ownerId) {
    throw badInput('This business trip was not found');
  }
  const [everyone, documents, links] = await Promise.all([
    injector
      .get(BusinessTripAttendeesProvider)
      .getBusinessTripsAttendeesByBusinessTripIdLoader.load(tripId),
    injector
      .get(NetSuiteExpenseDocumentsProvider)
      .getDocuments(ownerId, accountId, { businessTripId: tripId }),
    injector.get(NetSuiteLinksProvider).getLinks(ownerId, accountId, ['travel_record']),
  ]);
  if (employeeIds?.some(employeeId => !everyone.some(({ id }) => id === employeeId))) {
    throw notSetUp('The employee is not a traveller of this trip, so add them to it first');
  }
  const attendees = everyone.filter(({ id }) => !employeeIds || employeeIds.includes(id));
  const recordOf = new Map(
    links
      .filter(link => link.business_trip_id === tripId)
      .map(link => [link.business_id, link.netsuite_id]),
  );
  const netSuite = injector.get(NetSuiteProvider);
  const [lines, entries] = await Promise.all([
    netSuite.getLinesOfTravelRecords(attendees.flatMap(({ id }) => recordOf.get(id) ?? [])),
    netSuite.getEntriesOfTrip(tripId),
  ]);
  // By their external ids, so that an entry whose answer never arrived is not taken for a cost. Those
  // of another trip are what another company of the group charged to this business.
  const isCharge = (line: NetSuitePostedLine) => isEntryFor('RECHARGE', line, tripId);
  const linesOf = Map.groupBy(lines, line => line.travelRecordId);
  const travellers: TravellerInNetSuite[] = [];
  for (const attendee of attendees) {
    const travelRecordId = recordOf.get(attendee.id) ?? null;
    const own = (travelRecordId && linesOf.get(travelRecordId)) || [];
    travellers.push({
      attendee,
      travelRecordId,
      lines: own.filter(line => !isCharge(line)),
      charge: own.filter(isCharge),
      ...(await entryOf(injector, attendee, {
        firstId: `${startOfEntryIds(purpose, tripId)}${attendee.id}`,
        stored: documents.filter(
          document => document.purpose === purpose && document.employee_id === attendee.id,
        ),
        entries,
      })),
    });
  }
  return { trip, travellers, sentIds: new Set(documents.map(document => document.external_id)) };
}

/**
 * The entry of a traveller, which NetSuite knows by the same external id every time, so that there
 * is never a second one. It keeps that id when the traveller becomes another person here, as after
 * a merge. Only after somebody voided the entry it gets the next id: what is sent under the id of a
 * voided record changes nothing there.
 */
async function entryOf(
  injector: Injector,
  { name }: Pick<TravellerInNetSuite['attendee'], 'name'>,
  {
    firstId,
    stored,
    entries,
  }: {
    /** what the first entry of the traveller is known by */
    firstId: string;
    stored: readonly NetSuiteDocumentRow[];
    entries: readonly NetSuiteTripEntry[];
  },
): Promise<EntryInNetSuite> {
  const firstIds = new Set([firstId, ...stored.map(row => firstEntryId(row.external_id))]);
  const own = entries.filter(({ externalId }) => firstIds.has(firstEntryId(externalId)));
  const [standing, ...others] = own.filter(({ isVoided }) => !isVoided);
  if (standing && others.length > 0) {
    const numbers = [standing, ...others].map(({ id, number }) => number ?? id).join(', ');
    throw badInput(
      `NetSuite has more than one journal entry of the same kind for this trip of ${name}: ${numbers}. Delete all but one of them there, and try again`,
    );
  }
  if (standing) {
    const { id: netsuiteId, externalId } = standing;
    const before = stored.find(row => row.external_id === externalId) ?? stored[0];
    return { before, externalId, netsuiteId };
  }
  const [before] = stored;
  const voided = new Set(own.map(({ externalId }) => externalId));
  let externalId = before?.external_id ?? firstId;
  while (voided.has(externalId)) {
    externalId = nextEntryId(externalId);
  }
  if (
    before?.netsuite_id &&
    before.external_id === externalId &&
    (await isStillInNetSuite(injector, before, before.netsuite_id))
  ) {
    throw badInput(
      `The external ID of journal entry ${before.number ?? before.netsuite_id} was changed in NetSuite, so Accounter cannot update the entry. Put it back to ${externalId} there, and try again`,
    );
  }
  return { before, externalId, netsuiteId: null };
}

/**
 * What becomes of the entries that have nothing to move any more. Accounter cannot take back one
 * that NetSuite has, so it is marked with the reason, which says what a person has to do. Any other
 * is forgotten. Returns the ids of those that were marked.
 */
export async function markNeedless(
  injector: Injector,
  { ownerId }: Pick<NetSuiteContext, 'ownerId'>,
  entries: readonly EntryInNetSuite[],
  reason: string,
): Promise<string[]> {
  const documents = injector.get(NetSuiteExpenseDocumentsProvider);
  const marked: string[] = [];
  for (const { before, netsuiteId } of entries) {
    if (before && netsuiteId) {
      const { id } = before;
      await documents.markFailed({ ownerId, id, netsuiteId, error: reason });
      marked.push(id);
    } else if (before) {
      await documents.deleteDocument(before);
    }
  }
  return marked;
}

export type TripEntry = EntryInNetSuite &
  Pick<TravellerInNetSuite, 'attendee'> & {
    date: TimelessDateString;
    memo: string;
    total: number;
  };

/**
 * Stores what the entries of a trip say, all of them or none, before any of them is sent. Returns
 * the ids of their documents in the same order.
 */
export async function storeEntries(
  injector: Injector,
  { ownerId, accountId: netsuiteAccountId }: Pick<NetSuiteContext, 'ownerId' | 'accountId'>,
  {
    tripId,
    rechargedSubsidiaryId = null,
    ...kind
  }: {
    tripId: string;
    purpose: EntryPurpose;
    recordType: NetSuiteDocumentRecord;
    currency: Currency;
    rechargedSubsidiaryId?: string | null;
  },
  entries: readonly TripEntry[],
): Promise<string[]> {
  const documents = injector.get(NetSuiteExpenseDocumentsProvider);
  const stored = injector.get(TenantAwareDBClient).transaction(async client => {
    const ids: string[] = [];
    for (const { attendee, before, externalId, netsuiteId, date, memo, total } of entries) {
      const id = before?.id ?? randomUUID();
      const values = {
        id,
        ownerId,
        externalId,
        netsuiteId,
        rechargedSubsidiaryId,
        date,
        memo,
        currency: kind.currency,
        totalAmount: total,
      };
      if (!before) {
        await documents.insertDocument(
          {
            ...values,
            ...kind,
            netsuiteAccountId,
            source: 'ACCOUNTER',
            employeeId: attendee.id,
            businessTripId: tripId,
            syncState: 'PENDING',
          },
          client,
        );
      } else if (!(await documents.updateEntry(values, client))) {
        throw onItsWay();
      }
      ids.push(id);
    }
    return ids;
  });
  return stored.catch(error => {
    // somebody else stored the first entry of one of them since it was looked for
    throw isUniqueViolation(error) ? onItsWay() : error;
  });
}

/**
 * Sends an entry the way it was stored. While it waited for its turn somebody else may have stored
 * something else for the same traveller: theirs is then the one that is sent, by them.
 */
export async function pushEntry(
  injector: Injector,
  context: Pick<NetSuiteContext, 'ownerId' | 'localCurrency'>,
  { id, memo, date, total }: Pick<TripEntry, 'memo' | 'date' | 'total'> & { id: string },
  build: () => Promise<NetSuiteRecordBody>,
): Promise<void> {
  await pushDocument(injector, context, id, build, { memo, date, totalAmount: total });
}
