import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import {
  addDaysToTimelessDate,
  compareTimelessDates,
} from '../../../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import {
  clearEodhdQuotaBlock,
  EodhdUnavailableError,
  type EodhdClient,
  type EodhdEodPrice,
} from '../../../app-providers/eodhd-client.js';
import {
  EOD_MAX_REQUESTS_PER_OPERATION,
  resetEodOnDemandSpending,
  SecurityEodPricesProvider,
} from '../security-eod-prices.provider.js';
import { SecurityEodPricesSyncProvider } from '../security-eod-prices-sync.provider.js';

let pool: Pool;

// Synthetic ISINs and symbols (ZZEOP...) of this suite only, in the global price tables
const PREFIX = 'ZZEOP';
const isinOf = (n: number) => `${PREFIX}${String(n).padStart(7, '0')}`;
const symbolOf = (n: number) => `${PREFIX}${n}.US`;
const BUY = 'קניה';
const SELL = 'מכירה';

type Call = { kind: 'search' | 'eod'; key: string };

/**
 * A stand-in for EODHD: every synthetic ISIN has a listing, and every weekday a close of 100 plus
 * the day of the month. `eod` can be replaced to fail or to wait.
 */
function fakeEodhd(
  eod?: (symbol: string, from: TimelessDateString, to: TimelessDateString) => Promise<EodhdEodPrice[]>,
) {
  const calls: Call[] = [];
  const closes = async (_symbol: string, from: TimelessDateString, to: TimelessDateString) => {
    const prices: EodhdEodPrice[] = [];
    for (let date = from; compareTimelessDates(date, to) <= 0; date = addDaysToTimelessDate(date, 1)) {
      const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
      if (weekday !== 0 && weekday !== 6) {
        const close = 100 + Number(date.slice(8));
        prices.push({ date, close, adjustedClose: close, volume: 1 });
      }
    }
    return prices;
  };
  const client = {
    isConfigured: true,
    searchByIsin: async (isin: string) => {
      calls.push({ kind: 'search', key: isin });
      const n = Number(isin.slice(PREFIX.length));
      return [
        {
          symbol: symbolOf(n),
          code: `${PREFIX}${n}`,
          exchange: 'US',
          name: null,
          type: 'ETF',
          currency: 'USD',
          isin,
          isPrimary: true,
        },
      ];
    },
    getEndOfDayPrices: async (symbol: string, from: TimelessDateString, to: TimelessDateString) => {
      calls.push({ kind: 'eod', key: `${symbol} ${from}..${to}` });
      return (eod ?? closes)(symbol, from, to);
    },
  };
  return { client: client as unknown as EodhdClient, calls };
}

/**
 * The tenant side, stubbed: security businesses numbered 1..n, each held from 2026-01-05 and sold on
 * 2026-02-10, the way the tenant-scoped loaders would return them.
 */
function createProvider(
  eodhd: EodhdClient,
  {
    securities = 1,
    maxOnDemandRequestsPerDay = 20,
    roleId = 'accountant',
  }: { securities?: number; maxOnDemandRequestsPerDay?: number; roleId?: string } = {},
) {
  const ids = Array.from({ length: securities }, (_, index) => `security-${index + 1}`);
  const numberOf = (id: string) => Number(id.split('-')[1]);
  const securityBusinesses = {
    getSecurityBusinessByIdLoader: {
      loadMany: async (keys: readonly string[]) =>
        keys.map(id =>
          ids.includes(id)
            ? { id, isin: isinOf(numberOf(id)), currency_code: 'USD', symbol: null }
            : new Error(`no security business ${id}`),
        ),
    },
  };
  const foreignSecurities = {
    executionsBySecurityBusinessIdLoader: {
      loadMany: async (keys: readonly string[]) =>
        keys.map(() => [
          { trade_date: '2026-01-05', trade_type: BUY, nv: '10' },
          { trade_date: '2026-02-10', trade_type: SELL, nv: '10' },
        ]),
    },
  };
  const sync = new SecurityEodPricesSyncProvider(new DBProvider(pool), eodhd);
  const provider = new SecurityEodPricesProvider(
    securityBusinesses as never,
    foreignSecurities as never,
    sync,
    {
      eodhd: {
        apiToken: 'test',
        syncEnabled: false,
        maxRequestsPerSync: 100,
        maxOnDemandRequestsPerDay,
      },
    },
    { getAuthContext: async () => ({ user: { roleId } }) } as never,
  );
  return { provider, sync, ids };
}

async function clearGlobalRows() {
  await pool.query(`DELETE FROM accounter_schema.security_eod_prices WHERE symbol LIKE $1`, [
    `${PREFIX}%`,
  ]);
  await pool.query(
    `DELETE FROM accounter_schema.security_eod_fetched_ranges WHERE symbol LIKE $1`,
    [`${PREFIX}%`],
  );
  await pool.query(`DELETE FROM accounter_schema.security_eod_listings WHERE isin LIKE $1`, [
    `${PREFIX}%`,
  ]);
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
});

beforeEach(async () => {
  await clearGlobalRows();
  resetEodOnDemandSpending();
  clearEodhdQuotaBlock();
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await clearGlobalRows();
});

describe('SecurityEodPricesProvider.eodPriceLoader', () => {
  it('answers a date the tenant did not hold from the store only, without asking the provider', async () => {
    const { client, calls } = fakeEodhd();
    const { provider } = createProvider(client);

    // Held from 2026-01-05 to 2026-02-10: March was not held, and nothing is stored yet
    expect(
      await provider.eodPriceLoader.load({ securityBusinessId: 'security-1', date: '2026-03-16' }),
    ).toBeNull();
    expect(calls).toEqual([]);
  });

  it('fetches a held date on a miss, stores it, and serves the last close on or before it', async () => {
    const { client, calls } = fakeEodhd();
    const first = createProvider(client).provider;

    // A Saturday: Friday's close
    expect(
      await first.eodPriceLoader.load({ securityBusinessId: 'security-1', date: '2026-01-10' }),
    ).toMatchObject({ symbol: symbolOf(1), date: '2026-01-09', close: 109 });
    expect(calls).toEqual([
      { kind: 'search', key: isinOf(1) },
      { kind: 'eod', key: `${symbolOf(1)} 2026-01-03..2026-01-10` },
    ]);

    // Another operation: from the store
    calls.length = 0;
    const second = createProvider(client).provider;
    expect(
      await second.eodPriceLoader.load({ securityBusinessId: 'security-1', date: '2026-01-10' }),
    ).toMatchObject({ date: '2026-01-09', close: 109 });
    // A date it did not hold is served what is stored (its `date` says how old), never fetched
    expect(
      await second.eodPriceLoader.load({ securityBusinessId: 'security-1', date: '2026-03-16' }),
    ).toMatchObject({ date: '2026-01-09', close: 109 });
    expect(calls).toEqual([]);
  });

  it('serves a read-only member from the store only: no request, nothing stored', async () => {
    const { client, calls } = fakeEodhd();
    const asViewer = () => createProvider(client, { roleId: 'demo_viewer' }).provider;

    // A held date with nothing stored: any other member's read would fetch it and store it.
    expect(
      await asViewer().eodPriceLoader.load({ securityBusinessId: 'security-1', date: '2026-01-10' }),
    ).toBeNull();
    expect(calls).toEqual([]);

    // What an accountant's read stored is served to the member like to anyone.
    await createProvider(client).provider.eodPriceLoader.load({
      securityBusinessId: 'security-1',
      date: '2026-01-10',
    });
    calls.length = 0;
    expect(
      await asViewer().eodPriceLoader.load({ securityBusinessId: 'security-1', date: '2026-01-10' }),
    ).toMatchObject({ date: '2026-01-09', close: 109 });
    expect(calls).toEqual([]);
  });

  it('serves the stored price when the provider fails, and logs why it stopped', async () => {
    const working = fakeEodhd();
    await createProvider(working.client).provider.eodPriceLoader.load({
      securityBusinessId: 'security-1',
      date: '2026-01-09',
    });

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const failing = fakeEodhd(async () => {
      throw new EodhdUnavailableError('EODHD responded with 502 for /eod/x');
    });
    const { provider } = createProvider(failing.client);
    expect(
      await provider.eodPriceLoader.load({ securityBusinessId: 'security-1', date: '2026-01-20' }),
    ).toMatchObject({ date: '2026-01-09', close: 109 });
    expect(failing.calls).toEqual([{ kind: 'eod', key: `${symbolOf(1)} 2026-01-13..2026-01-20` }]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('stopped (UNAVAILABLE)'));
  });

  it('stops at the first unavailable answer instead of trying every security', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { client, calls } = fakeEodhd(async () => {
      throw new EodhdUnavailableError('Failed fetching EODHD /eod/x');
    });
    const { provider, ids } = createProvider(client, { securities: 3 });
    await Promise.all(
      ids.map(id => provider.eodPriceLoader.load({ securityBusinessId: id, date: '2026-01-20' })),
    );
    // Three searches (no listing stored yet), then one price request, which failed: not three
    expect(calls.filter(call => call.kind === 'search')).toHaveLength(3);
    expect(calls.filter(call => call.kind === 'eod')).toHaveLength(1);
  });

  it(`makes at most ${EOD_MAX_REQUESTS_PER_OPERATION} provider requests in one operation`, async () => {
    const { client, calls } = fakeEodhd();
    const { provider, ids } = createProvider(client, { securities: 8 });
    await Promise.all(
      ids.map(id => provider.eodPriceLoader.load({ securityBusinessId: id, date: '2026-01-20' })),
    );
    expect(calls).toHaveLength(EOD_MAX_REQUESTS_PER_OPERATION);
  });

  it("serves only stored prices once the day's request-time budget is spent", async () => {
    const { client, calls } = fakeEodhd();
    // 3 a day: the first operation spends them (2 securities: 2 searches and 1 price request)
    const first = createProvider(client, { securities: 2, maxOnDemandRequestsPerDay: 3 });
    await Promise.all(
      first.ids.map(id =>
        first.provider.eodPriceLoader.load({ securityBusinessId: id, date: '2026-01-20' }),
      ),
    );
    expect(calls).toHaveLength(3);

    calls.length = 0;
    const second = createProvider(client, { securities: 2, maxOnDemandRequestsPerDay: 3 });
    await Promise.all(
      second.ids.map(id =>
        second.provider.eodPriceLoader.load({ securityBusinessId: id, date: '2026-01-20' }),
      ),
    );
    expect(calls).toEqual([]);
  });

  it('does not fetch while another fetch of this process is running, such as the daily sync', async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => {
      release = resolve;
    });
    const slow = fakeEodhd(async () => {
      await gate;
      return [];
    });
    const busy = createProvider(slow.client);
    const running = busy.sync.ensurePricesUnlessBusy(
      [{ isin: isinOf(9), currency: 'USD', bankSymbol: null, held: [{ from: '2026-01-05', to: '2026-01-06' }] }],
      { today: '2026-12-16', maxRequests: 5 },
    );
    // Let the running fetch reach the provider
    await vi.waitFor(() => expect(slow.calls.some(call => call.kind === 'eod')).toBe(true));

    const other = fakeEodhd();
    const { provider } = createProvider(other.client);
    expect(
      await provider.eodPriceLoader.load({ securityBusinessId: 'security-1', date: '2026-01-20' }),
    ).toBeNull();
    expect(other.calls).toEqual([]);

    release();
    await running;
  });
});
