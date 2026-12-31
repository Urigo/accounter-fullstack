import type { Injector } from 'graphql-modules';
import { roundToAgorot } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { BusinessTripsProvider } from '../../business-trips/providers/business-trips.provider.js';
import type { ExpenseTypeRow } from '../../employee-expenses/providers/expense-types.provider.js';
import { ExpenseTypesProvider } from '../../employee-expenses/providers/expense-types.provider.js';
import {
  NetSuiteExpenseDocumentsProvider,
  type NetSuiteDocumentRow,
} from '../providers/netsuite-expense-documents.provider.js';
import { NetSuiteLinksProvider } from '../providers/netsuite-links.provider.js';
import { NetSuiteProvider } from '../providers/netsuite.provider.js';
import { expenseMappings, type Mappings } from './expense-types.helper.js';
import { isEntryFor } from './external-ids.helper.js';
import type { NetSuiteContext } from './netsuite-context.helper.js';
import { storedLists } from './netsuite-lists.helper.js';
import type { NetSuiteTravelRecord } from './netsuite.helper.js';
import {
  costsByAccount,
  countsFor,
  isCostLine,
  type NetSuitePostedLine,
} from './posted-lines.helper.js';
import { excessOfTraveller } from './traveller-excess.helper.js';

/**
 * What the travelling of a business cost by its NetSuite books: every cost by trip, and by who
 * spent it. It is the list accountants go through by hand to work out the excess expenses of a year.
 */

export type TravelReportOptions = {
  fromDate: TimelessDateString;
  toDate: TimelessDateString;
  /**
   * Take the trips that ended within the range and all they cost, also what was booked before it,
   * such as a flight that was bought in the year before
   */
  wholeTrips: boolean;
};

export type TravelReportTrip = NetSuiteTravelRecord & {
  /** the trip and the traveller in Accounter, once it was sent from there or brought in */
  businessTripId: string | null;
  employeeBusinessId: string | null;
  /** the journal entry that moved the traveller's excess to its account, once it was sent */
  excessDocument: NetSuiteDocumentRow | null;
  /** the journal entry that charged the trip to another company of the group, once it was sent */
  chargeDocument: NetSuiteDocumentRow | null;
  /** the name of the company that bears the trip by NetSuite's books, once it took such an entry */
  chargedTo: string | null;
  /** the trip cost something else since it was charged */
  isChargeOutdated: boolean;
};

export type TravelReportLine = NetSuitePostedLine & {
  netsuiteAccountId: string;
  /** who travelled, or spent it */
  spentBy: string | null;
  booksCurrency: string | null;
  /** it is on an account that only trips use, and nobody chose its trip */
  isMissingTrip: boolean;
};

/** What one or more employees travelled for, each on a trip of their own */
export type TravelReportEvent = { name: string; tripIds: string[] };

export type TravelReport = TravelReportOptions & {
  ownerId: string;
  /** by the day they started */
  trips: TravelReportTrip[];
  /** the same trips, by what they were for */
  events: TravelReportEvent[];
  /** by date */
  lines: TravelReportLine[];
};

/** The accounts of expense types that can only be chosen on a trip */
export function travelAccounts(
  types: ReadonlyArray<Pick<ExpenseTypeRow, 'id' | 'scope'>>,
  mappings: Mappings,
): Set<string> {
  const accountsOf = (scopes: string[]) =>
    types
      .filter(type => scopes.includes(type.scope))
      .map(type => mappings.get(type.id)?.accountId)
      .filter(accountId => !!accountId) as string[];
  const elsewhere = new Set(accountsOf(['LOCAL', 'BOTH']));
  return new Set(accountsOf(['TRIP']).filter(accountId => !elsewhere.has(accountId)));
}

/** Who each journal entry owes, for those that owe one employee only */
export function owedBy(lines: readonly NetSuitePostedLine[]): Map<string, string> {
  const owed = new Map<string, Set<string>>();
  for (const line of lines) {
    if (line.accountType === 'AcctPay' && line.credit > 0 && line.entityName) {
      const names = owed.get(line.transactionId) ?? new Set();
      owed.set(line.transactionId, names.add(line.entityName));
    }
  }
  return new Map(
    [...owed].flatMap(([id, names]) => (names.size === 1 ? [[id, [...names][0]!]] : [])),
  );
}

export async function travelReport(
  injector: Injector,
  context: NetSuiteContext,
  options: TravelReportOptions,
): Promise<TravelReport> {
  const { ownerId, accountId, settings } = context;
  const { fromDate, toDate, wholeTrips } = options;
  const netSuite = injector.get(NetSuiteProvider);
  const isInOwnBooks = (line: NetSuitePostedLine) =>
    !settings.subsidiaryId || line.subsidiaryId === settings.subsidiaryId;
  const documents = injector.get(NetSuiteExpenseDocumentsProvider);
  const [types, mappings, lists, links, excesses, charges] = await Promise.all([
    injector.get(ExpenseTypesProvider).getTypes(ownerId),
    expenseMappings(injector, context),
    storedLists(injector, context),
    injector.get(NetSuiteLinksProvider).getLinks(ownerId, accountId, ['travel_record']),
    documents.getDocuments(ownerId, accountId, { purpose: 'EXCESS' }),
    documents.getDocuments(ownerId, accountId, { purpose: 'RECHARGE' }),
  ]);
  const accounts = travelAccounts(types, mappings);
  const [posted, ofEmployees, tripsBetween] = await Promise.all([
    netSuite.getTravelReportLines(fromDate, toDate, [...accounts]),
    settings.employeePayableAccountId
      ? netSuite.getPayableJournalLines(settings.employeePayableAccountId, fromDate, toDate)
      : [],
    netSuite.getTravelRecordsBetween(fromDate, toDate),
  ]);

  const found = new Map(
    // what one company owes another can stand on the account that owes employees
    [...posted, ...ofEmployees.filter(line => !isEntryFor('RECHARGE', line))].map(line => [
      line.id,
      line,
    ]),
  );
  const records = new Map(tripsBetween.map(record => [record.id, record]));
  let ofTrips: NetSuitePostedLine[] | null = null;
  if (wholeTrips) {
    for (const [id, { toDate: end }] of records) {
      if (!end || end < fromDate || end > toDate) {
        records.delete(id);
      }
    }
    ofTrips = await netSuite.getLinesOfTravelRecords([...records.keys()]);
    for (const line of ofTrips) {
      if (line.isPosted) {
        found.set(line.id, line);
      }
    }
  } else {
    const further = [...found.values()]
      .map(line => line.travelRecordId)
      .filter(id => id !== null && !records.has(id)) as string[];
    for (const record of await netSuite.getTravelRecords(further)) {
      records.set(record.id, record);
    }
  }

  const journalEmployees = owedBy([...found.values()]);
  const lines = [...found.values()]
    .filter(
      line =>
        isCostLine(line) &&
        isInOwnBooks(line) &&
        (!line.travelRecordId || records.has(line.travelRecordId)),
    )
    .map(line => ({
      ...line,
      netsuiteAccountId: accountId,
      spentBy:
        (line.travelRecordId ? records.get(line.travelRecordId)?.employeeName : null) ??
        (line.transactionType === 'ExpRept'
          ? line.entityName
          : (journalEmployees.get(line.transactionId) ?? null)),
      booksCurrency: line.subsidiaryId
        ? (lists.SUBSIDIARY.get(line.subsidiaryId)?.currency ?? null)
        : null,
      isMissingTrip: !line.travelRecordId && accounts.has(line.accountId),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const linked = new Map(links.map(link => [link.netsuite_id, link]));
  const trips = [...records.values()]
    // a trip of another subsidiary has no line here, and belongs to somebody else's report
    .filter(
      record =>
        lines.some(line => line.travelRecordId === record.id) ||
        isOfSubsidiary(record, lists.EMPLOYEE, settings.subsidiaryId),
    )
    .map(record => {
      const businessTripId = linked.get(record.id)?.business_trip_id ?? null;
      const employeeBusinessId = linked.get(record.id)?.business_id ?? null;
      const ofTrip = (rows: readonly NetSuiteDocumentRow[]) =>
        rows.find(
          document =>
            document.business_trip_id === businessTripId &&
            document.employee_id === employeeBusinessId,
        ) ?? null;
      return {
        ...record,
        businessTripId,
        employeeBusinessId,
        excessDocument: ofTrip(excesses),
        chargeDocument: ofTrip(charges),
        chargedTo: null as string | null,
        isChargeOutdated: false,
      };
    })
    .sort((a, b) => (a.fromDate ?? '').localeCompare(b.fromDate ?? ''));

  const charged = trips.filter(trip => trip.chargeDocument);
  ofTrips ??= await netSuite.getLinesOfTravelRecords(charged.map(({ id }) => id));
  const linesOf = Map.groupBy(ofTrips, line => line.travelRecordId);
  for (const trip of charged) {
    const { businessTripId, chargeDocument } = trip;
    const all = (linesOf.get(trip.id) ?? []).filter(line => countsFor(businessTripId, line));
    const isSent = chargeDocument!.sync_state === 'SYNCED';
    // The books of the other company say who bears the trip, also when NetSuite refused a later
    // change of the entry. Accounter may not be allowed to see them.
    const bearer =
      all.find(line => isEntryFor('RECHARGE', line, businessTripId!) && !isInOwnBooks(line))
        ?.subsidiaryId ?? (isSent ? chargeDocument!.recharged_subsidiary_id : null);
    trip.chargedTo = bearer ? (lists.SUBSIDIARY.get(bearer)?.name ?? bearer) : null;
    // What was charged is the whole trip, also what was booked outside the range. When the trip cost
    // nothing else since, its costs and the entry that took them away come to nothing on each account.
    trip.isChargeOutdated = isSent && costsByAccount(all.filter(isInOwnBooks)).length > 0;
  }
  return { ...options, ownerId, trips, events: eventsOf(trips), lines };
}

/**
 * The trips by what they were for, in the order they come in: by the day they started. NetSuite has
 * a trip for each traveller, so those who went to one company retreat are found by their comments,
 * and by dates that overlap: the same words half a year later are another event. The travellers of
 * one trip in Accounter belong together whatever their comments and dates.
 */
export function eventsOf(
  trips: ReadonlyArray<
    Pick<TravelReportTrip, 'id' | 'name' | 'comments' | 'fromDate' | 'toDate' | 'businessTripId'>
  >,
): TravelReportEvent[] {
  type Event = TravelReportEvent & {
    subject: string | null;
    until: string | null;
    businessTripIds: Set<string>;
  };
  const events: Event[] = [];
  for (const { id, name, comments, fromDate, toDate, businessTripId } of trips) {
    const subject = comments?.trim().replaceAll(/\s+/g, ' ').toLowerCase() || null;
    const event =
      events.find(
        ({ businessTripIds }) => !!businessTripId && businessTripIds.has(businessTripId),
      ) ??
      events.find(
        event =>
          subject !== null &&
          event.subject === subject &&
          !!fromDate &&
          !!event.until &&
          fromDate <= event.until,
      );
    if (event) {
      event.tripIds.push(id);
      if (toDate && (!event.until || toDate > event.until)) {
        event.until = toDate;
      }
      if (businessTripId) {
        event.businessTripIds.add(businessTripId);
      }
    } else {
      events.push({
        name: comments?.trim() || name || id,
        tripIds: [id],
        subject,
        until: toDate,
        businessTripIds: new Set(businessTripId ? [businessTripId] : []),
      });
    }
  }
  return events.map(({ name, tripIds }) => ({ name, tripIds }));
}

function isOfSubsidiary(
  record: NetSuiteTravelRecord,
  employees: ReadonlyMap<string, { subsidiaryId: string | null }>,
  subsidiaryId: string | null,
): boolean {
  return (
    !subsidiaryId ||
    (!!record.employeeId && employees.get(record.employeeId)?.subsidiaryId === subsidiaryId)
  );
}

/**
 * The part of a traveller's trip above the tax ceilings, worked out in Accounter. Null with no
 * problem when the trip is not in Accounter yet.
 */
export async function excessOfTrip(
  injector: Injector,
  ownerId: string,
  { businessTripId, employeeBusinessId }: TravelReportTrip,
): Promise<{ excess: number | null; problem: string | null }> {
  if (!businessTripId || !employeeBusinessId) {
    return { excess: null, problem: null };
  }
  const trip = await injector
    .get(BusinessTripsProvider)
    .getBusinessTripsByIdLoader.load(businessTripId);
  if (trip?.owner_id !== ownerId) {
    return { excess: null, problem: null };
  }
  const { rows, problem } = await excessOfTraveller(injector, trip, employeeBusinessId);
  if (!rows) {
    return { excess: null, problem };
  }
  const total = rows.find(row => row.type === 'TOTAL');
  return { excess: roundToAgorot(total?.excessExpenditure?.raw ?? 0), problem: null };
}
