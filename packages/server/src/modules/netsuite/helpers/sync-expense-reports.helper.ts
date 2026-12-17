import { randomUUID } from 'node:crypto';
import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { CountryCode } from '../../../shared/enums.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { BusinessTripAttendeesProvider } from '../../business-trips/providers/business-trips-attendees.provider.js';
import { BusinessTripEmployeePaymentsProvider } from '../../business-trips/providers/business-trips-employee-payments.provider.js';
import { BusinessTripAccommodationsExpensesProvider } from '../../business-trips/providers/business-trips-expenses-accommodations.provider.js';
import { BusinessTripCarRentalExpensesProvider } from '../../business-trips/providers/business-trips-expenses-car-rental.provider.js';
import { BusinessTripFlightsExpensesProvider } from '../../business-trips/providers/business-trips-expenses-flights.provider.js';
import { BusinessTripOtherExpensesProvider } from '../../business-trips/providers/business-trips-expenses-other.provider.js';
import { BusinessTripTravelAndSubsistenceExpensesProvider } from '../../business-trips/providers/business-trips-expenses-travel-and-subsistence.provider.js';
import { BusinessTripExpensesProvider } from '../../business-trips/providers/business-trips-expenses.provider.js';
import { BusinessTripsProvider } from '../../business-trips/providers/business-trips.provider.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { DocumentsProvider } from '../../documents/providers/documents.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { ChargeTagsProvider } from '../../tags/providers/charge-tags.provider.js';
import { NetSuiteLinksProvider, type NetSuiteLink } from '../providers/netsuite-links.provider.js';
import { NetSuiteProvider } from '../providers/netsuite.provider.js';
import {
  expenseDescription,
  generatedInvoiceSerial,
  planExpenseReport,
  tripCategoryForExpenseCategory,
  tripDetails,
  type PlannedLine,
  type SkippedLine,
  type TripExpenseCategory,
  type TripSource,
} from './netsuite-sync.helper.js';
import type { NetSuiteExpenseReport, NetSuiteTravelRecord } from './netsuite.helper.js';

export type NetSuiteSyncResult = {
  id: string;
  businessTripIds: string[];
  businessTripsCreated: number;
  employeesCreated: number;
  expensesCreated: number;
  skippedLines: Array<{
    id: string;
    expenseReportNumber: string | null;
    line: number;
    reason: string;
  }>;
};

type SyncContext = {
  injector: Injector;
  ownerId: string;
  accountId: string;
  taxCategoryId: string;
  tagId: string | null;
  /** `record_type:netsuite_id` → link, kept current as records are synced */
  links: Map<string, NetSuiteLink>;
  result: NetSuiteSyncResult;
};

function linkKey(recordType: string, netsuiteId: string): string {
  return `${recordType}:${netsuiteId}`;
}

/** The business for a NetSuite employee: linked before, or created now */
async function employeeBusinessId(
  sync: SyncContext,
  report: NetSuiteExpenseReport,
): Promise<string> {
  const existing = sync.links.get(linkKey('employee', report.employeeId));
  if (existing?.business_id) {
    return existing.business_id;
  }
  const { injector, ownerId } = sync;
  const [entity] = await injector.get(FinancialEntitiesProvider).insertFinancialEntity({
    ownerId,
    name: report.employeeName ?? `NetSuite employee ${report.employeeId}`,
    type: 'business',
    isActive: true,
    sortCode: null,
    irsCode: null,
  });
  if (!entity) {
    throw new Error(`Failed to create a business for NetSuite employee ${report.employeeId}`);
  }
  // The defaults `insertNewBusiness` gives a business created without them
  await injector.get(BusinessesProvider).insertBusiness({
    id: entity.id,
    ownerId,
    hebrewName: null,
    address: null,
    city: null,
    zipCode: null,
    email: null,
    website: null,
    phoneNumber: null,
    governmentId: null,
    exemptDealer: false,
    suggestions: null,
    optionalVat: false,
    // NetSuite employees sync from the account's Israeli subsidiaries
    country: CountryCode.Israel,
    pcn874RecordTypeOverride: null,
    isReceiptEnough: false,
    isDocumentsOptional: false,
    relatedPartyRelation: null,
    rndRole: null,
  });
  const link = await injector.get(NetSuiteLinksProvider).insertLink({
    ownerId,
    netsuiteAccountId: sync.accountId,
    recordType: 'employee',
    netsuiteId: report.employeeId,
    businessId: entity.id,
  });
  sync.links.set(linkKey('employee', report.employeeId), link);
  sync.result.employeesCreated += 1;
  return entity.id;
}

/** The trip for a Travel Record or an expense report: synced before, or created now */
async function tripId(
  sync: SyncContext,
  source: TripSource,
  report: NetSuiteExpenseReport,
  travelRecord: NetSuiteTravelRecord | null,
  attendeeId: string,
  lineDates: TimelessDateString[],
): Promise<string> {
  const key = linkKey(source.recordType, source.netsuiteId);
  const existing = sync.links.get(key)?.business_trip_id;
  if (existing) {
    return existing;
  }
  const { injector, ownerId } = sync;
  const details = tripDetails({ source, report, travelRecord, lineDates });
  const [trip] = await injector.get(BusinessTripsProvider).insertBusinessTrip({
    name: details.name,
    destinationCode: details.destinationCode,
    tripPurpose: details.purpose,
  });
  if (!trip) {
    throw new Error(`Failed to create the business trip "${details.name}"`);
  }
  await injector.get(BusinessTripAttendeesProvider).addBusinessTripAttendees({
    businessTripId: trip.id,
    businessId: attendeeId,
    arrival: details.arrival,
    departure: details.departure,
  });
  const link = await injector.get(NetSuiteLinksProvider).insertLink({
    ownerId,
    netsuiteAccountId: sync.accountId,
    recordType: source.recordType,
    netsuiteId: source.netsuiteId,
    businessTripId: trip.id,
  });
  sync.links.set(key, link);
  sync.result.businessTripsCreated += 1;
  return trip.id;
}

async function insertCategoryDetails(
  injector: Injector,
  expenseId: string,
  category: TripExpenseCategory,
  description: string,
): Promise<void> {
  switch (category) {
    case 'FLIGHT':
      await injector.get(BusinessTripFlightsExpensesProvider).insertBusinessTripFlightsExpense({
        id: expenseId,
      });
      return;
    case 'ACCOMMODATION':
      await injector
        .get(BusinessTripAccommodationsExpensesProvider)
        .insertBusinessTripAccommodationsExpense({ id: expenseId });
      return;
    case 'TRAVEL_AND_SUBSISTENCE':
      await injector
        .get(BusinessTripTravelAndSubsistenceExpensesProvider)
        .insertBusinessTripTravelAndSubsistenceExpense({ id: expenseId, expenseType: description });
      return;
    case 'CAR_RENTAL':
      await injector.get(BusinessTripCarRentalExpensesProvider).insertBusinessTripCarRentalExpense({
        id: expenseId,
        days: 0,
        isFuelExpense: /fuel|דלק/i.test(description),
      });
      return;
    case 'OTHER':
      await injector.get(BusinessTripOtherExpensesProvider).insertBusinessTripOtherExpense({
        id: expenseId,
        deductibleExpense: true,
        description,
      });
      return;
  }
}

/**
 * One employee-paid trip expense, as the business trips module records one an employee entered
 * (`addBusinessTrip...Expense`): the expense and its category details, a business trip charge
 * with the employee payment, and the business trip tag. Like an employee's own expenses, the
 * charge carries an invoice from the employee to the business for the amount.
 */
async function createEmployeePaidExpense(
  sync: SyncContext,
  report: NetSuiteExpenseReport,
  planned: PlannedLine,
  businessTripId: string,
  employeeId: string,
): Promise<void> {
  const { injector, ownerId } = sync;
  const { line, category, date, currency } = planned;
  const description = expenseDescription(line);

  const [expense] = await injector.get(BusinessTripExpensesProvider).insertBusinessTripExpense({
    businessTripId,
    category,
  });
  if (!expense) {
    throw new Error(`Failed to create a trip expense for NetSuite line ${line.id}`);
  }
  await insertCategoryDetails(injector, expense.id, category, description);

  const charge = await injector.get(ChargesProvider).generateCharge({
    ownerId,
    taxCategoryId: sync.taxCategoryId,
    userDescription: description,
    type: 'BUSINESS_TRIP',
  });
  if (!charge) {
    throw new Error(`Failed to create a charge for NetSuite line ${line.id}`);
  }
  await injector.get(BusinessTripsProvider).linkChargeToBusinessTrip(charge.id, businessTripId);

  await injector.get(BusinessTripEmployeePaymentsProvider).insertBusinessTripEmployeePayment({
    businessTripExpenseId: expense.id,
    chargeId: charge.id,
    date,
    valueDate: date,
    // money the business spent, as employee payments are kept
    amount: -line.amount,
    currency,
    employeeBusinessId: employeeId,
  });

  await injector.get(DocumentsProvider).insertDocuments({
    documents: [
      {
        image: null,
        file: null,
        documentType: 'INVOICE',
        serialNumber: generatedInvoiceSerial(report, line),
        date,
        amount: line.amount,
        currencyCode: currency,
        vat: 0,
        chargeId: charge.id,
        vatReportDateOverride: null,
        noVatAmount: null,
        creditorId: employeeId,
        debtorId: ownerId,
        allocationNumber: null,
        exchangeRateOverride: null,
        fileHash: null,
        description,
        remarks: `Generated from NetSuite expense report ${report.number ?? report.id}, line ${line.line}`,
        ownerId,
      },
    ],
  });

  if (sync.tagId) {
    await injector
      .get(ChargeTagsProvider)
      .insertChargeTag({ chargeId: charge.id, tagId: sync.tagId });
  }

  const link = await injector.get(NetSuiteLinksProvider).insertLink({
    ownerId,
    netsuiteAccountId: sync.accountId,
    recordType: 'expense_line',
    netsuiteId: line.id,
    businessTripId,
    tripExpenseCategory: category,
    chargeId: charge.id,
  });
  sync.links.set(linkKey('expense_line', line.id), link);
  sync.result.expensesCreated += 1;
}

/** The trip category a NetSuite expense category maps to: stored before, or guessed and stored now */
async function categoryMapping(
  sync: SyncContext,
  categoryId: string,
  categoryName: string | null,
): Promise<TripExpenseCategory | null> {
  const key = linkKey('expense_category', categoryId);
  const existing = sync.links.get(key);
  if (existing) {
    return existing.trip_expense_category;
  }
  const category = tripCategoryForExpenseCategory(categoryName);
  const link = await sync.injector.get(NetSuiteLinksProvider).insertLink({
    ownerId: sync.ownerId,
    netsuiteAccountId: sync.accountId,
    recordType: 'expense_category',
    netsuiteId: categoryId,
    tripExpenseCategory: category,
  });
  sync.links.set(key, link);
  return category;
}

function skipped(report: NetSuiteExpenseReport, entries: SkippedLine[]) {
  return entries.map(({ line, reason }) => ({
    id: line.id,
    expenseReportNumber: report.number,
    line: line.line,
    reason,
  }));
}

/**
 * Bring the approved NetSuite expense reports dated within the range into business trips. See
 * `syncNetSuiteExpenseReports` in the schema for what it does.
 *
 * Everything NetSuite is read first. Then each trip's records (the employee's business, the trip,
 * its expenses) are written in one database transaction, so a failure leaves no half-made trip
 * and whatever was committed before it stays synced.
 */
export async function syncNetSuiteExpenseReports(
  injector: Injector,
  fromDate: TimelessDateString,
  toDate: TimelessDateString,
): Promise<NetSuiteSyncResult> {
  const { ownerId, businessTrips } = await injector
    .get(AdminContextProvider)
    .getVerifiedAdminContext();
  if (!businessTrips.businessTripTaxCategoryId) {
    throw new GraphQLError(
      'Set the business trip tax category in the admin context before syncing NetSuite expenses',
    );
  }

  const netSuite = injector.get(NetSuiteProvider);
  const accountId = await netSuite.getAccountId();
  const [reports, existingLinks] = await Promise.all([
    netSuite.getExpenseReports(fromDate, toDate),
    injector.get(NetSuiteLinksProvider).getLinks(ownerId, accountId),
  ]);
  const reportLines = await Promise.all(
    reports.map(async report => ({ report, lines: await netSuite.getExpenseLines(report.id) })),
  );
  const travelRecords = new Map(
    (
      await netSuite.getTravelRecords(
        reportLines.flatMap(({ lines }) => lines.flatMap(line => line.travelRecordId ?? [])),
      )
    ).map(record => [record.id, record]),
  );

  const sync: SyncContext = {
    injector,
    ownerId,
    accountId,
    taxCategoryId: businessTrips.businessTripTaxCategoryId,
    tagId: businessTrips.businessTripTagId ?? null,
    links: new Map(existingLinks.map(link => [linkKey(link.record_type, link.netsuite_id), link])),
    result: {
      id: randomUUID(),
      businessTripIds: [],
      businessTripsCreated: 0,
      employeesCreated: 0,
      expensesCreated: 0,
      skippedLines: [],
    },
  };
  const db = injector.get(TenantAwareDBClient);
  const tripIds = new Set<string>();

  // Reports oldest first, so trips and employees are created in the order they happened
  for (const { report, lines } of [...reportLines].reverse()) {
    const categories = new Map<string, TripExpenseCategory | null>();
    for (const line of lines) {
      if (line.categoryId && !categories.has(line.categoryId)) {
        categories.set(
          line.categoryId,
          await categoryMapping(sync, line.categoryId, line.categoryName),
        );
      }
    }
    const plan = planExpenseReport({
      report,
      lines,
      syncedLineIds: new Set(
        lines.filter(line => sync.links.has(linkKey('expense_line', line.id))).map(line => line.id),
      ),
      categoryFor: line => (line.categoryId ? (categories.get(line.categoryId) ?? null) : null),
    });
    sync.result.skippedLines.push(...skipped(report, plan.skipped));

    const byTrip = new Map<string, PlannedLine[]>();
    for (const planned of plan.lines) {
      const key = linkKey(planned.trip.recordType, planned.trip.netsuiteId);
      byTrip.set(key, [...(byTrip.get(key) ?? []), planned]);
    }

    for (const tripLines of byTrip.values()) {
      const source = tripLines[0]!.trip;
      const travelRecord =
        source.recordType === 'travel_record'
          ? (travelRecords.get(source.netsuiteId) ?? null)
          : null;
      // On failure the scope rolls back, so the links it set are dropped from the memo too
      const linksBefore = new Map(sync.links);
      const countsBefore = { ...sync.result };
      try {
        const id = await db.transaction(async () => {
          const employeeId = await employeeBusinessId(sync, report);
          const businessTripId = await tripId(
            sync,
            source,
            report,
            travelRecord,
            employeeId,
            tripLines.map(planned => planned.date),
          );
          for (const planned of tripLines) {
            await createEmployeePaidExpense(sync, report, planned, businessTripId, employeeId);
          }
          return businessTripId;
        });
        tripIds.add(id);
      } catch (error) {
        sync.links = linksBefore;
        Object.assign(sync.result, {
          businessTripsCreated: countsBefore.businessTripsCreated,
          employeesCreated: countsBefore.employeesCreated,
          expensesCreated: countsBefore.expensesCreated,
        });
        const reason = `not synced: ${(error as Error).message}`;
        sync.result.skippedLines.push(
          ...skipped(
            report,
            tripLines.map(planned => ({ line: planned.line, reason })),
          ),
        );
      }
    }
  }

  sync.result.businessTripIds = [...tripIds];
  return sync.result;
}
