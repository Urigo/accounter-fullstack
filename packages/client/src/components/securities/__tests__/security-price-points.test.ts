import { describe, expect, it } from 'vitest';
import { priceHistory, type MarketPrice, type Trade } from '../security-price-points.js';

// Invented prices
const market = (date: string, raw: number, securityKey = '1', currency = 'USD'): MarketPrice => ({
  date,
  securityKey,
  unitPrice: { raw, currency },
});
const trade = (tradeType: string, tradeDate: string, quantity: number, value: number): Trade => ({
  tradeType,
  tradeDate,
  quantity,
  tradeGrossValue: { raw: value, currency: 'USD' },
});
const history = (marketPrices: MarketPrice[], trades: Trade[] = []) =>
  priceHistory({ marketPrices, trades, enteredPrices: [] });

describe('priceHistory', () => {
  it('puts trades on the prices, by day', () => {
    const { points } = history(
      [market('2031-01-02', 10), market('2031-01-03', 11)],
      [trade('SELL', '2031-01-04', 2, -24), trade('BUY', '2031-01-02', 4, -38)],
    )!;

    expect(points.map(({ time: _, ...point }) => point)).toEqual([
      { date: '2031-01-02', price: 10, bought: 9.5, boughtUnits: 4 },
      { date: '2031-01-03', price: 11 },
      { date: '2031-01-04', sold: 12, soldUnits: 2 },
    ]);
  });

  it('averages the buys of one day by their units', () => {
    const { points } = history(
      [market('2031-01-01', 10)],
      [trade('BUY', '2031-01-02', 1, 10), trade('BUY', '2031-01-02', 3, 60)],
    )!;
    expect(points[1]).toMatchObject({ bought: 17.5, boughtUnits: 4 });
  });

  it('leaves out dividends, transfers and trades in another currency', () => {
    const { points } = history(
      [market('2031-01-02', 10), market('2031-01-03', 11)],
      [
        trade('DIVIDEND_PAYMENT', '2031-02-01', 4, 1),
        trade('TRANSFER_IN', '2031-02-02', 4, 40),
        {
          ...trade('BUY', '2031-02-03', 4, 140),
          tradeGrossValue: { raw: 140, currency: 'ILS' },
        },
      ],
    )!;
    expect(points).toHaveLength(2);
  });

  it('takes the prices of the key priced last', () => {
    const { currency, points } = history([
      market('2031-01-01', 36, 'tel-aviv', 'ILS'),
      market('2031-01-02', 10, 'abroad'),
      market('2031-01-03', 11, 'abroad'),
    ])!;
    expect(currency).toBe('USD');
    expect(points.map(point => point.price)).toEqual([10, 11]);
  });

  it('falls back to the prices entered by hand, then to the trades alone', () => {
    const trades = [trade('BUY', '2030-05-01', 1, 9), trade('SELL', '2030-06-01', 1, 10)];
    const entered = { date: '2030-12-31', price: { raw: 12, currency: 'USD' } };

    const withEntered = priceHistory({ marketPrices: [], enteredPrices: [entered], trades })!;
    expect(withEntered.hasPrices).toBe(true);
    expect(withEntered.points.at(-1)!.price).toBe(12);

    expect(history([], trades)).toMatchObject({ currency: 'USD', hasPrices: false });
  });

  it('is null with fewer than two days to draw', () => {
    expect(history([])).toBeNull();
    expect(history([market('2031-01-02', 10)])).toBeNull();
  });
});
