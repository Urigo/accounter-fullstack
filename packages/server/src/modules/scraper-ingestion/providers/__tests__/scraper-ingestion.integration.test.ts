import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectTestDb, closeTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { createTriggerlessPool } from '../../../../__tests__/helpers/triggerless-pool.js';
import type {
  CalTransactionInput,
  DiscountTransactionInput,
  MaxTransactionInput,
} from '../../../../__generated__/types.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { FiatExchangeProvider } from '../../../exchange-rates/providers/fiat-exchange.provider.js';
import { ScraperAccountSetupProvider } from '../account-setup.provider.js';
import { ScraperIngestionProvider } from '../scraper-ingestion.provider.js';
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
let provider: ScraperIngestionProvider;
/** The same on `triggerlessPool`, for the uploads of raw rows. */
let rawProvider: ScraperIngestionProvider;
let businessId: string;

const RUN = uniqueNumber(6);
const CAL_CARD = uniqueNumber(9);
const DISCOUNT_ACCOUNT = `DISC-${RUN}-1`;
const DISCOUNT_ACCOUNT_2 = `DISC-${RUN}-2`;
// `short_card_number` is varchar(4).
const MAX_CARD = String(uniqueNumber(4));

/**
 * This file's rows of each raw table, by the ids that its uploads carry. Cleanup and counts are
 * scoped to them: other suites run in parallel against the same tables and commit rows of their
 * own, so emptying or counting the whole table makes both suites flaky.
 */
const OWN_ROWS = {
  cal_creditcard_transactions: "trn_int_id LIKE 'CAL-TXN-%'",
  bank_discount_transactions: "urn LIKE 'DISCOUNT-URN-%'",
  max_creditcard_transactions: "uid LIKE 'MAX-UID-%'",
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
          email: '',
          roleId: 'admin',
          permissions: [],
          emailVerified: true,
          permissionsVersion: 0,
        },
      }),
  } as unknown as AuthContextProvider;
}

function createProvider(connections: Pool): ScraperIngestionProvider {
  const dbProvider = new DBProvider(connections);
  const dbClient = new TenantAwareDBClient(dbProvider, createMockAuthContextProvider());
  const fiatExchangeProvider = new FiatExchangeProvider(dbProvider);
  // Stub the DataLoader so it returns null for any date (no pre-existing rates in test DB)
  fiatExchangeProvider.getExchangeRatesByDatesLoader = {
    loadMany: async (dates: readonly TimelessDateString[]) => dates.map(() => null),
    clearAll: () => {},
  } as unknown as typeof fiatExchangeProvider.getExchangeRatesByDatesLoader;
  return new ScraperIngestionProvider(
    dbClient,
    fiatExchangeProvider,
    new ScraperAccountSetupProvider(dbClient, createMockAuthContextProvider()),
  );
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  triggerlessPool = createTriggerlessPool();
  provider = createProvider(pool);
  rawProvider = createProvider(triggerlessPool);

  businessId = await createTestBusiness(pool, `Scraper Ingestion ${RUN}`);
  await setUpAccount(pool, { accountNumber: CAL_CARD, type: 'CREDIT_CARD', ownerId: businessId });
  for (const accountNumber of [DISCOUNT_ACCOUNT, DISCOUNT_ACCOUNT_2]) {
    await setUpAccount(pool, {
      accountNumber,
      type: 'BANK_ACCOUNT',
      ownerId: businessId,
      bankNumber: 11,
      branchNumber: 1,
    });
  }
  await setUpAccount(pool, { accountNumber: MAX_CARD, type: 'CREDIT_CARD', ownerId: businessId });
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

// ── Cal ───────────────────────────────────────────────────────────────────────

describe('uploadCalTransactions', () => {
  beforeEach(() => removeRows('cal_creditcard_transactions'));

  const baseTx: CalTransactionInput = {
    trnIntId: 'CAL-TXN-001',
    card: CAL_CARD,
    merchantName: 'Cal Store',
    trnAmt: '150.00',
    trnCurrencySymbol: 'ILS',
    debCrdCurrencySymbol: 'ILS',
  };

  it('inserts new cal transactions', async () => {
    const result = await rawProvider.uploadCalTransactions([baseTx]);
    expect(result.inserted).toBe(1);
    expect(result.skipped).toBe(0);
  });

  it('skips duplicate cal transactions by trnIntId', async () => {
    await rawProvider.uploadCalTransactions([baseTx]);
    const result = await rawProvider.uploadCalTransactions([baseTx]);
    expect(result.inserted).toBe(0);
    expect(result.skipped).toBe(1);
  });

  it('reports what the bank changed in a stored transaction', async () => {
    const first = await rawProvider.uploadCalTransactions([baseTx]);
    const again = await rawProvider.uploadCalTransactions([
      { ...baseTx, merchantName: 'Cal Store Ltd', trnAmt: '150' },
    ]);
    expect(again).toMatchObject({ inserted: 0, skipped: 1 });
    expect(again.changedTransactions).toEqual([
      {
        id: first.insertedIds[0],
        changedFields: [{ field: 'merchant_name', oldValue: 'Cal Store', newValue: 'Cal Store Ltd' }],
      },
    ]);
  });

  it('inserts two transactions with different trnIntId', async () => {
    const tx2: CalTransactionInput = { ...baseTx, trnIntId: 'CAL-TXN-002' };
    const result = await rawProvider.uploadCalTransactions([baseTx, tx2]);
    expect(result.inserted).toBe(2);
    expect(result.skipped).toBe(0);
  });

  it('refuses a card that is not set up before storing anything, naming it', async () => {
    const missing = await unusedNumber(pool);
    const upload = rawProvider.uploadCalTransactions([
      baseTx,
      { ...baseTx, trnIntId: 'CAL-TXN-003', card: missing },
    ]);
    await expect(upload).rejects.toThrow(`Cal card ending ${missing} is not set up in Accounter`);
    await expect(upload).rejects.toMatchObject({
      extensions: { code: 'ACCOUNT_NOT_SET_UP', accountNumbers: [String(missing)], accountType: 'CREDIT_CARD' },
    });
    expect(await countRows('cal_creditcard_transactions')).toBe(0);
  });

  it('takes an account of any type, as the trigger does', async () => {
    const card = uniqueNumber(9);
    await setUpAccount(pool, { accountNumber: card, type: 'BANK_ACCOUNT', ownerId: businessId });
    const result = await rawProvider.uploadCalTransactions([{ ...baseTx, card }]);
    expect(result.inserted).toBe(1);
  });
});

// ── Discount ──────────────────────────────────────────────────────────────────

describe('uploadDiscountTransactions', () => {
  beforeEach(() => removeRows('bank_discount_transactions'));

  const baseTx: DiscountTransactionInput = {
    urn: 'DISCOUNT-URN-001',
    accountNumber: DISCOUNT_ACCOUNT,
    operationDate: '2024-01-15',
    operationAmount: '300.00',
    operationDescription: 'Transfer',
  };

  it('inserts new discount transactions', async () => {
    const result = await rawProvider.uploadDiscountTransactions([baseTx]);
    expect(result.inserted).toBe(1);
    expect(result.skipped).toBe(0);
  });

  it('skips duplicate discount transactions by urn + accountNumber', async () => {
    await rawProvider.uploadDiscountTransactions([baseTx]);
    const result = await rawProvider.uploadDiscountTransactions([baseTx]);
    expect(result.inserted).toBe(0);
    expect(result.skipped).toBe(1);
  });

  it('reports what the bank changed in a stored transaction', async () => {
    const first = await rawProvider.uploadDiscountTransactions([baseTx]);
    const again = await rawProvider.uploadDiscountTransactions([
      { ...baseTx, operationDescription: 'Transfer to supplier' },
    ]);
    expect(again.changedTransactions).toEqual([
      {
        id: first.insertedIds[0],
        changedFields: [
          {
            field: 'operation_description',
            oldValue: 'Transfer',
            newValue: 'Transfer to supplier',
          },
        ],
      },
    ]);
  });

  it('inserts same urn with different accountNumber', async () => {
    const tx2: DiscountTransactionInput = { ...baseTx, accountNumber: DISCOUNT_ACCOUNT_2 };
    const result = await rawProvider.uploadDiscountTransactions([baseTx, tx2]);
    expect(result.inserted).toBe(2);
    expect(result.skipped).toBe(0);
  });

  it('refuses an account that is not set up before storing anything, naming it', async () => {
    const missing = `DISC-${RUN}-missing`;
    const upload = rawProvider.uploadDiscountTransactions([
      baseTx,
      { ...baseTx, accountNumber: missing },
    ]);
    await expect(upload).rejects.toThrow(`Discount account ${missing} is not set up in Accounter`);
    await expect(upload).rejects.toMatchObject({
      extensions: {
        code: 'ACCOUNT_NOT_SET_UP',
        accountNumbers: [missing],
        accounts: [{ accountNumber: missing, bankNumber: 11, reason: 'NOT_SET_UP' }],
      },
    });
    expect(await countRows('bank_discount_transactions')).toBe(0);
  });

  it('refuses an account without bank details', async () => {
    const accountNumber = `DISC-${RUN}-no-details`;
    await setUpAccount(pool, { accountNumber, type: 'BANK_ACCOUNT', ownerId: businessId });
    await expect(
      rawProvider.uploadDiscountTransactions([{ ...baseTx, accountNumber }]),
    ).rejects.toMatchObject({
      message: expect.stringContaining('is set up in Accounter without bank details'),
      extensions: { accounts: [{ accountNumber, reason: 'NO_BANK_DETAILS' }] },
    });
  });

  it('refuses an account set up at another bank, and takes any branch at Discount', async () => {
    const elsewhere = `DISC-${RUN}-poalim`;
    await setUpAccount(pool, {
      accountNumber: elsewhere,
      type: 'BANK_ACCOUNT',
      ownerId: businessId,
      bankNumber: 12,
      branchNumber: 600,
    });
    await expect(
      rawProvider.uploadDiscountTransactions([{ ...baseTx, accountNumber: elsewhere }]),
    ).rejects.toMatchObject({
      message: expect.stringContaining('(set up as bank-branch 12-600)'),
      extensions: { accounts: [{ accountNumber: elsewhere, reason: 'BANK_BRANCH_MISMATCH' }] },
    });

    const otherBranch = `DISC-${RUN}-branch`;
    await setUpAccount(pool, {
      accountNumber: otherBranch,
      type: 'BANK_ACCOUNT',
      ownerId: businessId,
      bankNumber: 11,
      branchNumber: 999,
    });
    const result = await rawProvider.uploadDiscountTransactions([
      { ...baseTx, accountNumber: otherBranch },
    ]);
    expect(result.inserted).toBe(1);
  });
});

// ── Max ───────────────────────────────────────────────────────────────────────

describe('uploadMaxTransactions', () => {
  beforeEach(() => removeRows('max_creditcard_transactions'));

  const baseTx: MaxTransactionInput = {
    uid: 'MAX-UID-001',
    merchantName: 'Max Store',
    merchant: 'Max Store',
    shortCardNumber: MAX_CARD,
    originalAmount: 400.00,
    originalCurrency: 'ILS',
    purchaseDate: '2024-01-15',
    paymentDate: '2024-02-15',
    cardIndex: 1,
    categoryId: 100,
    planName: 'regular',
    planTypeId: 1,
    actualPaymentAmount: '400.00',
    arn: 'ARN-001',
    comments: '',
    dealDataAcq: '',
    dealDataAdjustmentType: 0,
    dealDataAmount: 400.00,
    dealDataAmountIls: 400.00,
    dealDataAmountLeft: 0,
    dealDataArn: 'ARN-001',
    dealDataAuthorizationNumber: '000000',
    dealDataCommissionVat: 0,
    dealDataExchangeDirect: 'N',
    dealDataExchangeRate: 1,
    dealDataInterestAmount: 0,
    dealDataIsAllowedSpreadWithBenefit: false,
    dealDataIssuerCurrency: 'ILS',
    dealDataPlan: 0,
    dealDataPosEntryEmv: 0,
    dealDataProcessingDate: '2024-01-15',
    dealDataRefNbr: 'REF001',
    dealDataShowCancelDebit: false,
    dealDataShowSpread: false,
    dealDataShowSpreadBenefitButton: false,
    dealDataShowSpreadButton: false,
    dealDataShowSpreadForLeumi: false,
    dealDataTdmCardToken: '',
    dealDataTdmTransactionType: 0,
    dealDataTransactionType: 0,
    dealDataTxnCode: 0,
    dealDataUserName: '',
    dealDataWithdrawalCommissionAmount: '0',
    ethocaInd: false,
    isRegisterCh: false,
    isSpreadingAutorizationAllowed: false,
    issuerId: 0,
    merchantMaxPhone: false,
    merchantNumber: '0',
    merchantPhone: '',
    merchantTaxId: '',
    promotionClub: '',
    refIndex: 0,
    runtimeReferenceInternalId: '',
    runtimeReferenceType: 0,
    spreadTransactionByCampainInd: false,
    tableType: 0,
    userIndex: 0,
  };

  it('inserts new max transactions', async () => {
    const result = await rawProvider.uploadMaxTransactions([baseTx]);
    expect(result.inserted).toBe(1);
    expect(result.skipped).toBe(0);
  });

  it('skips duplicate max transactions by uid', async () => {
    await rawProvider.uploadMaxTransactions([baseTx]);
    const result = await rawProvider.uploadMaxTransactions([baseTx]);
    expect(result.inserted).toBe(0);
    expect(result.skipped).toBe(1);
  });

  it('reports a restated amount, which Max stores as a new row, against the stored one', async () => {
    const first = await rawProvider.uploadMaxTransactions([baseTx]);
    const again = await rawProvider.uploadMaxTransactions([
      { ...baseTx, originalAmount: 420, actualPaymentAmount: '420.00' },
    ]);
    expect(again.inserted).toBe(1);
    expect(again.changedTransactions).toEqual([
      {
        id: first.insertedIds[0],
        changedFields: expect.arrayContaining([
          { field: 'actual_payment_amount', oldValue: '400', newValue: '420.00' },
          { field: 'original_amount', oldValue: '400', newValue: '420' },
        ]),
      },
    ]);
  });

  it('does not take a later installment of a deal for a change of the first', async () => {
    await rawProvider.uploadMaxTransactions([baseTx]);
    const next = await rawProvider.uploadMaxTransactions([{ ...baseTx, paymentDate: '2024-03-15' }]);
    expect(next).toMatchObject({ inserted: 1, changedTransactions: [] });
  });

  it('refuses a card that is not set up, or missing, before storing anything', async () => {
    const missing = String(await unusedNumber(pool, 4));
    const upload = rawProvider.uploadMaxTransactions([
      baseTx,
      { ...baseTx, uid: 'MAX-UID-002', shortCardNumber: missing },
      { ...baseTx, uid: 'MAX-UID-003', shortCardNumber: null },
    ]);
    await expect(upload).rejects.toThrow(
      `Max cards ending ${missing}, (no account number) are not set up in Accounter`,
    );
    await expect(upload).rejects.toMatchObject({
      extensions: { code: 'ACCOUNT_NOT_SET_UP', accountNumbers: [missing] },
    });
    expect(await countRows('max_creditcard_transactions')).toBe(0);
  });
});

// ── Currency Rates ────────────────────────────────────────────────────────────

describe('uploadCurrencyRates', () => {
  // `fiat_exchange_rates` is global and other suites run concurrently against it (the exchange-rates
  // sync and provider tests): only clear the dates this suite writes.
  beforeEach(() =>
    pool.query(
      `DELETE FROM accounter_schema.fiat_exchange_rates WHERE exchange_date IN ('2024-01-15', '2024-01-16')`,
    ),
  );
  afterAll(() =>
    pool.query(
      `DELETE FROM accounter_schema.fiat_exchange_rate_revisions WHERE exchange_date IN ('2024-01-15', '2024-01-16')`,
    ),
  );

  const baseRate = {
    exchangeDate: '2024-01-15' as const,
    usd: 3.712,
    eur: 4.01,
    gbp: 4.65,
  };

  it('inserts new currency rates, one row per currency', async () => {
    const result = await provider.uploadCurrencyRates([baseRate]);
    expect(result.inserted).toBe(1);
    expect(result.skipped).toBe(0);
    expect(result.insertedTransactions).toEqual([
      expect.objectContaining({ id: '2024-01-15', description: 'EUR=4.01, GBP=4.65, USD=3.712' }),
    ]);
    const { rows } = await pool.query(
      `SELECT currency, rate, source FROM accounter_schema.fiat_exchange_rates
       WHERE exchange_date = '2024-01-15' ORDER BY currency`,
    );
    expect(rows).toEqual([
      { currency: 'EUR', rate: '4.01', source: 'UPLOAD' },
      { currency: 'GBP', rate: '4.65', source: 'UPLOAD' },
      { currency: 'USD', rate: '3.712', source: 'UPLOAD' },
    ]);
  });

  it('skips duplicate currency rates by exchangeDate', async () => {
    await provider.uploadCurrencyRates([baseRate]);
    const result = await provider.uploadCurrencyRates([baseRate]);
    expect(result.inserted).toBe(0);
    expect(result.skipped).toBe(1);
  });

  it('inserts rates for different dates', async () => {
    const rate2 = { ...baseRate, exchangeDate: '2024-01-16' as const, usd: 3.72 };
    const result = await provider.uploadCurrencyRates([baseRate, rate2]);
    expect(result.inserted).toBe(2);
    expect(result.skipped).toBe(0);
  });

  it('returns empty result for empty input', async () => {
    const result = await provider.uploadCurrencyRates([]);
    expect(result).toEqual({ inserted: 0, skipped: 0, insertedIds: [], changedTransactions: [], insertedTransactions: [] });
  });
});
