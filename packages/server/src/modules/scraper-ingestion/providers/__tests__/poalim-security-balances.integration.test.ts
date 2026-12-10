import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type {
  PoalimSecurityBalanceInput,
  PoalimSecurityBalancesAccountInput,
} from '../../../../__generated__/types.js';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { PoalimSecurityBalancesProvider } from '../poalim-security-balances.provider.js';

let pool: Pool;
let provider: PoalimSecurityBalancesProvider;

// poalim_security_balances.owner_id is a real FK, so the tenant this suite acts as must exist.
// Seeded in beforeAll, removed (with its rows, by cascade) in afterAll.
const TEST_OWNER_ID = '00000000-0000-0000-0000-00000000b5b5';

function createMockAuthContextProvider(businessId: string | null): AuthContextProvider {
  return {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'apiKey' as const,
        token: 'test-token',
        tenant: { businessId },
        user: {
          userId: 'api-key:test',
          auth0UserId: null,
          email: '',
          roleId: 'admin',
          permissions: [],
          emailVerified: true,
          permissionsVersion: 0,
        },
      }),
  } as unknown as AuthContextProvider;
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  const authContextProvider = createMockAuthContextProvider(TEST_OWNER_ID);
  provider = new PoalimSecurityBalancesProvider(
    new TenantAwareDBClient(new DBProvider(pool), authContextProvider),
    authContextProvider,
  );

  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name)
     VALUES ($1, 'poalim-security-balances-test-owner')
     ON CONFLICT (id) DO NOTHING`,
    [TEST_OWNER_ID],
  );
  await pool.query(
    `INSERT INTO accounter_schema.businesses (id, owner_id)
     VALUES ($1, $1)
     ON CONFLICT (id) DO NOTHING`,
    [TEST_OWNER_ID],
  );
});

afterAll(async () => {
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [TEST_OWNER_ID]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [
    TEST_OWNER_ID,
  ]);
  // Do NOT close the pool here: it is shared, and vitest-global-setup tears it down.
});

beforeEach(async () => {
  // Scoped to this suite's tenant, so suites running alongside keep their rows.
  for (const table of ['poalim_security_balances', 'poalim_security_balance_scrapes']) {
    await pool.query(`DELETE FROM accounter_schema.${table} WHERE owner_id = $1`, [TEST_OWNER_ID]);
  }
});

// ── Fixtures ─────────────────────────────────────────────────────────────────
// Made-up values only, never taken from a real bank response.

const ACCOUNT = { bankNumber: 12, branchNumber: 999, accountNumber: 900001 };

// 10:00 and 15:00 in Israel on the same day; 23:30 UTC is already the next day there.
const MORNING = new Date('2026-03-10T08:00:00Z');
const AFTERNOON = new Date('2026-03-10T13:00:00Z');
const LATE_EVENING_UTC = new Date('2026-03-10T23:30:00Z');
const NEXT_DAY = new Date('2026-03-11T08:00:00Z');

function balance(overrides: Partial<PoalimSecurityBalanceInput> = {}): PoalimSecurityBalanceInput {
  return {
    securityKey: '99000001',
    units: 10,
    morningUnits: 10,
    lastRate: 100,
    baseRate: 98,
    value: 1000,
    valueIls: 3600,
    averagePrice: 90,
    averagePriceValue: 900,
    currencyCode: 'USD',
    source: 'FN',
    subAccount: '0',
    delayInMin: 15,
    ...overrides,
  };
}

function account(
  scrapedAt: Date,
  balances: PoalimSecurityBalanceInput[],
  overrides: Partial<PoalimSecurityBalancesAccountInput> = {},
): PoalimSecurityBalancesAccountInput {
  return { ...ACCOUNT, scrapedAt, balances, ...overrides };
}

type StoredRow = {
  security_key: string;
  sub_account: string | null;
  as_of_date: string;
  scraped_at: Date;
  units: string;
  morning_units: string | null;
  value: string | null;
  listed: boolean;
  owner_id: string;
};

async function storedRows(): Promise<StoredRow[]> {
  const { rows } = await pool.query<StoredRow>(
    `SELECT security_key, sub_account, to_char(as_of_date, 'YYYY-MM-DD') AS as_of_date,
            scraped_at, units, morning_units, value, listed, owner_id
     FROM accounter_schema.poalim_security_balances
     WHERE owner_id = $1
     ORDER BY as_of_date, security_key, sub_account`,
    [TEST_OWNER_ID],
  );
  return rows;
}

async function recordedScrapes(): Promise<Array<{ as_of_date: string; scraped_at: Date }>> {
  const { rows } = await pool.query<{ as_of_date: string; scraped_at: Date }>(
    `SELECT to_char(as_of_date, 'YYYY-MM-DD') AS as_of_date, scraped_at
     FROM accounter_schema.poalim_security_balance_scrapes
     WHERE owner_id = $1
     ORDER BY as_of_date`,
    [TEST_OWNER_ID],
  );
  return rows;
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('uploadPoalimSecurityBalances', () => {
  it('returns zero counts for an empty upload', async () => {
    const result = await provider.uploadPoalimSecurityBalances([]);
    expect(result).toEqual({ inserted: 0, updated: 0, unchanged: 0, zeroed: 0 });
  });

  it('inserts each holding for the day of the scrape, stamped with the owner', async () => {
    const result = await provider.uploadPoalimSecurityBalances([
      account(MORNING, [balance(), balance({ securityKey: '99000002', units: 12.5 })]),
    ]);

    expect(result).toEqual({ inserted: 2, updated: 0, unchanged: 0, zeroed: 0 });
    const rows = await storedRows();
    expect(rows.map(row => [row.security_key, row.as_of_date, Number(row.units)])).toEqual([
      ['99000001', '2026-03-10', 10],
      ['99000002', '2026-03-10', 12.5],
    ]);
    expect(rows.every(row => row.owner_id === TEST_OWNER_ID)).toBe(true);
  });

  it('takes the day in the tenant timezone constant, not UTC', async () => {
    await provider.uploadPoalimSecurityBalances([account(LATE_EVENING_UTC, [balance()])]);
    const [row] = await storedRows();
    expect(row.as_of_date).toBe('2026-03-11');
  });

  it('replaces the day with a newer scrape of the same day', async () => {
    await provider.uploadPoalimSecurityBalances([account(MORNING, [balance()])]);
    const result = await provider.uploadPoalimSecurityBalances([
      account(AFTERNOON, [balance({ units: 15, value: 1500 })]),
    ]);

    expect(result).toEqual({ inserted: 0, updated: 1, unchanged: 0, zeroed: 0 });
    const [row] = await storedRows();
    expect(Number(row.units)).toBe(15);
    expect(Number(row.value)).toBe(1500);
    expect(row.scraped_at.toISOString()).toBe(AFTERNOON.toISOString());
  });

  it('never lets an older scrape overwrite a newer one', async () => {
    await provider.uploadPoalimSecurityBalances([account(AFTERNOON, [balance({ units: 15 })])]);
    const result = await provider.uploadPoalimSecurityBalances([
      account(MORNING, [balance({ units: 10 })]),
    ]);

    expect(result).toEqual({ inserted: 0, updated: 0, unchanged: 1, zeroed: 0 });
    const [row] = await storedRows();
    expect(Number(row.units)).toBe(15);
    expect(row.scraped_at.toISOString()).toBe(AFTERNOON.toISOString());
  });

  it('leaves the day as it is when the same scrape is uploaded again', async () => {
    await provider.uploadPoalimSecurityBalances([account(MORNING, [balance()])]);
    const result = await provider.uploadPoalimSecurityBalances([account(MORNING, [balance()])]);
    expect(result).toEqual({ inserted: 0, updated: 0, unchanged: 1, zeroed: 0 });
  });

  it('keeps a holding a newer scrape of the same day no longer lists at zero, with its morning units', async () => {
    await provider.uploadPoalimSecurityBalances([
      account(MORNING, [balance(), balance({ securityKey: '99000002', morningUnits: 7 })]),
    ]);
    const result = await provider.uploadPoalimSecurityBalances([account(AFTERNOON, [balance()])]);

    expect(result).toEqual({ inserted: 0, updated: 1, unchanged: 0, zeroed: 1 });
    expect(
      (await storedRows()).map(row => [
        row.security_key,
        Number(row.units),
        Number(row.morning_units),
        Number(row.value),
        row.listed,
        row.scraped_at.toISOString(),
      ]),
    ).toEqual([
      ['99000001', 10, 10, 1000, true, AFTERNOON.toISOString()],
      ['99000002', 0, 7, 0, false, AFTERNOON.toISOString()],
    ]);
  });

  it('empties the day when a newer scrape lists nothing, and records that scrape', async () => {
    await provider.uploadPoalimSecurityBalances([account(MORNING, [balance()])]);
    const result = await provider.uploadPoalimSecurityBalances([account(AFTERNOON, [])]);

    expect(result).toEqual({ inserted: 0, updated: 0, unchanged: 0, zeroed: 1 });
    expect(
      (await storedRows()).map(row => [
        row.security_key,
        Number(row.units),
        Number(row.morning_units),
      ]),
    ).toEqual([['99000001', 0, 10]]);
    const scrapes = await recordedScrapes();
    expect(scrapes.map(scrape => [scrape.as_of_date, scrape.scraped_at.toISOString()])).toEqual([
      ['2026-03-10', AFTERNOON.toISOString()],
    ]);
  });

  it('records the scrape of an account that never listed anything', async () => {
    const result = await provider.uploadPoalimSecurityBalances([account(MORNING, [])]);

    expect(result).toEqual({ inserted: 0, updated: 0, unchanged: 0, zeroed: 0 });
    expect((await recordedScrapes()).map(scrape => scrape.as_of_date)).toEqual(['2026-03-10']);
  });

  it('skips an older scrape of the day whole, so it cannot bring back what a newer one emptied', async () => {
    await provider.uploadPoalimSecurityBalances([account(AFTERNOON, [balance({ units: 15 })])]);
    const result = await provider.uploadPoalimSecurityBalances([
      account(MORNING, [balance(), balance({ securityKey: '99000002' })]),
    ]);

    expect(result).toEqual({ inserted: 0, updated: 0, unchanged: 2, zeroed: 0 });
    expect((await storedRows()).map(row => [row.security_key, Number(row.units)])).toEqual([
      ['99000001', 15],
    ]);
    expect((await recordedScrapes())[0].scraped_at.toISOString()).toBe(AFTERNOON.toISOString());
  });

  it('keeps earlier days when a later day no longer lists a holding', async () => {
    await provider.uploadPoalimSecurityBalances([
      account(MORNING, [balance(), balance({ securityKey: '99000002' })]),
    ]);
    const result = await provider.uploadPoalimSecurityBalances([account(NEXT_DAY, [balance()])]);

    expect(result).toEqual({ inserted: 1, updated: 0, unchanged: 0, zeroed: 0 });
    expect((await storedRows()).map(row => [row.as_of_date, row.security_key])).toEqual([
      ['2026-03-10', '99000001'],
      ['2026-03-10', '99000002'],
      ['2026-03-11', '99000001'],
    ]);
  });

  it('only touches the accounts the upload names', async () => {
    const otherAccount = { branchNumber: 998, accountNumber: 900002 };
    await provider.uploadPoalimSecurityBalances([
      account(MORNING, [balance()]),
      account(MORNING, [balance({ securityKey: '99000002' })], otherAccount),
    ]);
    const result = await provider.uploadPoalimSecurityBalances([account(AFTERNOON, [])]);

    expect(result.zeroed).toBe(1);
    expect((await storedRows()).map(row => [row.security_key, Number(row.units)])).toEqual([
      ['99000001', 0],
      ['99000002', 10],
    ]);
  });

  it('stores fields the bank omits as nulls', async () => {
    await provider.uploadPoalimSecurityBalances([
      account(MORNING, [
        {
          securityKey: '99000003',
          units: 3,
        },
      ]),
    ]);
    const [row] = await storedRows();
    expect(row.value).toBeNull();
  });

  it('keeps a security listed in two sub-accounts as two holdings', async () => {
    const result = await provider.uploadPoalimSecurityBalances([
      account(MORNING, [balance({ subAccount: '1' }), balance({ subAccount: '2', units: 4 })]),
    ]);

    expect(result).toEqual({ inserted: 2, updated: 0, unchanged: 0, zeroed: 0 });
    expect((await storedRows()).map(row => [row.sub_account, Number(row.units)])).toEqual([
      ['1', 10],
      ['2', 4],
    ]);
  });

  it('empties only the sub-account a newer scrape no longer lists, so the morning total holds', async () => {
    // Sub-account 2 is sold out during the day and the afternoon scrape no longer lists it.
    await provider.uploadPoalimSecurityBalances([
      account(MORNING, [
        balance({ subAccount: '1' }),
        balance({ subAccount: '2', units: 4, morningUnits: 4 }),
      ]),
    ]);
    const result = await provider.uploadPoalimSecurityBalances([
      account(AFTERNOON, [balance({ subAccount: '1' })]),
    ]);

    expect(result).toEqual({ inserted: 0, updated: 1, unchanged: 0, zeroed: 1 });
    const rows = await storedRows();
    expect(
      rows.map(row => [row.sub_account, Number(row.units), Number(row.morning_units)]),
    ).toEqual([
      ['1', 10, 10],
      ['2', 0, 4],
    ]);
    expect(rows.reduce((sum, row) => sum + Number(row.morning_units), 0)).toBe(14);
  });

  it('moves an unlisted holding to the latest scrape that still leaves it out, counting it once', async () => {
    // 10:00, 12:00 and 16:00 in Israel.
    const noon = new Date('2026-03-10T10:00:00Z');
    const fourPm = new Date('2026-03-10T14:00:00Z');
    await provider.uploadPoalimSecurityBalances([
      account(MORNING, [balance(), balance({ securityKey: '99000002' })]),
    ]);

    const dropped = await provider.uploadPoalimSecurityBalances([account(noon, [balance()])]);
    const stillDropped = await provider.uploadPoalimSecurityBalances([
      account(fourPm, [balance()]),
    ]);

    expect(dropped.zeroed).toBe(1);
    expect(stillDropped.zeroed).toBe(0);
    expect(
      (await storedRows()).map(row => [row.security_key, row.listed, row.scraped_at.toISOString()]),
    ).toEqual([
      ['99000001', true, fourPm.toISOString()],
      ['99000002', false, fourPm.toISOString()],
    ]);
  });

  it('counts a holding emptied once, and lists it again when a newer scrape does', async () => {
    await provider.uploadPoalimSecurityBalances([
      account(MORNING, [balance(), balance({ securityKey: '99000002' })]),
    ]);
    await provider.uploadPoalimSecurityBalances([account(AFTERNOON, [balance()])]);
    const again = await provider.uploadPoalimSecurityBalances([
      account(new Date(AFTERNOON.getTime() + 60_000), [balance()]),
    ]);
    expect(again).toEqual({ inserted: 0, updated: 1, unchanged: 0, zeroed: 0 });

    const relisted = await provider.uploadPoalimSecurityBalances([
      account(new Date(AFTERNOON.getTime() + 120_000), [
        balance(),
        balance({ securityKey: '99000002', units: 3 }),
      ]),
    ]);
    expect(relisted).toEqual({ inserted: 0, updated: 2, unchanged: 0, zeroed: 0 });
    expect(
      (await storedRows()).map(row => [row.security_key, Number(row.units), row.listed]),
    ).toEqual([
      ['99000001', 10, true],
      ['99000002', 3, true],
    ]);
  });

  it('keeps a holding without a sub-account on a newer scrape that still lists it', async () => {
    await provider.uploadPoalimSecurityBalances([
      account(MORNING, [balance({ subAccount: null })]),
    ]);
    const result = await provider.uploadPoalimSecurityBalances([
      account(AFTERNOON, [balance({ subAccount: '' })]),
    ]);

    expect(result).toEqual({ inserted: 0, updated: 1, unchanged: 0, zeroed: 0 });
    expect((await storedRows()).map(row => row.sub_account)).toEqual([null]);
  });

  it('stores a holding repeated verbatim once', async () => {
    const result = await provider.uploadPoalimSecurityBalances([
      account(MORNING, [balance(), balance()]),
    ]);
    expect(result).toEqual({ inserted: 1, updated: 0, unchanged: 0, zeroed: 0 });
  });

  it('refuses a holding listed twice with different figures, storing nothing', async () => {
    await expect(
      provider.uploadPoalimSecurityBalances([
        account(MORNING, [balance(), balance({ units: 11 })]),
      ]),
    ).rejects.toThrow(/twice with different figures/);
    expect(await storedRows()).toEqual([]);
    expect(await recordedScrapes()).toEqual([]);
  });

  it('skips an item with the same scrapedAt as the stored one even when it lists something else', async () => {
    await provider.uploadPoalimSecurityBalances([account(MORNING, [balance()])]);
    const result = await provider.uploadPoalimSecurityBalances([
      account(MORNING, [balance({ units: 99 }), balance({ securityKey: '99000002' })]),
    ]);

    expect(result).toEqual({ inserted: 0, updated: 0, unchanged: 2, zeroed: 0 });
    expect((await storedRows()).map(row => [row.security_key, Number(row.units)])).toEqual([
      ['99000001', 10],
    ]);
  });

  it('skips an empty list older than the stored scrape of the day', async () => {
    await provider.uploadPoalimSecurityBalances([account(AFTERNOON, [balance()])]);
    const result = await provider.uploadPoalimSecurityBalances([account(MORNING, [])]);

    expect(result).toEqual({ inserted: 0, updated: 0, unchanged: 0, zeroed: 0 });
    expect((await storedRows()).map(row => row.security_key)).toEqual(['99000001']);
  });

  it('stores two accounts of one call, each its own day and list', async () => {
    const otherAccount = { branchNumber: 998, accountNumber: 900002 };
    const result = await provider.uploadPoalimSecurityBalances([
      account(MORNING, [balance(), balance({ securityKey: '99000002' })]),
      account(NEXT_DAY, [balance({ units: 3 })], otherAccount),
    ]);

    expect(result).toEqual({ inserted: 3, updated: 0, unchanged: 0, zeroed: 0 });
    const { rows } = await pool.query<{ account_number: number; as_of_date: string }>(
      `SELECT account_number, to_char(as_of_date, 'YYYY-MM-DD') AS as_of_date
       FROM accounter_schema.poalim_security_balance_scrapes
       WHERE owner_id = $1
       ORDER BY account_number`,
      [TEST_OWNER_ID],
    );
    expect(rows).toEqual([
      { account_number: 900001, as_of_date: '2026-03-10' },
      { account_number: 900002, as_of_date: '2026-03-11' },
    ]);
  });

  it('applies two scrapes of one account-day in one call oldest first, whatever their order', async () => {
    const result = await provider.uploadPoalimSecurityBalances([
      account(AFTERNOON, [balance({ units: 15 })]),
      account(MORNING, [balance(), balance({ securityKey: '99000002' })]),
    ]);

    // The morning scrape inserts both; the afternoon one updates the first and empties the second.
    expect(result).toEqual({ inserted: 2, updated: 1, unchanged: 0, zeroed: 1 });
    expect((await storedRows()).map(row => [row.security_key, Number(row.units)])).toEqual([
      ['99000001', 15],
      ['99000002', 0],
    ]);
    expect((await recordedScrapes())[0].scraped_at.toISOString()).toBe(AFTERNOON.toISOString());
  });

  it('trims the security key and sub-account, and takes a blank sub-account for none', async () => {
    await provider.uploadPoalimSecurityBalances([
      account(MORNING, [balance({ securityKey: ' 99000001 ', subAccount: '   ' })]),
    ]);
    const result = await provider.uploadPoalimSecurityBalances([
      account(AFTERNOON, [balance({ securityKey: '99000001', subAccount: null })]),
    ]);

    expect(result).toEqual({ inserted: 0, updated: 1, unchanged: 0, zeroed: 0 });
    expect((await storedRows()).map(row => [row.security_key, row.sub_account])).toEqual([
      ['99000001', null],
    ]);
  });

  it('refuses a blank security key, storing nothing', async () => {
    await expect(
      provider.uploadPoalimSecurityBalances([account(MORNING, [balance({ securityKey: '  ' })])]),
    ).rejects.toThrow(/blank security key/);
    expect(await recordedScrapes()).toEqual([]);
  });

  it('refuses a scrapedAt more than an hour in the future, storing nothing', async () => {
    const tooLate = new Date(Date.now() + 2 * 60 * 60 * 1000);
    await expect(
      provider.uploadPoalimSecurityBalances([account(tooLate, [balance()])]),
    ).rejects.toThrow(/in the future/);
    expect(await recordedScrapes()).toEqual([]);
  });

  it('accepts a scrapedAt slightly ahead of the server clock', async () => {
    const slightlyAhead = new Date(Date.now() + 10 * 60 * 1000);
    const result = await provider.uploadPoalimSecurityBalances([
      account(slightlyAhead, [balance()]),
    ]);
    expect(result.inserted).toBe(1);
  });

  it('refuses an upload with no business context', async () => {
    const anonymous = createMockAuthContextProvider(null);
    const anonymousProvider = new PoalimSecurityBalancesProvider(
      new TenantAwareDBClient(new DBProvider(pool), anonymous),
      anonymous,
    );
    await expect(
      anonymousProvider.uploadPoalimSecurityBalances([account(MORNING, [balance()])]),
    ).rejects.toThrow(/no business context/);
  });
});
