import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import type { ChargesAuthorizationProvider } from '../../../charges/providers/charges-authorization.provider.js';
import { ChargesProvider } from '../../../charges/providers/charges.provider.js';
import type { FinancialAccountsProvider } from '../../../financial-accounts/providers/financial-accounts.provider.js';
import type { TaxCategoriesProvider } from '../../../financial-entities/providers/tax-categories.provider.js';
import { MiscExpensesProvider } from '../../../misc-expenses/providers/misc-expenses.provider.js';
import type { SecurityExecutionRow } from '../../types.js';
import type { ForeignSecuritiesProvider } from '../foreign-securities.provider.js';
import type { SecurityBusinessesProvider } from '../security-businesses.provider.js';
import { SecurityExecutionChargesProvider } from '../security-execution-charges.provider.js';

/*
 * The charges ingestion creates for executions with no cash leg, which would otherwise reach no
 * charge: stock distributions paid as a dividend in kind, and units the bank removes without cash.
 * All values are synthetic.
 */

let pool: Pool;

const TEST_OWNER_ID = '00000000-0000-0000-0000-0000000008ec';
/** Stand-ins for the tax categories a removal's misc expense moves its cost between */
const FEES_TAX_CATEGORY_ID = '00000000-0000-0000-0000-0000000008ed';
const SECURITIES_TAX_CATEGORY_ID = '00000000-0000-0000-0000-0000000008ee';
const NON_TRADABLE_TAX_CATEGORY_ID = '00000000-0000-0000-0000-0000000008ef';
const TAX_CATEGORY_IDS = [
  FEES_TAX_CATEGORY_ID,
  SECURITIES_TAX_CATEGORY_ID,
  NON_TRADABLE_TAX_CATEGORY_ID,
];

const DISTRIBUTION = 'הטבה חלוקת מניות';
const DIVIDEND_IN_KIND = 'דיבידנד בעין';

function createProvider({ nonTradable = false }: { nonTradable?: boolean } = {}) {
  const authContextProvider = {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'apiKey' as const,
        token: 'test-token',
        tenant: { businessId: TEST_OWNER_ID },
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
  const dbClient = new TenantAwareDBClient(new DBProvider(pool), authContextProvider);
  // the scraper role may write charges (charges-authorization.test.ts); not what this suite tests
  const chargesAuthorization = {
    canWriteCharge: () => Promise.resolve(),
  } as unknown as ChargesAuthorizationProvider;
  // The real lookup goes through the security business of the key, which ingestion creates first;
  // here the history is read by the key directly.
  const foreignSecurities = {
    getSecurityOwnerHistory: async (execution: Pick<SecurityExecutionRow, 'security'>) => {
      const { rows } = await pool.query<SecurityExecutionRow>(
        `SELECT t.*, t.trade_date::TEXT AS trade_date, t.value_date::TEXT AS value_date
         FROM accounter_schema.poalim_securities_transactions t
         WHERE t.owner_id = $1 AND t.security = $2
         ORDER BY t.trade_date, t.id`,
        [TEST_OWNER_ID, execution.security],
      );
      return rows;
    },
  } as unknown as ForeignSecuritiesProvider;
  const adminContext = {
    getVerifiedAdminContext: async () => ({
      ownerId: TEST_OWNER_ID,
      foreignSecurities: { taxCategories: { FOREIGN_SECURITIES_FEES: FEES_TAX_CATEGORY_ID } },
    }),
  } as unknown as AdminContextProvider;
  const financialAccounts = {
    getFinancialAccountsByOwnerIdLoader: {
      load: async () => [{ id: 'account-securities', type: 'FOREIGN_SECURITIES' }],
    },
  } as unknown as FinancialAccountsProvider;
  const taxCategories = {
    taxCategoryByFinancialAccountIdsAndCurrenciesLoader: {
      load: async () => ({
        id: SECURITIES_TAX_CATEGORY_ID,
        non_tradable_tax_category_id: NON_TRADABLE_TAX_CATEGORY_ID,
      }),
    },
  } as unknown as TaxCategoriesProvider;
  const securityBusinesses = {
    getSecurityBusinessOfExecution: async () => ({ is_tradable: !nonTradable }),
  } as unknown as SecurityBusinessesProvider;
  return new SecurityExecutionChargesProvider(
    dbClient,
    new ChargesProvider(dbClient, chargesAuthorization),
    foreignSecurities,
    securityBusinesses,
    new MiscExpensesProvider(dbClient, adminContext),
    adminContext,
    financialAccounts,
    taxCategories,
  );
}

let executionCounter = 0;

async function insertExecution({
  tradeType = DISTRIBUTION,
  paymentType = DIVIDEND_IN_KIND,
  tradeDate = '2025-03-10',
  valueDate = '2025-03-10' as string | null,
  isCancelled = false,
  nv = 10,
}: {
  tradeType?: string;
  paymentType?: string | null;
  tradeDate?: string;
  valueDate?: string | null;
  isCancelled?: boolean;
  nv?: number;
} = {}): Promise<string> {
  executionCounter += 1;
  const {
    rows: [row],
  } = await pool.query<{ id: string }>(
    `INSERT INTO accounter_schema.poalim_securities_transactions (
       owner_id, bank_number, branch_number, account_number, security, trade_date, value_date,
       trade_type, transaction_type, payment_type, nv, trade_price, trade_gross_value_trade_currency,
       net_value_trade_currency, trade_currency, symbol, is_cancel_transaction, occurrence
     ) VALUES ($1, 12, 600, 100000, '7654321', $2, $3, $4, 'תשלומים ואירועי חברה', $5, $8, 100,
               1000, 0, 'דולר ארה"ב', 'MOCK', $6, $7)
     RETURNING id`,
    [
      TEST_OWNER_ID,
      tradeDate,
      valueDate,
      tradeType,
      paymentType,
      isCancelled ? 'כן' : 'לא',
      executionCounter,
      nv,
    ],
  );
  return row!.id;
}

async function linksOf(executionIds: string[]) {
  const { rows } = await pool.query<{ execution_id: string; charge_id: string }>(
    `SELECT execution_id, charge_id
     FROM accounter_schema.charges_securities_executions
     WHERE execution_id = ANY($1)`,
    [executionIds],
  );
  return rows;
}

async function cleanUp() {
  await pool.query('DELETE FROM accounter_schema.misc_expenses WHERE owner_id = $1', [
    TEST_OWNER_ID,
  ]);
  await pool.query(
    'DELETE FROM accounter_schema.charges_securities_executions WHERE owner_id = $1',
    [TEST_OWNER_ID],
  );
  await pool.query('DELETE FROM accounter_schema.charges WHERE owner_id = $1', [TEST_OWNER_ID]);
  await pool.query(
    'DELETE FROM accounter_schema.poalim_securities_transactions WHERE owner_id = $1',
    [TEST_OWNER_ID],
  );
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name)
     VALUES ($1, 'security-execution-charges-test-owner')
     ON CONFLICT (id) DO NOTHING`,
    [TEST_OWNER_ID],
  );
  await pool.query(
    `INSERT INTO accounter_schema.businesses (id, owner_id)
     VALUES ($1, $1)
     ON CONFLICT (id) DO NOTHING`,
    [TEST_OWNER_ID],
  );
  for (const id of TAX_CATEGORY_IDS) {
    await pool.query(
      `INSERT INTO accounter_schema.financial_entities (id, name, owner_id)
       VALUES ($1, 'security-execution-charges-test-tax-category', $2)
       ON CONFLICT (id) DO NOTHING`,
      [id, TEST_OWNER_ID],
    );
  }
});

afterEach(cleanUp);

afterAll(async () => {
  await cleanUp();
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = ANY($1)', [
    TAX_CATEGORY_IDS,
  ]);
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [TEST_OWNER_ID]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [
    TEST_OWNER_ID,
  ]);
  await pool.end();
});

describe('SecurityExecutionChargesProvider.ensureDistributionCharges', () => {
  it('creates a foreign-securities charge per dividend in kind and links it', async () => {
    const first = await insertExecution();
    const second = await insertExecution({ tradeDate: '2025-04-10', valueDate: '2025-04-10' });

    const chargeIds = await createProvider().ensureDistributionCharges(TEST_OWNER_ID, null);

    expect(chargeIds).toHaveLength(2);
    const links = await linksOf([first, second]);
    expect(links.map(link => link.charge_id).sort()).toEqual([...chargeIds].sort());

    const { rows: charges } = await pool.query(
      'SELECT owner_id, type, user_description FROM accounter_schema.charges WHERE id = ANY($1)',
      [chargeIds],
    );
    expect(charges).toEqual([
      { owner_id: TEST_OWNER_ID, type: 'FOREIGN_SECURITIES', user_description: 'Stock distribution: MOCK' },
      { owner_id: TEST_OWNER_ID, type: 'FOREIGN_SECURITIES', user_description: 'Stock distribution: MOCK' },
    ]);
  });

  it('is a no-op once every distribution is linked', async () => {
    const execution = await insertExecution();
    const provider = createProvider();

    const [chargeId] = await provider.ensureDistributionCharges(TEST_OWNER_ID, null);
    const again = await createProvider().ensureDistributionCharges(TEST_OWNER_ID, null);

    expect(again).toEqual([]);
    expect(await linksOf([execution])).toEqual([{ execution_id: execution, charge_id: chargeId }]);
  });

  it('leaves cancelled distributions, other distributions and other executions alone', async () => {
    const executions = [
      await insertExecution({ isCancelled: true }),
      await insertExecution({ paymentType: null }),
      await insertExecution({ tradeType: 'קניה', paymentType: null }),
    ];

    const chargeIds = await createProvider().ensureDistributionCharges(TEST_OWNER_ID, null);

    expect(chargeIds).toEqual([]);
    expect(await linksOf(executions)).toEqual([]);
  });

  it('does not create charges in a locked period, by the earlier of trade and value date', async () => {
    const locked = await insertExecution({ tradeDate: '2024-12-30', valueDate: '2024-12-31' });
    const onLock = await insertExecution({ tradeDate: '2024-12-31', valueDate: null });
    // booked on its trade date, inside the locked period, though it settles after it
    const tradedLocked = await insertExecution({ tradeDate: '2024-12-31', valueDate: '2025-01-02' });
    const after = await insertExecution({ tradeDate: '2025-01-01', valueDate: '2025-01-01' });

    await createProvider().ensureDistributionCharges(TEST_OWNER_ID, '2024-12-31');

    const links = await linksOf([locked, onLock, tradedLocked, after]);
    expect(links.map(link => link.execution_id)).toEqual([after]);
  });

  it('skips a distribution the bank already cancelled, but not an earlier one of the same size', async () => {
    const earlier = await insertExecution({ tradeDate: '2024-03-10', valueDate: '2024-03-10' });
    const cancelled = await insertExecution();
    await insertExecution({ tradeDate: '2025-03-12', valueDate: '2025-03-12', isCancelled: true, nv: -10 });

    await createProvider().ensureDistributionCharges(TEST_OWNER_ID, null);

    const links = await linksOf([earlier, cancelled]);
    expect(links.map(link => link.execution_id)).toEqual([earlier]);
  });

  it('does not recreate the charge of a distribution the user dismissed', async () => {
    const execution = await insertExecution();
    const [chargeId] = await createProvider().ensureDistributionCharges(TEST_OWNER_ID, null);

    // deleting the charge keeps the link row with no charge
    await pool.query('DELETE FROM accounter_schema.charges WHERE id = $1', [chargeId]);
    expect(await linksOf([execution])).toEqual([{ execution_id: execution, charge_id: null }]);

    const again = await createProvider().ensureDistributionCharges(TEST_OWNER_ID, null);
    expect(again).toEqual([]);
    expect(await createProvider().chargeIdByExecutionIdLoader.load(execution)).toBeNull();
  });

  it('exposes the link both ways and moves it on a merge', async () => {
    const execution = await insertExecution();
    const provider = createProvider();
    const [chargeId] = await provider.ensureDistributionCharges(TEST_OWNER_ID, null);

    expect(await provider.linkedExecutionIdsByChargeIdLoader.load(chargeId!)).toEqual([execution]);
    expect(await provider.chargeIdByExecutionIdLoader.load(execution)).toBe(chargeId);

    const {
      rows: [base],
    } = await pool.query<{ id: string }>(
      `INSERT INTO accounter_schema.charges (owner_id) VALUES ($1) RETURNING id`,
      [TEST_OWNER_ID],
    );
    await provider.replaceChargeId({ replaceChargeID: chargeId!, assertChargeID: base!.id });

    expect(await provider.linkedExecutionIdsByChargeIdLoader.load(chargeId!)).toEqual([]);
    expect(await provider.linkedExecutionIdsByChargeIdLoader.load(base!.id)).toEqual([execution]);
    expect(await provider.chargeIdByExecutionIdLoader.load(execution)).toBe(base!.id);
  });
});

describe('SecurityExecutionChargesProvider.ensureCashlessRemovalCharges', () => {
  const TRANSFER_OUT = 'העברה לחובת הפקדון';
  const TRANSFER_IN = 'העברה לזכות הפקדון';
  const CORPORATE_ACTIONS = 'תשלומים ואירועי חברה';
  const EXPIRATION = 'פקיעה';
  const AS_OF = '2025-12-31';

  async function insertRow({
    tradeType,
    transactionType = CORPORATE_ACTIONS,
    paymentType = null as string | null,
    tradeDate,
    nv,
    net = 0,
    accountNumber = 100000,
    isCancelled = false,
  }: {
    tradeType: string;
    transactionType?: string;
    paymentType?: string | null;
    tradeDate: string;
    nv: number;
    net?: number;
    accountNumber?: number;
    isCancelled?: boolean;
  }): Promise<string> {
    executionCounter += 1;
    const {
      rows: [row],
    } = await pool.query<{ id: string }>(
      `INSERT INTO accounter_schema.poalim_securities_transactions (
         owner_id, bank_number, branch_number, account_number, security, trade_date, value_date,
         trade_type, transaction_type, payment_type, nv, trade_price, trade_gross_value_trade_currency,
         net_value_trade_currency, net_value_settlement_currency, net_value_nis, trade_currency,
         settlement_currency, symbol, is_cancel_transaction, occurrence
       ) VALUES ($1, 12, 600, $2, '7654321', $3, $3::DATE + 1, $4, $5, $6, $7, 1100, $7::NUMERIC * 1100,
                 $8::NUMERIC, $8::NUMERIC, $8::NUMERIC * 3.7, 'דולר ארה"ב', 'דולר ארה"ב', 'MOCK', $9, $10)
       RETURNING id`,
      [
        TEST_OWNER_ID,
        accountNumber,
        tradeDate,
        tradeType,
        transactionType,
        paymentType,
        nv,
        net,
        isCancelled ? 'כן' : 'לא',
        executionCounter,
      ],
    );
    return row!.id;
  }

  async function miscExpensesOf(chargeIds: string[]) {
    const { rows } = await pool.query(
      `SELECT charge_id, creditor_id, debtor_id, amount::TEXT AS amount, currency::TEXT AS currency,
              description, invoice_date::TEXT AS invoice_date, value_date::DATE::TEXT AS value_date
       FROM accounter_schema.misc_expenses
       WHERE charge_id = ANY($1)`,
      [chargeIds],
    );
    return rows;
  }

  const insertBuy = () =>
    insertRow({ tradeType: 'קניה', transactionType: 'קניה', tradeDate: '2024-01-10', nv: 200, net: -200_000 });
  const insertExpiration = (overrides: Partial<Parameters<typeof insertRow>[0]> = {}) =>
    insertRow({
      tradeType: TRANSFER_OUT,
      paymentType: EXPIRATION,
      tradeDate: '2025-06-02',
      nv: 0.5,
      ...overrides,
    });

  it('creates one charge for units that left the owner, and none on a second run', async () => {
    await insertBuy();
    const removal = await insertExpiration();

    const chargeIds = await createProvider().ensureCashlessRemovalCharges(TEST_OWNER_ID, null, AS_OF);
    expect(chargeIds).toHaveLength(1);
    expect(await linksOf([removal])).toEqual([{ execution_id: removal, charge_id: chargeIds[0] }]);
    const { rows: charges } = await pool.query(
      'SELECT type, user_description FROM accounter_schema.charges WHERE id = ANY($1)',
      [chargeIds],
    );
    expect(charges).toEqual([
      { type: 'FOREIGN_SECURITIES', user_description: 'Units removed without cash: MOCK' },
    ]);
    // $1,000 a unit: the FIFO cost of half a unit, from the securities account to fees
    expect(await miscExpensesOf(chargeIds)).toEqual([
      {
        charge_id: chargeIds[0],
        creditor_id: SECURITIES_TAX_CATEGORY_ID,
        debtor_id: FEES_TAX_CATEGORY_ID,
        amount: '500.00',
        currency: 'USD',
        description: 'Units removed without cash: 0.5 × MOCK',
        invoice_date: '2025-06-02',
        value_date: '2025-06-03',
      },
    ]);

    const again = await createProvider().ensureCashlessRemovalCharges(TEST_OWNER_ID, null, AS_OF);
    expect(again).toEqual([]);
    expect(await linksOf([removal])).toEqual([{ execution_id: removal, charge_id: chargeIds[0] }]);
    expect(await miscExpensesOf(chargeIds)).toHaveLength(1);
  });

  it('credits the non-tradable tax category for a non-tradable security', async () => {
    await insertBuy();
    await insertExpiration();

    const chargeIds = await createProvider({ nonTradable: true }).ensureCashlessRemovalCharges(
      TEST_OWNER_ID,
      null,
      AS_OF,
    );

    expect((await miscExpensesOf(chargeIds)).map(expense => expense.creditor_id)).toEqual([
      NON_TRADABLE_TAX_CATEGORY_ID,
    ]);
  });

  it('creates the charge without a misc expense when the cost is unknown', async () => {
    // no purchase in the history
    const removal = await insertExpiration();

    const chargeIds = await createProvider().ensureCashlessRemovalCharges(TEST_OWNER_ID, null, AS_OF);

    expect(chargeIds).toHaveLength(1);
    expect(await linksOf([removal])).toEqual([{ execution_id: removal, charge_id: chargeIds[0] }]);
    expect(await miscExpensesOf(chargeIds)).toEqual([]);
  });

  it('waits while a transfer in to another account may still take the units in', async () => {
    await insertBuy();
    const removal = await insertExpiration();

    expect(
      await createProvider().ensureCashlessRemovalCharges(TEST_OWNER_ID, null, '2025-06-05'),
    ).toEqual([]);
    expect(await linksOf([removal])).toEqual([]);
  });

  it('leaves alone a move between accounts, a cancelled removal and one with cash', async () => {
    await insertBuy();
    const moved = await insertExpiration();
    await insertRow({
      tradeType: TRANSFER_IN,
      transactionType: 'העברות',
      tradeDate: '2025-06-04',
      nv: 0.5,
      accountNumber: 200000,
    });
    const cancelled = await insertExpiration({ tradeDate: '2025-07-01', isCancelled: true });
    const paid = await insertExpiration({ tradeDate: '2025-08-01', net: 550 });
    const otherPayment = await insertExpiration({ tradeDate: '2025-09-01', paymentType: null });

    const chargeIds = await createProvider().ensureCashlessRemovalCharges(TEST_OWNER_ID, null, AS_OF);

    expect(chargeIds).toEqual([]);
    expect(await linksOf([moved, cancelled, paid, otherPayment])).toEqual([]);
  });

  it('leaves alone a removal the bank later cancelled', async () => {
    await insertBuy();
    const removal = await insertExpiration();
    await insertExpiration({ tradeDate: '2025-06-03', isCancelled: true });

    expect(await createProvider().ensureCashlessRemovalCharges(TEST_OWNER_ID, null, AS_OF)).toEqual(
      [],
    );
    expect(await linksOf([removal])).toEqual([]);
  });

  it('does not create charges in a locked period', async () => {
    await insertBuy();
    const locked = await insertExpiration({ tradeDate: '2025-05-31' });
    const after = await insertExpiration();

    await createProvider().ensureCashlessRemovalCharges(TEST_OWNER_ID, '2025-05-31', AS_OF);

    expect((await linksOf([locked, after])).map(link => link.execution_id)).toEqual([after]);
  });
});
