import { describe, expect, it } from 'vitest';
import { withRunningBalances } from '../running-balances.js';

const movement = (raw: number, foreign?: { raw: number; currency: string }) => ({
  amount: { raw },
  foreignAmount: foreign ?? null,
});

describe('withRunningBalances', () => {
  it('starts the local balance at the opening balance and ends at the closing balance', () => {
    const rows = withRunningBalances([movement(-300), movement(120)], 1000, []);
    expect(rows.map(row => row.ilsBalance)).toEqual([700, 820]);
  });

  it('starts at zero for a card with no opening balance', () => {
    const rows = withRunningBalances([movement(50), movement(25)], 0, []);
    expect(rows.map(row => row.ilsBalance)).toEqual([50, 75]);
  });

  it('keeps a running balance per foreign currency, from the movements alone', () => {
    const rows = withRunningBalances(
      [
        movement(-370, { raw: -100, currency: 'USD' }),
        movement(40),
        movement(185, { raw: 50, currency: 'USD' }),
      ],
      500,
      ['USD', 'EUR'],
    );
    expect(rows.map(row => row.usdBalance)).toEqual([-100, -100, -50]);
    expect(rows.map(row => row.eurBalance)).toEqual([0, 0, 0]);
    expect(rows.at(-1)!.ilsBalance).toBe(355);
  });
});
