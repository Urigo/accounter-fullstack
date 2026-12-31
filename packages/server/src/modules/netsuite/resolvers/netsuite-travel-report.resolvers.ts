import { differenceInTimelessDays, formatFinancialAmount } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import {
  netSuiteRecordUrl,
  type NetSuitePage,
} from '../../app-providers/netsuite/netsuite-client.provider.js';
import { reportXlsxFile, xlsxFileName } from '../../reports/helpers/report-xlsx.helper.js';
import { badInput, netSuiteContext } from '../helpers/netsuite-context.helper.js';
import { destination, travelReportSheets } from '../helpers/travel-report-xlsx.helper.js';
import {
  excessOfTrip,
  travelReport,
  type TravelReportOptions,
} from '../helpers/travel-report.helper.js';
import type { NetsuiteModule } from '../types.js';

/** The longest range one report covers: a year, whichever day it starts on */
const MAX_REPORT_DAYS = 366;

const PAGES: Record<string, NetSuitePage> = {
  ExpRept: 'expenseReport',
  Journal: 'journalEntry',
  VendBill: 'vendorBill',
  VendCred: 'vendorCredit',
};

function reportOptions(args: {
  fromDate: TimelessDateString;
  toDate: TimelessDateString;
  wholeTrips?: boolean | null;
}): TravelReportOptions {
  const { fromDate, toDate } = args;
  if (fromDate > toDate) {
    throw badInput('The start date is after the end date');
  }
  if (differenceInTimelessDays(toDate, fromDate) + 1 > MAX_REPORT_DAYS) {
    throw badInput(`A travel report covers at most ${MAX_REPORT_DAYS} days`);
  }
  return { fromDate, toDate, wholeTrips: args.wholeTrips ?? false };
}

const reportId = (ownerId: string, { fromDate, toDate, wholeTrips }: TravelReportOptions) =>
  ['netsuite-travel', ownerId, fromDate, toDate, wholeTrips ? 'trips' : 'dates'].join('-');

/** What travelling cost by the NetSuite books */
export const netSuiteTravelReportResolvers: NetsuiteModule.Resolvers = {
  Query: {
    netSuiteTravelReport: async (_, args, { injector }) => {
      const options = reportOptions(args);
      const context = await netSuiteContext(injector);
      const { ownerId, localCurrency } = context;
      const report = await travelReport(injector, context, options);
      return {
        ...report,
        id: reportId(ownerId, options),
        trips: report.trips.map(trip => ({ ...trip, ownerId, localCurrency })),
      };
    },
    netSuiteTravelReportXlsx: async (_, args, { injector }) => {
      const options = reportOptions(args);
      const context = await netSuiteContext(injector);
      const { ownerId, localCurrency } = context;
      const report = await travelReport(injector, context, options);
      const excesses = await Promise.all(
        report.trips.map(
          async trip => [trip.id, await excessOfTrip(injector, ownerId, trip)] as const,
        ),
      );
      return reportXlsxFile(
        `${reportId(ownerId, options)}-xlsx`,
        xlsxFileName('travel', options.fromDate, options.toDate),
        travelReportSheets(report, new Map(excesses), localCurrency),
      );
    },
  },
  NetSuiteTravelReportTrip: {
    name: trip => trip.name ?? trip.id,
    destination: trip => destination(trip),
    travellerId: trip => trip.employeeBusinessId,
    excess: async (trip, _, { injector }) => {
      const { excess } = await excessOfTrip(injector, trip.ownerId, trip);
      return excess === null ? null : formatFinancialAmount(excess, trip.localCurrency);
    },
    excessProblem: async (trip, _, { injector }) =>
      (await excessOfTrip(injector, trip.ownerId, trip)).problem,
  },
  NetSuiteTravelReportLine: {
    tripId: line => line.travelRecordId,
    employeeName: line => line.spentBy,
    transactionType: line => line.transactionTypeName,
    amount: line => line.foreignAmount,
    netSuiteUrl: line =>
      netSuiteRecordUrl(
        line.netsuiteAccountId,
        PAGES[line.transactionType] ?? 'transaction',
        line.transactionId,
      ),
  },
};
