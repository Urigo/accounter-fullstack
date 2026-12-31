import { describe, expect, it } from 'vitest';
import { groupByTrip } from '../my-expenses/group-by-trip.js';

const berlin = { businessTripId: 'berlin', fromDate: '2026-12-06' };
const boston = { businessTripId: 'boston', fromDate: '2026-11-01' };

describe('groupByTrip', () => {
  it('lists the latest trip first and the office last', () => {
    const taxi = { id: 'taxi', businessTripId: null };
    const hotel = { id: 'hotel', businessTripId: 'berlin' };
    const flight = { id: 'flight', businessTripId: 'boston' };
    expect(groupByTrip([taxi, flight, hotel], [boston, berlin])).toEqual([
      { trip: berlin, expenses: [hotel] },
      { trip: boston, expenses: [flight] },
      { trip: null, expenses: [taxi] },
    ]);
  });

  it('lists a trip with nothing on it yet, and no office without expenses there', () => {
    expect(groupByTrip([], [berlin])).toEqual([{ trip: berlin, expenses: [] }]);
  });

  it('keeps an expense of a trip it does not know', () => {
    const lost = { id: 'lost', businessTripId: 'gone' };
    expect(groupByTrip([lost], [berlin])).toEqual([
      { trip: berlin, expenses: [] },
      { trip: null, expenses: [lost] },
    ]);
  });
});
