import type { Currency } from '../../../shared/enums.js';
import {
  xlsxSheet,
  type XlsxColumn,
  type XlsxSheet,
} from '../../reports/helpers/report-xlsx.helper.js';
import { costOf } from './posted-lines.helper.js';
import type { TravelReport, TravelReportLine, TravelReportTrip } from './travel-report.helper.js';

/*
 * The travel report as an Excel workbook, in the layout accountants know from NetSuite's own
 * ledger of travel expenses:
 *
 * - "By trip": every cost under its Travel ID, with a running balance and a total for each trip.
 *   Costs with no trip come last
 * - "By event": the same costs under what the trips were for, such as a company retreat
 * - "By employee": the same costs under whoever spent them, trips and expenses in the office alike
 * - "Trips": one row for each trip, with what it cost and what of it is above the tax ceilings
 */

const NO_TRIP = 'Unassigned';
const NO_EMPLOYEE = 'No employee';

export type TripExcess = { excess: number | null; problem: string | null };

/** A cost, or the total of the costs above it */
type LedgerRow = {
  group: string;
  trip: TravelReportTrip | undefined;
  line: TravelReportLine | null;
  debit: number;
  credit: number;
  balance: number;
  booksCurrency: string | null;
};

/** The lines of each group followed by its totals, one for each currency of the books */
function ledger(
  groups: ReadonlyArray<readonly [string, readonly TravelReportLine[]]>,
  trips: ReadonlyMap<string, TravelReportTrip>,
): LedgerRow[] {
  return groups.flatMap(([group, lines]) =>
    [...Map.groupBy(lines, line => line.booksCurrency)].flatMap(([booksCurrency, own]) => {
      let balance = 0;
      const rows = own.map((line): LedgerRow => {
        balance += costOf(line);
        return {
          group,
          trip: line.travelRecordId ? trips.get(line.travelRecordId) : undefined,
          line,
          debit: line.debit,
          credit: line.credit,
          balance,
          booksCurrency,
        };
      });
      const total: LedgerRow = {
        group: `Total - ${group}`,
        trip: undefined,
        line: null,
        debit: own.reduce((sum, line) => sum + line.debit, 0),
        credit: own.reduce((sum, line) => sum + line.credit, 0),
        balance,
        booksCurrency,
      };
      return [...rows, total];
    }),
  );
}

const amountColumns: XlsxColumn<LedgerRow>[] = [
  { heading: 'Debit', width: 13, kind: 'amount', value: row => row.debit || null },
  { heading: 'Credit', width: 13, kind: 'amount', value: row => row.credit || null },
  { heading: 'Balance', width: 13, kind: 'amount', value: row => row.balance },
  { heading: 'Currency of the books', width: 11, kind: 'text', value: row => row.booksCurrency },
];

const lineColumns: XlsxColumn<LedgerRow>[] = [
  { heading: 'Account', width: 12, kind: 'text', value: row => row.line?.accountNumber },
  { heading: 'Account name', width: 32, kind: 'text', value: row => row.line?.accountName },
  { heading: 'Type', width: 16, kind: 'text', value: row => row.line?.transactionTypeName },
  { heading: 'Date', width: 12, kind: 'date', value: row => row.line?.date },
  { heading: 'Number', width: 16, kind: 'text', value: row => row.line?.transactionNumber },
  { heading: 'Name', width: 26, kind: 'text', value: row => row.line?.entityName },
  { heading: 'Memo', width: 40, kind: 'text', value: row => row.line?.memo },
  ...amountColumns,
  { heading: 'Amount', width: 13, kind: 'amount', value: row => row.line?.foreignAmount },
  { heading: 'Currency', width: 10, kind: 'text', value: row => row.line?.currency },
  { heading: 'Exchange rate', width: 11, kind: 'number', value: row => row.line?.exchangeRate },
  { heading: 'Subsidiary', width: 24, kind: 'text', value: row => row.line?.subsidiaryName },
];

const tripColumns: XlsxColumn<LedgerRow>[] = [
  { heading: 'Destination', width: 20, kind: 'text', value: row => destination(row.trip) },
  { heading: 'From', width: 12, kind: 'date', value: row => row.trip?.fromDate },
  { heading: 'To', width: 12, kind: 'date', value: row => row.trip?.toDate },
  { heading: 'Comments', width: 28, kind: 'text', value: row => row.trip?.comments },
];

export function destination(
  trip: Pick<TravelReportTrip, 'countryName' | 'city'> | undefined,
): string | null {
  return [trip?.countryName, trip?.city].filter(Boolean).join(', ') || null;
}

/** The lines of trips, and those with no trip that are worth a look, after them */
export function linesByTrip(
  report: Pick<TravelReport, 'trips' | 'lines'>,
): Array<[string, TravelReportLine[]]> {
  const ofTrip = Map.groupBy(report.lines, line => line.travelRecordId);
  const groups = report.trips
    .filter(trip => ofTrip.has(trip.id))
    .map((trip): [string, TravelReportLine[]] => [trip.name ?? trip.id, ofTrip.get(trip.id)!]);
  const missing = report.lines.filter(line => line.isMissingTrip);
  return missing.length > 0 ? [...groups, [NO_TRIP, missing]] : groups;
}

/** The lines of all the trips of an event together; those with no trip come after them */
export function linesByEvent(
  report: Pick<TravelReport, 'events' | 'lines'>,
): Array<[string, TravelReportLine[]]> {
  const eventOf = new Map(
    report.events.flatMap(event => event.tripIds.map(tripId => [tripId, event] as const)),
  );
  const ofEvent = Map.groupBy(report.lines, ({ travelRecordId }) =>
    travelRecordId ? eventOf.get(travelRecordId) : undefined,
  );
  const groups = report.events
    .filter(event => ofEvent.has(event))
    .map((event): [string, TravelReportLine[]] => [event.name, ofEvent.get(event)!]);
  const missing = report.lines.filter(line => line.isMissingTrip);
  return missing.length > 0 ? [...groups, [NO_TRIP, missing]] : groups;
}

export function linesByEmployee(
  report: Pick<TravelReport, 'lines'>,
): Array<[string, TravelReportLine[]]> {
  const groups = Map.groupBy(report.lines, line => line.spentBy);
  const nobody = groups.get(null);
  groups.delete(null);
  const named = ([...groups] as Array<[string, TravelReportLine[]]>).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return nobody ? [...named, [NO_EMPLOYEE, nobody]] : named;
}

export function travelReportSheets(
  report: TravelReport,
  excessOf: ReadonlyMap<string, TripExcess>,
  localCurrency: Currency,
): XlsxSheet[] {
  const trips = new Map(report.trips.map(trip => [trip.id, trip]));
  const eventNames = new Map(
    report.events.flatMap(event => event.tripIds.map(tripId => [tripId, event.name] as const)),
  );
  const isBold = (row: LedgerRow) => row.line === null;
  const costs = report.trips.flatMap(trip => {
    const lines = report.lines.filter(line => line.travelRecordId === trip.id);
    const currencies = Map.groupBy(lines, line => line.booksCurrency);
    const totals = [...currencies].map(([currency, own]) => ({
      trip,
      currency,
      cost: own.reduce((sum, line) => sum + costOf(line), 0),
    }));
    return totals.length > 0 ? totals : [{ trip, currency: null, cost: 0 }];
  });
  return [
    xlsxSheet<LedgerRow>({
      name: 'By trip',
      columns: [
        { heading: 'Travel ID', width: 24, kind: 'text', value: row => row.group },
        { heading: 'Employee', width: 24, kind: 'text', value: row => row.trip?.employeeName },
        ...lineColumns,
        ...tripColumns,
      ],
      rows: ledger(linesByTrip(report), trips),
      isBold,
    }),
    xlsxSheet<LedgerRow>({
      name: 'By event',
      columns: [
        { heading: 'Event', width: 28, kind: 'text', value: row => row.group },
        { heading: 'Travel ID', width: 20, kind: 'text', value: row => row.trip?.name },
        { heading: 'Employee', width: 24, kind: 'text', value: row => row.trip?.employeeName },
        ...lineColumns,
        ...tripColumns,
      ],
      rows: ledger(linesByEvent(report), trips),
      isBold,
    }),
    xlsxSheet<LedgerRow>({
      name: 'By employee',
      columns: [
        { heading: 'Employee', width: 24, kind: 'text', value: row => row.group },
        { heading: 'Travel ID', width: 20, kind: 'text', value: row => row.trip?.name },
        ...lineColumns,
        ...tripColumns,
      ],
      rows: ledger(linesByEmployee(report), trips),
      isBold,
    }),
    xlsxSheet<(typeof costs)[number]>({
      name: 'Trips',
      columns: [
        { heading: 'Travel ID', width: 24, kind: 'text', value: ({ trip }) => trip.name },
        { heading: 'Employee', width: 24, kind: 'text', value: ({ trip }) => trip.employeeName },
        { heading: 'Destination', width: 24, kind: 'text', value: ({ trip }) => destination(trip) },
        { heading: 'From', width: 12, kind: 'date', value: ({ trip }) => trip.fromDate },
        { heading: 'To', width: 12, kind: 'date', value: ({ trip }) => trip.toDate },
        { heading: 'Comments', width: 28, kind: 'text', value: ({ trip }) => trip.comments },
        { heading: 'Event', width: 28, kind: 'text', value: ({ trip }) => eventNames.get(trip.id) },
        { heading: 'Cost in the period', width: 14, kind: 'amount', value: ({ cost }) => cost },
        {
          heading: 'Currency of the books',
          width: 11,
          kind: 'text',
          value: ({ currency }) => currency,
        },
        { heading: 'Charged to', width: 24, kind: 'text', value: ({ trip }) => trip.chargedTo },
        {
          heading: `Excess expenses of the whole trip (${localCurrency})`,
          width: 18,
          kind: 'amount',
          value: ({ trip }) => excessOf.get(trip.id)?.excess,
        },
        {
          heading: 'Why there is no excess amount',
          width: 44,
          kind: 'text',
          value: ({ trip }) =>
            trip.businessTripId
              ? excessOf.get(trip.id)?.problem
              : 'The trip was not brought into Accounter yet',
        },
      ],
      rows: costs,
    }),
  ];
}
