import { GraphQLError } from 'graphql';
import { describe, expect, it, vi } from 'vitest';
import { CryptoExchangeProvider } from '../crypto-exchange.provider.js';

/**
 * A rate that is not stored is fetched from the price service and stored, by a read. A read-only
 * member's read does neither.
 */

const DATE = new Date('2024-05-01T12:00:00Z');
const CALLED = new Error('the price service was called');

function setup(readOnly: boolean) {
  const db = {
    isReadOnly: vi.fn(async () => readOnly),
    query: vi.fn(async (text: string) =>
      // No stored rate; the coin itself is known.
      text.includes('crypto_exchange_rates')
        ? { rows: [], rowCount: 0 }
        : { rows: [{ symbol: 'ETH', coinmarketcap_id: 1027 }], rowCount: 1 },
    ),
  };
  const adminContext = {
    getVerifiedAdminContext: async () => ({ defaultCryptoConversionFiatCurrency: 'USD' }),
  };
  const coinMarketCap = {
    getExchangeRates: vi.fn(async () => {
      throw CALLED;
    }),
  };
  const provider = new CryptoExchangeProvider(
    db as never,
    adminContext as never,
    coinMarketCap as never,
  );
  const load = () =>
    provider.getCryptoExchangeRateLoader
      .load({ cryptoCurrency: 'ETH', date: DATE })
      .catch((caught: unknown) => caught);
  return { load, db, coinMarketCap };
}

describe('CryptoExchangeProvider.getCryptoExchangeRateLoader', () => {
  it('fetches a rate that is not stored', async () => {
    const { load, coinMarketCap } = setup(false);

    expect(await load()).toBe(CALLED);
    expect(coinMarketCap.getExchangeRates).toHaveBeenCalledTimes(1);
  });

  it('answers a read-only member that the rate is missing, without fetching or storing', async () => {
    const { load, db, coinMarketCap } = setup(true);

    const result = await load();

    expect(result).toBeInstanceOf(GraphQLError);
    expect((result as GraphQLError).message).toBe('No data found for ETH on 01-05-2024');
    expect(coinMarketCap.getExchangeRates).not.toHaveBeenCalled();
    const statements = db.query.mock.calls.map(([text]) => text);
    expect(statements.some(text => /insert/i.test(text))).toBe(false);
  });
});
