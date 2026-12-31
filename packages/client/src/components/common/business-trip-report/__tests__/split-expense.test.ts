import { describe, expect, it } from 'vitest';
import { nextStop } from '../buttons/edit-trip-panel.js';
import { portionsOf, splitLines } from '../buttons/split-expense.js';

const travellers = [
  { id: 'maya', name: 'Maya' },
  { id: 'noam', name: 'Noam' },
  { id: 'tamar', name: 'Tamar' },
];

describe('splitLines', () => {
  const lines = (portions: Record<string, number>, of = travellers) =>
    splitLines(of, new Map(Object.entries(portions)));

  it('says nothing when one person carries it all', () => {
    expect(lines({ maya: 1 })).toEqual([]);
    expect(lines({ maya: 1, noam: 0 })).toEqual([]);
  });

  it('names each part', () => {
    expect(lines({ maya: 0.6, noam: 0.4 })).toEqual(['Maya 60%', 'Noam 40%']);
    // a third is not written as one
    expect(lines({ maya: 1 / 3, noam: 2 / 3 })).toEqual(['Maya 33.33%', 'Noam 66.67%']);
  });

  it('says so when a whole group shares it equally', () => {
    const equal = { maya: 1 / 3, noam: 1 / 3, tamar: 1 / 3 };
    expect(lines(equal)).toEqual(['Equally between all 3 travellers']);
    // somebody else is on the trip too, so it matters who
    expect(lines(equal, [...travellers, { id: 'itay', name: 'Itay' }])).toEqual([
      'Maya 33.33%',
      'Noam 33.33%',
      'Tamar 33.33%',
    ]);
    // two names are as short as the sentence
    expect(lines({ maya: 0.5, noam: 0.5 }, travellers.slice(0, 2))).toEqual([
      'Maya 50%',
      'Noam 50%',
    ]);
  });
});

describe('portionsOf', () => {
  const portions = (weights: Record<string, string>) => {
    const parts = portionsOf(new Map(Object.entries(weights)));
    return parts && Object.fromEntries(parts);
  };

  it('takes percents, nights or amounts alike', () => {
    expect(portions({ maya: '60', noam: '40' })).toEqual({ maya: 0.6, noam: 0.4 });
    expect(portions({ maya: '3', noam: '1' })).toEqual({ maya: 0.75, noam: 0.25 });
    expect(portions({ maya: '5', noam: '' })).toEqual({ maya: 1, noam: 0 });
  });

  it('has no answer without a part, or with one below nothing', () => {
    expect(portions({ maya: '', noam: '' })).toBeNull();
    expect(portions({ maya: '0', noam: '0' })).toBeNull();
    expect(portions({ maya: '5', noam: '-1' })).toBeNull();
    expect(portions({ maya: 'half', noam: '1' })).toBeNull();
  });
});

describe('nextStop', () => {
  const trip = {
    dates: { start: '2026-12-06', end: '2026-12-10' },
    destination: { code: 'DEU', name: 'Germany' },
    destinationCity: 'Berlin',
  } as Parameters<typeof nextStop>[1];

  it('is the whole trip at first', () => {
    expect(nextStop([], trip)).toEqual({
      countryCode: 'DEU',
      city: 'Berlin',
      fromDate: '2026-12-06',
      toDate: '2026-12-10',
      businessDays: undefined,
    });
  });

  it('goes on from where the last one ended', () => {
    expect(nextStop([{ toDate: '2026-12-08' }], trip)).toMatchObject({
      countryCode: '',
      city: '',
      fromDate: '2026-12-08',
      toDate: '2026-12-10',
    });
  });

  it('leaves the dates open when the trip has none', () => {
    expect(nextStop([], { ...trip, dates: null })).toMatchObject({ fromDate: '', toDate: '' });
  });
});
