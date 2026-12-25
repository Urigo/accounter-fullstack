import { describe, expect, it, vi } from 'vitest';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { CoinMarketCapProvider } from '../../../app-providers/coinmarketcap.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { CryptoExchangeProvider } from '../crypto-exchange.provider.js';

/** A coin with no stored rate, and a price service that knows one. */
function setUp({ readOnly }: { readOnly: boolean }) {
  const date = new Date('2024-03-10T12:00:00Z');
  const statements: string[] = [];
  const db = {
    query: async (text: string) => {
      statements.push(text.trim());
      const rows = text.includes('crypto_currencies')
        ? [{ symbol: 'ETH', coinmarketcap_id: 1 }]
        : text.includes('INSERT')
          ? [{ coin_symbol: 'ETH' }]
          : [];
      return { rows, rowCount: rows.length };
    },
  } as unknown as TenantAwareDBClient;
  const provider = new CryptoExchangeProvider(
    db,
    {
      getVerifiedAdminContext: async () => ({ defaultCryptoConversionFiatCurrency: 'USD' }),
    } as unknown as AdminContextProvider,
    {
      getExchangeRates: vi.fn(async () => ({ [date.getTime() / 1000 - 60]: { c: [3900.5] } })),
    } as unknown as CoinMarketCapProvider,
    { getAuthContext: async () => ({ readOnly }) } as unknown as AuthContextProvider,
  );
  return { provider, date, statements };
}

describe('CryptoExchangeProvider', () => {
  it.each([
    ['keeps', false],
    ['for access that only reads, does not keep', true],
  ])('%s a rate it had to fetch', async (_, readOnly) => {
    const { provider, date, statements } = setUp({ readOnly });
    const rate = await provider.getCryptoExchangeRateLoader.load({ cryptoCurrency: 'ETH', date });
    expect(rate).toMatchObject({ coin_symbol: 'ETH', value: '3900.5', against: 'USD' });
    expect(statements.some(text => text.startsWith('INSERT'))).toBe(!readOnly);
  });
});
