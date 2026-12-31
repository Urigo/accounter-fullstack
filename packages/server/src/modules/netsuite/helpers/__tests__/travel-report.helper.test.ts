import { describe, expect, it } from 'vitest';
import type { TravelReportTrip } from '../travel-report.helper.js';
import { eventsOf } from '../travel-report.helper.js';

const trip = (id: string, over: Partial<TravelReportTrip> = {}) => ({
  id,
  name: `Trip ${id}`,
  comments: 'Company retreat',
  fromDate: '2026-05-03' as const,
  toDate: '2026-05-06' as const,
  businessTripId: null,
  ...over,
});

const eventNames = (trips: Array<ReturnType<typeof trip>>) =>
  eventsOf(trips).map(({ name, tripIds }) => [name, tripIds.join(' ')]);

describe('eventsOf', () => {
  it('puts everybody who went to one event together, also with other dates', () => {
    expect(
      eventNames([
        trip('1', { toDate: '2026-05-04' }),
        // joined on the last day of the first one, and stayed longer
        trip('2', { fromDate: '2026-05-04', toDate: '2026-05-07', comments: ' company  Retreat ' }),
        trip('3', { fromDate: '2026-05-06', toDate: '2026-05-06', comments: 'Robotics fair' }),
        // only the second one was still there
        trip('4', { fromDate: '2026-05-07', toDate: '2026-05-08' }),
      ]),
    ).toEqual([
      ['Company retreat', '1 2 4'],
      ['Robotics fair', '3'],
    ]);
  });

  it('takes the same words at another time for another event', () => {
    expect(
      eventNames([trip('1'), trip('2', { fromDate: '2026-10-11', toDate: '2026-10-12' })]),
    ).toEqual([
      ['Company retreat', '1'],
      ['Company retreat', '2'],
    ]);
  });

  it('keeps the travellers of one trip in Accounter together, whatever was written', () => {
    expect(
      eventNames([
        trip('1', { businessTripId: 'athens' }),
        trip('2', { businessTripId: 'athens', comments: 'Early flight', fromDate: '2026-05-09' }),
      ]),
    ).toEqual([['Company retreat', '1 2']]);
  });

  it('leaves trips without comments on their own, by their Travel ID', () => {
    expect(
      eventNames([trip('1', { comments: null }), trip('2', { comments: ' ', name: null })]),
    ).toEqual([
      ['Trip 1', '1'],
      ['2', '2'],
    ]);
  });
});
