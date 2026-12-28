import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectTestDb, closeTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { createTriggerlessPool } from '../../../../__tests__/helpers/triggerless-pool.js';
import type {
  AmexTransactionInput,
  IsracardTransactionInput,
} from '../../../../__generated__/types.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { ScraperAccountSetupProvider } from '../account-setup.provider.js';
import { IsracardAmexScraperIngestionProvider } from '../isracard-amex-scraper-ingestion.provider.js';
import {
  createTestBusiness,
  removeAccountsOf,
  setUpAccount,
  uniqueNumber,
  unusedNumber,
} from './financial-accounts.fixtures.js';

let pool: Pool;
/** Stores the raw rows without what their insert triggers make of them. */
let triggerlessPool: Pool;
let provider: IsracardAmexScraperIngestionProvider;
let businessId: string;

/**
 * This file's rows of each raw table, by the voucher numbers that its uploads carry. Cleanup and
 * counts are scoped to them: other suites run in parallel against the same database, so emptying
 * or counting the whole table makes any other suite that uses it flaky.
 */
const OWN_ROWS = {
  isracard_creditcard_transactions: 'voucher_number BETWEEN 9001 AND 9099',
  amex_creditcard_transactions: 'voucher_number BETWEEN 8001 AND 8099',
} as const;

type RawTable = keyof typeof OWN_ROWS;

function createMockAuthContextProvider(): AuthContextProvider {
  return {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'apiKey' as const,
        token: 'test-token',
        tenant: { businessId: '00000000-0000-0000-0000-000000000000' },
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
  triggerlessPool = createTriggerlessPool();
  const dbProvider = new DBProvider(triggerlessPool);
  const dbClient = new TenantAwareDBClient(dbProvider, createMockAuthContextProvider());
  provider = new IsracardAmexScraperIngestionProvider(
    dbClient,
    new ScraperAccountSetupProvider(dbClient, createMockAuthContextProvider()),
  );

  businessId = await createTestBusiness(pool, `Isracard Amex Ingestion ${uniqueNumber(6)}`);
  for (const card of ['1234', '5678']) {
    await setUpAccount(pool, { accountNumber: card, type: 'CREDIT_CARD', ownerId: businessId });
  }
});

afterAll(async () => {
  // Each table is cleared before its tests, not after, so the last test's rows are still there.
  for (const table of Object.keys(OWN_ROWS) as RawTable[]) await removeRows(table);
  if (businessId) await removeAccountsOf(pool, businessId);
  await triggerlessPool.end();
  await closeTestDb();
});

// ── Helpers ────────────────────────────────────────────────────────────────────

async function removeRows(table: RawTable) {
  // DELETE, not TRUNCATE ... CASCADE: the raw bank tables are referenced by
  // transactions_raw_list, which `transactions` references in turn, so a cascading truncate
  // empties those for every integration suite running concurrently (and takes ACCESS EXCLUSIVE
  // locks on them). The rows were stored without triggers, so no dependent rows exist here.
  await triggerlessPool.query(`DELETE FROM accounter_schema.${table} WHERE ${OWN_ROWS[table]}`);
}

async function countRows(table: RawTable): Promise<number> {
  const { rows } = await pool.query<{ count: string }>(
    `SELECT count(*) FROM accounter_schema.${table} WHERE ${OWN_ROWS[table]}`,
  );
  return Number(rows[0].count);
}

// ── Isracard ──────────────────────────────────────────────────────────────────

describe('uploadIsracardTransactions', () => {
  beforeEach(() => removeRows('isracard_creditcard_transactions'));

  const baseTx: IsracardTransactionInput = {
    card: "1234",
    cardIndex: 0,
    fullPurchaseDate: '15/01/2024',
    paymentSum: '250.00',
    voucherNumber: 9001,
    supplierName: 'Test Store',
    isHoraatKeva: 'N',
    isError: 'N',
    isCaptcha: 'N',
    isButton: 'N',
    tablePageNum: false,
  };

  it('inserts new isracard transactions', async () => {
    const result = await provider.uploadIsracardTransactions([baseTx]);
    expect(result.inserted).toBe(1);
    expect(result.skipped).toBe(0);
  });

  it('skips duplicate isracard transactions', async () => {
    await provider.uploadIsracardTransactions([baseTx]);
    const result = await provider.uploadIsracardTransactions([baseTx]);
    expect(result.inserted).toBe(0);
    expect(result.skipped).toBe(1);
  });

  it('summarizes inserted domestic isracard transactions', async () => {
    const result = await provider.uploadIsracardTransactions([baseTx]);
    expect(result.insertedTransactions).toEqual([
      {
        id: expect.any(String),
        date: '15/01/2024',
        description: 'Test Store',
        amount: '250.00',
        account: '1234',
      },
    ]);
  });

  it('summarizes inserted abroad isracard transactions from outbound fields', async () => {
    const abroadTx: IsracardTransactionInput = {
      card: '1234',
      cardIndex: 0,
      fullPurchaseDateOutbound: '18/01/2024',
      paymentSumOutbound: '42.50',
      supplierNameOutbound: 'AWS',
      fullSupplierNameOutbound: 'AWS EMEA',
      voucherNumber: 9002,
      isHoraatKeva: 'N',
      isError: 'N',
      isCaptcha: 'N',
      isButton: 'N',
      tablePageNum: false,
    };
    const result = await provider.uploadIsracardTransactions([abroadTx]);
    expect(result.insertedTransactions).toEqual([
      {
        id: expect.any(String),
        date: '18/01/2024',
        description: 'AWS EMEA',
        amount: '42.50',
        account: '1234',
      },
    ]);
  });

  it('refuses a card that is not set up before storing anything, naming it', async () => {
    const missing = String(await unusedNumber(pool, 4));
    const upload = provider.uploadIsracardTransactions([
      baseTx,
      { ...baseTx, card: missing, voucherNumber: 9003 },
    ]);
    await expect(upload).rejects.toThrow(
      `Isracard card ending ${missing} is not set up in Accounter`,
    );
    await expect(upload).rejects.toMatchObject({
      extensions: { code: 'ACCOUNT_NOT_SET_UP', accountNumbers: [missing], accountType: 'CREDIT_CARD' },
    });
    expect(await countRows('isracard_creditcard_transactions')).toBe(0);
  });

  it('looks a card up as the trigger does, by its number as an integer', async () => {
    const card = await unusedNumber(pool, 3);
    await setUpAccount(pool, { accountNumber: card, type: 'CREDIT_CARD', ownerId: businessId });
    const result = await provider.uploadIsracardTransactions([{ ...baseTx, card: `0${card}` }]);
    expect(result.inserted).toBe(1);
  });

  it('takes summary rows of a card that is not set up, which the trigger skips', async () => {
    const missing = String(await unusedNumber(pool, 4));
    const result = await provider.uploadIsracardTransactions([
      { ...baseTx, card: missing, voucherNumber: 9004, supplierName: 'סך חיוב בש"ח:' },
      {
        ...baseTx,
        card: missing,
        voucherNumber: 9005,
        supplierName: null,
        fullSupplierNameOutbound: 'TOTAL FOR DATE',
      },
      { ...baseTx, card: missing, voucherNumber: 9006, supplierName: 'דמי כרטיס הנחה', paymentSum: '0.00' },
    ]);
    expect(result.inserted).toBe(3);
  });
});

// ── Amex ──────────────────────────────────────────────────────────────────────

describe('uploadAmexTransactions', () => {
  beforeEach(() => removeRows('amex_creditcard_transactions'));

  const baseTx: AmexTransactionInput = {
    card: "5678",
    cardIndex: 0,
    fullPurchaseDate: '20/01/2024',
    paymentSum: '180.00',
    voucherNumber: 8001,
    supplierName: 'Amex Merchant',
    isHoraatKeva: 'N',
    isError: 'N',
    isCaptcha: 'N',
    isButton: 'N',
    tablePageNum: false,
  };

  it('inserts new amex transactions', async () => {
    const result = await provider.uploadAmexTransactions([baseTx]);
    expect(result.inserted).toBe(1);
    expect(result.skipped).toBe(0);
  });

  it('skips duplicate amex transactions', async () => {
    await provider.uploadAmexTransactions([baseTx]);
    const result = await provider.uploadAmexTransactions([baseTx]);
    expect(result.inserted).toBe(0);
    expect(result.skipped).toBe(1);
  });

  it('refuses a card that is not set up before storing anything, naming it', async () => {
    const missing = String(await unusedNumber(pool, 4));
    const upload = provider.uploadAmexTransactions([
      baseTx,
      { ...baseTx, card: missing, voucherNumber: 8002 },
    ]);
    await expect(upload).rejects.toThrow(`Amex card ending ${missing} is not set up in Accounter`);
    await expect(upload).rejects.toMatchObject({
      extensions: { code: 'ACCOUNT_NOT_SET_UP', accountNumbers: [missing] },
    });
    expect(await countRows('amex_creditcard_transactions')).toBe(0);
  });
});
