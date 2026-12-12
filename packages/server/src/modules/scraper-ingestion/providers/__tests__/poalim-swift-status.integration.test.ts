import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { ChargesAuthorizationProvider } from '../../../charges/providers/charges-authorization.provider.js';
import { ChargesProvider } from '../../../charges/providers/charges.provider.js';
import { PoalimSwiftStatusProvider, swiftTransferState } from '../poalim-swift-status.provider.js';
import { createTestBusiness, removeAccountsOf, setUpAccount } from './financial-accounts.fixtures.js';

let pool: Pool;
let ownerId: string;
let accountId: string;
const created = {
  chargeIds: [] as string[],
  rawListIds: [] as string[],
  swiftIds: [] as string[],
  transactionIds: [] as string[],
};

function db(): TenantAwareDBClient {
  const auth = {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'apiKey' as const,
        token: 'test-token',
        tenant: { businessId: ownerId },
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
  return new TenantAwareDBClient(new DBProvider(pool), auth);
}

async function newCharge(): Promise<string> {
  const {
    rows: [{ id }],
  } = await pool.query<{ id: string }>(
    `INSERT INTO accounter_schema.charges (owner_id) VALUES ($1) RETURNING id`,
    [ownerId],
  );
  created.chargeIds.push(id);
  return id;
}

/**
 * A transaction in a new charge, from a SWIFT transfer with this status when one is given. The
 * SWIFT row carries no amounts, so its trigger books nothing of its own.
 */
async function transaction(swiftStatusCode?: string | null): Promise<{
  transactionId: string;
  chargeId: string;
}> {
  const chargeId = await newCharge();
  let rawListId: string;
  if (swiftStatusCode === undefined) {
    ({
      rows: [{ id: rawListId }],
    } = await pool.query<{ id: string }>(
      `INSERT INTO accounter_schema.transactions_raw_list (bank_discount_id) VALUES ($1) RETURNING id`,
      [randomUUID()],
    ));
  } else {
    const {
      rows: [{ id: swiftId }],
    } = await pool.query<{ id: string }>(
      `INSERT INTO accounter_schema.poalim_swift_account_transactions
         (swift_status_code, swift_status_desc, transfer_catenated_id)
       VALUES ($1, 'status', $2) RETURNING id`,
      [swiftStatusCode, `swift-status-${randomUUID()}`],
    );
    created.swiftIds.push(swiftId);
    ({
      rows: [{ id: rawListId }],
    } = await pool.query<{ id: string }>(
      `INSERT INTO accounter_schema.transactions_raw_list (poalim_swift_id) VALUES ($1) RETURNING id`,
      [swiftId],
    ));
  }
  created.rawListIds.push(rawListId);
  const {
    rows: [{ id: transactionId }],
  } = await pool.query<{ id: string }>(
    `INSERT INTO accounter_schema.transactions
       (account_id, charge_id, source_id, currency, event_date, amount, current_balance,
        source_reference, source_origin, origin_key, owner_id, is_fee)
     VALUES ($1, $2, $3, 'USD', '2026-11-10', -10, 0, 'ref', 'SWIFT', $4, $5, true)
     RETURNING id`,
    [accountId, chargeId, rawListId, randomUUID(), ownerId],
  );
  created.transactionIds.push(transactionId);
  return { transactionId, chargeId };
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  ownerId = await createTestBusiness(pool, `swift-status-${randomUUID()}`);
  accountId = await setUpAccount(pool, {
    accountNumber: `sws${Date.now()}`,
    type: 'BANK_ACCOUNT',
    ownerId,
  });
});

afterAll(async () => {
  await pool.query(`DELETE FROM accounter_schema.transactions WHERE id = ANY($1)`, [
    created.transactionIds,
  ]);
  await pool.query(`DELETE FROM accounter_schema.transactions_raw_list WHERE id = ANY($1)`, [
    created.rawListIds,
  ]);
  await pool.query(`DELETE FROM accounter_schema.poalim_swift_account_transactions WHERE id = ANY($1)`, [
    created.swiftIds,
  ]);
  await pool.query(`DELETE FROM accounter_schema.charges WHERE id = ANY($1)`, [created.chargeIds]);
  await removeAccountsOf(pool, ownerId);
  await pool.query('UPDATE accounter_schema.financial_entities SET owner_id = NULL WHERE id = $1', [
    ownerId,
  ]);
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [ownerId]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [ownerId]);
});

describe('SWIFT transfer status', () => {
  it('names the state of each bank code', () => {
    expect(['0W', '0B', '0Y', '1C', 'ZZ', null].map(swiftTransferState)).toEqual([
      'PENDING',
      'AWAITING_FOREIGN_BANK',
      'DONE',
      'CANCELLED',
      'UNKNOWN',
      'UNKNOWN',
    ]);
  });

  it("gives a transaction its transfer's status, and none to any other", async () => {
    const pending = await transaction('0W');
    const plain = await transaction();
    const loader = new PoalimSwiftStatusProvider(db()).getByTransactionIdLoader;

    expect(await loader.load(pending.transactionId)).toEqual({
      state: 'PENDING',
      code: '0W',
      description: 'status',
    });
    expect(await loader.load(plain.transactionId)).toBe(null);
  });

  it('filters charges to those with a transfer that is not done', async () => {
    const pending = await transaction('0B');
    const cancelled = await transaction('1C');
    const done = await transaction('0Y');
    const plain = await transaction();

    const charges = await new ChargesProvider(
      db(),
      {} as ChargesAuthorizationProvider,
    ).getChargesByFilters({ ownerIds: [ownerId], withIncompleteTransfers: true });
    const ids = charges.map(c => c.id);

    expect(ids).toEqual(expect.arrayContaining([pending.chargeId, cancelled.chargeId]));
    expect(ids).not.toContain(done.chargeId);
    expect(ids).not.toContain(plain.chargeId);
  });
});
