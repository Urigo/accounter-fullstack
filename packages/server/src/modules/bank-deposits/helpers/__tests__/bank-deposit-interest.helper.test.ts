import { describe, expect, it } from 'vitest';
import { identifyInterestTransactionIds } from '../bank-deposit-interest.helper.js';

type Row = { id: string; chargeId: string | null; amount: number; description?: string | null };

const WITHDRAWAL = "משיכת פקדון DEPOSIT W'TRL";
const DEPOSIT = 'הפקדה לפקדון TRASFER TO DEP';
const INTEREST = 'ריבית מפקדון DEPOSIT INT';

const interestOf = (rows: Row[]) => [
  ...identifyInterestTransactionIds(rows, {
    getId: r => r.id,
    getChargeId: r => r.chargeId,
    getAmount: r => r.amount,
    getDescription: r => r.description,
  }),
];

const row = (id: string, amount: number, description?: string | null, chargeId = 'c1'): Row => ({
  id,
  chargeId,
  amount,
  description,
});

describe('identifyInterestTransactionIds', () => {
  it('keeps every deposit and withdrawal of a charge as principal', () => {
    expect(
      interestOf([
        row('w1', 300, WITHDRAWAL),
        row('i1', 0.1, INTEREST),
        row('d1', -5000, DEPOSIT),
        row('w2', 9000, WITHDRAWAL),
        row('i2', 4, INTEREST),
      ]),
    ).toEqual(['i1', 'i2']);
  });

  it.each([
    'משיכת פקדון   DEPOSIT W\'TRL',
    'הפקדה לפקדון TRASFER TO DEP',
    'פרעון פקדון (DEPOSIT PYMNT)',
    '"פרעון פקדון  "',
    'הקמת פקדון',
    "משיכת פקדון-נט DEP. W'DRL.-IT",
    'תיקון פקדון DEPOSIT CRCT',
  ])('takes "%s" as principal, whatever its size', description => {
    expect(interestOf([row('large', 9000, WITHDRAWAL), row('small', 10, description)])).toEqual([]);
  });

  it.each(['ריבית מפקדון   DEPOSIT INT', '"ריבית זכות 5.5000 % "'])(
    'takes "%s" as interest, even when it is the largest',
    description => {
      expect(interestOf([row('w', 10, WITHDRAWAL), row('i', 20, description)])).toEqual(['i']);
    },
  );

  it('falls back to the largest line where the descriptions do not say', () => {
    expect(interestOf([row('a', 5), row('b', -900, null), row('c', 7, 'TRANSFER')])).toEqual([
      'a',
      'c',
    ]);
    expect(interestOf([row('w', 100, WITHDRAWAL), row('x', 3, 'TRANSFER')])).toEqual(['x']);
  });

  it('always leaves a charge a principal line', () => {
    expect(interestOf([row('i', 5, INTEREST)])).toEqual([]);
    expect(interestOf([row('i1', 5, INTEREST), row('i2', 8, INTEREST)])).toEqual(['i1']);
  });

  it('decides per charge, and leaves rows without one out', () => {
    expect(
      interestOf([
        row('a', 100, null, 'c1'),
        row('b', 1, null, 'c2'),
        { id: 'c', chargeId: null, amount: 1 },
        { id: 'd', chargeId: null, amount: 2 },
      ]),
    ).toEqual([]);
  });
});
