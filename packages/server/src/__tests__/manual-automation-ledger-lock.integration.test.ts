import { createRequire } from 'node:module';
import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { createGraphQLApp } from '../modules-app.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { copyAdminContext } from './helpers/admin-context-builder.js';
import { TestDatabase } from './helpers/db-setup.js';
import { queryPastLedgerLockTrigger } from './helpers/locked-ledger-records.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * The manual automation over charges with locked ledger records, through the real application and a
 * real database: which charge it keeps, what it leaves to a person, and that no locked record is
 * changed, moved or deleted. All data here is made up.
 */

// See timeless-dates.integration.test.ts: keep graphql in one (CommonJS) realm with graphql-modules
vi.mock('graphql', () => createRequire(import.meta.url)('graphql'));

const unbuiltPackageStub = vi.hoisted(
  () => () =>
    new Proxy(
      {},
      {
        has: () => true,
        get: (_, key) =>
          key === 'then'
            ? undefined
            : () => {
                throw new Error(`${String(key)} is stubbed in the automation lock test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);
vi.mock('@accounter/shaam6111-generator', unbuiltPackageStub);

const id = (kind: string, name: string) => makeUUID(kind, `automation-lock-${name}`);

const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const OWNER_ID = id('business', 'owner');
const OWNER_NAME = 'Automation Lock Example';
const USER_ID = id('user', 'owner');
const WALLET_BUSINESS_ID = id('business', 'wallet');
const BANK_BUSINESS_ID = id('business', 'bank');
const SECURITY_BUSINESS_ID = id('business', 'security');
const BUSINESSES = {
  [WALLET_BUSINESS_ID]: 'Automation Lock Wallet',
  [BANK_BUSINESS_ID]: 'Automation Lock Bank',
  [SECURITY_BUSINESS_ID]: 'Automation Lock Security',
};

const WALLET_CATEGORY_ID = id('tax-category', 'wallet');
const BANK_CATEGORY_ID = id('tax-category', 'bank');
const HOLDINGS_CATEGORY_ID = id('tax-category', 'holdings');
const INCOME_CATEGORY_ID = id('tax-category', 'income');
const DIVIDEND_CATEGORY_ID = id('tax-category', 'dividend');
const WITHHOLDING_CATEGORY_ID = id('tax-category', 'withholding');
const FEES_CATEGORY_ID = id('tax-category', 'fees');
const CLEARING_CATEGORY_ID = id('tax-category', 'clearing');
const TAX_CATEGORY_IDS = [
  WALLET_CATEGORY_ID,
  BANK_CATEGORY_ID,
  HOLDINGS_CATEGORY_ID,
  INCOME_CATEGORY_ID,
  DIVIDEND_CATEGORY_ID,
  WITHHOLDING_CATEGORY_ID,
  FEES_CATEGORY_ID,
  CLEARING_CATEGORY_ID,
];

const WALLET_ACCOUNT_ID = id('account', 'wallet');
const BANK_ACCOUNT_ID = id('account', 'bank');
const SECURITIES_ACCOUNT_ID = id('account', 'securities');
/** The bank account as the securities executions name it */
const BANK = { bankNumber: 12, branchNumber: 600, accountNumber: 100_777 };
const BANK_NUMBER = String(BANK.accountNumber);
const WALLET_NUMBER = 'AUTOMATION-LOCK-WALLET';
const ACCOUNTS = [
  [WALLET_ACCOUNT_ID, WALLET_NUMBER, 'BANK_ACCOUNT', WALLET_CATEGORY_ID],
  [BANK_ACCOUNT_ID, BANK_NUMBER, 'BANK_ACCOUNT', BANK_CATEGORY_ID],
  [SECURITIES_ACCOUNT_ID, 'foreign_securities', 'FOREIGN_SECURITIES', HOLDINGS_CATEGORY_ID],
] as const;

const TAG_ID = id('tag', 'savings');
const LOCK_DATE = '2024-12-31';

type StoredRecord = Record<string, unknown> & { id: string; charge_id: string; locked: boolean };
type AutomationEvent = { __typename: string } & Record<string, unknown>;

let db: TestDatabase;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

async function withClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.getPool().connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}

const query = <T extends Record<string, unknown>>(text: string, values: unknown[] = []) =>
  withClient(client => client.query<T>(text, values)).then(({ rows }) => rows);

async function execute(document: string, variables: Record<string, unknown> = {}) {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: document, variables }),
  });
  const result = (await response.json()) as { data: Record<string, unknown>; errors?: unknown };
  expect(result.errors).toBeUndefined();
  return result.data;
}

async function regenerate(...chargeIds: string[]) {
  for (const chargeId of chargeIds) {
    const data = await execute(
      /* GraphQL */ `
        mutation ($chargeIds: [UUID!]!) {
          regenerateLedgerRecords(chargeIds: $chargeIds) {
            __typename
            ... on CommonError {
              message
            }
          }
        }
      `,
      { chargeIds: [chargeId] },
    );
    expect(data.regenerateLedgerRecords).toEqual([{ __typename: 'Ledger' }]);
  }
}

const lockLedger = () =>
  execute(
    /* GraphQL */ `
      mutation ($date: TimelessDate!, $reason: String) {
        lockLedgerRecords(date: $date, overrideReason: $reason)
      }
    `,
    { date: LOCK_DATE, reason: 'test: the year is closed as it is' },
  );

/** Runs every step of the automation, and returns what one step did. */
async function runAutomation(step: string) {
  const data = await execute(/* GraphQL */ `
    mutation {
      runManualAutomations {
        events {
          __typename
          ... on ManualAutomationStepStatus {
            step
            state
            affectedCount
            errors
          }
        }
      }
    }
  `);
  const { events } = data.runManualAutomations as { events: AutomationEvent[] };
  const statuses = events.filter(event => event.__typename === 'ManualAutomationStepStatus');
  expect(statuses.filter(({ state }) => state === 'FAILED' || state === 'SKIPPED')).toEqual([]);
  return statuses.findLast(event => event.step === step)!;
}

const storedRecords = (...chargeIds: string[]) =>
  query<StoredRecord>(
    `SELECT *, invoice_date::text AS invoice_date, value_date::text AS value_date
     FROM ${qualifyTable('ledger_records')} WHERE charge_id = ANY($1) ORDER BY id`,
    [chargeIds],
  );

const isFrozen = (record: StoredRecord) =>
  record.locked ||
  (record.invoice_date as string) <= LOCK_DATE ||
  (record.value_date as string) <= LOCK_DATE;

/** Debit less credit per account, in the local currency; accounts that come to zero are left out. */
function netByAccount(records: StoredRecord[]): Record<string, number> {
  const net = new Map<string, number>();
  for (const record of records) {
    for (const [side, sign] of [
      ['debit', 1],
      ['credit', -1],
    ] as const) {
      for (const slot of [1, 2]) {
        const account = record[`${side}_entity${slot}`] as string | null;
        if (account) {
          const amount = Number(record[`${side}_local_amount${slot}`] ?? 0);
          net.set(account, (net.get(account) ?? 0) + sign * amount);
        }
      }
    }
  }
  return Object.fromEntries(
    [...net]
      .map(([account, amount]) => [account, Math.round(amount * 100) / 100] as const)
      .filter(([, amount]) => amount !== 0),
  );
}

async function insertCharge(
  name: string,
  details: { description?: string; isTagged?: boolean; type?: string } = {},
): Promise<string> {
  const chargeId = id('charge', name);
  await query(
    `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description, type, tax_category_id)
     VALUES ($1, $2, $3, $4, $5)`,
    [
      chargeId,
      OWNER_ID,
      details.description ?? null,
      details.type ?? null,
      details.type ? null : INCOME_CATEGORY_ID,
    ],
  );
  if (details.isTagged) {
    await query(
      `INSERT INTO ${qualifyTable('charge_tags')} (charge_id, tag_id, owner_id) VALUES ($1, $2, $3)`,
      [chargeId, TAG_ID, OWNER_ID],
    );
  }
  return chargeId;
}

type TransactionRow = {
  chargeId: string;
  accountId: string;
  amount: number;
  date: string;
  debitDate?: string;
  description: string;
  businessId?: string | null;
  reference?: string;
  origin?: string;
  isFee?: boolean;
};

async function insertTransaction(name: string, row: TransactionRow): Promise<string> {
  const transactionId = id('transaction', name);
  const originKey = id('raw-transaction', name);
  await query(
    `WITH raw AS (
       INSERT INTO ${qualifyTable('transactions_raw_list')} (etherscan_id) VALUES ($1) RETURNING id
     )
     INSERT INTO ${qualifyTable('transactions')} (
       id, source_id, origin_key, account_id, charge_id, source_description, currency, event_date,
       debit_date, amount, current_balance, business_id, is_fee, source_reference, source_origin,
       currency_rate, owner_id
     )
     SELECT $2, raw.id, $1, $3, $4, $5, 'ILS', $6, $7, $8, 0, $9, $10, $11, $12, 1, $13 FROM raw`,
    [
      originKey,
      transactionId,
      row.accountId,
      row.chargeId,
      row.description,
      row.date,
      row.debitDate ?? row.date,
      row.amount,
      row.businessId ?? null,
      row.isFee ?? false,
      row.reference ?? name,
      row.origin ?? 'POALIM',
      OWNER_ID,
    ],
  );
  return transactionId;
}

async function removeCharges() {
  await withClient(async client => {
    await queryPastLedgerLockTrigger(
      client,
      `DELETE FROM ${qualifyTable('ledger_records')} WHERE owner_id = $1`,
      [OWNER_ID],
    );
    for (const table of [
      'charge_tags',
      'documents',
      'transactions',
      'charges',
      'poalim_securities_transactions',
    ]) {
      await client.query(`DELETE FROM ${qualifyTable(table)} WHERE owner_id = $1`, [OWNER_ID]);
    }
    await client.query(
      `UPDATE ${qualifyTable('businesses_admin')} SET ledger_lock = NULL WHERE id = $1`,
      [OWNER_ID],
    );
  });
}

async function removeOwner() {
  await removeCharges();
  await withClient(async client => {
    await client.query(`DELETE FROM ${qualifyTable('tags')} WHERE owner_id = $1`, [OWNER_ID]);
    await client.query(`DELETE FROM ${qualifyTable('audit_logs')} WHERE business_id = $1`, [
      OWNER_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = $1`, [
      USER_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = $1`, [OWNER_ID]);
    for (const table of [
      'financial_accounts_tax_categories',
      'financial_bank_accounts',
      'financial_accounts',
      'tax_categories',
    ]) {
      await client.query(`DELETE FROM ${qualifyTable(table)} WHERE owner_id = $1`, [OWNER_ID]);
    }
    const businessIds = Object.keys(BUSINESSES);
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = ANY($1)`, [
      businessIds,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [
      [...businessIds, ...TAX_CATEGORY_IDS],
    ]);
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = $1`,
      [OWNER_ID],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = $1`, [OWNER_ID]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = $1`, [
      OWNER_ID,
    ]);
  });
}

async function insertOwner() {
  await withClient(async client => {
    const insertEntity = (entityId: string, name: string, type: string, ownerId: string | null) =>
      client.query(
        `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
         VALUES ($1, $2, $3, $4)`,
        [entityId, name, type, ownerId],
      );
    const insertBusiness = (businessId: string) =>
      client.query(
        `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id) VALUES ($1, 'ISR', $2)`,
        [businessId, OWNER_ID],
      );
    await insertEntity(OWNER_ID, OWNER_NAME, 'business', null);
    await insertBusiness(OWNER_ID);
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
      [OWNER_ID],
    );
    for (const [businessId, name] of Object.entries(BUSINESSES)) {
      await insertEntity(businessId, name, 'business', OWNER_ID);
      await insertBusiness(businessId);
    }
    for (const [index, categoryId] of TAX_CATEGORY_IDS.entries()) {
      await insertEntity(categoryId, `Automation lock ${index}`, 'tax_category', OWNER_ID);
      await client.query(
        `INSERT INTO ${qualifyTable('tax_categories')} (id, owner_id) VALUES ($1, $2)`,
        [categoryId, OWNER_ID],
      );
    }
    for (const [accountId, accountNumber, type, categoryId] of ACCOUNTS) {
      await client.query(
        `INSERT INTO ${qualifyTable('financial_accounts')}
           (id, account_number, account_name, type, owner, owner_id)
         VALUES ($1, $2, $2, $3, $4, $4)`,
        [accountId, accountNumber, type, OWNER_ID],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('financial_accounts_tax_categories')}
           (financial_account_id, currency, tax_category_id, owner_id)
         VALUES ($1, 'ILS', $2, $3)`,
        [accountId, categoryId, OWNER_ID],
      );
    }
    await client.query(
      `INSERT INTO ${qualifyTable('financial_bank_accounts')}
         (id, bank_number, branch_number, owner_id)
       VALUES ($1, $2, $3, $4)`,
      [BANK_ACCOUNT_ID, BANK.bankNumber, BANK.branchNumber, OWNER_ID],
    );
    await copyAdminContext(client, SEEDED_ADMIN_ID, OWNER_ID, {
      payoneer_business_id: WALLET_BUSINESS_ID,
      poalim_business_id: BANK_BUSINESS_ID,
      securities_context: {
        taxCategories: {
          foreignSecuritiesFees: FEES_CATEGORY_ID,
          foreignDividendIncome: DIVIDEND_CATEGORY_ID,
          foreignDividendWithholdingTax: WITHHOLDING_CATEGORY_ID,
          foreignSecuritiesClearing: CLEARING_CATEGORY_ID,
        },
      },
    });
    await client.query(
      `INSERT INTO ${qualifyTable('tags')} (id, name, owner_id) VALUES ($1, $2, $3)`,
      [TAG_ID, 'automation-lock-savings', OWNER_ID],
    );
    await ensureUserAccount(client, USER_ID);
    await client.query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
       VALUES ($1, $2, 'business_owner')`,
      [USER_ID, OWNER_ID],
    );
  });
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await removeOwner();
  await insertOwner();

  const pool = db.getPool();
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  yoga = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
    context: () => ({ env, pool, rawAuth: { authType: 'devBypass', token: USER_ID } }),
  });
});

beforeEach(removeCharges);

afterAll(async () => {
  if (db) {
    await removeOwner();
  }
});

/** The charges, of those given, that are still there. */
const existingCharges = async (...chargeIds: string[]) =>
  (
    await query<{ id: string }>(`SELECT id FROM ${qualifyTable('charges')} WHERE id = ANY($1)`, [
      chargeIds,
    ])
  ).map(row => row.id);

const transactionsOf = async (chargeId: string) =>
  (
    await query<{ id: string }>(
      `SELECT id FROM ${qualifyTable('transactions')} WHERE charge_id = $1`,
      [chargeId],
    )
  )
    .map(row => row.id)
    .sort();

describe('merging transfers between own accounts across the ledger lock', () => {
  type Details = Parameters<typeof insertCharge>[1];

  /** A withdrawal of 980 from the wallet that reached the bank in full. */
  async function insertTransfer(
    withdrawalDate: string,
    depositDate: string,
    details: { withdrawal?: Details; deposit?: Details } = {},
  ) {
    const withdrawal = await insertCharge('withdrawal', details.withdrawal);
    const deposit = await insertCharge('deposit', details.deposit);
    const transactions = [
      await insertTransaction('withdrawal', {
        chargeId: withdrawal,
        accountId: WALLET_ACCOUNT_ID,
        amount: -980,
        date: withdrawalDate,
        description: 'Withdrawal to bank',
        businessId: BANK_BUSINESS_ID,
        // names the other account, as the ledger of a single side needs
        reference: BANK_NUMBER,
        origin: 'PAYONEER',
      }),
      await insertTransaction('deposit', {
        chargeId: deposit,
        accountId: BANK_ACCOUNT_ID,
        amount: 980,
        date: depositDate,
        description: `Transfer from ${OWNER_NAME}`,
        businessId: WALLET_BUSINESS_ID,
        reference: WALLET_NUMBER,
      }),
    ];
    await regenerate(withdrawal, deposit);
    await lockLedger();
    const before = await storedRecords(withdrawal, deposit);
    return { withdrawal, deposit, transactions, before, frozen: before.filter(isFrozen) };
  }

  it.each([
    ['withdrawal', '2024-12-30', '2025-01-02'],
    // the two sides can be a day apart either way (time zones)
    ['deposit', '2025-01-01', '2024-12-31'],
  ] as const)('keeps the charge of a locked %s', async (kept, withdrawalDate, depositDate) => {
    const { transactions, frozen, ...charges } = await insertTransfer(withdrawalDate, depositDate);
    const keptId = charges[kept];
    expect(frozen).toHaveLength(1);
    expect(frozen[0].charge_id).toBe(keptId);

    expect(await runAutomation('MERGE_OWN_ACCOUNT_TRANSFERS')).toMatchObject({
      state: 'SUCCEEDED',
      affectedCount: 1,
    });

    expect(await existingCharges(charges.withdrawal, charges.deposit)).toEqual([keptId]);
    expect(await transactionsOf(keptId)).toEqual(transactions.toSorted());
    expect((await storedRecords(keptId)).filter(isFrozen)).toEqual(frozen);

    await regenerate(keptId);
    const after = await storedRecords(keptId);
    expect(after.filter(isFrozen)).toEqual(frozen);
    expect(netByAccount(after)).toMatchObject({
      [WALLET_CATEGORY_ID]: -980,
      [BANK_CATEGORY_ID]: 980,
    });
  });

  it.each([
    ['a description', { description: 'Savings' }],
    ['tags', { isTagged: true }],
  ])('leaves it to a person when the open charge has %s', async (_, details) => {
    const { withdrawal, deposit, before } = await insertTransfer('2025-01-01', '2024-12-31', {
      withdrawal: details,
      deposit: { description: 'Transfer' },
    });

    expect(await runAutomation('MERGE_OWN_ACCOUNT_TRANSFERS')).toMatchObject({
      state: 'COMPLETED_WITH_ERRORS',
      affectedCount: 0,
      errors: [expect.stringContaining('the other one has a description or tags')],
    });

    expect((await existingCharges(withdrawal, deposit)).sort()).toEqual(
      [withdrawal, deposit].sort(),
    );
    expect(await storedRecords(withdrawal, deposit)).toEqual(before);
  });

  it('changes nothing between two locked charges', async () => {
    const { withdrawal, deposit, before } = await insertTransfer('2024-12-02', '2024-12-03');

    expect(await runAutomation('MERGE_OWN_ACCOUNT_TRANSFERS')).toMatchObject({
      state: 'SUCCEEDED',
      affectedCount: 0,
    });

    expect(await existingCharges(withdrawal, deposit)).toHaveLength(2);
    expect(await storedRecords(withdrawal, deposit)).toEqual(before);
  });
});

describe('splitting a withholding correction out of a charge with locked records', () => {
  const SECURITY = '7654321';
  const ORIGINAL_DAY = '2024-11-04';
  const POSTING_DAY = '2025-03-19';

  async function insertExecution(
    name: string,
    row: { net: number; gross: number; tax: number; fee: number; settled: string; cancels?: true },
  ) {
    await query(
      `INSERT INTO ${qualifyTable('poalim_securities_transactions')} (
         id, owner_id, bank_number, branch_number, account_number, security, trade_date, value_date,
         settlement_date, trade_type, transaction_type, trade_currency, settlement_currency,
         commissions_currency, trade_gross_value_trade_currency, net_value_trade_currency,
         net_value_settlement_currency, foreign_tax_value_settlement_currency,
         trade_commission_value_nis, trade_commission_value_trade_currency, is_cancel_transaction,
         nv, issuer_country_code, isin, occurrence
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $8, 'דבידנד תשלום', 'תשלומים ואירועי חברה',
         'שקל חדש', 'שקל חדש', 'שקל חדש', $9, $10, $10, $11, $12, 0, $13, 0, 'US',
         'US0000000000', $14)`,
      [
        id('execution', name),
        OWNER_ID,
        BANK.bankNumber,
        BANK.branchNumber,
        BANK.accountNumber,
        SECURITY,
        ORIGINAL_DAY,
        row.settled,
        row.gross,
        row.net,
        row.tax,
        row.fee,
        row.cancels ? 'כן' : 'לא',
        name.length,
      ],
    );
  }

  /**
   * A dividend of 1000 paid with 300 withheld, cancelled and paid again with 250 withheld, all once
   * merged into the charge of the original payment and locked there: the cash of the correction is
   * debited on the original day.
   */
  async function insertMergedCorrection() {
    await insertExecution('original', { gross: 1000, net: 700, tax: 300, fee: 10, settled: ORIGINAL_DAY });
    await insertExecution('cancelled', {
      gross: -1000,
      net: -700,
      tax: -300,
      fee: -10,
      settled: POSTING_DAY,
      cancels: true,
    });
    await insertExecution('paid-again', { gross: 1000, net: 750, tax: 250, fee: 10, settled: POSTING_DAY });

    const chargeId = await insertCharge('dividend', { type: 'FOREIGN_SECURITIES' });
    const cash = (name: string, amount: number, date: string) =>
      insertTransaction(name, {
        chargeId,
        accountId: BANK_ACCOUNT_ID,
        amount,
        date,
        debitDate: ORIGINAL_DAY,
        description: `דיבידנד 000${SECURITY}`,
        businessId: SECURITY_BUSINESS_ID,
      });
    const fee = (name: string, amount: number, date: string) =>
      insertTransaction(name, {
        chargeId,
        accountId: BANK_ACCOUNT_ID,
        amount,
        date,
        description: amount > 0 ? 'CANC SEC FEE' : 'FSEC PYMNT FEE',
        reference: SECURITY,
        businessId: BANK_BUSINESS_ID,
        isFee: true,
      });
    const original = [
      await cash('original', 700, ORIGINAL_DAY),
      await fee('original-fee', -10, ORIGINAL_DAY),
    ];
    const correction = [
      await cash('cancelled', -700, POSTING_DAY),
      await cash('paid-again', 750, POSTING_DAY),
      await fee('refunded-fee', 10, POSTING_DAY),
      await fee('new-fee', -10, POSTING_DAY),
    ];
    return { chargeId, original, correction };
  }

  it.each([
    ['the original charge first', false],
    ['the new charge first', true],
  ])('keeps the balances and the locked records, regenerating %s', async (_, newFirst) => {
    const { chargeId, original, correction } = await insertMergedCorrection();
    await regenerate(chargeId);
    await lockLedger();
    const before = await storedRecords(chargeId);
    const frozen = before.filter(isFrozen);
    // the cash of the correction is among the locked records
    expect(frozen.length).toBeGreaterThan(2);
    const balances = netByAccount(before);
    expect(balances[BANK_CATEGORY_ID]).toBe(740);

    expect(await runAutomation('MERGE_DIVIDEND_CORRECTION_CHARGES')).toMatchObject({
      state: 'SUCCEEDED',
      affectedCount: 1,
    });

    const [{ charge_id: newChargeId }] = await query<{ charge_id: string }>(
      `SELECT DISTINCT charge_id FROM ${qualifyTable('transactions')} WHERE id = ANY($1)`,
      [correction],
    );
    expect(newChargeId).not.toBe(chargeId);
    expect(await transactionsOf(newChargeId)).toEqual(correction.toSorted());
    expect(await transactionsOf(chargeId)).toEqual(original.toSorted());
    // the split writes no ledger: the records stay with the original charge until it is regenerated
    expect(await storedRecords(chargeId, newChargeId)).toEqual(before);

    const [first, second] = newFirst ? [newChargeId, chargeId] : [chargeId, newChargeId];
    await regenerate(first);
    // Until the other one is regenerated too, the correction (50 net) is counted twice or not at all:
    // the new charge books it, and the original one reverses its locked records of it.
    expect(netByAccount(await storedRecords(chargeId, newChargeId))[BANK_CATEGORY_ID]).toBe(
      newFirst ? 740 + 50 : 740 - 50,
    );
    await regenerate(second);

    const after = await storedRecords(chargeId, newChargeId);
    expect(after.filter(isFrozen)).toEqual(frozen);
    expect(netByAccount(after)).toEqual(balances);

    // and a second regeneration finds nothing to do
    await regenerate(chargeId, newChargeId);
    expect(await storedRecords(chargeId, newChargeId)).toEqual(after);
  });
});
