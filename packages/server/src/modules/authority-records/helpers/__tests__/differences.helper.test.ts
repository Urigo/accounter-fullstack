import { describe, expect, it } from 'vitest';
import {
  amountText,
  compareAmounts,
  compareValues,
  parseSubjectKey,
  subjectKeys,
  unmatchedAmount,
} from '../differences.helper.js';
import { resolution } from './fixtures.js';

const KEY = subjectKeys.balance();

describe('compareAmounts', () => {
  it('matches within a shekel', () => {
    expect(compareAmounts({ subjectKey: KEY, authority: 1000.4, books: 1001, resolution: null })).toMatchObject({
      status: 'MATCH',
      difference: -0.6,
    });
  });

  it('is open beyond a shekel, with the authority less the books', () => {
    expect(compareAmounts({ subjectKey: KEY, authority: 1500, books: 1200, resolution: null })).toEqual({
      subjectKey: KEY,
      status: 'OPEN',
      difference: 300,
      resolution: null,
      reopened: false,
    });
  });

  it('compares nothing when a side has no figure', () => {
    expect(compareAmounts({ subjectKey: KEY, authority: 1500, books: null, resolution: null }).status).toBe(
      'NOT_COMPARED',
    );
    expect(compareAmounts({ subjectKey: KEY, authority: null, books: 0, resolution: null }).difference).toBeNull();
  });

  it('keeps a decision for the difference it was written for', () => {
    const decided = resolution({ subjectKey: KEY, kind: 'EXPLAINED', difference: 300 });
    expect(compareAmounts({ subjectKey: KEY, authority: 1500, books: 1200, resolution: decided })).toMatchObject({
      status: 'EXPLAINED',
      reopened: false,
      resolution: decided,
    });
  });

  it('opens the difference again when it is no longer that difference', () => {
    const decided = resolution({ subjectKey: KEY, kind: 'BOOKED', difference: 300 });
    expect(compareAmounts({ subjectKey: KEY, authority: 1500.5, books: 1200, resolution: decided })).toMatchObject({
      status: 'OPEN',
      difference: 300.5,
      reopened: true,
      // The old decision is still shown next to it.
      resolution: decided,
    });
  });

  it('drops the decision once the two sides agree', () => {
    const decided = resolution({ subjectKey: KEY, difference: 300 });
    expect(compareAmounts({ subjectKey: KEY, authority: 1200, books: 1200, resolution: decided })).toMatchObject({
      status: 'MATCH',
      resolution: null,
    });
  });
});

describe('unmatchedAmount', () => {
  it('reports the whole amount', () => {
    expect(unmatchedAmount({ subjectKey: 'event:abc', amount: 412.5, resolution: null })).toMatchObject({
      status: 'OPEN',
      difference: 412.5,
    });
  });

  it('keeps a decision about that amount', () => {
    const decided = resolution({ subjectKey: 'event:abc', kind: 'RAISED_WITH_AUTHORITY', difference: 412.5 });
    expect(unmatchedAmount({ subjectKey: 'event:abc', amount: 412.5, resolution: decided }).status).toBe(
      'RAISED_WITH_AUTHORITY',
    );
  });
});

describe('compareValues', () => {
  const base = { subjectKey: subjectKeys.fact('mailing_address'), authorityRaw: '1 Example St.', booksRaw: '2 Sample Rd' };

  it('matches equal values and compares nothing without a books side', () => {
    expect(compareValues({ ...base, authority: 'a', books: 'a', resolution: null }).status).toBe('MATCH');
    expect(compareValues({ ...base, authority: 'a', books: null, resolution: null }).status).toBe('NOT_COMPARED');
  });

  it('keeps a decision while both values are the ones it was written for', () => {
    const decided = resolution({
      subjectKey: base.subjectKey,
      authorityValue: '1 Example St.',
      booksValue: '2 Sample Rd',
    });
    expect(compareValues({ ...base, authority: 'a', books: 'b', resolution: decided }).status).toBe('EXPLAINED');
    expect(
      compareValues({ ...base, booksRaw: '3 Other Ave', authority: 'a', books: 'c', resolution: decided }),
    ).toMatchObject({ status: 'OPEN', reopened: true });
  });
});

describe('subject keys', () => {
  it('reads back the kind of a key', () => {
    expect(parseSubjectKey(subjectKeys.period('VAT_PERIODIC', '2026-01-01'))).toEqual({
      kind: 'period',
      rest: 'VAT_PERIODIC:2026-01-01',
    });
    expect(parseSubjectKey(subjectKeys.bankMovement('tx-1'))).toEqual({ kind: 'bank', rest: 'tx-1' });
  });

  it('refuses what is not a key', () => {
    expect(parseSubjectKey('balance')).toBeNull();
    expect(parseSubjectKey('balance:')).toBeNull();
    expect(parseSubjectKey('charge:123')).toBeNull();
  });

  it('writes an amount the same way every time', () => {
    expect(amountText(1200)).toBe('1200.00');
    expect(amountText(-0.004)).toBe('0.00');
    expect(amountText(null)).toBeNull();
  });
});
