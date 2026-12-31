/** What decides who a trip expense is for. The category details are absent where they do not apply */
export type SharedTripExpense = {
  id: string;
  employee_business_id: string | null;
  payed_by_employee: boolean | null;
  /** flights: who flew */
  attendees?: readonly string[] | null;
  /** accommodation: who slept there, and how many nights */
  attendees_stay?: readonly unknown[] | null;
};

export type ExpenseShareWeight = { attendee_business_id: string; weight: string | number };

type AttendeeStay = { attendeeId: string; nightsCount: number };

function toStay(stay: unknown): AttendeeStay | null {
  const { attendeeId, nightsCount } = (stay ?? {}) as Partial<AttendeeStay>;
  return attendeeId && Number(nightsCount) > 0
    ? { attendeeId, nightsCount: Number(nightsCount) }
    : null;
}

/** The nights a traveller slept in the lodging of an accommodation expense */
export function nightsOfAttendee(expense: SharedTripExpense, attendeeId: string): number {
  return (expense.attendees_stay ?? [])
    .map(toStay)
    .filter(stay => stay?.attendeeId === attendeeId)
    .reduce((nights, stay) => nights + stay!.nightsCount, 0);
}

/**
 * The part of a trip expense each traveller carries. The parts add up to 1.
 *
 * In this order, the first that says something decides:
 * 1. the split a person entered for the expense;
 * 2. who flew (equal parts) or who slept there (by nights);
 * 3. the traveller who paid it;
 * 4. all travellers of the trip, in equal parts.
 *
 * People who are not travellers of the trip are left out, so the whole expense stays on its
 * travellers. Without travellers there is nothing to split and the map is empty.
 */
export function splitExpense(
  expense: SharedTripExpense,
  attendeeIds: readonly string[],
  enteredShares: readonly ExpenseShareWeight[] = [],
): Map<string, number> {
  const travellers = new Set(attendeeIds);
  const candidates: [string, number][][] = [
    enteredShares.map(share => [share.attendee_business_id, Number(share.weight)]),
    (expense.attendees ?? []).map(id => [id, 1]),
    (expense.attendees_stay ?? [])
      .map(toStay)
      .filter(stay => stay !== null)
      .map(({ attendeeId, nightsCount }) => [attendeeId, nightsCount]),
    expense.payed_by_employee && expense.employee_business_id
      ? [[expense.employee_business_id, 1]]
      : [],
    attendeeIds.map(id => [id, 1]),
  ];

  for (const candidate of candidates) {
    const weights = new Map<string, number>();
    for (const [attendeeId, weight] of candidate) {
      if (travellers.has(attendeeId) && weight > 0) {
        weights.set(attendeeId, (weights.get(attendeeId) ?? 0) + weight);
      }
    }
    const total = weights.values().reduce((sum, weight) => sum + weight, 0);
    if (total > 0) {
      return new Map(weights.entries().map(([id, weight]) => [id, weight / total]));
    }
  }
  return new Map();
}
