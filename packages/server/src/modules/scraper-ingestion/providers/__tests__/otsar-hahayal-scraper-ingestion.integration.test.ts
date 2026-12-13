import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import type {
  OtsarHahayalCreditCardTransactionInput,
  OtsarHahayalForeignTransactionInput,
  OtsarHahayalIlsTransactionInput,
} from '../../../../__generated__/types.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { ScraperAccountSetupProvider } from '../account-setup.provider.js';
import { OtsarHahayalScraperIngestionProvider } from '../otsar-hahayal-scraper-ingestion.provider.js';
import {
  createTestBusiness,
  removeAccountsOf,
  setUpAccount,
  uniqueNumber,
  unusedNumber,
} from './financial-accounts.fixtures.js';

let pool: Pool;
let provider: OtsarHahayalScraperIngestionProvider;
let businessId: string;

const OTSAR_BANK = 14;
const ACCOUNT = uniqueNumber(9);
const BRANCH = 361;

const TRIGGER_TABLES = [
  'otsar_hahayal_ils_account_transactions',
  'otsar_hahayal_foreign_account_transactions',
] as const;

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
  provider = new OtsarHahayalScraperIngestionProvider(
    dbClient,
    createMockAuthContextProvider(),
    new ScraperAccountSetupProvider(dbClient, createMockAuthContextProvider()),
  );

  businessId = await createTestBusiness(pool, `Otsar HaHayal Ingestion ${uniqueNumber(6)}`);
  await setUpAccount(pool, {
    accountNumber: ACCOUNT,
    type: 'BANK_ACCOUNT',
    ownerId: businessId,
    bankNumber: OTSAR_BANK,
    branchNumber: BRANCH,
  });

  // Disable triggers so inserts don't cascade into charges/transactions,
  // which require financial_accounts and owner_id to be set up.
  for (const table of TRIGGER_TABLES) {
    await pool.query(`ALTER TABLE accounter_schema.${table} DISABLE TRIGGER ALL`);
  }
});

afterAll(async () => {
  // Each table is cleared before its tests, not after, so the last test's rows are still there.
  for (const table of TRIGGER_TABLES) await removeRows(table);
  if (businessId) await removeAccountsOf(pool, businessId);
  for (const table of TRIGGER_TABLES) {
    await pool.query(`ALTER TABLE accounter_schema.${table} ENABLE TRIGGER ALL`);
  }
  // Do NOT close db here — the shared pool is managed by vitest-global-setup teardown.
});

/**
 * The account column of each raw table this file writes to. Cleanup and counts are scoped to
 * this file's own accounts: other suites run in parallel against the same tables and commit rows
 * of their own (`rls-otsar-hahayal-scope.integration.test.ts` does), so emptying or counting the
 * whole table makes both suites flaky.
 */
const ACCOUNT_COLUMN = {
  otsar_hahayal_ils_account_transactions: 'account_number',
  otsar_hahayal_foreign_account_transactions: 'account',
} as const;

type RawTable = keyof typeof ACCOUNT_COLUMN;

async function removeRows(table: RawTable) {
  // DELETE, not TRUNCATE ... CASCADE: a truncate takes an ACCESS EXCLUSIVE lock on tables with FK
  // references (e.g. transactions_raw_list), which can deadlock with concurrent integration tests.
  await pool.query(
    `DELETE FROM accounter_schema.${table} WHERE ${ACCOUNT_COLUMN[table]} = $1`,
    [ACCOUNT],
  );
}

/** Rows stored under any of `accounts`: this file's account and any other the test uploaded. */
async function countRows(table: RawTable, accounts: number[]): Promise<number> {
  const { rows } = await pool.query<{ count: string }>(
    `SELECT count(*) FROM accounter_schema.${table} WHERE ${ACCOUNT_COLUMN[table]} = ANY($1)`,
    [accounts],
  );
  return Number(rows[0].count);
}

// ── Otsar HaHayal ILS ─────────────────────────────────────────────────────────

describe('uploadOtsarHahayalIlsTransactions', () => {
  beforeEach(() => removeRows('otsar_hahayal_ils_account_transactions'));

  const baseTx: OtsarHahayalIlsTransactionInput = {
    accountNumber: ACCOUNT,
    accountType: 0,
    branchNumber: BRANCH,
    actionCode: 0,
    bfbSource: '77',
    closingBalance: 9500,
    correspondentAccount: 0,
    correspondentAccountType: 0,
    correspondentBank: 0,
    correspondentBranch: 0,
    creditAmount: 500,
    customerName: 'Test Customer',
    dateOfBusinessDay: '2024-06-01T00:00:00.000Z',
    dateOfRegistration: '2024-06-01T00:00:00.000Z',
    debitAmount: 0,
    depositorId: 0,
    description: 'Test transaction',
    drillDownUrl: 'https://example.com',
    drillDownData: null,
    firstTransactionOfDay: true,
    lastTransactionOfDay: false,
    name: 'Test Name',
    openingBalance: 10000,
    operationSource: 'WEB',
    reference: 1001,
    salaryInd: 0,
    transactionSource: 'BANK',
    transactionReason: 'Payment',
  };

  it('inserts new ILS transactions', async () => {
    const result = await provider.uploadOtsarHahayalIlsTransactions([baseTx]);
    expect(result.inserted).toBe(1);
    expect(result.skipped).toBe(0);
    expect(result.insertedIds).toHaveLength(1);
  });

  it('skips duplicate ILS transactions (ON CONFLICT)', async () => {
    await provider.uploadOtsarHahayalIlsTransactions([baseTx]);
    const result = await provider.uploadOtsarHahayalIlsTransactions([baseTx]);
    expect(result.inserted).toBe(0);
    expect(result.skipped).toBe(1);
    expect(result.insertedIds).toHaveLength(0);
  });

  it('returns correct counts for mixed new and duplicate', async () => {
    await provider.uploadOtsarHahayalIlsTransactions([baseTx]);
    const newTx: OtsarHahayalIlsTransactionInput = {
      ...baseTx,
      reference: 1002,
      dateOfRegistration: '2024-06-02T00:00:00.000Z',
    };
    const result = await provider.uploadOtsarHahayalIlsTransactions([baseTx, newTx]);
    expect(result.inserted).toBe(1);
    expect(result.skipped).toBe(1);
  });

  it('returns empty result for empty input', async () => {
    const result = await provider.uploadOtsarHahayalIlsTransactions([]);
    expect(result).toEqual({
      inserted: 0,
      skipped: 0,
      insertedIds: [],
      changedTransactions: [],
      insertedTransactions: [],
    });
  });

  it('reports changed fields for existing row with updated data', async () => {
    await provider.uploadOtsarHahayalIlsTransactions([baseTx]);
    const modified: OtsarHahayalIlsTransactionInput = {
      ...baseTx,
      description: 'Updated description',
    };
    const result = await provider.uploadOtsarHahayalIlsTransactions([modified]);
    expect(result.skipped).toBe(1);
    expect(result.changedTransactions).toHaveLength(1);
    const changed = result.changedTransactions[0];
    expect(changed.changedFields.some(f => f.field === 'description')).toBe(true);
  });

  it('refuses an account that is not set up before storing anything, naming it', async () => {
    const missing = await unusedNumber(pool);
    const upload = provider.uploadOtsarHahayalIlsTransactions([
      baseTx,
      { ...baseTx, accountNumber: missing, reference: 1002 },
    ]);
    await expect(upload).rejects.toThrow(
      `Otsar HaHayal account ${OTSAR_BANK}-${BRANCH}-${missing} is not set up in Accounter`,
    );
    await expect(upload).rejects.toMatchObject({
      extensions: { code: 'ACCOUNT_NOT_SET_UP', accountNumbers: [String(missing)] },
    });
    expect(await countRows('otsar_hahayal_ils_account_transactions', [ACCOUNT, missing])).toBe(0);
  });

  it('refuses an account under another branch, naming the one set up', async () => {
    await expect(
      provider.uploadOtsarHahayalIlsTransactions([{ ...baseTx, branchNumber: 999 }]),
    ).rejects.toMatchObject({
      message: expect.stringContaining(
        `Otsar HaHayal account ${OTSAR_BANK}-999-${ACCOUNT} (set up as bank-branch ${OTSAR_BANK}-${BRANCH}) is set up in Accounter under a different bank or branch`,
      ),
      extensions: {
        accounts: [{ accountNumber: String(ACCOUNT), reason: 'BANK_BRANCH_MISMATCH' }],
      },
    });
  });

  it('refuses an account without bank details, of another type, or with no owner', async () => {
    const noDetails = await unusedNumber(pool);
    await setUpAccount(pool, { accountNumber: noDetails, type: 'BANK_ACCOUNT', ownerId: businessId });
    const card = await unusedNumber(pool);
    await setUpAccount(pool, { accountNumber: card, type: 'CREDIT_CARD', ownerId: businessId });
    const noOwner = await unusedNumber(pool);
    await setUpAccount(pool, {
      accountNumber: noOwner,
      type: 'BANK_ACCOUNT',
      ownerId: businessId,
      owner: null,
      bankNumber: OTSAR_BANK,
      branchNumber: BRANCH,
    });

    await expect(
      provider.uploadOtsarHahayalIlsTransactions([
        { ...baseTx, accountNumber: noDetails },
        { ...baseTx, accountNumber: card },
        { ...baseTx, accountNumber: noOwner },
      ]),
    ).rejects.toMatchObject({
      extensions: {
        accounts: [
          { accountNumber: String(noDetails), reason: 'NO_BANK_DETAILS' },
          { accountNumber: String(card), reason: 'NOT_SET_UP' },
          { accountNumber: String(noOwner), reason: 'NOT_SET_UP' },
        ],
      },
    });
  });
});

// ── Otsar HaHayal Foreign ─────────────────────────────────────────────────────

describe('uploadOtsarHahayalForeignTransactions', () => {
  beforeEach(() => removeRows('otsar_hahayal_foreign_account_transactions'));

  const baseTx: OtsarHahayalForeignTransactionInput = {
    account: ACCOUNT,
    branch: BRANCH,
    accountType: '106 פמח תאגידים',
    currency: 'USD',
    openingBalance: 14731.42,
    balance: 15231.42,
    valueDate: '2024-06-01',
    credit: 500,
    debit: 0,
    description: 'Wire transfer',
    sp: null,
    reference: 'REF-001',
    date: '2024-06-01',
    subTransactions: '[]',
  };

  it('inserts new foreign transactions', async () => {
    const result = await provider.uploadOtsarHahayalForeignTransactions([baseTx]);
    expect(result.inserted).toBe(1);
    expect(result.skipped).toBe(0);
    expect(result.insertedIds).toHaveLength(1);
  });

  it('skips duplicate foreign transactions (ON CONFLICT)', async () => {
    await provider.uploadOtsarHahayalForeignTransactions([baseTx]);
    const result = await provider.uploadOtsarHahayalForeignTransactions([baseTx]);
    expect(result.inserted).toBe(0);
    expect(result.skipped).toBe(1);
    expect(result.insertedIds).toHaveLength(0);
  });

  it('returns correct counts for mixed new and duplicate', async () => {
    await provider.uploadOtsarHahayalForeignTransactions([baseTx]);
    const newTx: OtsarHahayalForeignTransactionInput = {
      ...baseTx,
      reference: 'REF-002',
      date: '2024-06-02',
    };
    const result = await provider.uploadOtsarHahayalForeignTransactions([baseTx, newTx]);
    expect(result.inserted).toBe(1);
    expect(result.skipped).toBe(1);
  });

  it('returns empty result for empty input', async () => {
    const result = await provider.uploadOtsarHahayalForeignTransactions([]);
    expect(result).toEqual({
      inserted: 0,
      skipped: 0,
      insertedIds: [],
      changedTransactions: [],
      insertedTransactions: [],
    });
  });

  it('reports changed fields for existing row with updated data', async () => {
    await provider.uploadOtsarHahayalForeignTransactions([baseTx]);
    const modified: OtsarHahayalForeignTransactionInput = {
      ...baseTx,
      balance: 99999.99,
    };
    const result = await provider.uploadOtsarHahayalForeignTransactions([modified]);
    expect(result.skipped).toBe(1);
    expect(result.changedTransactions).toHaveLength(1);
    const changed = result.changedTransactions[0];
    expect(changed.changedFields.some(f => f.field === 'balance')).toBe(true);
  });

  it('refuses an account that is not set up, or under another branch, naming them', async () => {
    const missing = await unusedNumber(pool);
    const upload = provider.uploadOtsarHahayalForeignTransactions([
      { ...baseTx, account: missing },
      { ...baseTx, branch: 999, reference: 'REF-002' },
    ]);
    await expect(upload).rejects.toMatchObject({
      extensions: {
        code: 'ACCOUNT_NOT_SET_UP',
        accountNumbers: [String(missing), String(ACCOUNT)],
        accounts: [
          { accountNumber: String(missing), reason: 'NOT_SET_UP' },
          { accountNumber: String(ACCOUNT), reason: 'BANK_BRANCH_MISMATCH' },
        ],
      },
    });
    expect(await countRows('otsar_hahayal_foreign_account_transactions', [ACCOUNT, missing])).toBe(
      0,
    );
  });
});

// ── Otsar HaHayal credit card ─────────────────────────────────────────────────

describe('uploadOtsarHahayalCreditCardTransactions', () => {
  const baseTx = (maskedPan: string): OtsarHahayalCreditCardTransactionInput => ({
    resourceId: `card-resource-${maskedPan}`,
    maskedPan,
    cardType: 1,
    dealGroup: 'localDeals',
    date: '2024-06-01',
    chargeDate: '2024-07-02',
    name: 'Card merchant',
    dealAmount: 50,
    chargeAmount: 50,
    notes: '',
    walletType: 0,
    chargeCurrency: 'שקל חדש',
    dealCurrency: 'שקל חדש',
    counter: 0,
  });

  async function cardRowsOf(maskedPan: string): Promise<number> {
    const { rows } = await pool.query<{ count: string }>(
      `SELECT count(*) FROM accounter_schema.otsar_hahayal_creditcard_transactions WHERE masked_pan = $1`,
      [maskedPan],
    );
    return Number(rows[0].count);
  }

  it('refuses a card that is not set up before storing anything, naming it', async () => {
    const missing = String(await unusedNumber(pool, 4));
    await expect(
      provider.uploadOtsarHahayalCreditCardTransactions([baseTx(missing)]),
    ).rejects.toMatchObject({
      message: expect.stringContaining(
        `Otsar HaHayal card ending ${missing} is not set up in Accounter`,
      ),
      extensions: { code: 'ACCOUNT_NOT_SET_UP', accountNumbers: [missing] },
    });
    expect(await cardRowsOf(missing)).toBe(0);
  });

  it('does not take a bank account with the same number for the card', async () => {
    const number = String(await unusedNumber(pool, 4));
    await setUpAccount(pool, { accountNumber: number, type: 'BANK_ACCOUNT', ownerId: businessId });
    await expect(
      provider.uploadOtsarHahayalCreditCardTransactions([baseTx(number)]),
    ).rejects.toMatchObject({ extensions: { code: 'ACCOUNT_NOT_SET_UP' } });
    expect(await cardRowsOf(number)).toBe(0);
  });
});
