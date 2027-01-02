import { describe, expect, it } from 'vitest';
import { matchMovements, pairOffsets } from '../matching.helper.js';
import { ACCOUNT, OTHER_ACCOUNT } from './fixtures.js';

describe('matchMovements', () => {
  it('pairs a payment with the transfer of the same amount a few days before', () => {
    const matching = matchMovements(
      [{ key: 'e1', date: '2026-02-18', amount: -1200 }],
      [{ id: 'b1', date: '2026-02-15', amount: -1200 }],
    );
    expect(matching).toEqual({
      matches: [{ bankMovementId: 'b1', eventKeys: ['e1'] }],
      unmatchedEventKeys: [],
      unmatchedBankMovementIds: [],
    });
  });

  it('takes the nearest of two payments of the same amount', () => {
    const matching = matchMovements(
      [
        { key: 'january', date: '2026-01-17', amount: -1200 },
        { key: 'february', date: '2026-02-17', amount: -1200 },
      ],
      [{ id: 'b-february', date: '2026-02-15', amount: -1200 }],
      40,
    );
    expect(matching.matches).toEqual([{ bankMovementId: 'b-february', eventKeys: ['february'] }]);
    expect(matching.unmatchedEventKeys).toEqual(['january']);
  });

  it('leaves both sides open when they are too far apart or of another amount', () => {
    const matching = matchMovements(
      [
        { key: 'late', date: '2026-03-20', amount: -1200 },
        { key: 'other', date: '2026-02-16', amount: -1300 },
      ],
      [{ id: 'b1', date: '2026-02-15', amount: -1200 }],
    );
    expect(matching.matches).toEqual([]);
    expect(matching.unmatchedEventKeys).toEqual(['late', 'other']);
    expect(matching.unmatchedBankMovementIds).toEqual(['b1']);
  });

  it('never pairs a payment with a refund', () => {
    expect(
      matchMovements(
        [{ key: 'refund', date: '2026-02-15', amount: 1200 }],
        [{ id: 'b1', date: '2026-02-15', amount: -1200 }],
      ).matches,
    ).toEqual([]);
  });

  it('covers several rows with one transfer that adds up to them', () => {
    const matching = matchMovements(
      [
        { key: 'tax', date: '2026-02-17', amount: -900 },
        { key: 'interest', date: '2026-02-17', amount: -300 },
        { key: 'unrelated', date: '2026-02-17', amount: -450 },
      ],
      [{ id: 'b1', date: '2026-02-15', amount: -1200 }],
    );
    expect(matching.matches).toEqual([{ bankMovementId: 'b1', eventKeys: ['interest', 'tax'] }]);
    expect(matching.unmatchedEventKeys).toEqual(['unrelated']);
  });

  it('prefers one row of the exact amount to a group', () => {
    const matching = matchMovements(
      [
        { key: 'half-a', date: '2026-02-15', amount: -600 },
        { key: 'half-b', date: '2026-02-15', amount: -600 },
        { key: 'whole', date: '2026-02-19', amount: -1200 },
      ],
      [{ id: 'b1', date: '2026-02-15', amount: -1200 }],
    );
    expect(matching.matches).toEqual([{ bankMovementId: 'b1', eventKeys: ['whole'] }]);
  });
});

describe('pairOffsets', () => {
  it('pairs a refund used on one file with the credit on another', () => {
    const pairs = pairOffsets([
      { key: 'vat-out', accountId: ACCOUNT, date: '2026-02-15', amount: 500 },
      { key: 'tax-in', accountId: OTHER_ACCOUNT, date: '2026-02-16', amount: -500 },
    ]);
    expect([...pairs]).toEqual([
      ['vat-out', 'tax-in'],
      ['tax-in', 'vat-out'],
    ]);
  });

  it('does not pair two rows of one file, or rows of the same sign', () => {
    expect(
      pairOffsets([
        { key: 'a', accountId: ACCOUNT, date: '2026-02-15', amount: 500 },
        { key: 'b', accountId: ACCOUNT, date: '2026-02-15', amount: -500 },
        { key: 'c', accountId: OTHER_ACCOUNT, date: '2026-02-15', amount: 500 },
      ]).get('a'),
    ).toBeUndefined();
  });
});
