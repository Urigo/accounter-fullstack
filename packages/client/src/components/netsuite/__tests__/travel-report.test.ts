import { describe, expect, it } from 'vitest';
import { readTravelReportFilters, travelReportVariables } from '../netsuite-travel-report/filters.js';
import {
  describeTrips,
  groupLines,
  type GroupedBy,
  type ReportLine,
  type ReportTrip,
  type TravelReport,
} from '../netsuite-travel-report/group-lines.js';

const trip = (id: string, changes: Partial<ReportTrip> = {}) =>
  ({ id, name: `Trip ${id}`, ...changes }) as ReportTrip;
const line = (id: string, changes: Partial<ReportLine>): ReportLine =>
  ({
    id,
    tripId: null,
    employeeName: null,
    booksCurrency: 'ILS',
    debit: 0,
    credit: 0,
    isMissingTrip: false,
    ...changes,
  }) as ReportLine;

const report: TravelReport = {
  id: 'report',
  trips: [trip('a'), trip('b')],
  events: [
    { name: 'Trade fair', tripIds: ['a'] },
    { name: 'Trip b', tripIds: ['b'] },
  ],
  lines: [
    line('hotel', { tripId: 'a', employeeName: 'Noam Example', debit: 100.1 }),
    line('refund', { tripId: 'a', employeeName: 'Noam Example', credit: 30.05 }),
    line('flight', { tripId: 'a', employeeName: 'Maya Example', debit: 50, booksCurrency: 'USD' }),
    line('lost', { debit: 7, isMissingTrip: true }),
    line('paper', { employeeName: 'Maya Example', debit: 5 }),
  ],
};

const summary = (by: GroupedBy, of = report) =>
  groupLines(of, by).map(({ key, lines, totals }) => ({
    key,
    lines: lines.map(({ id, balance }) => `${id} ${balance}`),
    totals: totals.map(({ currency, balance }) => `${currency} ${balance}`),
  }));

describe('the lines under their trips', () => {
  it('keeps a running balance for each currency of the books', () => {
    expect(summary('trip')[0]).toEqual({
      key: 'a',
      lines: ['hotel 100.1', 'refund 70.05', 'flight 50'],
      totals: ['ILS 70.05', 'USD 50'],
    });
  });

  it('lists a trip without costs, and last what misses its trip', () => {
    expect(summary('trip').slice(1)).toEqual([
      { key: 'b', lines: [], totals: [] },
      // printer paper belongs to no trip, and nobody has to look into it
      { key: null, lines: ['lost 7'], totals: ['ILS 7'] },
    ]);
  });
});

describe('the lines under what the trips were for', () => {
  const retreat: TravelReport = {
    ...report,
    trips: [trip('a'), trip('b'), trip('c')],
    events: [
      { name: 'Company retreat', tripIds: ['a', 'c'] },
      { name: 'Trip b', tripIds: ['b'] },
    ],
    lines: [...report.lines, line('taxi', { tripId: 'c', debit: 12 })],
  };

  it('adds up all the trips of an event, with what misses its trip last', () => {
    expect(summary('event', retreat)).toEqual([
      {
        key: 'a',
        lines: ['hotel 100.1', 'refund 70.05', 'flight 50', 'taxi 82.05'],
        totals: ['ILS 82.05', 'USD 50'],
      },
      { key: 'b', lines: [], totals: [] },
      { key: null, lines: ['lost 7'], totals: ['ILS 7'] },
    ]);
    const [event] = groupLines(retreat, 'event');
    expect([event!.name, event!.trips.map(({ id }) => id)]).toEqual([
      'Company retreat',
      ['a', 'c'],
    ]);
  });

  it('says who went where, from the first day to the last', () => {
    const maya = { employeeName: 'Maya Example', destination: 'Greece, Athens' };
    expect(
      describeTrips([
        trip('a', { ...maya, fromDate: '2026-05-04', toDate: '2026-05-06' }),
        trip('c', {
          ...maya,
          employeeName: 'Noam Example',
          fromDate: '2026-05-03',
          toDate: '2026-05-05',
        }),
      ]),
    ).toEqual({
      employees: 'Maya Example, Noam Example',
      destinations: 'Greece, Athens',
      fromDate: '2026-05-03',
      toDate: '2026-05-06',
    });
    expect(describeTrips([])).toEqual({
      employees: '',
      destinations: '',
      fromDate: null,
      toDate: null,
    });
  });
});

describe('the lines under whoever spent them', () => {
  it('counts the office too, by name, with nobody last', () => {
    expect(summary('employee')).toEqual([
      { key: 'Maya Example', lines: ['flight 50', 'paper 5'], totals: ['USD 50', 'ILS 5'] },
      { key: 'Noam Example', lines: ['hotel 100.1', 'refund 70.05'], totals: ['ILS 70.05'] },
      { key: null, lines: ['lost 7'], totals: ['ILS 7'] },
    ]);
  });
});

describe('the filters of the travel report', () => {
  const read = (address: string) => readTravelReportFilters(new URLSearchParams(address), 2026);

  it('starts with the whole trips of this year', () => {
    expect(read('')).toEqual({
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      wholeTrips: true,
      by: 'trip',
    });
  });

  it('groups by trip when the address names no way to group', () => {
    expect(read('by=event').by).toBe('event');
    expect(read('by=colour').by).toBe('trip');
  });

  it('reads the address', () => {
    const filters = read('from=2025-01-01&to=2025-12-31&whole=no&by=employee');
    expect(filters).toEqual({
      fromDate: '2025-01-01',
      toDate: '2025-12-31',
      wholeTrips: false,
      by: 'employee',
    });
    // how it is grouped is up to the screen, so the server is not asked again
    expect(travelReportVariables(filters)).toEqual({
      fromDate: '2025-01-01',
      toDate: '2025-12-31',
      wholeTrips: false,
    });
  });
});
