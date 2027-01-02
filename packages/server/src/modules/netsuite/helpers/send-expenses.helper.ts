import { randomUUID } from 'node:crypto';
import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { getLogger, serializeError } from '../../../observability/log.js';
import type { Currency } from '../../../shared/enums.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import {
  NetSuiteRequestError,
  NetSuiteUnansweredError,
  type NetSuiteRecordBody,
} from '../../app-providers/netsuite/netsuite-client.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { BusinessTripAttendeesProvider } from '../../business-trips/providers/business-trips-attendees.provider.js';
import { BusinessTripsProvider } from '../../business-trips/providers/business-trips.provider.js';
import {
  expenseTitle,
  hasReceipt,
  tripName,
} from '../../employee-expenses/helpers/expense-rules.helper.js';
import {
  EmployeeExpensesProvider,
  type EmployeeExpenseRow,
} from '../../employee-expenses/providers/employee-expenses.provider.js';
import { ExpenseEmployeesProvider } from '../../employee-expenses/providers/expense-employees.provider.js';
import {
  ExpenseTypesProvider,
  type ExpenseTypeRow,
} from '../../employee-expenses/providers/expense-types.provider.js';
import { ExchangeProvider } from '../../exchange-rates/providers/exchange.provider.js';
import {
  NetSuiteExpenseDocumentsProvider,
  type NetSuiteDocumentRow,
  type StoredEntry,
} from '../providers/netsuite-expense-documents.provider.js';
import { NetSuiteLinksProvider } from '../providers/netsuite-links.provider.js';
import { NetSuiteProvider } from '../providers/netsuite.provider.js';
import {
  expenseJournalBody,
  expenseReportBody,
  periodOf,
  planDocuments,
  RECEIPT_COUNT_FIELD,
  reimbursementRate,
  travelRecordBody,
  type DocumentLine,
  type NetSuiteExpenseTarget,
} from './expense-documents.helper.js';
import { expenseMappings, taxCodeOf, type Mapping, type Mappings } from './expense-types.helper.js';
import {
  EXTERNAL_ID_PREFIX,
  isTravelRecordOf,
  travelRecordExternalId,
} from './external-ids.helper.js';
import {
  notSetUp,
  type NetSuiteContext,
  type NetSuiteSettings,
} from './netsuite-context.helper.js';
import { storedFormIds } from './netsuite-forms.helper.js';
import { paidOn } from './posted-lines.helper.js';
import { workInParts } from './work-in-parts.helper.js';

const { log } = getLogger(import.meta.url);

/** Throws, naming what is missing, unless NetSuite can book expenses of these types */
export function assertMapped(
  settings: Pick<NetSuiteSettings, 'expenseTarget' | 'employeePayableAccountId'>,
  types: ReadonlyArray<Pick<ExpenseTypeRow, 'id' | 'name'>>,
  mappings: Mappings,
): void {
  if (settings.expenseTarget === 'JOURNAL_ENTRY' && !settings.employeePayableAccountId) {
    throw notSetUp(
      'Choose the NetSuite account that owes employees in the NetSuite settings before sending expenses',
    );
  }
  for (const type of types) {
    const mapping = mappings.get(type.id);
    if (settings.expenseTarget === 'EXPENSE_REPORT' && !mapping?.categoryId) {
      throw notSetUp(
        `Choose the NetSuite expense category of "${type.name}" in the NetSuite settings before sending its expenses`,
      );
    }
    if (settings.expenseTarget === 'JOURNAL_ENTRY' && !mapping?.accountId) {
      throw notSetUp(
        `Choose the NetSuite account of "${type.name}" in the NetSuite settings before sending its expenses`,
      );
    }
  }
}

function assertCanSend(expense: EmployeeExpenseRow): void {
  const refuse = (message: string) =>
    new GraphQLError(message, {
      extensions: { code: 'EXPENSE_STATUS', expenseId: expense.id },
    });
  if (expense.source === 'NETSUITE') {
    throw refuse('This expense came from NetSuite, so it is already there');
  }
  if (expense.netsuite_document_id) {
    throw refuse('This expense was already sent to NetSuite');
  }
  if (expense.current_status !== 'APPROVED' && expense.current_status !== 'PAID') {
    throw refuse('Only approved expenses can be sent to NetSuite');
  }
}

/**
 * Sends approved expenses to NetSuite, as expense reports or journal entries: one for each employee
 * and trip, and one for what an employee spent in the office. Returns the documents, each with
 * whether NetSuite took it.
 *
 * The documents are stored before anything is sent, so that a failure in the middle leaves a record
 * of what was tried. A long list is sent in parts: the documents this did not get to stay `PENDING`.
 * Each one goes under an external id of its own, and is sent again under the same one, so NetSuite
 * never gets it twice.
 */
export async function sendExpenses(
  injector: Injector,
  context: NetSuiteContext,
  expenseIds: readonly string[],
  date: TimelessDateString | null,
): Promise<string[]> {
  const { ownerId, accountId, localCurrency, settings } = context;
  const expenses = injector.get(EmployeeExpensesProvider);
  const documents = injector.get(NetSuiteExpenseDocumentsProvider);

  const [mappings, types] = await Promise.all([
    expenseMappings(injector, context),
    injector.get(ExpenseTypesProvider).getTypes(ownerId),
  ]);
  const wanted = await expenses.requireExpenses(ownerId, expenseIds);
  const usedTypes = new Set(wanted.map(expense => expense.type_id));
  assertMapped(
    settings,
    types.filter(type => usedTypes.has(type.id)),
    mappings,
  );
  await assertLinked(injector, context, wanted);

  const sent = await injector.get(TenantAwareDBClient).transaction(async client => {
    const locked = await expenses.lockExpenses(ownerId, expenseIds, client);
    for (const expense of locked) {
      assertCanSend(expense);
    }
    const byId = new Map(locked.map(expense => [expense.id, expense]));
    const planned = planDocuments(
      locked.map(expense => ({
        id: expense.id,
        employeeId: expense.employee_id,
        businessTripId: expense.business_trip_id,
        date: expense.date,
        currency: expense.currency as Currency,
      })),
      {
        localCurrency,
        payIn: settings.payIn,
        dueRule: settings.dueRule,
        dueValue: settings.dueValue,
        date,
      },
    );
    const stored: { id: string; travelRecord: string }[] = [];
    for (const document of planned) {
      const own = document.expenseIds.map(id => byId.get(id)!);
      const id = randomUUID();
      await documents.insertDocument(
        {
          id,
          ownerId,
          netsuiteAccountId: accountId,
          recordType: settings.expenseTarget,
          purpose: 'EXPENSES',
          source: 'ACCOUNTER',
          employeeId: document.employeeId,
          businessTripId: document.businessTripId,
          externalId: `${EXTERNAL_ID_PREFIX}exp-${id}`,
          memo: own[0]!.trip_name ?? `Expenses ${periodOf(own.map(expense => expense.date))}`,
          date: document.date,
          dueDate: document.dueDate,
          currency: document.currency,
          syncState: 'PENDING',
        },
        client,
      );
      await documents.attachExpenses(
        { ownerId, documentId: id, expenseIds: document.expenseIds },
        client,
      );
      stored.push({
        id,
        travelRecord: document.businessTripId
          ? `${document.businessTripId}-${document.employeeId}`
          : id,
      });
    }
    return stored;
  });
  expenses.clearCache();

  // those of one traveller one after the other, since the first of them makes the Travel Record
  const groups = [...Map.groupBy(sent, ({ travelRecord }) => travelRecord).values()];
  await workInParts(groups, async group => {
    for (const { id } of group) {
      await pushExpenseDocument(injector, context, id, mappings);
    }
  });
  const documentIds = sent.map(({ id }) => id);
  await refreshDocuments(injector, context, documentIds);
  return documentIds;
}

async function assertLinked(
  injector: Injector,
  context: NetSuiteContext,
  expenses: readonly EmployeeExpenseRow[],
): Promise<void> {
  const linked = await netSuiteIdsOfPeople(injector, context);
  const missing = expenses.find(expense => !linked.has(expense.employee_id));
  if (missing) {
    throw notSetUp(
      `${missing.employee_name} is not linked to an employee in NetSuite, so link them in the NetSuite settings first`,
    );
  }
}

/** In words a person can act on: NetSuite's own when it refused, and what to do when it did not answer */
export function failureMessage(error: unknown): string {
  if (error instanceof GraphQLError) {
    return error.message;
  }
  return 'Something went wrong while sending this to NetSuite. Try again, and tell us if it keeps failing';
}

/** What each document is in NetSuite, and the sublist that holds its lines */
const RECORD_OF = {
  EXPENSE_REPORT: { type: 'expenseReport', lines: 'expense' },
  JOURNAL_ENTRY: { type: 'journalEntry', lines: 'line' },
  INTERCOMPANY_ENTRY: { type: 'advintercompanyjournalentry', lines: 'line' },
} as const;

/** What a document can be in NetSuite */
export type NetSuiteDocumentRecord = keyof typeof RECORD_OF;

const recordOf = (document: Pick<NetSuiteDocumentRow, 'record_type'>) =>
  RECORD_OF[document.record_type as NetSuiteDocumentRecord];

/**
 * NetSuite owes an employee money only in the currencies that are on their record. For any other it
 * says no more than that a field is wrong.
 */
function isCurrencyRefused(
  error: unknown,
  document: Pick<NetSuiteDocumentRow, 'purpose' | 'record_type' | 'currency'>,
  localCurrency: Currency,
): boolean {
  if (!(error instanceof NetSuiteRequestError) || document.purpose !== 'EXPENSES') {
    return false;
  }
  const refused = (field: string) => error.message.includes(`for the following field: ${field}`);
  return document.record_type === 'EXPENSE_REPORT'
    ? refused('expensereportcurrency')
    : // an employee can be refused for other reasons too, in any currency
      document.currency !== localCurrency && refused('entity');
}

/**
 * Writes a stored document to NetSuite and records how that went, also when it fails. `build` makes
 * the record, and may write the ones it refers to first. One that was removed while it waited for
 * its turn, that says something else by now than `stored`, or that somebody else is sending, is left
 * alone.
 */
export async function pushDocument(
  injector: Injector,
  { ownerId, localCurrency }: Pick<NetSuiteContext, 'ownerId' | 'localCurrency'>,
  id: string,
  build: (document: NetSuiteDocumentRow) => Promise<NetSuiteRecordBody>,
  stored?: StoredEntry,
): Promise<void> {
  const documents = injector.get(NetSuiteExpenseDocumentsProvider);
  const document = await documents.startSending(ownerId, id, stored);
  if (!document) {
    return;
  }
  try {
    const body = await build(document);
    const { type, lines } = recordOf(document);
    const netsuiteId = await injector
      .get(NetSuiteProvider)
      .upsertRecord(type, document.external_id, body, { replaceSublists: [lines] });
    const receipts = body[RECEIPT_COUNT_FIELD];
    await documents.markSent({
      ownerId,
      id,
      netsuiteId,
      receiptsSent: typeof receipts === 'number' ? receipts : null,
    });
  } catch (error) {
    log('warn', 'netsuite-document-not-sent', { documentId: id, error: serializeError(error) });
    const message = isCurrencyRefused(error, document, localCurrency)
      ? `NetSuite does not pay this employee back in ${document.currency}. Add ${document.currency} to the expense report currencies of the employee in NetSuite, on the Human Resources tab, and send this again`
      : failureMessage(error);
    const mayHaveArrived = error instanceof NetSuiteUnansweredError;
    await documents.markFailed({ ownerId, id, error: message, mayHaveArrived });
  }
}

/** Sends a document of expenses, or sends it again after something about it changed */
export async function pushExpenseDocument(
  injector: Injector,
  context: NetSuiteContext,
  documentId: string,
  mappings?: Mappings,
): Promise<void> {
  const { ownerId, settings } = context;
  await pushDocument(injector, context, documentId, async document => {
    const [mapped, netSuiteEmployee, expenses, types, currencyIds, forms] = await Promise.all([
      mappings ?? expenseMappings(injector, context),
      netSuiteEmployeeOf(injector, context, document.employee_id),
      injector
        .get(EmployeeExpensesProvider)
        .getExpenses(ownerId, { netSuiteDocumentIds: [documentId] }),
      injector.get(ExpenseTypesProvider).getTypes(ownerId),
      injector.get(NetSuiteProvider).getCurrencyIds(),
      storedFormIds(injector, context),
    ]);
    const typesById = new Map(types.map(type => [type.id, type]));
    assertMapped(
      { ...settings, expenseTarget: document.record_type as NetSuiteExpenseTarget },
      types.filter(type => expenses.some(expense => expense.type_id === type.id)),
      mapped,
    );
    const travelRecord = document.business_trip_id
      ? await ensureTravelRecord(injector, context, {
          tripId: document.business_trip_id,
          employeeId: document.employee_id,
          netSuiteEmployeeId: netSuiteEmployee.id,
        })
      : null;
    const currency = document.currency as Currency;
    const lines = await Promise.all(
      [...expenses].reverse().map(expense =>
        documentLine(injector, expense, {
          type: typesById.get(expense.type_id)!,
          mapping: mapped.get(expense.type_id)!,
          settings,
          currency,
          currencyIds,
          travelRecordId: travelRecord?.id ?? null,
        }),
      ),
    );
    const common = {
      employeeId: netSuiteEmployee.id,
      currencyId: requireCurrency(currencyIds, currency),
      date: document.date,
      memo: travelRecord?.title ?? document.memo ?? '',
      approve: settings.approveOnSend,
      lines,
    };
    if (document.record_type === 'EXPENSE_REPORT') {
      return expenseReportBody({
        ...common,
        payableAccountId: settings.employeePayableAccountId,
        subsidiaryId: netSuiteEmployee.subsidiaryId ?? settings.subsidiaryId,
        formId: forms.EXPENSE_REPORT,
        dueDate: document.due_date ?? document.date,
      });
    }
    return expenseJournalBody({
      ...common,
      payableAccountId: settings.employeePayableAccountId!,
      subsidiaryId: requireSubsidiary(netSuiteEmployee.subsidiaryId ?? settings.subsidiaryId),
      formId: forms.JOURNAL_ENTRY,
    });
  });
}

export function requireSubsidiary(subsidiaryId: string | null): string {
  if (!subsidiaryId) {
    throw notSetUp('Choose the NetSuite subsidiary of this business in the NetSuite settings');
  }
  return subsidiaryId;
}

export function requireCurrency(ids: ReadonlyMap<string, string>, currency: string): string {
  const id = ids.get(currency);
  if (!id) {
    throw notSetUp(`${currency} is not one of the currencies of your NetSuite account`);
  }
  return id;
}

async function documentLine(
  injector: Injector,
  expense: EmployeeExpenseRow,
  options: {
    type: ExpenseTypeRow;
    mapping: Mapping;
    settings: NetSuiteContext['settings'];
    currency: Currency;
    currencyIds: ReadonlyMap<string, string>;
    travelRecordId: string | null;
  },
): Promise<DocumentLine> {
  const { type, mapping, settings, currency, currencyIds, travelRecordId } = options;
  const spentIn = expense.currency as Currency;
  const amount = Number(expense.amount);
  const rate =
    spentIn === currency
      ? 1
      : reimbursementRate(
          await injector.get(ExchangeProvider).getExchangeRates(spentIn, currency, expense.date),
          settings.rateMarkup,
        );
  const title = expenseTitle(type.name, expense);
  return {
    date: expense.date,
    // a journal entry has one currency, so what was spent is only told in words
    memo: rate === 1 ? title : `${title} (${spentIn} ${amount.toFixed(2)} at ${rate})`,
    categoryId: mapping.categoryId,
    accountId: mapping.accountId,
    taxCodeId: taxCodeOf(expense, mapping, settings),
    travelRecordId,
    hasReceipt: hasReceipt(expense),
    spent: { amount, currencyId: requireCurrency(currencyIds, spentIn) },
    rate,
    vat: rate === 1 ? Number(expense.vat_amount ?? 0) : 0,
  };
}

/** The NetSuite ids of the employees each person is linked to: one for each subsidiary they work in */
export async function netSuiteIdsOfPeople(
  injector: Injector,
  { ownerId, accountId }: Pick<NetSuiteContext, 'ownerId' | 'accountId'>,
): Promise<Map<string, string[]>> {
  const links = await injector
    .get(NetSuiteLinksProvider)
    .getLinks(ownerId, accountId, ['employee']);
  const ids = new Map<string, string[]>();
  for (const { business_id, netsuite_id } of links) {
    ids.set(business_id!, [...(ids.get(business_id!) ?? []), netsuite_id]);
  }
  return ids;
}

type LinkedEmployee = { id: string; subsidiaryId: string | null };

/** The NetSuite employee a person is linked to, with the subsidiary they work for, if there is one */
export async function findNetSuiteEmployee(
  injector: Injector,
  context: Pick<NetSuiteContext, 'ownerId' | 'accountId' | 'settings'>,
  employeeId: string,
): Promise<LinkedEmployee | undefined> {
  const [ids, employees] = await Promise.all([
    netSuiteIdsOfPeople(injector, context),
    injector.get(NetSuiteProvider).getEmployees(),
  ]);
  const own = employees.filter(employee => ids.get(employeeId)?.includes(employee.id));
  const { subsidiaryId } = context.settings;
  return (
    own.find(employee => !employee.isInactive && employee.subsidiaryId === subsidiaryId) ??
    own.find(employee => !employee.isInactive) ??
    own[0]
  );
}

/** The same for someone who has to be linked; it fails when they are not */
export async function netSuiteEmployeeOf(
  ...of: Parameters<typeof findNetSuiteEmployee>
): Promise<LinkedEmployee> {
  const found = await findNetSuiteEmployee(...of);
  if (!found) {
    throw notSetUp('This employee is not linked to an employee in NetSuite any more');
  }
  return found;
}

/**
 * The Travel Record of a traveller's trip, made or brought up to date in NetSuite, where everything
 * of the trip refers to it. One that was made there, or by another business in Accounter that uses
 * the same NetSuite account, is theirs to keep: it is only referred to.
 */
export async function ensureTravelRecord(
  injector: Injector,
  { ownerId, accountId: netsuiteAccountId }: Pick<NetSuiteContext, 'ownerId' | 'accountId'>,
  params: { tripId: string; employeeId: string; netSuiteEmployeeId: string },
): Promise<{
  id: string;
  /** Its Travel ID and what the trip was for, in the words of a person who looks for it */
  title: string;
}> {
  const { tripId, employeeId, netSuiteEmployeeId } = params;
  const netSuite = injector.get(NetSuiteProvider);
  const links = injector.get(NetSuiteLinksProvider);
  const [trip, attendees, records] = await Promise.all([
    injector.get(BusinessTripsProvider).getBusinessTripsByIdLoader.load(tripId),
    injector
      .get(BusinessTripAttendeesProvider)
      .getBusinessTripsAttendeesByBusinessTripIdLoader.load(tripId),
    links.getLinks(ownerId, netsuiteAccountId, ['travel_record']),
  ]);
  const attendee = attendees.find(({ id }) => id === employeeId);
  if (!trip || !attendee) {
    throw notSetUp('The employee is not a traveller of this trip, so add them to it first');
  }

  const linked = records.find(
    link => link.business_trip_id === tripId && link.business_id === employeeId,
  );
  const [record] = linked ? await netSuite.getTravelRecords([linked.netsuite_id]) : [];
  if (record && !isTravelRecordOf(tripId, record)) {
    return { id: record.id, title: titleOf(record.name, record.comments) };
  }

  const { arrival: fromDate, departure: toDate } = attendee;
  if (!trip.destination || !fromDate || !toDate) {
    throw notSetUp(
      `Set the destination of the trip and the dates of ${attendee.name} before sending it to NetSuite`,
    );
  }
  let name = attendee.travel_number;
  if (!name) {
    const people = injector.get(ExpenseEmployeesProvider);
    const person = await people.requireEmployee(ownerId, employeeId);
    name = tripName({
      firstName: person.first_name,
      lastName: person.last_name,
      fullName: person.name,
      fromDate,
      taken: new Set(),
    });
    await injector.get(BusinessTripAttendeesProvider).updateBusinessTripAttendee({
      businessTripId: tripId,
      attendeeBusinessId: employeeId,
      travelNumber: name,
    });
  }
  const id = await netSuite.upsertRecord(
    'customrecord_il_travel_record',
    // it keeps the id it was made with, also when the traveller became another person here since
    record?.externalId ?? travelRecordExternalId(tripId, employeeId),
    travelRecordBody({
      name,
      employeeId: netSuiteEmployeeId,
      countryCode: trip.destination,
      city: trip.destination_city,
      fromDate,
      toDate,
      comments: trip.trip_purpose,
    }),
  );
  const key = { ownerId, netsuiteAccountId, recordType: 'travel_record' as const };
  if (linked && linked.netsuite_id !== id) {
    await links.deleteLink({ ...key, netsuiteId: linked.netsuite_id });
  }
  await links.setLink({ ...key, netsuiteId: id, businessTripId: tripId, businessId: employeeId });
  return { id, title: titleOf(name, trip.trip_purpose) };
}

function titleOf(name: string | null, comments: string | null): string {
  return [name, comments].filter(Boolean).join(', ');
}

/**
 * Whether NetSuite still has a document that a query left out. When the role may no longer see it,
 * nobody can tell, and this fails: a document taken for deleted is sent again, and booked twice.
 */
export async function isStillInNetSuite(
  injector: Injector,
  document: Pick<NetSuiteDocumentRow, 'record_type' | 'number'>,
  netsuiteId: string,
): Promise<boolean> {
  try {
    return await injector.get(NetSuiteProvider).recordExists(recordOf(document).type, netsuiteId);
  } catch (error) {
    if (error instanceof NetSuiteRequestError && error.status < 429) {
      throw new GraphQLError(
        `NetSuite does not let Accounter see record ${document.number ?? netsuiteId} any more, so there is no telling whether it was deleted. Check the permissions and the subsidiaries of the integration role in NetSuite`,
        { extensions: { code: 'PROVIDER_PERMISSION_MISSING' } },
      );
    }
    throw error;
  }
}

/** Whether a document still waits for its turn to be sent, with what it says now */
function isWaiting(row: Pick<NetSuiteDocumentRow, 'sync_state' | 'sending_since'>): boolean {
  return row.sync_state === 'PENDING' && !row.sending_since;
}

/**
 * Stores the record that NetSuite turned out to have of a document, and returns the document as it
 * is now. It was sent after all when the last attempt got no answer. When NetSuite refused the last
 * one, the record is of an earlier attempt, which may have said something else.
 */
export async function rememberRecord(
  injector: Injector,
  row: NetSuiteDocumentRow,
  netsuiteId: string,
): Promise<NetSuiteDocumentRow> {
  const documents = injector.get(NetSuiteExpenseDocumentsProvider);
  const { id, owner_id: ownerId, last_error: error } = row;
  if (row.sending_since) {
    await documents.markSent({ ownerId, id, netsuiteId, receiptsSent: null });
    return { ...row, netsuite_id: netsuiteId, sync_state: 'SYNCED', last_error: null };
  }
  if (error) {
    await documents.markFailed({ ownerId, id, netsuiteId, error });
  }
  return { ...row, netsuite_id: netsuiteId };
}

/**
 * The documents that NetSuite did not say yes to the last time, as they are stored from now on, for
 * those it has or had. It may have taken one although its answer never arrived: that is so when it
 * has a record that is not known here. One that it already had stays as it is, since nobody can tell
 * whether the last attempt changed it.
 */
async function recoverDocuments(
  injector: Injector,
  rows: readonly NetSuiteDocumentRow[],
): Promise<NetSuiteDocumentRow[]> {
  const unanswered = rows.filter(row => row.source === 'ACCOUNTER' && row.sync_state !== 'SYNCED');
  const found = await injector
    .get(NetSuiteProvider)
    .findSentTransactions(unanswered.map(row => row.external_id));
  const recovered: NetSuiteDocumentRow[] = [];
  for (const row of unanswered) {
    const netsuiteId = found.get(row.external_id)?.id ?? row.netsuite_id;
    if (!netsuiteId) {
      continue;
    }
    recovered.push(
      netsuiteId === row.netsuite_id ? row : await rememberRecord(injector, row, netsuiteId),
    );
  }
  return recovered;
}

/** The ids in NetSuite of every expense report and journal entry that Accounter sent */
export async function idsOfSentDocuments(
  injector: Injector,
  { ownerId, accountId }: Pick<NetSuiteContext, 'ownerId' | 'accountId'>,
): Promise<Set<string>> {
  const own = (
    await injector.get(NetSuiteExpenseDocumentsProvider).getDocuments(ownerId, accountId)
  ).filter(document => document.source === 'ACCOUNTER');
  const recovered = await recoverDocuments(injector, own);
  return new Set([...own, ...recovered].flatMap(document => document.netsuite_id ?? []));
}

/**
 * Asks NetSuite how far the documents got, and marks the expenses of those it paid as paid. A
 * document Accounter sent that was deleted or voided there is forgotten, and its expenses can be
 * sent again; one that was entered there is marked, for a person to decide about its expenses.
 */
export async function refreshDocuments(
  injector: Injector,
  { ownerId, accountId }: Pick<NetSuiteContext, 'ownerId' | 'accountId'>,
  ids?: readonly string[],
): Promise<{ updated: number; paid: number; gone: number }> {
  const documents = injector.get(NetSuiteExpenseDocumentsProvider);
  // one that waits for its turn is still to be sent, whatever NetSuite has of it now
  const wanted = (await documents.getDocuments(ownerId, accountId, { unpaidOnly: true })).filter(
    row => (!ids || ids.includes(row.id)) && !isWaiting(row),
  );
  const rows = [
    ...wanted.filter(row => row.netsuite_id && row.sync_state === 'SYNCED'),
    ...(await recoverDocuments(injector, wanted)),
  ];
  const result = { updated: 0, paid: 0, gone: 0 };
  if (rows.length === 0) {
    return result;
  }
  const netSuite = injector.get(NetSuiteProvider);
  const [states, receipts, people] = await Promise.all([
    netSuite.getTransactionStates(rows.map(row => row.netsuite_id!)),
    netSuite.getReceiptCounts(
      rows.filter(row => (row.receipts_sent ?? 0) > 1).map(row => row.netsuite_id!),
    ),
    netSuiteIdsOfPeople(injector, { ownerId, accountId }),
  ]);

  // those that NetSuite left out come last, since asking about them can fail
  const [answered, leftOut] = [true, false].map(isKnown =>
    rows.filter(row => states.has(row.netsuite_id!) === isKnown),
  );
  for (const row of [...answered!, ...leftOut!]) {
    const state = states.get(row.netsuite_id!);
    if (!state && (await isStillInNetSuite(injector, row, row.netsuite_id!))) {
      continue;
    }
    if (!state || state.isVoided) {
      if (row.source === 'ACCOUNTER') {
        // it stays while somebody sends it again at this moment
        result.gone += (await documents.deleteDocument(row)) ? 1 : 0;
      } else {
        const message = 'This document is no longer in NetSuite, or was voided there';
        await documents.markFailed({ ownerId, id: row.id, error: message });
        result.gone += 1;
      }
      continue;
    }
    // an entry that only moves costs owes no employee anything
    const owedTo =
      row.purpose === 'EXPENSES'
        ? people.get(row.employee_id)?.find(id => state.balances.has(id))
        : undefined;
    const balance = owedTo ? state.balances.get(owedTo) : undefined;
    const paidAt = owedTo ? paidOn(state, owedTo) : null;
    await injector.get(TenantAwareDBClient).transaction(client =>
      documents.updateState(
        {
          ownerId,
          id: row.id,
          number: state.number,
          netsuiteStatus: state.status,
          totalAmount: balance?.total ?? null,
          openAmount: balance?.open ?? null,
          receiptsKept: receipts.get(row.netsuite_id!) ?? null,
          paidAt,
        },
        client,
      ),
    );
    result.updated += 1;
    result.paid += paidAt ? 1 : 0;
  }
  injector.get(EmployeeExpensesProvider).clearCache();
  return result;
}
