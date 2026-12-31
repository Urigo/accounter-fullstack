import type { NetsuiteTravelReportQuery$data } from '../../../relay/__generated__/NetsuiteTravelReportQuery.graphql.js';

/** The costs of the travel report under their trips, what those were for, or whoever spent them. */

export type TravelReport = NetsuiteTravelReportQuery$data['netSuiteTravelReport'];
export type ReportTrip = TravelReport['trips'][number];
export type ReportLine = TravelReport['lines'][number];

export const GROUPED_BY = ['trip', 'event', 'employee'] as const;
export type GroupedBy = (typeof GROUPED_BY)[number];

export type LineGroup = {
  /** The id of the (first) trip, or the name of who spent it; null for what has neither */
  key: string | null;
  /** The Travel ID, what the trips were for, or who spent it */
  name: string | null;
  /** The trip, or all the trips of the event; none for a person */
  trips: readonly ReportTrip[];
  lines: Array<ReportLine & { balance: number }>;
  /** One for each currency of the books: subsidiaries can keep theirs in different ones */
  totals: Array<{ currency: string; debit: number; credit: number; balance: number }>;
};

/**
 * The groups in the order of the report's trips, or of the employees' names. What belongs to no
 * trip comes last: by trip or event only what is on an account that only trips use, which is what a
 * person has to look into; by employee everything, since expenses in the office are part of what
 * they spent.
 */
export function groupLines(report: TravelReport, by: GroupedBy): LineGroup[] {
  if (by === 'employee') {
    const byName = Map.groupBy(report.lines, line => line.employeeName ?? null);
    const names = [...byName.keys()].sort((a, b) =>
      a === null ? 1 : b === null ? -1 : a.localeCompare(b),
    );
    return names.map(name => toGroup({ key: name, name, trips: [] }, byName.get(name) ?? []));
  }
  const unassigned = report.lines.filter(line => line.isMissingTrip);
  const groups =
    by === 'event'
      ? report.events.map(({ name, tripIds }) => ({
          name,
          trips: report.trips.filter(({ id }) => tripIds.includes(id)),
        }))
      : report.trips.map(trip => ({ name: trip.name, trips: [trip] }));
  return [
    ...groups.map(({ name, trips }) => {
      const ids = new Set(trips.map(({ id }) => id));
      return toGroup(
        { key: trips[0]?.id ?? name, name, trips },
        report.lines.filter(({ tripId }) => !!tripId && ids.has(tripId)),
      );
    }),
    ...(unassigned.length > 0 ? [toGroup({ key: null, name: null, trips: [] }, unassigned)] : []),
  ];
}

/** Who went where and when: of one trip, or of all the trips of an event */
export function describeTrips(trips: readonly ReportTrip[]): {
  employees: string;
  destinations: string;
  fromDate: string | null;
  toDate: string | null;
} {
  const all = (texts: Array<string | null | undefined>) => [
    ...new Set(texts.filter((text): text is string => !!text)),
  ];
  return {
    employees: all(trips.map(({ employeeName }) => employeeName)).join(', '),
    destinations: all(trips.map(({ destination }) => destination)).join(' / '),
    fromDate:
      all(trips.map(({ fromDate }) => fromDate))
        .sort()
        .at(0) ?? null,
    toDate:
      all(trips.map(({ toDate }) => toDate))
        .sort()
        .at(-1) ?? null,
  };
}

function toGroup(
  group: Pick<LineGroup, 'key' | 'name' | 'trips'>,
  lines: readonly ReportLine[],
): LineGroup {
  const totals = new Map<string, { debit: number; credit: number; balance: number }>();
  const withBalance = lines.map(line => {
    const currency = line.booksCurrency ?? '';
    const before = totals.get(currency) ?? { debit: 0, credit: 0, balance: 0 };
    const after = {
      debit: round(before.debit + line.debit),
      credit: round(before.credit + line.credit),
      balance: round(before.balance + line.debit - line.credit),
    };
    totals.set(currency, after);
    return { ...line, balance: after.balance };
  });
  return {
    ...group,
    lines: withBalance,
    totals: [...totals].map(([currency, total]) => ({ currency, ...total })),
  };
}

function round(amount: number): number {
  return Math.round(amount * 100) / 100;
}
