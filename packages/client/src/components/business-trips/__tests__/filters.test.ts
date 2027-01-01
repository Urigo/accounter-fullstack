import { describe, expect, it } from 'vitest';
import { readTripsFilters, shownTrips, travellersOf, tripYears } from '../filters.js';

const maya = { id: 'maya', name: 'Maya Example' };
const noam = { id: 'noam', name: 'Noam Example' };
const trip = (name: string, start: string | null, end: string | null, attendees = [maya]) => ({
  name,
  dates: start && end ? { start, end } : null,
  attendees,
});

const berlin = trip('Berlin', '2026-12-06', '2026-12-10', [maya, noam]);
const newYear = trip('New year', '2025-12-29', '2026-01-03', [noam]);
const athens = trip('Athens', '2025-05-01', '2025-05-03');
const planned = trip('Planned', null, null, []);
const TRIPS = [athens, planned, berlin, newYear];

describe('the filters of the trips', () => {
  const names = (address: string) =>
    shownTrips(TRIPS, readTripsFilters(new URLSearchParams(address))).map(({ name }) => name);

  it('lists every trip, the newest first and those without dates last', () => {
    expect(names('')).toEqual(['Berlin', 'New year', 'Athens', 'Planned']);
  });

  it('shows a trip over new year in both years', () => {
    expect(tripYears(TRIPS)).toEqual(['2026', '2025']);
    expect(names('year=2026')).toEqual(['Berlin', 'New year']);
    expect(names('year=2025')).toEqual(['New year', 'Athens']);
  });

  it('shows the trips of one traveller', () => {
    expect(travellersOf(TRIPS)).toEqual([
      { value: 'maya', label: 'Maya Example' },
      { value: 'noam', label: 'Noam Example' },
    ]);
    expect(names('traveller=noam')).toEqual(['Berlin', 'New year']);
    expect(names('traveller=noam&year=2025')).toEqual(['New year']);
  });
});
