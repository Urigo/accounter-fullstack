type TripRef = { readonly businessTripId: string; readonly fromDate?: string | null };
type ExpenseRef = { readonly businessTripId?: string | null };

export type TripGroup<TExpense, TTrip> = {
  /** Null for what was not on a trip */
  trip: TTrip | null;
  expenses: TExpense[];
};

/**
 * The expenses under their trips, the latest trip first, and those of the office last. A trip with
 * nothing on it yet is listed too: it was opened for the expenses to come.
 */
export function groupByTrip<TExpense extends ExpenseRef, TTrip extends TripRef>(
  expenses: readonly TExpense[],
  trips: readonly TTrip[],
): TripGroup<TExpense, TTrip>[] {
  const known = new Set(trips.map(trip => trip.businessTripId));
  const byTrip = Map.groupBy(expenses, ({ businessTripId }) =>
    businessTripId && known.has(businessTripId) ? businessTripId : null,
  );
  const ofTrips = trips
    .toSorted((a, b) => (b.fromDate ?? '').localeCompare(a.fromDate ?? ''))
    .map(trip => ({ trip, expenses: byTrip.get(trip.businessTripId) ?? [] }));
  const ofOffice = byTrip.get(null);
  return ofOffice ? [...ofTrips, { trip: null, expenses: ofOffice }] : ofTrips;
}
