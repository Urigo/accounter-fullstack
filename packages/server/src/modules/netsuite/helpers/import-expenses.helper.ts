import { randomUUID } from 'node:crypto';
import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports -- type-only, for the transaction client
import type { PoolClient } from 'pg';
import { getLogger, serializeError } from '../../../observability/log.js';
import { differenceInTimelessDays } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { deleteTripExpense } from '../../business-trips/helpers/business-trips-expenses.helper.js';
import {
  detailsInWords,
  type DetailsInWords,
} from '../../business-trips/helpers/expense-words.helper.js';
import { insertCategoryDetails } from '../../business-trips/helpers/trip-expense-category.helper.js';
import { BusinessTripAttendeesProvider } from '../../business-trips/providers/business-trips-attendees.provider.js';
import { BusinessTripCompanyCostsProvider } from '../../business-trips/providers/business-trips-company-costs.provider.js';
import { BusinessTripExpenseSharesProvider } from '../../business-trips/providers/business-trips-expense-shares.provider.js';
import { BusinessTripExpensesProvider } from '../../business-trips/providers/business-trips-expenses.provider.js';
import { BusinessTripsProvider } from '../../business-trips/providers/business-trips.provider.js';
import { bookExpense } from '../../employee-expenses/helpers/book-expense.helper.js';
import { EmployeeExpensesProvider } from '../../employee-expenses/providers/employee-expenses.provider.js';
import { ExpenseEmployeesProvider } from '../../employee-expenses/providers/expense-employees.provider.js';
import type { ExpenseTypeRow } from '../../employee-expenses/providers/expense-types.provider.js';
import { NetSuiteExpenseDocumentsProvider } from '../providers/netsuite-expense-documents.provider.js';
import { NetSuiteLinksProvider, type NetSuiteLink } from '../providers/netsuite-links.provider.js';
import { NetSuiteProvider } from '../providers/netsuite.provider.js';
import { typesOfSubjects } from './expense-types.helper.js';
import {
  isEntryFor,
  isTravelRecordOf,
  travellerOfExternalId,
  tripMovedBy,
} from './external-ids.helper.js';
import {
  freeName,
  isInBank,
  planCosts,
  planExpenseReport,
  planJournal,
  type PlannedCost,
  type PlannedImport,
  type SkippedLine,
  type SkipReason,
  type TypedLine,
} from './import-plan.helper.js';
import { linkEmployees } from './link-employees.helper.js';
import type { NetSuiteContext } from './netsuite-context.helper.js';
import type { NetSuiteTravelRecord } from './netsuite.helper.js';
import { paidOn, type NetSuiteTransactionState } from './posted-lines.helper.js';
import { importedInvoiceNumber } from './remove-document.helper.js';
import { idsOfSentDocuments } from './send-expenses.helper.js';

const { log } = getLogger(import.meta.url);

/** The longest range one import reads: every expense report in it is read one by one */
export const MAX_IMPORT_DAYS = 366;

export type NetSuiteImport = {
  id: string;
  businessTripIds: string[];
  employeesCreated: number;
  businessTripsCreated: number;
  expensesCreated: number;
  companyCostsCreated: number;
  skippedLines: SkippedLine[];
  /** the charges that were created; their ledger is the caller's to generate */
  chargeIds: string[];
};

/** Which of these trips the business has; one it deleted is brought in anew, with all that happened to it */
async function existingTrips(
  injector: Injector,
  ownerId: string,
  tripIds: ReadonlySet<string>,
): Promise<Set<string>> {
  const { getBusinessTripsByIdLoader } = injector.get(BusinessTripsProvider);
  const trips = await Promise.all([...tripIds].map(id => getBusinessTripsByIdLoader.load(id)));
  return new Set(trips.flatMap(trip => (trip?.owner_id === ownerId ? trip.id : [])));
}

/** Everything of NetSuite that an import needs, read before anything is written */
async function readNetSuite(
  injector: Injector,
  { settings, localCurrency, ownerId, accountId }: NetSuiteContext,
  fromDate: TimelessDateString,
  toDate: TimelessDateString,
) {
  const netSuite = injector.get(NetSuiteProvider);
  const isOwn = (record: { subsidiaryId: string | null }) =>
    !settings.subsidiaryId || record.subsidiaryId === settings.subsidiaryId;
  const payable = settings.employeePayableAccountId;

  const [employees, allReports, journalLines, allTravelLines, recordsBetween] = await Promise.all([
    netSuite.getEmployees(),
    netSuite.getExpenseReports(fromDate, toDate),
    payable ? netSuite.getPayableJournalLines(payable, fromDate, toDate) : [],
    netSuite.getTravelLines(fromDate, toDate),
    netSuite.getTravelRecordsBetween(fromDate, toDate),
  ]);
  // What Accounter sent is here already. This is asked last: a document is stored here before it is
  // sent, so whatever of it is in the lists above is known by now.
  const sent = await idsOfSentDocuments(injector, { ownerId, accountId });
  const reports = allReports.filter(report => isOwn(report) && !sent.has(report.id));
  const reportLines = await Promise.all(
    reports.map(async report => ({ report, lines: await netSuite.getExpenseLines(report.id) })),
  );
  const journals = Map.groupBy(
    journalLines.filter(
      line =>
        isOwn(line) &&
        !sent.has(line.transactionId) &&
        // what this business owes another company can stand on the account that owes employees
        !isEntryFor('RECHARGE', line),
    ),
    line => line.transactionId,
  );
  const travelLines = allTravelLines.filter(isOwn);

  const recordsById = new Map(recordsBetween.map(record => [record.id, record]));
  const referred = [
    ...reportLines.flatMap(({ lines }) => lines.flatMap(line => line.travelRecordId ?? [])),
    ...journals.values().flatMap(lines => lines.flatMap(line => line.travelRecordId ?? [])),
    ...travelLines.flatMap(line => line.travelRecordId ?? []),
  ].filter(id => !recordsById.has(id));
  for (const record of await netSuite.getTravelRecords(referred)) {
    recordsById.set(record.id, record);
  }
  const travellers = new Map([...recordsById].map(([id, record]) => [id, record.employeeId]));

  const plans = [
    ...reportLines.map(({ report, lines }) => planExpenseReport(report, lines, { localCurrency })),
    ...[...journals.values()].map(lines =>
      planJournal(lines, { payableAccountId: payable!, localCurrency, travellers }),
    ),
  ];
  const ofCompany = planCosts(travelLines, {
    leftOut: new Set([...sent, ...journals.keys()]),
    ownTripIds: await existingTrips(
      injector,
      ownerId,
      new Set(travelLines.flatMap(line => tripMovedBy(line) ?? [])),
    ),
    excessAccountId: settings.excessAccountId,
  });
  const planned = {
    // oldest first, so that things are created in the order they happened
    documents: plans
      .flatMap(plan => plan.documents)
      .sort((a, b) => a.date.localeCompare(b.date) || a.netsuiteId.localeCompare(b.netsuiteId)),
    costs: [...plans.flatMap(plan => plan.costs), ...ofCompany.costs],
    skipped: [...plans.flatMap(plan => plan.skipped), ...ofCompany.skipped],
  };

  const subsidiaryOf = new Map(employees.map(employee => [employee.id, employee.subsidiaryId]));
  const used = new Set([
    ...planned.documents.flatMap(document =>
      document.expenses.flatMap(expense => expense.travelRecordId ?? []),
    ),
    ...planned.costs.map(cost => cost.travelRecordId),
  ]);
  const travelRecords = [...recordsById.values()].filter(
    record =>
      used.has(record.id) ||
      (!!record.employeeId && isOwn({ subsidiaryId: subsidiaryOf.get(record.employeeId) ?? null })),
  );
  const states = await netSuite.getTransactionStates(
    planned.documents.map(document => document.netsuiteId),
  );
  return { employees, travelRecords, planned, states };
}

type Run = {
  injector: Injector;
  context: NetSuiteContext;
  /** the business of each NetSuite employee */
  businessIds: ReadonlyMap<string, string>;
  /** the trip and the traveller of each Travel Record, by its NetSuite id */
  trips: Map<string, { tripId: string; travellerId: string }>;
  typeOf: (line: TypedLine) => ExpenseTypeRow;
  /** the nights of the hotel lines that `nightsOfOnlyStays` knows them for, by line */
  nights: ReadonlyMap<string, number>;
  /** what `detailsOfCosts` knows of the lines that came in as costs before, by line */
  known: ReadonlyMap<string, Partial<DetailsInWords>>;
  result: NetSuiteImport;
};

type ImportedLine = TypedLine & Pick<PlannedCost, 'id' | 'amount'>;

/** The class of a flight, the nights of a stay and so on, as far as NetSuite tells them */
function detailsOf({ typeOf, nights, known }: Run, line: ImportedLine): DetailsInWords {
  const details = detailsInWords(typeOf(line).trip_category ?? 'OTHER', [
    line.description,
    line.subject.name,
  ]);
  // what came back only lowers the costs, and its words may be those of the bill it is for
  const inWords =
    line.amount < 0
      ? { ...details, flightClass: null, nights: null, rentalDays: null }
      : { ...details, nights: details.nights ?? nights.get(line.id) ?? null };
  return { ...inWords, ...known.get(line.id) };
}

function skip(
  item: { id: string; line: number },
  documentNumber: string | null,
  reason: SkipReason,
  detail: string | null = null,
): SkippedLine {
  return { id: item.id, line: item.line, documentNumber, reason, detail };
}

/** What a person can read about a failure; anything else is only in the log */
function describeFailure(error: unknown, subject: Record<string, string>): string | null {
  log('warn', 'netsuite-import-failed', { ...subject, error: serializeError(error) });
  return error instanceof GraphQLError ? error.message : null;
}

/** The trip that Accounter made a Travel Record for, when it still has that trip and traveller */
async function tripOfOwnRecord(
  injector: Injector,
  ownerId: string,
  record: NetSuiteTravelRecord,
): Promise<{ tripId: string; travellerId: string } | null> {
  const own = travellerOfExternalId(record.externalId);
  if (!own) {
    return null;
  }
  const { tripId, employeeId: travellerId } = own;
  const [trip, attendees] = await Promise.all([
    injector.get(BusinessTripsProvider).getBusinessTripsByIdLoader.load(tripId),
    injector
      .get(BusinessTripAttendeesProvider)
      .getBusinessTripsAttendeesByBusinessTripIdLoader.load(tripId),
  ]);
  return trip?.owner_id === ownerId && attendees.some(({ id }) => id === travellerId)
    ? { tripId, travellerId }
    : null;
}

/** The trip of a Travel Record: brought in before, or opened now for its one traveller */
async function importTrip(run: Run, record: NetSuiteTravelRecord): Promise<void> {
  const { injector, context, businessIds, trips, result } = run;
  const { ownerId, accountId: netsuiteAccountId } = context;
  const travellerId = record.employeeId ? businessIds.get(record.employeeId) : undefined;
  if (!travellerId) {
    return;
  }
  const links = injector.get(NetSuiteLinksProvider);
  const attendees = injector.get(BusinessTripAttendeesProvider);
  const key = { ownerId, netsuiteAccountId, recordType: 'travel_record' as const };
  const own = await tripOfOwnRecord(injector, ownerId, record);

  const trip = await injector.get(TenantAwareDBClient).transaction(async client => {
    await links.lockAccount(ownerId, client);
    const linked = (await links.getLinksByIds({ ...key, netsuiteIds: [record.id] }, client)).get(
      record.id,
    );
    if (linked) {
      return { tripId: linked.business_trip_id!, travellerId: linked.business_id!, isNew: false };
    }
    if (own) {
      // Accounter made it, and the answer that it is there never arrived
      await links.deleteLinkOfTraveller(
        { ownerId, netsuiteAccountId, businessTripId: own.tripId, businessId: own.travellerId },
        client,
      );
      await links.setLink(
        {
          ...key,
          netsuiteId: record.id,
          businessTripId: own.tripId,
          businessId: own.travellerId,
        },
        client,
      );
      return { ...own, isNew: false };
    }
    const people = injector.get(ExpenseEmployeesProvider);
    const name = record.name ?? `NetSuite ${record.id}`;
    const [opened] = await injector.get(BusinessTripsProvider).insertBusinessTrip({
      name: freeName(name, await people.getTripNamesStartingWith(ownerId, name, client)),
      destinationCode: record.countryCode,
      destinationCity: record.city,
      tripPurpose: record.comments,
      kind: 'BUSINESS',
    });
    if (!opened) {
      throw new Error(`Failed to open the trip of Travel Record ${record.id}`);
    }
    await attendees.addBusinessTripAttendees({
      businessTripId: opened.id,
      businessId: travellerId,
      arrival: record.fromDate,
      departure: record.toDate,
      travelNumber: record.name,
    });
    await links.setLink(
      { ...key, netsuiteId: record.id, businessTripId: opened.id, businessId: travellerId },
      client,
    );
    return { tripId: opened.id, travellerId, isNew: true };
  });
  trips.set(record.id, trip);
  if (trip.isNew) {
    result.businessTripsCreated += 1;
    return;
  }
  // the dates of a trip that was sent from here are those it has here, also when they changed since
  if (isTravelRecordOf(trip.tripId, record)) {
    return;
  }

  // any other trip follows the dates it has in NetSuite
  const attendee = (
    await attendees.getBusinessTripsAttendeesByBusinessTripIdLoader.load(trip.tripId)
  ).find(({ id }) => id === trip.travellerId);
  if (
    attendee &&
    ((record.fromDate && record.fromDate !== attendee.arrival) ||
      (record.toDate && record.toDate !== attendee.departure))
  ) {
    await attendees.updateBusinessTripAttendee({
      businessTripId: trip.tripId,
      attendeeBusinessId: trip.travellerId,
      arrival: record.fromDate,
      departure: record.toDate,
    });
  }
}

/** Books the expenses of one employee in one record of NetSuite, all of the new ones or none */
async function importDocument(
  run: Run,
  document: PlannedImport,
  state: NetSuiteTransactionState | undefined,
): Promise<void> {
  const { injector, context, businessIds, trips, typeOf, result } = run;
  const { ownerId, accountId: netsuiteAccountId, userId } = context;
  const { recordType, netsuiteId, number } = document;
  const employeeId = businessIds.get(document.employeeId);
  if (!employeeId) {
    result.skippedLines.push(
      ...document.expenses.map(expense => skip(expense, number, 'NO_TRAVELLER')),
    );
    return;
  }
  const adminContext = injector.get(AdminContextProvider);
  const { businessTrips } = await adminContext.getVerifiedAdminContext();
  const links = injector.get(NetSuiteLinksProvider);
  const documents = injector.get(NetSuiteExpenseDocumentsProvider);
  const expenses = injector.get(EmployeeExpensesProvider);
  const key = { ownerId, netsuiteAccountId, recordType: 'expense_line' as const };

  const written = await injector.get(TenantAwareDBClient).transaction(async client => {
    const ledgerLock = await adminContext.getLedgerLockForWrite(client, ownerId);
    await links.lockAccount(ownerId, client);
    const netsuiteIds = document.expenses.map(expense => expense.id);
    const known = await links.getLinksByIds({ ...key, netsuiteIds }, client);
    // what came in as a cost of the company, as before anybody chose the account that owes employees
    const asCosts = await links.getLinksByIds(
      { ...key, recordType: 'cost_line', netsuiteIds },
      client,
    );
    const skipped: SkippedLine[] = [];
    const chargeIds: string[] = [];
    let stored = await documents.findDocument(
      { ownerId, netsuiteAccountId, recordType, netsuiteId, employeeId },
      client,
    );
    for (const expense of document.expenses) {
      if (known.has(expense.id)) {
        continue;
      }
      const trip = expense.travelRecordId ? trips.get(expense.travelRecordId) : undefined;
      if (expense.travelRecordId && !trip) {
        skipped.push(skip(expense, number, 'NO_TRAVELLER'));
        continue;
      }
      if (ledgerLock && expense.date <= ledgerLock) {
        skipped.push(skip(expense, number, 'BOOKS_CLOSED', ledgerLock));
        continue;
      }
      if (trip && !businessTrips.businessTripTaxCategoryId) {
        skipped.push(skip(expense, number, 'TRIP_TAX_CATEGORY_MISSING'));
        continue;
      }
      stored ??= await documents.insertDocument(
        {
          id: randomUUID(),
          ownerId,
          netsuiteAccountId,
          recordType,
          purpose: 'EXPENSES',
          source: 'NETSUITE',
          employeeId,
          externalId: `netsuite-${recordType}-${netsuiteId}-${employeeId}`,
          netsuiteId,
          number,
          memo: document.memo,
          date: document.date,
          dueDate: state?.dueDate ?? null,
          currency: document.currency,
          syncState: 'SYNCED',
          syncedAt: new Date(),
        },
        client,
      );
      const asCost = asCosts.get(expense.id);
      if (asCost) {
        await forgetCost(injector, asCost, client);
      }
      const type = typeOf(expense);
      const { flightClass, nights, rentalDays, isFuel } = detailsOf(run, expense);
      const id = await expenses.insertExpense(
        {
          ownerId,
          employeeId,
          businessTripId: trip?.tripId ?? null,
          typeId: type.id,
          date: expense.date,
          amount: expense.amount,
          currency: expense.currency,
          vatAmount: expense.vat,
          description: expense.description,
          flightClass,
          nights,
          rentalDays,
          isFuel,
          status: 'APPROVED',
          source: 'NETSUITE',
          taxCodeId: expense.taxCodeId,
          netSuiteDocumentId: stored.id,
        },
        client,
      );
      const booked = await bookExpense(
        injector,
        {
          expense: await expenses.requireExpense(ownerId, id, client),
          type,
          invoiceNumber: importedInvoiceNumber(number ?? netsuiteId, expense.line),
          remarks:
            recordType === 'EXPENSE_REPORT'
              ? `NetSuite expense report ${number ?? netsuiteId}, line ${expense.line}`
              : `NetSuite journal entry ${number ?? netsuiteId}, line ${expense.line}`,
        },
        client,
      );
      await expenses.approve({ ownerId, id, userId, ...booked }, client);
      await links.setLink(
        {
          ...key,
          netsuiteId: expense.id,
          businessId: employeeId,
          businessTripId: trip?.tripId ?? null,
          tripExpenseId: booked.tripExpenseId,
        },
        client,
      );
      chargeIds.push(booked.chargeId);
    }
    if (stored && state) {
      await updateDocument(documents, stored.id, state, document.employeeId, ownerId, client);
    }
    return { skipped, chargeIds };
  });
  result.skippedLines.push(...written.skipped);
  result.chargeIds.push(...written.chargeIds);
  result.expensesCreated += written.chargeIds.length;
}

async function updateDocument(
  documents: NetSuiteExpenseDocumentsProvider,
  id: string,
  state: NetSuiteTransactionState,
  netSuiteEmployeeId: string,
  ownerId: string,
  client: PoolClient,
): Promise<void> {
  const balance = state.balances.get(netSuiteEmployeeId);
  await documents.updateState(
    {
      ownerId,
      id,
      number: state.number,
      netsuiteStatus: state.status,
      totalAmount: balance?.total ?? null,
      openAmount: balance?.open ?? null,
      paidAt: paidOn(state, netSuiteEmployeeId),
    },
    client,
  );
}

/** Takes a cost that came from NetSuite off its trip */
async function forgetCost(
  injector: Injector,
  link: Pick<NetSuiteLink, 'owner_id' | 'netsuite_account_id' | 'netsuite_id' | 'trip_expense_id'>,
  client: PoolClient,
): Promise<void> {
  if (link.trip_expense_id) {
    await deleteTripExpense(injector, link.trip_expense_id);
  }
  await injector.get(NetSuiteLinksProvider).deleteLink(
    {
      ownerId: link.owner_id,
      netsuiteAccountId: link.netsuite_account_id,
      recordType: 'cost_line',
      netsuiteId: link.netsuite_id,
    },
    client,
  );
}

/**
 * Adds to a trip what the company paid for it, all of the new costs or none, and brings the ones it
 * has already up to date
 */
async function importCosts(
  run: Run,
  travelRecordId: string,
  costs: readonly PlannedCost[],
): Promise<void> {
  const { injector, context, trips, typeOf, result } = run;
  const { ownerId, accountId: netsuiteAccountId } = context;
  const trip = trips.get(travelRecordId);
  if (!trip) {
    result.skippedLines.push(...costs.map(cost => skip(cost, cost.reference, 'NO_TRAVELLER')));
    return;
  }
  const { tripId, travellerId } = trip;
  const tripExpenses = injector.get(BusinessTripExpensesProvider);
  const companyCosts = injector.get(BusinessTripCompanyCostsProvider);
  const links = injector.get(NetSuiteLinksProvider);
  const key = { ownerId, netsuiteAccountId, recordType: 'cost_line' as const };
  const categoryOf = (cost: PlannedCost) => typeOf(cost).trip_category ?? 'OTHER';
  const [ofTrip, expenses] = await Promise.all([
    tripExpenses.getTransactionsByBusinessTripId(tripId),
    tripExpenses.getBusinessTripsExpensesByBusinessTripIdLoader.load(tripId),
  ]);
  const transactions = ofTrip.map(({ amount, currency, event_date }) => ({
    amount,
    currency,
    date: event_date,
  }));

  const written = await injector.get(TenantAwareDBClient).transaction(async client => {
    await links.lockAccount(ownerId, client);
    const netsuiteIds = costs.map(cost => cost.id);
    const known = await links.getLinksByIds({ ...key, netsuiteIds }, client);
    // what came in as an expense that an employee paid, whatever NetSuite says of it by now
    const asExpenses = await links.getLinksByIds(
      { ...key, recordType: 'expense_line', netsuiteIds },
      client,
    );
    for (const movedKey of new Set(costs.flatMap(cost => cost.movedKey ?? []))) {
      const moved = costs.filter(cost => cost.movedKey === movedKey);
      for (const link of await links.getLinksOfMovedCosts({ ...key, movedKey }, client)) {
        if (netsuiteIds.includes(link.netsuite_id)) {
          continue;
        }
        // On another account since. In the same category it is the same cost, which keeps what a
        // person added to it, such as the nights of a stay.
        const { trip_expense_id: tripExpenseId } = link;
        const expense = expenses.find(({ id }) => id === tripExpenseId);
        const cost = moved.find(
          cost => !known.has(cost.id) && categoryOf(cost) === expense?.category,
        );
        if (!expense || !cost) {
          await forgetCost(injector, link, client);
          continue;
        }
        await links.deleteLink({ ...key, netsuiteId: link.netsuite_id }, client);
        const value = { businessId: travellerId, businessTripId: tripId, tripExpenseId };
        known.set(cost.id, await links.setLink({ ...key, ...value, netsuiteId: cost.id }, client));
      }
    }
    const skipped: SkippedLine[] = [];
    let created = 0;
    for (const cost of costs) {
      if (asExpenses.has(cost.id)) {
        continue;
      }
      const { date, amount, currency, supplier, reference } = cost;
      const link = known.get(cost.id);
      if (link) {
        // without an expense, a person deleted it: it does not come back
        if (link.trip_expense_id) {
          await companyCosts.setCompanyCost(
            { expenseId: link.trip_expense_id, date, amount, currency, supplier, reference },
            client,
          );
        }
        continue;
      }
      if (isInBank(cost, transactions)) {
        skipped.push(skip(cost, reference, 'IN_BANK_ALREADY'));
        continue;
      }
      const category = categoryOf(cost);
      const [expense] = await tripExpenses.insertBusinessTripExpense({
        businessTripId: tripId,
        category,
      });
      if (!expense) {
        throw new Error(`Failed to add NetSuite line ${cost.id} to its business trip`);
      }
      await insertCategoryDetails(injector, { id: expense.id, businessTripId: tripId }, category, {
        ...detailsOf(run, cost),
        attendeeIds: [travellerId],
        date,
        title: [cost.subject.name, cost.description].filter(Boolean).join(', '),
      });
      await injector
        .get(BusinessTripExpenseSharesProvider)
        .setShares(expense.id, [{ attendeeId: travellerId, weight: 1 }]);
      await companyCosts.setCompanyCost(
        { expenseId: expense.id, date, amount, currency, supplier, reference },
        client,
      );
      await links.setLink(
        {
          ...key,
          netsuiteId: cost.id,
          businessId: travellerId,
          businessTripId: tripId,
          tripExpenseId: expense.id,
        },
        client,
      );
      created += 1;
    }
    return { skipped, created };
  });
  result.skippedLines.push(...written.skipped);
  result.companyCostsCreated += written.created;
}

/**
 * The nights of the trips whose lodging is one line: it slept there from the first day of the trip
 * to its last. With several lines, or lodging the trip already has, only a person knows which night
 * was where, so those are left out.
 */
async function nightsOfOnlyStays(
  { injector, trips, typeOf }: Run,
  travelRecords: readonly NetSuiteTravelRecord[],
  lines: readonly ImportedLine[],
): Promise<Map<string, number>> {
  const stays = Map.groupBy(
    lines.filter(line => line.amount > 0 && typeOf(line).trip_category === 'ACCOMMODATION'),
    line => line.travelRecordId,
  );
  const nights = new Map<string, number>();
  await Promise.all(
    travelRecords.map(async ({ id, fromDate, toDate }) => {
      const [stay, ...others] = stays.get(id) ?? [];
      const trip = trips.get(id);
      if (!stay || others.length > 0 || !trip || !fromDate || !toDate) {
        return;
      }
      const { accommodationsExpenses } = await injector
        .get(BusinessTripExpensesProvider)
        .getBusinessTripExtendedExpensesByBusinessTripId(trip.tripId);
      const count = differenceInTimelessDays(toDate, fromDate);
      if (accommodationsExpenses.length === 0 && count > 0) {
        nights.set(stay.id, count);
      }
    }),
  );
  return nights;
}

/**
 * What is known by now, also from a person, about costs that turn out to be expenses of an employee,
 * which take their place
 */
async function detailsOfCosts(
  injector: Injector,
  { ownerId, accountId: netsuiteAccountId }: NetSuiteContext,
  documents: readonly PlannedImport[],
): Promise<Map<string, Partial<DetailsInWords>>> {
  const links = await injector.get(NetSuiteLinksProvider).getLinksByIds({
    ownerId,
    netsuiteAccountId,
    recordType: 'cost_line',
    netsuiteIds: documents.flatMap(document => document.expenses.map(({ id }) => id)),
  });
  const details = new Map<string | null, Partial<DetailsInWords>>();
  for (const tripId of new Set([...links.values()].flatMap(link => link.business_trip_id ?? []))) {
    const { flightExpenses, accommodationsExpenses, carRentalExpenses } = await injector
      .get(BusinessTripExpensesProvider)
      .getBusinessTripExtendedExpensesByBusinessTripId(tripId);
    for (const flight of flightExpenses) {
      details.set(flight.id, { flightClass: flight.class });
    }
    for (const stay of accommodationsExpenses) {
      details.set(stay.id, { nights: stay.nights_count });
    }
    for (const car of carRentalExpenses) {
      details.set(car.id, { rentalDays: car.days, isFuel: car.is_fuel_expense });
    }
  }
  return new Map([...links].map(([id, link]) => [id, details.get(link.trip_expense_id) ?? {}]));
}

/**
 * Brings what happened in NetSuite into Accounter: the trips of the range, the expenses employees
 * filed there, and what the company paid for those trips. See `importNetSuiteExpenses` in the schema
 * for what becomes what.
 *
 * Everything of NetSuite is read first. Then each trip and each document is written in a transaction
 * of its own, so one that fails leaves nothing half made and does not stop the others.
 */
export async function importExpenses(
  injector: Injector,
  context: NetSuiteContext,
  fromDate: TimelessDateString,
  toDate: TimelessDateString,
): Promise<NetSuiteImport> {
  const { employees, travelRecords, planned, states } = await readNetSuite(
    injector,
    context,
    fromDate,
    toDate,
  );
  const wantedEmployees = new Set([
    ...travelRecords.flatMap(record => record.employeeId ?? []),
    ...planned.documents.map(document => document.employeeId),
  ]);
  const linked = await linkEmployees(injector, context, wantedEmployees, employees);
  const result: NetSuiteImport = {
    id: randomUUID(),
    businessTripIds: [],
    employeesCreated: linked.created,
    businessTripsCreated: 0,
    expensesCreated: 0,
    companyCostsCreated: 0,
    skippedLines: [...planned.skipped],
    chargeIds: [],
  };
  const run: Run = {
    injector,
    context,
    businessIds: linked.businessIds,
    trips: new Map(),
    typeOf: await typesOfSubjects(injector, context, [
      ...planned.documents.flatMap(document => document.expenses.map(({ subject }) => subject)),
      ...planned.costs.map(({ subject }) => subject),
    ]),
    nights: new Map(),
    known: await detailsOfCosts(injector, context, planned.documents),
    result,
  };

  for (const record of travelRecords) {
    try {
      await importTrip(run, record);
    } catch (error) {
      describeFailure(error, { travelRecordId: record.id });
    }
  }
  run.nights = await nightsOfOnlyStays(run, travelRecords, [
    ...planned.documents.flatMap(document => document.expenses),
    ...planned.costs,
  ]);
  for (const document of planned.documents) {
    try {
      await importDocument(run, document, states.get(document.netsuiteId));
    } catch (error) {
      const detail = describeFailure(error, { netsuiteId: document.netsuiteId });
      result.skippedLines.push(
        ...document.expenses.map(expense => skip(expense, document.number, 'FAILED', detail)),
      );
    }
  }
  for (const [travelRecordId, costs] of Map.groupBy(planned.costs, cost => cost.travelRecordId)) {
    try {
      await importCosts(run, travelRecordId, costs);
    } catch (error) {
      const detail = describeFailure(error, { travelRecordId });
      result.skippedLines.push(...costs.map(cost => skip(cost, cost.reference, 'FAILED', detail)));
    }
  }
  injector.get(EmployeeExpensesProvider).clearCache();
  result.businessTripIds = [...new Set([...run.trips.values()].map(({ tripId }) => tripId))];
  return result;
}
