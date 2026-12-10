import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import type {
  PoalimSecurityBalanceInput,
  PoalimSecurityBalancesAccountInput,
} from '../../../../__generated__/types.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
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
  await pool.query('DELETE FROM accounter_schema.poalim_security_balances WHERE owner_id = $1', [
    TEST_OWNER_ID,
  ]);
});

// ── Fixtures ─────────────────────────────────────────────────────────────────
// Made-up values only, never taken from a real bank response.

const ACCOUNT = { bankNumber: 12, branchNumber: 600, accountNumber: 100001 };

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
  as_of_date: string;
  scraped_at: Date;
  units: string;
  value: string | null;
  owner_id: string;
};

async function storedRows(): Promise<StoredRow[]> {
  const { rows } = await pool.query<StoredRow>(
    `SELECT security_key, to_char(as_of_date, 'YYYY-MM-DD') AS as_of_date, scraped_at, units,
            value, owner_id
     FROM accounter_schema.poalim_security_balances
     WHERE owner_id = $1
     ORDER BY as_of_date, security_key`,
    [TEST_OWNER_ID],
  );
  return rows;
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('uploadPoalimSecurityBalances', () => {
  it('returns zero counts for an empty upload', async () => {
    const result = await provider.uploadPoalimSecurityBalances([]);
    expect(result).toEqual({ inserted: 0, updated: 0, unchanged: 0, deleted: 0 });
  });

  it('inserts each holding for the tenant day of the scrape, stamped with the owner', async () => {
    const result = await provider.uploadPoalimSecurityBalances([
      account(MORNING, [balance(), balance({ securityKey: '99000002', units: 12.5 })]),
    ]);

    expect(result).toEqual({ inserted: 2, updated: 0, unchanged: 0, deleted: 0 });
    const rows = await storedRows();
    expect(rows.map(row => [row.security_key, row.as_of_date, Number(row.units)])).toEqual([
      ['99000001', '2026-03-10', 10],
      ['99000002', '2026-03-10', 12.5],
    ]);
    expect(rows.every(row => row.owner_id === TEST_OWNER_ID)).toBe(true);
  });

  it("takes the day in the tenant's timezone, not UTC", async () => {
    await provider.uploadPoalimSecurityBalances([account(LATE_EVENING_UTC, [balance()])]);
    const [row] = await storedRows();
    expect(row.as_of_date).toBe('2026-03-11');
  });

  it('replaces the day with a newer scrape of the same day', async () => {
    await provider.uploadPoalimSecurityBalances([account(MORNING, [balance()])]);
    const result = await provider.uploadPoalimSecurityBalances([
      account(AFTERNOON, [balance({ units: 15, value: 1500 })]),
    ]);

    expect(result).toEqual({ inserted: 0, updated: 1, unchanged: 0, deleted: 0 });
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

    expect(result).toEqual({ inserted: 0, updated: 0, unchanged: 1, deleted: 0 });
    const [row] = await storedRows();
    expect(Number(row.units)).toBe(15);
    expect(row.scraped_at.toISOString()).toBe(AFTERNOON.toISOString());
  });

  it('leaves the day as it is when the same scrape is uploaded again', async () => {
    await provider.uploadPoalimSecurityBalances([account(MORNING, [balance()])]);
    const result = await provider.uploadPoalimSecurityBalances([account(MORNING, [balance()])]);
    expect(result).toEqual({ inserted: 0, updated: 0, unchanged: 1, deleted: 0 });
  });

  it('removes a holding a newer scrape of the same day no longer lists', async () => {
    await provider.uploadPoalimSecurityBalances([
      account(MORNING, [balance(), balance({ securityKey: '99000002' })]),
    ]);
    const result = await provider.uploadPoalimSecurityBalances([
      account(AFTERNOON, [balance()]),
    ]);

    expect(result).toEqual({ inserted: 0, updated: 1, unchanged: 0, deleted: 1 });
    expect((await storedRows()).map(row => row.security_key)).toEqual(['99000001']);
  });

  it('clears the day when a newer scrape lists nothing', async () => {
    await provider.uploadPoalimSecurityBalances([account(MORNING, [balance()])]);
    const result = await provider.uploadPoalimSecurityBalances([account(AFTERNOON, [])]);

    expect(result).toEqual({ inserted: 0, updated: 0, unchanged: 0, deleted: 1 });
    expect(await storedRows()).toEqual([]);
  });

  it('does not let an older scrape remove what a newer one stored', async () => {
    await provider.uploadPoalimSecurityBalances([
      account(AFTERNOON, [balance({ securityKey: '99000002' })]),
    ]);
    const result = await provider.uploadPoalimSecurityBalances([account(MORNING, [balance()])]);

    // The older scrape adds its own holding but cannot remove the newer scrape's.
    expect(result).toEqual({ inserted: 1, updated: 0, unchanged: 0, deleted: 0 });
    expect((await storedRows()).map(row => row.security_key)).toEqual(['99000001', '99000002']);
  });

  it('keeps earlier days when a later day no longer lists a holding', async () => {
    await provider.uploadPoalimSecurityBalances([
      account(MORNING, [balance(), balance({ securityKey: '99000002' })]),
    ]);
    const result = await provider.uploadPoalimSecurityBalances([account(NEXT_DAY, [balance()])]);

    expect(result).toEqual({ inserted: 1, updated: 0, unchanged: 0, deleted: 0 });
    expect((await storedRows()).map(row => [row.as_of_date, row.security_key])).toEqual([
      ['2026-03-10', '99000001'],
      ['2026-03-10', '99000002'],
      ['2026-03-11', '99000001'],
    ]);
  });

  it('only touches the accounts the upload names', async () => {
    const otherAccount = { accountNumber: 100002 };
    await provider.uploadPoalimSecurityBalances([
      account(MORNING, [balance()]),
      account(MORNING, [balance({ securityKey: '99000002' })], otherAccount),
    ]);
    const result = await provider.uploadPoalimSecurityBalances([account(AFTERNOON, [])]);

    expect(result.deleted).toBe(1);
    expect((await storedRows()).map(row => row.security_key)).toEqual(['99000002']);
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

  it('refuses a security key listed twice in one account, storing nothing', async () => {
    await expect(
      provider.uploadPoalimSecurityBalances([
        account(MORNING, [balance(), balance({ subAccount: '1' })]),
      ]),
    ).rejects.toThrow(/more than once/);
    expect(await storedRows()).toEqual([]);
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
