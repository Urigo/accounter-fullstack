/** Which trips the list shows, kept in the address: those of one traveller, those of one year. */

export type TripsFilters = {
  year: string | null;
  travellerId: string | null;
};

export const TRIPS_PARAMS = { year: 'year', traveller: 'traveller' } as const;

type ListedTrip = {
  name: string;
  dates?: { start: string; end: string } | null;
  attendees: ReadonlyArray<{ id: string; name: string }>;
};

export function readTripsFilters(params: URLSearchParams): TripsFilters {
  return {
    year: params.get(TRIPS_PARAMS.year),
    travellerId: params.get(TRIPS_PARAMS.traveller),
  };
}

const yearOf = (date: string): number => Number(date.slice(0, 4));

/** The years the trips fall in, newest first. A trip over new year is in both. */
export function tripYears(trips: readonly ListedTrip[]): string[] {
  const years = new Set<number>();
  for (const { dates } of trips) {
    if (dates) {
      for (let year = yearOf(dates.start); year <= yearOf(dates.end); year++) {
        years.add(year);
      }
    }
  }
  return [...years].sort((a, b) => b - a).map(String);
}

/** Everyone who went on one of the trips, by name. */
export function travellersOf(
  trips: readonly ListedTrip[],
): Array<{ value: string; label: string }> {
  const travellers = new Map(
    trips.flatMap(({ attendees }) => attendees.map(({ id, name }) => [id, name])),
  );
  return [...travellers]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** The trips that pass the filters, newest first; those without dates come last, by name. */
export function shownTrips<Trip extends ListedTrip>(
  trips: readonly Trip[],
  { year, travellerId }: TripsFilters,
): Trip[] {
  return trips
    .filter(
      ({ dates, attendees }) =>
        (!travellerId || attendees.some(({ id }) => id === travellerId)) &&
        (!year ||
          (!!dates && yearOf(dates.start) <= Number(year) && yearOf(dates.end) >= Number(year))),
    )
    .sort((a, b) => {
      if (a.dates && b.dates && a.dates.start !== b.dates.start) {
        return a.dates.start < b.dates.start ? 1 : -1;
      }
      if (!!a.dates !== !!b.dates) return a.dates ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
}
