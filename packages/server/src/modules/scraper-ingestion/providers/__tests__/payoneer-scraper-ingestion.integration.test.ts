import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { seedAdminOnce } from '../../../../__tests__/helpers/db-fixtures.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import {
  ensureBusinessForEntity,
  ensureFinancialEntity,
} from '../../../../__tests__/helpers/seed-helpers.js';
import type { PayoneerTransactionInput } from '../../../../__generated__/types.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { withScraperUploadErrors } from '../../helpers/upload-error.helper.js';
import { ScraperAccountSetupProvider } from '../account-setup.provider.js';
import { PayoneerScraperIngestionProvider } from '../payoneer-scraper-ingestion.provider.js';
import { createTestBusiness } from './financial-accounts.fixtures.js';

let pool: Pool;
let provider: PayoneerScraperIngestionProvider;
let ownerId: string;
let financialAccountId: string;

const RUN = randomUUID().slice(0, 8);
const PAYONEER_ACCOUNT = `payoneer-test-${RUN}`;

function createMockAuthContextProvider(businessId: string): AuthContextProvider {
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

const payment: PayoneerTransactionInput = {
  accountId: PAYONEER_ACCOUNT,
  transactionId: `${RUN}-2000000001`,
  activityType: 10,
  status: 2,
  activityDate: '2026-01-15T06:04:27.577',
  currency: 'USD',
  amount: 990,
  fee: -10,
  balance: 1_500,
  description: 'Payment from ACME CORP - XX-000001 (TEST CO)',
  counterpartyName: 'ACME CORP',
  paymentDescription: 'RMR*IV*90001**1000\\',
  receivingAccount: '70500000000000001',
  grossAmount: 1_000,
};

const withdrawal: PayoneerTransactionInput = {
  accountId: PAYONEER_ACCOUNT,
  transactionId: `${RUN}-2000000002`,
  activityType: 1,
  status: 2,
  activityDate: '2026-01-20T03:06:40.983',
  currency: 'USD',
  amount: -500,
  fee: -20,
  balance: 0,
  description: 'Withdrawal to Test Bank (0001)',
  counterpartyName: 'Test Bank (0001)',
  paymentDescription: 'Invoice 90002',
  transferId: '4366000000000001',
  targetAccount: 'IL000000000000000000001',
  amountSent: 480,
  rawData: JSON.stringify({ activityMainData: { ActivityItemId: '2000000002' } }),
};

async function transactionsOf(transactionId: string, accountId = financialAccountId) {
  const { rows } = await pool.query<{
    charge_id: string;
    amount: string;
    current_balance: string;
    is_fee: boolean;
    business_id: string | null;
    currency: string;
    event_date: string;
    source_description: string | null;
    counter_account: string | null;
    origin_key: string;
  }>(
    `SELECT charge_id, amount, current_balance, is_fee, business_id, currency,
            to_char(event_date, 'YYYY-MM-DD') AS event_date, source_description, counter_account, origin_key
     FROM accounter_schema.transactions
     WHERE source_origin = 'PAYONEER' AND source_reference = $1 AND account_id = $2
     ORDER BY is_fee`,
    [transactionId, accountId],
  );
  return rows;
}

function createProvider(businessId: string) {
  const authContextProvider = createMockAuthContextProvider(businessId);
  const dbClient = new TenantAwareDBClient(new DBProvider(pool), authContextProvider);
  return new PayoneerScraperIngestionProvider(
    dbClient,
    authContextProvider,
    new ScraperAccountSetupProvider(dbClient, authContextProvider),
  );
}

async function createPayoneerAccount(owner: string, accountNumber: string) {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO accounter_schema.financial_accounts (account_number, account_name, private_business, owner, type, owner_id)
     VALUES ($1, 'Payoneer', 'business', $2, 'BANK_ACCOUNT', $2)
     RETURNING id`,
    [accountNumber, owner],
  );
  return rows[0].id;
}

async function deleteOwnerData(owner: string, accountId: string) {
  // Payoneer rows cascade to transactions_raw_list; transactions and charges go explicitly.
  await pool.query(`DELETE FROM accounter_schema.transactions WHERE owner_id = $1`, [owner]);
  await pool.query(`DELETE FROM accounter_schema.charges WHERE owner_id = $1`, [owner]);
  await pool.query(`DELETE FROM accounter_schema.payoneer_transactions WHERE owner_id = $1`, [
    owner,
  ]);
  await pool.query(`DELETE FROM accounter_schema.financial_accounts WHERE id = $1`, [accountId]);
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);

  const client = await pool.connect();
  try {
    ({ id: ownerId } = await ensureFinancialEntity(client, {
      name: `Payoneer Ingestion Owner ${RUN}`,
      type: 'business',
    }));
    await ensureBusinessForEntity(client, ownerId, { ownerId });
  } finally {
    client.release();
  }
  // This owner has no user_context row, so no Payoneer business is set for it
  financialAccountId = await createPayoneerAccount(ownerId, PAYONEER_ACCOUNT);
  provider = createProvider(ownerId);
});

afterAll(async () => {
  if (!ownerId) return;
  await deleteOwnerData(ownerId, financialAccountId);
  // Do NOT close db here — the shared pool is managed by vitest-global-setup teardown.
});

describe('uploadPayoneerTransactions', () => {
  it('returns an empty result for empty input', async () => {
    await expect(provider.uploadPayoneerTransactions([])).resolves.toEqual({
      inserted: 0,
      skipped: 0,
      insertedIds: [],
      insertedTransactions: [],
      changedTransactions: [],
    });
  });

  it('books an incoming payment as the gross amount plus a fee transaction on one charge', async () => {
    const result = await provider.uploadPayoneerTransactions([payment]);
    expect(result.inserted).toBe(1);
    expect(result.insertedTransactions[0]).toMatchObject({
      account: PAYONEER_ACCOUNT,
      amount: '990',
      date: '2026-01-15T06:04:27.577Z',
    });

    const [main, fee] = await transactionsOf(payment.transactionId);
    expect(main).toMatchObject({
      is_fee: false,
      currency: 'USD',
      // 06:04 UTC is 08:04 in Israel, same day
      event_date: '2026-01-15',
      source_description:
        'Payment from ACME CORP - XX-000001 (TEST CO) | RMR*IV*90001**1000\\',
    });
    expect(Number(main.amount)).toBe(1_000);
    expect(Number(main.current_balance)).toBe(1_510);
    expect(fee).toMatchObject({ is_fee: true, counter_account: 'PAYONEER_fee' });
    // no user_context.payoneer_business_id for this owner: the fee is left for the suggestion
    expect(fee.business_id).toBeNull();
    expect(main.business_id).toBeNull();
    expect(Number(fee.amount)).toBe(-10);
    expect(Number(fee.current_balance)).toBe(1_500);
    expect(fee.charge_id).toBe(main.charge_id);
    expect(fee.origin_key).toBe(`${main.origin_key}_fee`);
  });

  it('books a withdrawal as the amount sent plus the withdrawal fee', async () => {
    await provider.uploadPayoneerTransactions([withdrawal]);
    const [main, fee] = await transactionsOf(withdrawal.transactionId);
    expect(Number(main.amount)).toBe(-480);
    expect(main.counter_account).toBe('IL000000000000000000001');
    expect(main.event_date).toBe('2026-01-20');
    expect(Number(fee.amount)).toBe(-20);
    expect(fee.charge_id).toBe(main.charge_id);
  });

  it('stores rawData as a JSON object, and rejects malformed JSON without inserting', async () => {
    const { rows } = await pool.query<{ item_id: string | null }>(
      `SELECT raw_data -> 'activityMainData' ->> 'ActivityItemId' AS item_id
       FROM accounter_schema.payoneer_transactions
       WHERE owner_id = $1 AND transaction_id = $2`,
      [ownerId, withdrawal.transactionId],
    );
    expect(rows).toEqual([{ item_id: '2000000002' }]);

    const malformed = { ...payment, transactionId: `${RUN}-malformed`, rawData: '{not json' };
    await expect(
      withScraperUploadErrors('uploadPayoneerTransactions', () =>
        provider.uploadPayoneerTransactions([malformed]),
      ),
    ).rejects.toMatchObject({ extensions: { code: 'DB_INVALID_DATA' } });
    expect(await transactionsOf(malformed.transactionId)).toHaveLength(0);
  });

  it('creates no fee transaction when there is no fee', async () => {
    const noFee = { ...payment, transactionId: `${RUN}-nofee`, fee: 0, grossAmount: 990 };
    await provider.uploadPayoneerTransactions([noFee]);
    const rows = await transactionsOf(noFee.transactionId);
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].amount)).toBe(990);
  });

  it('skips a known item and reports what changed on it', async () => {
    const result = await provider.uploadPayoneerTransactions([{ ...payment, fee: -5 }]);
    expect(result.inserted).toBe(0);
    expect(result.skipped).toBe(1);
    expect(result.changedTransactions).toHaveLength(1);
    expect(result.changedTransactions[0].changedFields).toEqual([
      { field: 'fee', oldValue: '-10', newValue: '-5' },
    ]);
    // the booked transactions are untouched
    expect(await transactionsOf(payment.transactionId)).toHaveLength(2);
  });

  it('refuses an item for a Payoneer account the owner does not have, before storing it', async () => {
    const accountId = `missing-${RUN}`;
    await expect(
      provider.uploadPayoneerTransactions([
        { ...payment, accountId, transactionId: `${RUN}-missing` },
      ]),
    ).rejects.toMatchObject({
      message: expect.stringContaining(`Payoneer account ${accountId} is not set up in Accounter`),
      extensions: { code: 'ACCOUNT_NOT_SET_UP', accountNumbers: [accountId] },
    });
    const { rowCount } = await pool.query(
      `SELECT 1 FROM accounter_schema.payoneer_transactions WHERE transaction_id = $1`,
      [`${RUN}-missing`],
    );
    expect(rowCount).toBe(0);
  });

  it("does not take another business's account with the same ID, as the trigger does not", async () => {
    const other = await createTestBusiness(pool, `Payoneer Ingestion Other ${RUN}`);
    const accountId = `shared-${RUN}`;
    const otherAccount = await createPayoneerAccount(other, accountId);
    try {
      await expect(
        provider.uploadPayoneerTransactions([
          { ...payment, accountId, transactionId: `${RUN}-shared` },
        ]),
      ).rejects.toMatchObject({ extensions: { code: 'ACCOUNT_NOT_SET_UP' } });
    } finally {
      await pool.query(`DELETE FROM accounter_schema.financial_accounts WHERE id = $1`, [
        otherAccount,
      ]);
    }
  });
});

describe('uploadPayoneerTransactions with a Payoneer business set', () => {
  const ACCOUNT = `payoneer-test-${RUN}-ctx`;
  let owner: string;
  let payoneerBusinessId: string;
  let accountId: string;
  let ownerProvider: PayoneerScraperIngestionProvider;

  beforeAll(async () => {
    // A user_context row has many required settings; the seeded Admin Business has a complete
    // one. Copy it for a fresh owner rather than changing the shared row other suites read.
    await seedAdminOnce(pool);
    const client = await pool.connect();
    try {
      ({ id: owner } = await ensureFinancialEntity(client, {
        name: `Payoneer Ingestion Owner ${RUN} with context`,
        type: 'business',
      }));
      await ensureBusinessForEntity(client, owner, { ownerId: owner });
      ({ id: payoneerBusinessId } = await ensureFinancialEntity(client, {
        name: `Payoneer ${RUN}`,
        type: 'business',
        ownerId: owner,
      }));
      await ensureBusinessForEntity(client, payoneerBusinessId, { ownerId: owner });
    } finally {
      client.release();
    }
    const { rowCount } = await pool.query(
      `INSERT INTO accounter_schema.user_context
       SELECT (jsonb_populate_record(
         NULL::accounter_schema.user_context,
         to_jsonb(uc) || jsonb_build_object('owner_id', $1::uuid, 'payoneer_business_id', $2::uuid)
       )).*
       FROM accounter_schema.user_context uc
       JOIN accounter_schema.financial_entities fe ON fe.id = uc.owner_id
       WHERE fe.name = 'Admin Business' AND fe.type = 'business'
       LIMIT 1`,
      [owner, payoneerBusinessId],
    );
    expect(rowCount).toBe(1);
    accountId = await createPayoneerAccount(owner, ACCOUNT);
    ownerProvider = createProvider(owner);
  });

  afterAll(async () => {
    if (!owner) return;
    await deleteOwnerData(owner, accountId);
    await pool.query(`DELETE FROM accounter_schema.user_context WHERE owner_id = $1`, [owner]);
  });

  it('sets the fee counterparty to the Payoneer business, and leaves the main movement open', async () => {
    const item = { ...payment, accountId: ACCOUNT, transactionId: `${RUN}-ctx-1` };
    await ownerProvider.uploadPayoneerTransactions([item]);
    const [main, fee] = await transactionsOf(item.transactionId, accountId);
    expect(fee.is_fee).toBe(true);
    expect(fee.business_id).toBe(payoneerBusinessId);
    expect(main.business_id).toBeNull();
  });
});
