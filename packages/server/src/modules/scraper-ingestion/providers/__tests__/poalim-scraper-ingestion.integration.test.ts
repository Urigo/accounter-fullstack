import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectTestDb, closeTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import type {
  PoalimDepositTaxEventInput,
  IsracardTransactionInput,
  PoalimForeignTransactionInput,
  PoalimIlsTransactionInput,
  PoalimSecurityInput,
  PoalimSecurityTransactionInput,
  PoalimSwiftTransactionInput,
} from '../../../../__generated__/types.js';
import { Currency } from '../../../../shared/enums.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { BusinessesProvider } from '../../../financial-entities/providers/businesses.provider.js';
import { FinancialEntitiesProvider } from '../../../financial-entities/providers/financial-entities.provider.js';
import { TaxCategoriesProvider } from '../../../financial-entities/providers/tax-categories.provider.js';
import { SecurityExecutionChargesProvider } from '../../../foreign-securities/providers/security-execution-charges.provider.js';
import { SecurityBusinessesProvider } from '../../../foreign-securities/providers/security-businesses.provider.js';
import { TransferOrdersProvider } from '../../../transactions/providers/transfer-orders.provider.js';
import { ScraperAccountSetupProvider } from '../account-setup.provider.js';
import { PoalimScraperIngestionProvider } from '../poalim-scraper-ingestion.provider.js';
import { removeAccountsOf, setUpAccount, unusedNumber } from './financial-accounts.fixtures.js';

let pool: Pool;
let provider: PoalimScraperIngestionProvider;

const TRIGGER_TABLES = [
  'poalim_ils_account_transactions',
  'poalim_foreign_account_transactions',
  'poalim_swift_account_transactions',
];

// poalim_securities and poalim_securities_transactions carry a real owner_id FK, so the tenant this suite acts as
// must exist in accounter_schema.businesses. Seeded in beforeAll, removed in afterAll.
const TEST_OWNER_ID = '00000000-0000-0000-0000-0000000005ec';

function createMockAuthContextProvider(): AuthContextProvider {
  return {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'apiKey' as const,
        token: 'test-token',
        tenant: { businessId: TEST_OWNER_ID },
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
  const authContextProvider = createMockAuthContextProvider();
  const dbClient = new TenantAwareDBClient(dbProvider, authContextProvider);
  // The securities upload creates a business per ingested ISIN. The tenant here has no
  // admin context, so it is stubbed with the little of it that path reads.
  const adminContextProvider = {
    getVerifiedAdminContext: () =>
      Promise.resolve({
        ownerId: TEST_OWNER_ID,
        locality: 'ISR',
        foreignSecurities: {
          foreignSecuritiesBusinessId: null,
          foreignSecuritiesFeesCategoryId: null,
        },
      }),
  } as unknown as AdminContextProvider;
  const businessesProvider = new BusinessesProvider(dbClient, adminContextProvider);
  const taxCategoriesProvider = new TaxCategoriesProvider(dbClient, adminContextProvider);
  provider = new PoalimScraperIngestionProvider(
    dbClient,
    authContextProvider,
    adminContextProvider,
    new SecurityBusinessesProvider(
      dbClient,
      adminContextProvider,
      new FinancialEntitiesProvider(
        dbClient,
        businessesProvider,
        {} as never,
        taxCategoriesProvider,
      ),
      businessesProvider,
      taxCategoriesProvider,
    ),
    // Charges for stock distributions are covered by security-execution-charges.integration.test.ts
    { ensureDistributionCharges: () => Promise.resolve([]) } as unknown as SecurityExecutionChargesProvider,
    new ScraperAccountSetupProvider(dbClient, authContextProvider),
    new TransferOrdersProvider(dbClient),
  );

  // poalim_securities.owner_id is a real FK, so the acting tenant must exist.
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name)
     VALUES ($1, 'poalim-ingestion-test-owner')
     ON CONFLICT (id) DO NOTHING`,
    [TEST_OWNER_ID],
  );
  await pool.query(
    `INSERT INTO accounter_schema.businesses (id, owner_id)
     VALUES ($1, $1)
     ON CONFLICT (id) DO NOTHING`,
    [TEST_OWNER_ID],
  );
  // The account the ILS, foreign and SWIFT uploads name: every upload checks it is set up.
  await removeAccountsOf(pool, TEST_OWNER_ID);
  await setUpAccount(pool, {
    accountNumber: 100000,
    type: 'BANK_ACCOUNT',
    ownerId: TEST_OWNER_ID,
    bankNumber: 12,
    branchNumber: 600,
  });

  // Disable triggers so inserts don't cascade into charges/transactions,
  // which require financial_accounts and owner_id to be set up.
  for (const table of TRIGGER_TABLES) {
    await pool.query(`ALTER TABLE accounter_schema.${table} DISABLE TRIGGER ALL`);
  }
});

afterAll(async () => {
  for (const table of TRIGGER_TABLES) {
    await pool.query(`ALTER TABLE accounter_schema.${table} ENABLE TRIGGER ALL`);
  }
  // The securities upload creates a business per ingested ISIN; the owner FKs are NO ACTION,
  // so those have to go before the tenant they belong to.
  await pool.query(
    'DELETE FROM accounter_schema.businesses WHERE owner_id = $1 AND id <> $1',
    [TEST_OWNER_ID],
  );
  await pool.query(
    'DELETE FROM accounter_schema.financial_entities WHERE owner_id = $1 AND id <> $1',
    [TEST_OWNER_ID],
  );
  await removeAccountsOf(pool, TEST_OWNER_ID);
  // Drop the seeded tenant; poalim_securities* rows cascade with it.
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [TEST_OWNER_ID]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [
    TEST_OWNER_ID,
  ]);
  // Do NOT close db here — the shared pool is managed by vitest-global-setup teardown.
  // Closing it here destroys the pool for all other concurrently-running integration test suites.
});

// ── Helpers ────────────────────────────────────────────────────────────────────

async function truncate(table: string) {
  // Use DELETE instead of TRUNCATE CASCADE to avoid acquiring ACCESS EXCLUSIVE locks on
  // tables with FK references (e.g. transactions_raw_list), which deadlocks with
  // concurrently-running integration tests. Triggers are disabled in beforeAll so
  // no dependent rows exist in other tables.
  await pool.query(`DELETE FROM accounter_schema.${table}`);
}

/**
 * The poalim_securities* tables are also written by the foreign-securities suite, which runs
 * concurrently — an unqualified DELETE there wipes its fixtures mid-test (and vice versa).
 * Everything this suite inserts belongs to TEST_OWNER_ID, so scoping the cleanup is enough.
 */
async function truncateOwned(table: string) {
  await pool.query(`DELETE FROM accounter_schema.${table} WHERE owner_id = $1`, [TEST_OWNER_ID]);
}

// ── Poalim ILS ────────────────────────────────────────────────────────────────

describe('uploadPoalimIlsTransactions', () => {
  beforeEach(() => truncate('poalim_ils_account_transactions'));

  const baseTx: PoalimIlsTransactionInput = {
    eventDate: '2024-01-15',
    formattedEventDate: '15/01/2024',
    serialNumber: 1,
    activityTypeCode: 1,
    activityDescription: 'Test txn',
    textCode: 0,
    referenceNumber: '1001',
    referenceCatenatedNumber: 0,
    valueDate: '2024-01-15',
    formattedValueDate: '15/01/2024',
    eventAmount: 500.00,
    eventActivityTypeCode: 1,
    currentBalance: 10000.00,
    internalLinkCode: 0,
    originalEventCreateDate: 0,
    transactionType: 'NORMAL',
    dataGroupCode: 0,
    expandedEventDate: '20240115',
    executingBranchNumber: 600,
    eventId: '1',
    differentDateIndication: 'N',
    tableNumber: 0,
    recordNumber: 0,
    contraBankNumber: 0,
    contraBranchNumber: 0,
    contraAccountNumber: 0,
    contraAccountTypeCode: 0,
    marketingOfferContext: 0 as unknown as boolean,
    commentExistenceSwitch: 0 as unknown as boolean,
    fieldDescDisplaySwitch: 0 as unknown as boolean,
    bankNumber: 12,
    branchNumber: 600,
    accountNumber: 100000,
  };

  it('inserts new transactions', async () => {
    const result = await provider.uploadPoalimIlsTransactions([baseTx]);
    expect(result.inserted).toBe(1);
    expect(result.skipped).toBe(0);
    expect(result.insertedIds).toHaveLength(1);
  });

  it('skips duplicate transactions (ON CONFLICT)', async () => {
    await provider.uploadPoalimIlsTransactions([baseTx]);
    const result = await provider.uploadPoalimIlsTransactions([baseTx]);
    expect(result.inserted).toBe(0);
    expect(result.skipped).toBe(1);
    expect(result.insertedIds).toHaveLength(0);
  });

  it('returns correct counts for mixed new and duplicate', async () => {
    await provider.uploadPoalimIlsTransactions([baseTx]);
    const newTx: PoalimIlsTransactionInput = { ...baseTx, serialNumber: 2, referenceNumber: '1002' };
    const result = await provider.uploadPoalimIlsTransactions([baseTx, newTx]);
    expect(result.inserted).toBe(1);
    expect(result.skipped).toBe(1);
  });

  it('returns empty result for empty input', async () => {
    const result = await provider.uploadPoalimIlsTransactions([]);
    expect(result).toEqual({ inserted: 0, skipped: 0, insertedIds: [], changedTransactions: [], insertedTransactions: [] });
  });

  it('refuses an account that is not set up before storing anything, naming it', async () => {
    const missing = await unusedNumber(pool);
    const upload = provider.uploadPoalimIlsTransactions([
      baseTx,
      { ...baseTx, accountNumber: missing, serialNumber: 2 },
    ]);
    await expect(upload).rejects.toThrow(
      `Poalim account 12-600-${missing} is not set up in Accounter`,
    );
    await expect(upload).rejects.toMatchObject({
      extensions: {
        code: 'ACCOUNT_NOT_SET_UP',
        accountNumbers: [String(missing)],
        accounts: [
          { accountNumber: String(missing), bankNumber: 12, branchNumber: 600, reason: 'NOT_SET_UP' },
        ],
      },
    });
    const { rowCount } = await pool.query(
      'SELECT 1 FROM accounter_schema.poalim_ils_account_transactions',
    );
    expect(rowCount).toBe(0);
  });

  it('refuses an account that arrives under a branch it is not set up with', async () => {
    const accountNumber = await unusedNumber(pool);
    await setUpAccount(pool, {
      accountNumber,
      type: 'BANK_ACCOUNT',
      ownerId: TEST_OWNER_ID,
      bankNumber: 12,
      branchNumber: 600,
    });
    await expect(
      provider.uploadPoalimIlsTransactions([
        { ...baseTx, accountNumber },
        { ...baseTx, accountNumber, branchNumber: 615, serialNumber: 2 },
      ]),
    ).rejects.toMatchObject({
      message: expect.stringContaining(
        `Poalim account 12-615-${accountNumber} (set up as bank-branch 12-600) is set up in Accounter under a different bank or branch`,
      ),
      extensions: {
        accounts: [{ accountNumber: String(accountNumber), branchNumber: 615, reason: 'BANK_BRANCH_MISMATCH' }],
      },
    });
  });

  it('takes an account of any type, as the trigger does', async () => {
    const accountNumber = await unusedNumber(pool);
    await setUpAccount(pool, {
      accountNumber,
      type: 'BANK_DEPOSIT_ACCOUNT',
      ownerId: TEST_OWNER_ID,
      bankNumber: 12,
      branchNumber: 600,
    });
    const result = await provider.uploadPoalimIlsTransactions([{ ...baseTx, accountNumber }]);
    expect(result.inserted).toBe(1);
  });
});

// ── Poalim Foreign ────────────────────────────────────────────────────────────

describe('uploadPoalimForeignTransactions', () => {
  beforeEach(() => truncate('poalim_foreign_account_transactions'));

  const baseTx: PoalimForeignTransactionInput = {
    executingDate: '2024-01-15',
    formattedExecutingDate: '15/01/2024',
    valueDate: '2024-01-15',
    formattedValueDate: '15/01/2024',
    originalSystemId: 0,
    activityDescription: 'FX transfer',
    eventAmount: 1000.00,
    currency: Currency.Usd,
    currentBalance: 5000.00,
    referenceCatenatedNumber: 0,
    referenceNumber: '7001',
    currencyRate: 3.71,
    rateFixingCode: 0,
    contraCurrencyCode: 0,
    eventActivityTypeCode: 1,
    transactionType: 'NORMAL',
    rateFixingShortDescription: '',
    currencyLongDescription: 'US Dollar',
    activityTypeCode: 1,
    eventNumber: 1,
    validityDate: '2024-01-15',
    commentExistenceSwitch: 0 as unknown as boolean,
    contraBankNumber: 0,
    contraBranchNumber: 0,
    contraAccountNumber: 0,
    originalEventKey: 0 as unknown as boolean,
    dataGroupCode: 0 as unknown as boolean,
    rateFixingDescription: '',
    currencySwiftCode: 'USD',
    bankNumber: 12,
    branchNumber: 600,
    accountNumber: 100000,
  };

  it('inserts new foreign transactions', async () => {
    const result = await provider.uploadPoalimForeignTransactions([baseTx]);
    expect(result.inserted).toBe(1);
    expect(result.skipped).toBe(0);
  });

  it('skips duplicate foreign transactions', async () => {
    await provider.uploadPoalimForeignTransactions([baseTx]);
    const result = await provider.uploadPoalimForeignTransactions([baseTx]);
    expect(result.inserted).toBe(0);
    expect(result.skipped).toBe(1);
  });

  it('refuses an account without bank details before storing anything', async () => {
    const accountNumber = await unusedNumber(pool);
    await setUpAccount(pool, { accountNumber, type: 'BANK_ACCOUNT', ownerId: TEST_OWNER_ID });
    await expect(
      provider.uploadPoalimForeignTransactions([baseTx, { ...baseTx, accountNumber }]),
    ).rejects.toMatchObject({
      message: expect.stringContaining(
        `Poalim account 12-600-${accountNumber} is set up in Accounter without bank details`,
      ),
      extensions: { accounts: [{ accountNumber: String(accountNumber), reason: 'NO_BANK_DETAILS' }] },
    });
    const { rowCount } = await pool.query(
      'SELECT 1 FROM accounter_schema.poalim_foreign_account_transactions',
    );
    expect(rowCount).toBe(0);
  });
});

// ── Poalim Swift ──────────────────────────────────────────────────────────────

describe('uploadPoalimSwiftTransactions', () => {
  beforeEach(() => truncate('poalim_swift_account_transactions'));

  const baseSwift: PoalimSwiftTransactionInput = {
    transferCatenatedId: 'SWIFT-001',
    accountNumber: 100000,
    branchNumber: 600,
    bankNumber: 12,
    startDate: '20240115',
    amount: 5000.00,
    currencyCodeCatenatedKey: 'USD',
  };

  it('inserts new swift transactions', async () => {
    const result = await provider.uploadPoalimSwiftTransactions([baseSwift]);
    expect(result.inserted).toBe(1);
    expect(result.skipped).toBe(0);
  });

  it('skips duplicate swift transactions by transferCatenatedId', async () => {
    await provider.uploadPoalimSwiftTransactions([baseSwift]);
    const result = await provider.uploadPoalimSwiftTransactions([baseSwift]);
    expect(result.inserted).toBe(0);
    expect(result.skipped).toBe(1);
  });

  it('follows the bank status and codes, and keeps the new beneficiary address next to the old', async () => {
    // Synthetic values only
    const sent = {
      ...baseSwift,
      transferCatenatedId: 'SWIFT-REFRESH',
      swiftStatusCode: '0W',
      swiftStatusDesc: 'Pending',
      dataOriginCode: '1',
      beneficiaryEnglishStreetName: '1 OLD STREET',
      beneficiaryEnglishCityName: 'OLDTOWN 12345',
      beneficiaryEnglishCountryName: 'EXAMPLELAND',
    };
    await provider.uploadPoalimSwiftTransactions([sent]);

    const restated = {
      ...sent,
      swiftStatusCode: '0Y',
      swiftStatusDesc: 'Executed',
      dataOriginCode: '2',
      documentTypeCode: 2,
      beneficiaryEnglishStreetName: '2 NEW AVENUE',
      beneficiaryEnglishCityName: 'NEWTOWN 67890',
    };
    const first = await provider.uploadPoalimSwiftTransactions([restated]);
    expect(first.changedTransactions).toHaveLength(1);

    const { rows } = await pool.query(
      `SELECT swift_status_code, swift_status_desc, data_origin_code, document_type_code,
              beneficiary_english_street_name, beneficiary_english_city_name,
              beneficiary_english_country_name, latest_beneficiary_english_street_name,
              latest_beneficiary_english_city_name, latest_beneficiary_english_country_name,
              latest_beneficiary_address_seen_at
       FROM accounter_schema.poalim_swift_account_transactions
       WHERE transfer_catenated_id = $1`,
      ['SWIFT-REFRESH'],
    );
    expect(rows[0]).toMatchObject({
      swift_status_code: '0Y',
      swift_status_desc: 'Executed',
      data_origin_code: '2',
      document_type_code: 2,
      beneficiary_english_street_name: '1 OLD STREET',
      beneficiary_english_city_name: 'OLDTOWN 12345',
      beneficiary_english_country_name: 'EXAMPLELAND',
      latest_beneficiary_english_street_name: '2 NEW AVENUE',
      latest_beneficiary_english_city_name: 'NEWTOWN 67890',
      latest_beneficiary_english_country_name: 'EXAMPLELAND',
    });
    expect(rows[0].latest_beneficiary_address_seen_at).toBeInstanceOf(Date);

    // Once stored, the same restatement is no longer a change
    const second = await provider.uploadPoalimSwiftTransactions([restated]);
    expect(second.changedTransactions).toEqual([]);
  });

  it('stores and reports a new data origin code', async () => {
    const sent = { ...baseSwift, transferCatenatedId: 'SWIFT-ORIGIN', dataOriginCode: '1' };
    await provider.uploadPoalimSwiftTransactions([sent]);

    const moved = await provider.uploadPoalimSwiftTransactions([{ ...sent, dataOriginCode: '2' }]);
    expect(moved.changedTransactions.flatMap(c => c.changedFields)).toEqual([
      { field: 'data_origin_code', oldValue: '1', newValue: '2' },
    ]);

    const { rows } = await pool.query(
      `SELECT data_origin_code FROM accounter_schema.poalim_swift_account_transactions
       WHERE transfer_catenated_id = $1`,
      ['SWIFT-ORIGIN'],
    );
    expect(rows[0].data_origin_code).toBe('2');
  });

  it('refuses a transfer whose fee is zero or more, for an account that is not set up', async () => {
    const missing = await unusedNumber(pool);
    await expect(
      provider.uploadPoalimSwiftTransactions([
        {
          ...baseSwift,
          transferCatenatedId: 'SWIFT-FEE',
          accountNumber: missing,
          swiftCurrencyInstructedAmount33B: 'USD5000,00',
          swiftValueDateCurrencyAmount32A: '240115USD4980,00',
        },
      ]),
    ).rejects.toMatchObject({
      extensions: { code: 'ACCOUNT_NOT_SET_UP', accountNumbers: [String(missing)] },
    });
  });

  it('takes a transfer the trigger stores without a transaction, for any account', async () => {
    const missing = await unusedNumber(pool);
    const result = await provider.uploadPoalimSwiftTransactions([
      // No value-date amount: the fee is NULL.
      { ...baseSwift, transferCatenatedId: 'SWIFT-NO-FEE', accountNumber: missing },
      // A negative fee.
      {
        ...baseSwift,
        transferCatenatedId: 'SWIFT-NEGATIVE-FEE',
        accountNumber: missing,
        swiftCurrencyInstructedAmount33B: 'USD5000,00',
        swiftValueDateCurrencyAmount32A: '240115USD5000,01',
      },
    ]);
    expect(result.inserted).toBe(2);
  });

  it('does not report a blank placeholder against a stored null as a change', async () => {
    await provider.uploadPoalimSwiftTransactions([baseSwift]);
    const result = await provider.uploadPoalimSwiftTransactions([
      { ...baseSwift, swiftRemittanceInformation70: ' ', swiftDetailsOfCharges71A: '' },
    ]);
    expect(result.changedTransactions).toEqual([]);
  });

  it('reports a real value against a stored null as a change', async () => {
    await provider.uploadPoalimSwiftTransactions([baseSwift]);
    const result = await provider.uploadPoalimSwiftTransactions([
      { ...baseSwift, swiftRemittanceInformation70: 'INVOICE 42' },
    ]);
    expect(result.changedTransactions).toHaveLength(1);
    expect(result.changedTransactions[0].changedFields).toEqual([
      { field: 'swift_remittance_information_70', oldValue: 'null', newValue: 'INVOICE 42' },
    ]);
  });

  async function storedDocumentTypeCode(): Promise<number | null> {
    const { rows } = await pool.query<{ document_type_code: number | null }>(
      `SELECT document_type_code FROM accounter_schema.poalim_swift_account_transactions
       WHERE transfer_catenated_id = $1`,
      [baseSwift.transferCatenatedId],
    );
    return rows[0].document_type_code;
  }

  it('stores documentTypeCode on insert', async () => {
    await provider.uploadPoalimSwiftTransactions([{ ...baseSwift, documentTypeCode: 3 }]);
    expect(await storedDocumentTypeCode()).toBe(3);
  });

  it('reports a different documentTypeCode as a change and follows the bank', async () => {
    await provider.uploadPoalimSwiftTransactions([{ ...baseSwift, documentTypeCode: 3 }]);
    const result = await provider.uploadPoalimSwiftTransactions([
      { ...baseSwift, documentTypeCode: 4 },
    ]);
    expect(result.changedTransactions).toHaveLength(1);
    expect(result.changedTransactions[0].changedFields).toEqual([
      { field: 'document_type_code', oldValue: '3', newValue: '4' },
    ]);
    expect(await storedDocumentTypeCode()).toBe(4);
  });
});


// ── Poalim Securities ─────────────────────────────────────────────────────────

describe('uploadPoalimSecurities', () => {
  beforeEach(() => truncateOwned('poalim_securities'));

  // Synthetic values only — never lifted from a real bank capture.
  const baseSecurity: PoalimSecurityInput = {
    bankNumber: 12,
    branchNumber: 615,
    accountNumber: 100000,
    asOfDate: '2024-01-15T10:00:00.1886720+02:00',
    securityKey: '1234567',
    engName: 'Example Corp',
    hebName: 'אקזמפל',
    itemType: 'Equity',
    isEtf: false,
    isForeign: true,
    currencyCode: 'USD',
    exchange: 'NYQ',
    equityType: 1,
    allowedOrderDirection: 'BuyAndSell',
    equitySubType: 1,
    engSymbol: 'EXMP',
    hebSymbol: 'EXMP',
    symbol: 'EXMP',
    expirationDate: null,
    stockType: 'Equity',
    creationEquityNum: null,
    contractType: null,
  };

  it('inserts new securities', async () => {
    const result = await provider.uploadPoalimSecurities([baseSecurity]);
    expect(result.inserted).toBe(1);
    expect(result.skipped).toBe(0);
    expect(result.insertedIds).toHaveLength(1);
    expect(result.changedTransactions).toEqual([]);
  });

  it('stamps owner_id from the auth context', async () => {
    await provider.uploadPoalimSecurities([baseSecurity]);
    const { rows } = await pool.query(
      'SELECT owner_id FROM accounter_schema.poalim_securities WHERE security_key = $1',
      [baseSecurity.securityKey],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].owner_id).toBe(TEST_OWNER_ID);
  });

  it('is idempotent — re-uploading the same securities inserts nothing', async () => {
    await provider.uploadPoalimSecurities([baseSecurity]);
    const result = await provider.uploadPoalimSecurities([baseSecurity]);
    expect(result.inserted).toBe(0);
    expect(result.skipped).toBe(1);
    expect(result.insertedIds).toHaveLength(0);
    expect(result.changedTransactions).toEqual([]);
  });

  it('reports changed attributes on an existing security', async () => {
    await provider.uploadPoalimSecurities([baseSecurity]);
    const result = await provider.uploadPoalimSecurities([
      { ...baseSecurity, stockType: 'ETF', isEtf: true },
    ]);

    expect(result.inserted).toBe(0);
    expect(result.skipped).toBe(1);
    expect(result.changedTransactions).toHaveLength(1);
    expect(result.changedTransactions[0].changedFields).toEqual(
      expect.arrayContaining([
        { field: 'stock_type', oldValue: 'Equity', newValue: 'ETF' },
        { field: 'is_etf', oldValue: 'false', newValue: 'true' },
      ]),
    );
  });

  it('updates the stored attributes to the ones the bank reports', async () => {
    await provider.uploadPoalimSecurities([baseSecurity]);
    await provider.uploadPoalimSecurities([
      { ...baseSecurity, engName: 'Example Corporation', symbol: 'EXMC' },
    ]);
    const { rows } = await pool.query(
      'SELECT eng_name, symbol, heb_name FROM accounter_schema.poalim_securities WHERE security_key = $1',
      [baseSecurity.securityKey],
    );
    expect(rows[0]).toEqual({ eng_name: 'Example Corporation', symbol: 'EXMC', heb_name: 'אקזמפל' });

    const again = await provider.uploadPoalimSecurities([
      { ...baseSecurity, engName: 'Example Corporation', symbol: 'EXMC' },
    ]);
    expect(again.changedTransactions).toEqual([]);
  });

  it('reports every change of sub-type, including a flip back to an earlier one', async () => {
    const changedSubTypes = async (equitySubType: number) => {
      const result = await provider.uploadPoalimSecurities([{ ...baseSecurity, equitySubType }]);
      return result.changedTransactions.flatMap(c =>
        c.changedFields.filter(f => f.field === 'equity_sub_type').map(f => f.newValue),
      );
    };

    await provider.uploadPoalimSecurities([baseSecurity]); // sub-type 1
    expect(await changedSubTypes(12)).toEqual(['12']);
    expect(await changedSubTypes(1)).toEqual(['1']);
    expect(await changedSubTypes(12)).toEqual(['12']);
    expect(await changedSubTypes(12)).toEqual([]);
  });

  it('does not report a change when only asOfDate moves', async () => {
    await provider.uploadPoalimSecurities([baseSecurity]);
    const result = await provider.uploadPoalimSecurities([
      { ...baseSecurity, asOfDate: '2024-06-30T10:00:00.1886720+03:00' },
    ]);
    expect(result.changedTransactions).toEqual([]);
  });

  it('treats the same security key on a different account as a distinct row', async () => {
    await provider.uploadPoalimSecurities([baseSecurity]);
    const result = await provider.uploadPoalimSecurities([
      { ...baseSecurity, accountNumber: 200000 },
    ]);
    expect(result.inserted).toBe(1);
  });

  it('returns correct counts for mixed new and duplicate', async () => {
    await provider.uploadPoalimSecurities([baseSecurity]);
    const result = await provider.uploadPoalimSecurities([
      baseSecurity,
      { ...baseSecurity, securityKey: '7654321', engName: 'Other Corp' },
    ]);
    expect(result.inserted).toBe(1);
    expect(result.skipped).toBe(1);
  });

  it('returns empty result for empty input', async () => {
    const result = await provider.uploadPoalimSecurities([]);
    expect(result).toEqual({
      inserted: 0,
      skipped: 0,
      insertedIds: [],
      changedTransactions: [],
      insertedTransactions: [],
    });
  });
});

// ── Poalim Securities Transactions ────────────────────────────────────────────

/** Security businesses created by an upload, so each case starts from nothing. */
async function clearSecurityBusinesses() {
  await pool.query('DELETE FROM accounter_schema.businesses_securities WHERE owner_id = $1', [
    TEST_OWNER_ID,
  ]);
  await pool.query('DELETE FROM accounter_schema.businesses WHERE owner_id = $1 AND id <> $1', [
    TEST_OWNER_ID,
  ]);
  await pool.query(
    'DELETE FROM accounter_schema.financial_entities WHERE owner_id = $1 AND id <> $1',
    [TEST_OWNER_ID],
  );
}

describe('uploadPoalimSecuritiesTransactions', () => {
  beforeEach(async () => {
    await truncateOwned('poalim_securities_transactions');
    await clearSecurityBusinesses();
  });

  // Synthetic values only — never lifted from a real bank capture. Timestamps keep
  // the bank's .NET round-trip shape (7 fractional digits, Israel offset, and the
  // offset-less 0001-01-01 sentinel) so the fixtures exercise the real input format.
  const baseTransaction: PoalimSecurityTransactionInput = {
    bankNumber: 12,
    branchNumber: 615,
    accountNumber: 100000,
    security: '1234567',
    tradeDate: '2024-01-15T00:00:00.0000000+02:00',
    valueDate: '2024-01-16T00:00:00.0000000+02:00',
    settlementDate: '2024-01-17T00:00:00.0000000+02:00',
    tradeType: 'קניה',
    transactionType: 'קניה',
    nv: 10,
    tradePrice: 100,
    netValueTradeCurrency: -1000,
    paymentType: null,
    paymentDate: null,
    exDate: null,
    cancelDate: null,
    isin: 'US0000000001',
    symbol: 'EXMP',
    engName: 'EXAMPLE CORP',
    hebName: 'אקזמפל',
    securityGroup: 'מניות ניע"ז',
    tradeCurrency: 'דולר ארה"ב',
    settlementCurrency: 'דולר ארה"ב',
    tradeGrossValueTradeCurrency: 1000,
    tradeGrossValueNis: 3700,
    netValueNis: -3.7,
    netValueSettlementCurrency: -1000,
    tradeCommissionValueNis: 3.7,
    israeTaxValue: 0,
    foreignTaxValueSettlementCurrency: 0,
    capitalTaxValueSettlementCurrency: 0,
    isCancelTransaction: 'לא',
    isJumbo: false,
    executionDate: '0001-01-01T00:00:00.0000000',
    lastTranactionDate: '2024-01-15T00:00:00.0000000+02:00',
    peymentPecentage: 0,
    tradeCurrnecyRate: 1,
    fundPlusAccumulatedInerestValue: 1000,
  };

  // A dividend payment on the same security and trade date: the corporate-action
  // fields are what separate it from the trade above.
  const dividend: PoalimSecurityTransactionInput = {
    ...baseTransaction,
    tradeType: 'דבידנד תשלום',
    transactionType: 'תשלומים ואירועי חברה',
    paymentType: 'דיבידנד',
    paymentDate: '2024-02-05T00:00:00.0000000+02:00',
    exDate: '2024-01-30T00:00:00.0000000+02:00',
    nv: 0,
    tradePrice: 0,
    netValueTradeCurrency: 22.5,
  };

  it('inserts new executions', async () => {
    const result = await provider.uploadPoalimSecuritiesTransactions([baseTransaction, dividend]);
    expect(result.inserted).toBe(2);
    expect(result.skipped).toBe(0);
    expect(result.insertedIds).toHaveLength(2);
    expect(result.changedTransactions).toEqual([]);
  });

  it('stamps owner_id from the auth context', async () => {
    await provider.uploadPoalimSecuritiesTransactions([baseTransaction]);
    const { rows } = await pool.query(
      'SELECT owner_id FROM accounter_schema.poalim_securities_transactions WHERE security = $1',
      [baseTransaction.security],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].owner_id).toBe(TEST_OWNER_ID);
  });

  it('is idempotent — re-uploading the same executions inserts nothing', async () => {
    await provider.uploadPoalimSecuritiesTransactions([baseTransaction, dividend]);
    const result = await provider.uploadPoalimSecuritiesTransactions([baseTransaction, dividend]);
    expect(result.inserted).toBe(0);
    expect(result.skipped).toBe(2);
    expect(result.insertedIds).toHaveLength(0);
    expect(result.changedTransactions).toEqual([]);
  });

  describe('security businesses', () => {
    const securityBusinessesOfOwner = async () => {
      const { rows } = await pool.query(
        `SELECT bs.isin, fe.name, si.identifier_type, si.identifier_value
         FROM accounter_schema.businesses_securities bs
         INNER JOIN accounter_schema.financial_entities fe ON fe.id = bs.id
         LEFT JOIN accounter_schema.security_identifiers si ON si.business_id = bs.id
         WHERE bs.owner_id = $1
         ORDER BY bs.isin, si.identifier_value`,
        [TEST_OWNER_ID],
      );
      return rows;
    };

    it('creates a business per ingested security, keyed by its Poalim key', async () => {
      await provider.uploadPoalimSecuritiesTransactions([baseTransaction]);

      expect(await securityBusinessesOfOwner()).toEqual([
        {
          isin: 'US0000000001',
          name: 'EXAMPLE CORP (EXMP)',
          identifier_type: 'POALIM_SECURITY_KEY',
          identifier_value: '1234567',
        },
      ]);
    });

    it('creates one business for several executions of the same security', async () => {
      await provider.uploadPoalimSecuritiesTransactions([baseTransaction, dividend]);

      expect(await securityBusinessesOfOwner()).toHaveLength(1);
    });

    it('does not duplicate anything on a re-scrape', async () => {
      await provider.uploadPoalimSecuritiesTransactions([baseTransaction]);
      await provider.uploadPoalimSecuritiesTransactions([baseTransaction]);

      expect(await securityBusinessesOfOwner()).toHaveLength(1);
    });

    it('collapses two Poalim keys reporting the same ISIN onto one business', async () => {
      await provider.uploadPoalimSecuritiesTransactions([
        baseTransaction,
        { ...baseTransaction, security: '7654321', tradeDate: '2024-02-15T00:00:00.0000000+02:00' },
      ]);

      const rows = await securityBusinessesOfOwner();
      expect(rows.map(row => row.identifier_value)).toEqual(['1234567', '7654321']);
      expect(new Set(rows.map(row => row.isin)).size).toBe(1);
    });

    it('leaves a security with no ISIN unlinked, for manual assignment', async () => {
      await provider.uploadPoalimSecuritiesTransactions([{ ...baseTransaction, isin: null }]);

      expect(await securityBusinessesOfOwner()).toEqual([]);
    });

    describe('is_foreign', () => {
      // A dollar-denominated Israeli fund: the trade currency must not make it foreign.
      const israeliFund: PoalimSecurityTransactionInput = {
        ...baseTransaction,
        security: '4900001',
        isin: 'IL0000000001',
        issuerCountryCode: 'IL',
      };

      const isForeignByIsin = async () => {
        const { rows } = await pool.query(
          `SELECT isin, is_foreign
           FROM accounter_schema.businesses_securities
           WHERE owner_id = $1
           ORDER BY isin`,
          [TEST_OWNER_ID],
        );
        return Object.fromEntries(rows.map(row => [row.isin, row.is_foreign]));
      };

      it('is derived from the issuer country, not assumed', async () => {
        await provider.uploadPoalimSecuritiesTransactions([
          { ...baseTransaction, issuerCountryCode: 'US' },
          israeliFund,
        ]);

        expect(await isForeignByIsin()).toEqual({
          IL0000000001: false,
          US0000000001: true,
        });
      });

      it('is corrected on a re-scrape when the stored flag is wrong', async () => {
        await provider.uploadPoalimSecuritiesTransactions([israeliFund]);
        await pool.query(
          `UPDATE accounter_schema.businesses_securities SET is_foreign = true
           WHERE owner_id = $1 AND isin = $2`,
          [TEST_OWNER_ID, israeliFund.isin],
        );

        await provider.uploadPoalimSecuritiesTransactions([israeliFund]);

        expect(await isForeignByIsin()).toEqual({ IL0000000001: false });
      });
    });
  });

  // The corporate-action dates are part of the dedup key and are null on a trade,
  // so the unique index has to treat those nulls as equal.
  it('deduplicates rows whose key includes null corporate-action dates', async () => {
    await provider.uploadPoalimSecuritiesTransactions([baseTransaction]);
    const result = await provider.uploadPoalimSecuritiesTransactions([baseTransaction]);
    expect(result.inserted).toBe(0);
    expect(result.skipped).toBe(1);
  });

  it('treats two same-day executions on one security as distinct rows', async () => {
    await provider.uploadPoalimSecuritiesTransactions([baseTransaction]);
    const result = await provider.uploadPoalimSecuritiesTransactions([
      { ...baseTransaction, nv: 5, tradePrice: 101, netValueTradeCurrency: -505 },
    ]);
    expect(result.inserted).toBe(1);
  });

  it('treats the same execution on a different account as a distinct row', async () => {
    await provider.uploadPoalimSecuritiesTransactions([baseTransaction]);
    const result = await provider.uploadPoalimSecuritiesTransactions([
      { ...baseTransaction, accountNumber: 200000 },
    ]);
    expect(result.inserted).toBe(1);
  });

  it('reports restated values on an existing execution', async () => {
    await provider.uploadPoalimSecuritiesTransactions([baseTransaction]);
    const result = await provider.uploadPoalimSecuritiesTransactions([
      { ...baseTransaction, tradeGrossValueNis: 3750, isCancelTransaction: 'כן' },
    ]);

    expect(result.inserted).toBe(0);
    expect(result.skipped).toBe(1);
    expect(result.changedTransactions).toHaveLength(1);
    expect(result.changedTransactions[0].changedFields).toEqual(
      expect.arrayContaining([
        { field: 'trade_gross_value_nis', oldValue: '3700', newValue: '3750' },
        { field: 'is_cancel_transaction', oldValue: 'לא', newValue: 'כן' },
      ]),
    );
  });

  describe('restatement between scrape and settlement', () => {
    const rowsOfSecurity = async () => {
      const { rows } = await pool.query(
        `SELECT id, value_date, settlement_date, trade_price, net_value_trade_currency, occurrence
         FROM accounter_schema.poalim_securities_transactions
         WHERE owner_id = $1 AND security = $2
         ORDER BY occurrence, id`,
        [TEST_OWNER_ID, baseTransaction.security],
      );
      return rows;
    };

    // A fund bought before its end-of-day price was fixed: the next scrape restates the price
    // and net value and moves the value and settlement dates to the real settlement day.
    const settled: PoalimSecurityTransactionInput = {
      ...baseTransaction,
      valueDate: '2024-01-18T00:00:00.0000000+02:00',
      settlementDate: '2024-01-18T00:00:00.0000000+02:00',
      tradePrice: 100.5,
      netValueTradeCurrency: -1005,
      tradeGrossValueTradeCurrency: 1005,
    };

    it('updates the existing row in place instead of inserting a second one', async () => {
      await provider.uploadPoalimSecuritiesTransactions([baseTransaction]);
      const [before] = await rowsOfSecurity();

      const result = await provider.uploadPoalimSecuritiesTransactions([settled]);

      expect(result.inserted).toBe(0);
      expect(result.skipped).toBe(1);
      expect(result.changedTransactions).toEqual([
        {
          id: before.id,
          changedFields: expect.arrayContaining([
            { field: 'value_date', oldValue: '2024-01-16', newValue: '2024-01-18' },
            { field: 'settlement_date', oldValue: '2024-01-17', newValue: '2024-01-18' },
            { field: 'trade_price', oldValue: '100', newValue: '100.5' },
            { field: 'net_value_trade_currency', oldValue: '-1000', newValue: '-1005' },
          ]),
        },
      ]);

      const rows = await rowsOfSecurity();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        id: before.id,
        value_date: '2024-01-18',
        settlement_date: '2024-01-18',
        trade_price: '100.5',
        net_value_trade_currency: '-1005',
      });
    });

    it('restates a dividend whose value date moved', async () => {
      await provider.uploadPoalimSecuritiesTransactions([dividend]);
      const result = await provider.uploadPoalimSecuritiesTransactions([
        { ...dividend, valueDate: '2024-02-06T00:00:00.0000000+02:00' },
      ]);

      expect(result.inserted).toBe(0);
      expect(await rowsOfSecurity()).toHaveLength(1);
    });

    it('keeps same-size executions of one scrape apart, and re-scrapes them in place', async () => {
      const second = { ...baseTransaction, tradePrice: 101, netValueTradeCurrency: -1010 };

      const first = await provider.uploadPoalimSecuritiesTransactions([baseTransaction, second]);
      expect(first.inserted).toBe(2);

      const again = await provider.uploadPoalimSecuritiesTransactions([
        { ...second, valueDate: '2024-01-18T00:00:00.0000000+02:00' },
        { ...baseTransaction, valueDate: '2024-01-18T00:00:00.0000000+02:00' },
      ]);
      expect(again.inserted).toBe(0);
      expect(again.changedTransactions).toHaveLength(2);

      const rows = await rowsOfSecurity();
      expect(rows.map(row => [row.occurrence, row.trade_price, row.value_date])).toEqual([
        [1, '100', '2024-01-18'],
        [2, '101', '2024-01-18'],
      ]);
    });

    // The scraper still uploads a truncated scrape (with a warning), so an upload can carry only
    // some of a group's executions. Each must land on its own stored row.
    it('updates the right execution from a partial re-upload', async () => {
      const second = { ...baseTransaction, tradePrice: 101, netValueTradeCurrency: -1010 };
      await provider.uploadPoalimSecuritiesTransactions([baseTransaction, second]);

      const result = await provider.uploadPoalimSecuritiesTransactions([
        { ...second, valueDate: '2024-01-18T00:00:00.0000000+02:00' },
      ]);
      expect(result.inserted).toBe(0);

      const rows = await rowsOfSecurity();
      expect(rows.map(row => [row.occurrence, row.trade_price, row.value_date])).toEqual([
        [1, '100', '2024-01-16'],
        [2, '101', '2024-01-18'],
      ]);
    });

    it('adds an execution a later upload reports alongside a stored one', async () => {
      await provider.uploadPoalimSecuritiesTransactions([baseTransaction]);

      const result = await provider.uploadPoalimSecuritiesTransactions([
        { ...baseTransaction, tradePrice: 99, netValueTradeCurrency: -990 },
        baseTransaction,
      ]);
      expect(result.inserted).toBe(1);

      const rows = await rowsOfSecurity();
      expect(rows.map(row => [row.occurrence, row.trade_price])).toEqual([
        [1, '100'],
        [2, '99'],
      ]);
    });

    it('collapses a row repeated verbatim within one payload', async () => {
      const result = await provider.uploadPoalimSecuritiesTransactions([
        baseTransaction,
        baseTransaction,
      ]);

      expect(result.inserted).toBe(1);
      expect(result.skipped).toBe(1);
      expect(await rowsOfSecurity()).toHaveLength(1);
    });

    // A share consolidation moves units out of one security and into another on the same day:
    // two actions, not a restatement, so both rows must survive.
    it('keeps both legs of a consolidation', async () => {
      const result = await provider.uploadPoalimSecuritiesTransactions([
        {
          ...dividend,
          tradeType: 'העברה לחובת הפקדון',
          paymentType: 'איחוד מניות',
          nv: 12.5,
          netValueTradeCurrency: 0,
        },
        {
          ...dividend,
          security: '7654321',
          isin: 'US0000000002',
          tradeType: 'העברה לזכות הפקדון',
          paymentType: 'איחוד מניות',
          nv: 12.5,
          tradePrice: 110,
          netValueTradeCurrency: 0,
        },
      ]);

      expect(result.inserted).toBe(2);
    });
  });

  it('summarises inserted rows with the trade date, type and account', async () => {
    const result = await provider.uploadPoalimSecuritiesTransactions([baseTransaction]);
    expect(result.insertedTransactions[0]).toMatchObject({
      date: '2024-01-15',
      description: 'קניה — EXAMPLE CORP',
      account: '615-100000',
    });
  });

  it('returns correct counts for mixed new and duplicate', async () => {
    await provider.uploadPoalimSecuritiesTransactions([baseTransaction]);
    const result = await provider.uploadPoalimSecuritiesTransactions([baseTransaction, dividend]);
    expect(result.inserted).toBe(1);
    expect(result.skipped).toBe(1);
  });

  it('returns empty result for empty input', async () => {
    const result = await provider.uploadPoalimSecuritiesTransactions([]);
    expect(result).toEqual({
      inserted: 0,
      skipped: 0,
      insertedIds: [],
      changedTransactions: [],
      insertedTransactions: [],
    });
  });
});

// ── Poalim deposit tax events ─────────────────────────────────────────────────

describe('uploadPoalimDepositTaxEvents', () => {
  beforeEach(() => truncateOwned('poalim_deposit_tax_events'));

  // Synthetic values only — never lifted from a real bank capture.
  const baseEvent: PoalimDepositTaxEventInput = {
    bankNumber: 12,
    branchNumber: 600,
    accountNumber: 100000,
    eventSerialNumber: 1,
    executingDate: '2025-03-10',
    formattedExecutingDate: '2025-03-10T00:00:00.000Z',
    actionTypeDescription: 'תשלום ריבית ל',
    shortProductName: 'פר"י',
    taxActionTypeDescription: 'תשלום',
    taxEventAmount: 5.25,
    debitCurrencyShortedDescription: 'ש"ח',
    debitAmount: 0,
    crditAmount: 0,
    additionalInformationExistenceSwitch: 1,
  };
  const withdrawalEvent: PoalimDepositTaxEventInput = {
    ...baseEvent,
    eventSerialNumber: 2,
    actionTypeDescription: 'משיכה',
    taxEventAmount: 0.02,
  };

  it('inserts new events and stamps owner_id', async () => {
    const result = await provider.uploadPoalimDepositTaxEvents([baseEvent, withdrawalEvent]);
    expect(result.inserted).toBe(2);
    expect(result.skipped).toBe(0);
    expect(result.insertedIds).toHaveLength(2);

    const { rows } = await pool.query(
      `SELECT owner_id, executing_date::text AS executing_date, tax_event_amount
       FROM accounter_schema.poalim_deposit_tax_events
       WHERE owner_id = $1 ORDER BY event_serial_number`,
      [TEST_OWNER_ID],
    );
    expect(rows).toHaveLength(2);
    expect(rows[0].executing_date).toBe('2025-03-10');
    expect(Number(rows[0].tax_event_amount)).toBe(5.25);
  });

  it('is idempotent — re-uploading the same events inserts nothing', async () => {
    await provider.uploadPoalimDepositTaxEvents([baseEvent, withdrawalEvent]);
    const result = await provider.uploadPoalimDepositTaxEvents([baseEvent, withdrawalEvent]);
    expect(result.inserted).toBe(0);
    expect(result.skipped).toBe(2);
    expect(result.changedTransactions).toEqual([]);
  });

  it('overwrites a restated event instead of adding a row', async () => {
    await provider.uploadPoalimDepositTaxEvents([baseEvent]);
    const result = await provider.uploadPoalimDepositTaxEvents([
      { ...baseEvent, taxEventAmount: 4.5, debitAmount: 1.13 },
    ]);
    expect(result.inserted).toBe(0);
    expect(result.skipped).toBe(0);
    expect(result.changedTransactions).toHaveLength(1);
    expect(result.changedTransactions[0].changedFields).toEqual([
      { field: 'tax_event_amount', oldValue: '5.25', newValue: '4.5' },
      { field: 'debit_amount', oldValue: '0', newValue: '1.13' },
    ]);

    const { rows } = await pool.query(
      `SELECT tax_event_amount, debit_amount FROM accounter_schema.poalim_deposit_tax_events
       WHERE owner_id = $1`,
      [TEST_OWNER_ID],
    );
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].tax_event_amount)).toBe(4.5);
    expect(Number(rows[0].debit_amount)).toBe(1.13);
  });

  it('overwrites a restated formattedExecutingDate on its own', async () => {
    await provider.uploadPoalimDepositTaxEvents([baseEvent]);
    const result = await provider.uploadPoalimDepositTaxEvents([
      { ...baseEvent, formattedExecutingDate: '2025-03-09T22:00:00.000Z' },
    ]);
    expect(result.inserted).toBe(0);
    expect(result.skipped).toBe(0);
    expect(result.changedTransactions).toHaveLength(1);
    expect(result.changedTransactions[0].changedFields).toEqual([
      {
        field: 'formatted_executing_date',
        oldValue: '2025-03-10T00:00:00.000Z',
        newValue: '2025-03-09T22:00:00.000Z',
      },
    ]);

    const { rows } = await pool.query(
      `SELECT formatted_executing_date FROM accounter_schema.poalim_deposit_tax_events
       WHERE owner_id = $1`,
      [TEST_OWNER_ID],
    );
    expect(rows).toHaveLength(1);
    expect((rows[0].formatted_executing_date as Date).toISOString()).toBe(
      '2025-03-09T22:00:00.000Z',
    );
  });

  it('collapses in-batch duplicates of the natural key', async () => {
    const result = await provider.uploadPoalimDepositTaxEvents([baseEvent, baseEvent]);
    expect(result.inserted).toBe(1);
    expect(result.skipped).toBe(1);
  });

  it('rejects a non-finite amount', async () => {
    await expect(
      provider.uploadPoalimDepositTaxEvents([{ ...baseEvent, taxEventAmount: Number.NaN }]),
    ).rejects.toThrow(/taxEventAmount/);
  });

  it.each(['2025-02-30', '2025-03-10garbage'])(
    'rejects an invalid executingDate (%s)',
    async executingDate => {
      await expect(
        provider.uploadPoalimDepositTaxEvents([{ ...baseEvent, executingDate }]),
      ).rejects.toThrow(/Invalid executingDate/);
    },
  );

  it('rejects a blank actionTypeDescription', async () => {
    await expect(
      provider.uploadPoalimDepositTaxEvents([{ ...baseEvent, actionTypeDescription: '   ' }]),
    ).rejects.toThrow(/Missing actionTypeDescription/);
  });

  describe('event detail', () => {
    // Synthetic values only: a dollar deposit, 1,250 USD of interest at 3.5 = 4,375 ILS
    const detail: NonNullable<PoalimDepositTaxEventInput['detail']> = {
      referenceNumber: '1001',
      valueDate: '2025-11-19',
      formattedValueDate: '2025-11-19T00:00:00.000Z',
      productId: '00000000001',
      fullProductName: 'פיקדון דו מטבעי',
      exemptionTypeDescription: 'פטור אישי לחשבון',
      payingBankNumber: 912,
      payingBranchNumber: 615,
      payingAccountNumber: 100000,
      taxCalculationMethodDescription: 'ריאלי',
      currencyShortedDescription: 'דולר',
      eventAmount: 50000,
      exchangeRate: 3.5,
      collectionMethodDescription: 'מט"ח',
      fieldBlockTypeCode: 2,
      eventActionDate: '2025-11-19',
      eventActionTaxEventAmount: 1250,
      eventActionNisTaxEventAmount: 4375,
      eventActionEventsTaxPercent: 0,
      eventActionCollectedTaxAmount: 0,
      eventActionNisPaidTaxAmount: 0,
    };
    const detailed: PoalimDepositTaxEventInput = { ...baseEvent, detail };

    const readDetail = async () => {
      const { rows } = await pool.query(
        `SELECT reference_number::text AS reference_number, value_date::text AS value_date,
                product_id, currency_shorted_description, event_amount, exchange_rate,
                action_event_date::text AS action_event_date, action_tax_event_amount,
                action_nis_tax_event_amount, exemption_type_description
         FROM accounter_schema.poalim_deposit_tax_events
         WHERE owner_id = $1`,
        [TEST_OWNER_ID],
      );
      expect(rows).toHaveLength(1);
      return rows[0];
    };

    it('stores the detail on the row', async () => {
      const result = await provider.uploadPoalimDepositTaxEvents([detailed]);
      expect(result.inserted).toBe(1);

      const row = await readDetail();
      expect(row.reference_number).toBe('1001');
      expect(row.value_date).toBe('2025-11-19');
      expect(row.product_id).toBe('00000000001');
      expect(row.currency_shorted_description).toBe('דולר');
      expect(Number(row.event_amount)).toBe(50000);
      expect(Number(row.exchange_rate)).toBe(3.5);
      expect(row.action_event_date).toBe('2025-11-19');
      expect(Number(row.action_tax_event_amount)).toBe(1250);
      expect(Number(row.action_nis_tax_event_amount)).toBe(4375);
      expect(row.exemption_type_description).toBe('פטור אישי לחשבון');
    });

    it('leaves the detail columns null for a row uploaded without one', async () => {
      await provider.uploadPoalimDepositTaxEvents([baseEvent]);
      const row = await readDetail();
      expect(row.product_id).toBeNull();
      expect(row.event_amount).toBeNull();
    });

    it('is idempotent with a detail', async () => {
      await provider.uploadPoalimDepositTaxEvents([detailed]);
      const result = await provider.uploadPoalimDepositTaxEvents([detailed]);
      expect(result.inserted).toBe(0);
      expect(result.skipped).toBe(1);
      expect(result.changedTransactions).toEqual([]);
    });

    it('keeps a stored detail when a re-upload carries none', async () => {
      await provider.uploadPoalimDepositTaxEvents([detailed]);
      const result = await provider.uploadPoalimDepositTaxEvents([baseEvent]);
      expect(result.skipped).toBe(1);
      expect(result.changedTransactions).toEqual([]);

      const row = await readDetail();
      expect(row.product_id).toBe('00000000001');
      expect(Number(row.event_amount)).toBe(50000);
    });

    it('reports a detail added to a stored row as a change', async () => {
      await provider.uploadPoalimDepositTaxEvents([baseEvent]);
      const result = await provider.uploadPoalimDepositTaxEvents([detailed]);
      expect(result.inserted).toBe(0);
      expect(result.changedTransactions).toHaveLength(1);
      expect(result.changedTransactions[0].changedFields).toContainEqual({
        field: 'product_id',
        oldValue: 'null',
        newValue: '00000000001',
      });

      const row = await readDetail();
      expect(row.product_id).toBe('00000000001');
    });

    it('replaces a restated detail as a whole', async () => {
      await provider.uploadPoalimDepositTaxEvents([detailed]);
      const result = await provider.uploadPoalimDepositTaxEvents([
        { ...baseEvent, detail: { ...detail, eventAmount: 40000, exemptionTypeDescription: null } },
      ]);
      expect(result.changedTransactions).toHaveLength(1);
      expect(result.changedTransactions[0].changedFields).toEqual([
        {
          field: 'exemption_type_description',
          oldValue: 'פטור אישי לחשבון',
          newValue: 'null',
        },
        { field: 'event_amount', oldValue: '50000', newValue: '40000' },
      ]);

      const row = await readDetail();
      expect(Number(row.event_amount)).toBe(40000);
      expect(row.exemption_type_description).toBeNull();
    });

    it.each([
      ['referenceNumber', { referenceNumber: '12a' }, /Invalid referenceNumber/],
      ['valueDate', { valueDate: '2025-02-30' }, /Invalid valueDate/],
      ['eventActionDate', { eventActionDate: '19/11/2025' }, /Invalid eventActionDate/],
      ['productId', { productId: '  ' }, /Missing productId/],
      ['eventAmount', { eventAmount: Number.POSITIVE_INFINITY }, /Invalid eventAmount/],
    ])('rejects an invalid %s', async (_field, override, error) => {
      await expect(
        provider.uploadPoalimDepositTaxEvents([
          { ...baseEvent, detail: { ...detail, ...override } },
        ]),
      ).rejects.toThrow(error);
    });
  });

  it('returns empty result for empty input', async () => {
    const result = await provider.uploadPoalimDepositTaxEvents([]);
    expect(result).toEqual({
      inserted: 0,
      skipped: 0,
      insertedIds: [],
      insertedTransactions: [],
      changedTransactions: [],
    });
  });
});

describe('uploadPoalimForeignTransferBeneficiaries', () => {
  beforeEach(() => truncateOwned('poalim_foreign_transfer_beneficiaries'));

  const beneficiary = {
    bankNumber: 12,
    branchNumber: 600,
    accountNumber: 100000,
    beneficiaryId: 'BEN-1',
    beneficiaryExtensionId: '0',
    name: 'Example Supplier',
    country: 'US',
    bankName: 'Example Bank',
    lastTransferDate: '2026-01-10',
    raw: '{}',
  };

  it('reports what the bank changed in a saved beneficiary, and stores it', async () => {
    const first = await provider.uploadPoalimForeignTransferBeneficiaries([beneficiary]);
    expect(first).toMatchObject({ inserted: 1, changedTransactions: [] });

    const again = await provider.uploadPoalimForeignTransferBeneficiaries([
      { ...beneficiary, bankName: 'Renamed Bank', lastTransferDate: '2026-02-10', raw: '{"a":1}' },
    ]);
    expect(again.inserted).toBe(0);
    expect(again.changedTransactions).toEqual([
      {
        id: first.insertedIds[0],
        changedFields: [
          { field: 'bank_name', oldValue: 'Example Bank', newValue: 'Renamed Bank' },
          { field: 'last_transfer_date', oldValue: '2026-01-10', newValue: '2026-02-10' },
        ],
      },
    ]);

    const unchanged = await provider.uploadPoalimForeignTransferBeneficiaries([
      { ...beneficiary, bankName: 'Renamed Bank', lastTransferDate: '2026-02-10' },
    ]);
    expect(unchanged.changedTransactions).toEqual([]);
  });
});
