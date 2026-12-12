import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { ScrapedRowChargesProvider } from '../scraped-row-charges.provider.js';
import { createTestBusiness, removeAccountsOf, setUpAccount } from './financial-accounts.fixtures.js';

let pool: Pool;
let ownerId: string;
let provider: ScrapedRowChargesProvider;
const created = { chargeIds: [] as string[], rawListIds: [] as string[] };

function authFor(businessId: string): AuthContextProvider {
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
          roleId: 'scraper',
          permissions: [],
          emailVerified: true,
          permissionsVersion: 0,
        },
      }),
  } as unknown as AuthContextProvider;
}

/**
 * A scraped row as the triggers leave it: its entry in `transactions_raw_list`, a transaction and
 * a charge. `bank_discount_id` stands in for every source column: it has no foreign key, so the
 * row can be named without a whole bank row behind it.
 */
async function scrapedRowInCharge(accountId: string): Promise<{ rowId: string; chargeId: string }> {
  const rowId = randomUUID();
  const {
    rows: [{ id: chargeId }],
  } = await pool.query<{ id: string }>(
    `INSERT INTO accounter_schema.charges (owner_id) VALUES ($1) RETURNING id`,
    [ownerId],
  );
  const {
    rows: [{ id: rawListId }],
  } = await pool.query<{ id: string }>(
    `INSERT INTO accounter_schema.transactions_raw_list (bank_discount_id) VALUES ($1) RETURNING id`,
    [rowId],
  );
  created.chargeIds.push(chargeId);
  created.rawListIds.push(rawListId);
  await pool.query(
    `INSERT INTO accounter_schema.transactions
       (account_id, charge_id, source_id, currency, event_date, amount, current_balance,
        source_reference, source_origin, origin_key, owner_id)
     VALUES ($1, $2, $3, 'ILS', '2026-12-10', 100, 0, 'ref', 'DISCOUNT', $4, $5)`,
    [accountId, chargeId, rawListId, rowId, ownerId],
  );
  return { rowId, chargeId };
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  ownerId = await createTestBusiness(pool, `scraped-row-charges-${randomUUID()}`);
  provider = new ScrapedRowChargesProvider(
    new TenantAwareDBClient(new DBProvider(pool), authFor(ownerId)),
  );
});

afterAll(async () => {
  if (created.rawListIds.length > 0) {
    await pool.query(`DELETE FROM accounter_schema.transactions WHERE source_id = ANY($1)`, [
      created.rawListIds,
    ]);
    await pool.query(`DELETE FROM accounter_schema.transactions_raw_list WHERE id = ANY($1)`, [
      created.rawListIds,
    ]);
  }
  if (created.chargeIds.length > 0) {
    await pool.query(`DELETE FROM accounter_schema.charges WHERE id = ANY($1)`, [
      created.chargeIds,
    ]);
  }
  await removeAccountsOf(pool, ownerId);
  // The business owns its own entity: drop that link before the business it points at.
  await pool.query('UPDATE accounter_schema.financial_entities SET owner_id = NULL WHERE id = $1', [
    ownerId,
  ]);
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [ownerId]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [ownerId]);
});

describe('ScrapedRowChargesProvider', () => {
  it('finds the charge of each scraped row, and none for a row without one', async () => {
    const accountId = await setUpAccount(pool, {
      accountNumber: `srC${Date.now()}`,
      type: 'BANK_ACCOUNT',
      ownerId,
    });
    const first = await scrapedRowInCharge(accountId);
    const second = await scrapedRowInCharge(accountId);
    const unknown = randomUUID();

    const loader = provider.getChargeIdByScrapedRowIdLoader;
    const result = await Promise.all([
      loader.load(first.rowId),
      loader.load(unknown),
      loader.load(second.rowId.toUpperCase()),
      loader.load('kraken-text-id'),
    ]);

    expect(result).toEqual([first.chargeId, null, second.chargeId, null]);
  });
});
