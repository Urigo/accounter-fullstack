import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectTestDb, closeTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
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
let provider: IsracardAmexScraperIngestionProvider;
let businessId: string;

const TRIGGER_TABLES = [
  'isracard_creditcard_transactions',
  'amex_creditcard_transactions',
];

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
  const dbProvider = new DBProvider(pool);
  const dbClient = new TenantAwareDBClient(dbProvider, createMockAuthContextProvider());
  provider = new IsracardAmexScraperIngestionProvider(
    dbClient,
    new ScraperAccountSetupProvider(dbClient, createMockAuthContextProvider()),
  );

  businessId = await createTestBusiness(pool, `Isracard Amex Ingestion ${uniqueNumber(6)}`);
  for (const card of ['1234', '5678']) {
    await setUpAccount(pool, { accountNumber: card, type: 'CREDIT_CARD', ownerId: businessId });
  }

  // Disable triggers so inserts don't cascade into charges/transactions,
  // which require financial_accounts and owner_id to be set up.
  for (const table of TRIGGER_TABLES) {
    await pool.query(`ALTER TABLE accounter_schema.${table} DISABLE TRIGGER ALL`);
  }
});

afterAll(async () => {
  if (businessId) await removeAccountsOf(pool, businessId);
  for (const table of TRIGGER_TABLES) {
    await pool.query(`ALTER TABLE accounter_schema.${table} ENABLE TRIGGER ALL`);
  }
  await closeTestDb();
});

// ── Helpers ────────────────────────────────────────────────────────────────────

async function truncate(table: string) {
  // DELETE, not TRUNCATE ... CASCADE: the raw bank tables are referenced by
  // transactions_raw_list, which `transactions` references in turn, so a cascading truncate
  // empties those for every integration suite running concurrently (and takes ACCESS EXCLUSIVE
  // locks on them). Triggers are disabled in beforeAll, so no dependent rows exist here.
  await pool.query(`DELETE FROM accounter_schema.${table}`);
}

async function countRows(table: string): Promise<number> {
  const { rows } = await pool.query<{ count: string }>(
    `SELECT count(*) FROM accounter_schema.${table}`,
  );
  return Number(rows[0].count);
}

// ── Isracard ──────────────────────────────────────────────────────────────────

describe('uploadIsracardTransactions', () => {
  beforeEach(() => truncate('isracard_creditcard_transactions'));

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
    tablePageNum: 0 as unknown as boolean,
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
      tablePageNum: 0 as unknown as boolean,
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
  beforeEach(() => truncate('amex_creditcard_transactions'));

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
    tablePageNum: 0 as unknown as boolean,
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
