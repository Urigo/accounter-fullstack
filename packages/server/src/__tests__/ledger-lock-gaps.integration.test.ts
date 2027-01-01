import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { AdminContextProvider } from '../modules/admin-context/providers/admin-context.provider.js';
import { getChargeLedgerValidationStatus } from '../modules/charges/helpers/ledger-validation-status.helper.js';
import { ledgerGenerationByCharge } from '../modules/ledger/helpers/ledger-by-charge-type.helper.js';
import { LedgerProvider } from '../modules/ledger/providers/ledger.provider.js';
import { createGraphQLApp } from '../modules-app.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { CountryCode, Currency } from '../shared/enums.js';
import type { TimelessDateString } from '../shared/types/index.js';
import { createLedgerTestContext } from '../test-utils/ledger-injector.js';
import {
  createBusiness,
  createCharge,
  createDocument,
  createFinancialAccount,
  createTaxCategory,
  createTransaction,
} from './factories/index.js';
import { copyAdminContext } from './helpers/admin-context-builder.js';
import { TestDatabase } from './helpers/db-setup.js';
import { insertFixture } from './helpers/fixture-loader.js';
import type { Fixture } from './helpers/fixture-types.js';
import { qualifyTable } from './helpers/test-db-config.js';
import { queryPastLedgerLockTrigger } from './helpers/locked-ledger-records.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';

/**
 * The gaps in the ledger lock that issue #5742 lists, each shown through the real application and
 * a real database. Every test states what a locked (closed and filed) year needs, so each one
 * fails while its gap is open. All data here is made up.
 *
 * The books are locked up to 2024-12-31.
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
                throw new Error(`${String(key)} is stubbed in the ledger lock gaps test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const OWNER_ID = makeUUID('business', 'ledger-lock-gaps-owner');
/** The business `db.seedAdmin()` creates; its admin context is the template for the owner's */
const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const USER_ID = makeUUID('user', 'ledger-lock-gaps-user');

const LOCK_DATE = '2024-12-31';

const SUPPLIER_ID = makeUUID('business', 'ledger-lock-gaps-supplier');
const EXPENSE_ID = makeUUID('tax-category', 'ledger-lock-gaps-expense');
const BANK_ID = makeUUID('tax-category', 'ledger-lock-gaps-bank');
const ACCOUNT_NUMBER = 'LEDGER-LOCK-GAPS-001';

/** A charge wholly in the locked year: an invoice and its payment in June 2024. */
const LOCKED_CHARGE = makeUUID('charge', 'ledger-lock-gaps-locked');
const LOCKED_DOCUMENT = makeUUID('document', 'ledger-lock-gaps-locked');
const LOCKED_TRANSACTION = makeUUID('transaction', 'ledger-lock-gaps-locked');
/** A charge invoiced on 20 Dec 2024; its payment of 10 Jan 2025 arrives after the lock. */
const SPANNING_CHARGE = makeUUID('charge', 'ledger-lock-gaps-spanning');
const SPANNING_DOCUMENT = makeUUID('document', 'ledger-lock-gaps-spanning');
const SPANNING_TRANSACTION = makeUUID('transaction', 'ledger-lock-gaps-spanning');
/** A charge of March 2024 whose ledger was never generated. */
const UNBOOKED_CHARGE = makeUUID('charge', 'ledger-lock-gaps-unbooked');
const UNBOOKED_DOCUMENT = makeUUID('document', 'ledger-lock-gaps-unbooked');

function invoice(
  id: string,
  chargeId: string,
  date: string,
  serial: string,
  vat: number | null = 17,
) {
  return createDocument(
    {
      charge_id: chargeId,
      creditor_id: SUPPLIER_ID,
      debtor_id: OWNER_ID,
      type: 'INVOICE',
      total_amount: 117,
      currency_code: Currency.Ils,
      date,
      owner_id: OWNER_ID,
    },
    { id, serial_number: serial, vat_amount: vat, owner_id: OWNER_ID },
  );
}

function payment(id: string, chargeId: string, date: string) {
  return createTransaction(
    {
      charge_id: chargeId,
      business_id: SUPPLIER_ID,
      amount: '-117.00',
      currency: Currency.Ils,
      event_date: date,
      is_fee: false,
      owner_id: OWNER_ID,
    },
    {
      id,
      account_id: ACCOUNT_NUMBER,
      source_description: 'ledger lock gaps payment',
      debit_date: date,
      current_balance: '0',
      owner_id: OWNER_ID,
    },
  );
}

const charge = (id: string, description: string) =>
  createCharge(
    { owner_id: OWNER_ID, tax_category_id: EXPENSE_ID, user_description: description },
    { id },
  );

const fixture: Fixture = {
  businesses: {
    businesses: [
      // the owner is seeded before the fixture; it is listed for the fixture's own validation
      createBusiness({
        id: OWNER_ID,
        name: 'Ledger lock gaps owner',
        country: CountryCode.Israel,
      }),
      createBusiness({
        id: SUPPLIER_ID,
        name: 'Ledger lock gaps supplier',
        country: CountryCode.Israel,
        exemptDealer: false,
        ownerId: OWNER_ID,
      }),
    ],
  },
  taxCategories: {
    taxCategories: [
      createTaxCategory({ id: EXPENSE_ID, name: 'Ledger lock gaps expense', ownerId: OWNER_ID }),
      createTaxCategory({ id: BANK_ID, name: 'Ledger lock gaps bank', ownerId: OWNER_ID }),
    ],
  },
  accounts: {
    accounts: [
      createFinancialAccount({
        accountNumber: ACCOUNT_NUMBER,
        type: 'BANK_ACCOUNT',
        ownerId: OWNER_ID,
      }),
    ],
  },
  accountTaxCategories: {
    mappings: [
      {
        accountNumber: ACCOUNT_NUMBER,
        currency: Currency.Ils,
        taxCategoryId: BANK_ID,
        ownerId: OWNER_ID,
      },
    ],
  },
  charges: {
    charges: [
      charge(LOCKED_CHARGE, 'ledger lock gaps: locked year'),
      charge(SPANNING_CHARGE, 'ledger lock gaps: spans the lock'),
      charge(UNBOOKED_CHARGE, 'ledger lock gaps: no ledger'),
    ],
  },
  transactions: {
    transactions: [payment(LOCKED_TRANSACTION, LOCKED_CHARGE, '2024-06-30')],
  },
  documents: {
    documents: [
      invoice(LOCKED_DOCUMENT, LOCKED_CHARGE, '2024-06-30', 'LLG-1'),
      // no VAT: the test database has no VAT rates to check one against
      invoice(SPANNING_DOCUMENT, SPANNING_CHARGE, '2024-12-20', 'LLG-2', null),
      invoice(UNBOOKED_DOCUMENT, UNBOOKED_CHARGE, '2024-03-01', 'LLG-3'),
    ],
  },
};

type GraphQLResponse = {
  data?: Record<string, unknown> | null;
  errors?: Array<{ message: string; extensions?: Record<string, unknown> }>;
};

let db: TestDatabase;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

async function graphql(query: string, variables: Record<string, unknown>) {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  return (await response.json()) as GraphQLResponse;
}

async function withSuperuserClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.getPool().connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}

async function rows<T extends Record<string, unknown>>(sql: string, params: unknown[] = []) {
  const result = await withSuperuserClient(client => client.query<T>(sql, params));
  return result.rows;
}

/** The ledger lock as `moveLedgerLock` leaves it: the date, and the flag on every record up to it. */
async function setLedgerLock(date: string | null) {
  await withSuperuserClient(async client => {
    await client.query(
      `UPDATE ${qualifyTable('businesses_admin')} SET ledger_lock = $1 WHERE id = $2`,
      [date, OWNER_ID],
    );
    await queryPastLedgerLockTrigger(
      client,
      `UPDATE ${qualifyTable('ledger_records')}
       SET locked = ($1::date IS NOT NULL AND (invoice_date <= $1::date OR value_date <= $1::date))
       WHERE owner_id = $2`,
      [date, OWNER_ID],
    );
  });
}

/** A stored record of the owner that books 100 on the expense account against the supplier. */
async function seedRecord(chargeId: string, date: string, description: string) {
  await withSuperuserClient(client =>
    client.query(
      `INSERT INTO ${qualifyTable('ledger_records')}
         (owner_id, charge_id, currency, invoice_date, value_date, description,
          debit_entity1, debit_local_amount1, credit_entity1, credit_local_amount1)
       VALUES ($1, $2, 'ILS', $3, $3, $4, $5, 100, $6, 100)`,
      [OWNER_ID, chargeId, date, description, EXPENSE_ID, SUPPLIER_ID],
    ),
  );
}

/** The bank row of 10 Jan 2025 that pays the spanning charge's invoice, as the fixture loader inserts one. */
async function insertSpanningPayment() {
  await withSuperuserClient(async client => {
    const originKey = makeUUID('raw-transaction', 'ledger-lock-gaps-spanning');
    const { rows: rawRows } = await client.query<{ id: string }>(
      `INSERT INTO ${qualifyTable('transactions_raw_list')} (etherscan_id) VALUES ($1) RETURNING id`,
      [originKey],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('transactions')}
         (id, account_id, charge_id, source_id, source_description, currency, event_date,
          debit_date, amount, current_balance, business_id, is_fee, source_reference,
          source_origin, origin_key, currency_rate, owner_id)
       SELECT $1, t.account_id, $2, $3, 'ledger lock gaps payment', 'ILS', '2025-01-10',
          '2025-01-10', -117, 0, $4, FALSE, 'TEST-REF', 'TEST', $5, 1, $6
       FROM ${qualifyTable('transactions')} t WHERE t.id = $7`,
      [
        SPANNING_TRANSACTION,
        SPANNING_CHARGE,
        rawRows[0]!.id,
        SUPPLIER_ID,
        originKey,
        OWNER_ID,
        LOCKED_TRANSACTION,
      ],
    );
  });
}

const newLedgerContext = () =>
  createLedgerTestContext({ pool: db.getPool(), env, moduleId: 'ledger', businessId: OWNER_ID });

async function loadCharge(chargeId: string) {
  const [stored] = await rows(`SELECT * FROM ${qualifyTable('charges')} WHERE id = $1`, [chargeId]);
  return stored as never;
}

/** Deletes everything the suite created; safe to run when nothing exists */
async function removeOwner() {
  await withSuperuserClient(async client => {
    for (const table of [
      'ledger_records',
      'documents',
      'transactions',
      'charges',
      'financial_accounts_tax_categories',
      'financial_accounts',
      'tax_categories',
    ]) {
      const sql = `DELETE FROM ${qualifyTable(table)} WHERE owner_id = $1`;
      await (table === 'ledger_records'
        ? queryPastLedgerLockTrigger(client, sql, [OWNER_ID])
        : client.query(sql, [OWNER_ID]));
    }
    await client.query(`DELETE FROM ${qualifyTable('audit_logs')} WHERE business_id = $1`, [
      OWNER_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = $1`, [SUPPLIER_ID]);
    await client.query(
      `DELETE FROM ${qualifyTable('financial_entities')} WHERE owner_id = $1 AND id <> $1`,
      [OWNER_ID],
    );
    await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = $1`, [
      USER_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = $1`, [OWNER_ID]);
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

/** The source rows as seeded, no stored ledger but the locked charge's, and the lock on. */
async function reset() {
  await withSuperuserClient(async client => {
    await queryPastLedgerLockTrigger(
      client,
      `DELETE FROM ${qualifyTable('ledger_records')} WHERE owner_id = $1`,
      [OWNER_ID],
    );
    await client.query(`DELETE FROM ${qualifyTable('transactions')} WHERE id = $1`, [
      SPANNING_TRANSACTION,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('transactions_raw_list')} WHERE etherscan_id = $1`, [
      makeUUID('raw-transaction', 'ledger-lock-gaps-spanning'),
    ]);
    await client.query(`DELETE FROM ${qualifyTable('audit_logs')} WHERE business_id = $1`, [
      OWNER_ID,
    ]);
    await client.query(
      `UPDATE ${qualifyTable('documents')} SET vat_amount = 17, total_amount = 117, date = $2
       WHERE id = $1`,
      [LOCKED_DOCUMENT, '2024-06-30'],
    );
    await client.query(
      `UPDATE ${qualifyTable('transactions')} SET debit_date_override = NULL, is_fee = FALSE
       WHERE id = $1`,
      [LOCKED_TRANSACTION],
    );
  });
  await seedRecord(LOCKED_CHARGE, '2024-06-30', 'locked year expense');
  await setLedgerLock(LOCK_DATE);
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await removeOwner();

  await withSuperuserClient(async client => {
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
       VALUES ($1, 'Ledger lock gaps owner', 'business', NULL)`,
      [OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id) VALUES ($1, 'ISR', $1)`,
      [OWNER_ID],
    );
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
      [OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('businesses_admin')} (id, owner_id) VALUES ($1, $1)`,
      [OWNER_ID],
    );
    await copyAdminContext(client, SEEDED_ADMIN_ID, OWNER_ID);
    await ensureUserAccount(client, USER_ID);
    await client.query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
       VALUES ($1, $2, 'business_owner')`,
      [USER_ID, OWNER_ID],
    );

    await client.query('BEGIN');
    try {
      await insertFixture(client, fixture, OWNER_ID);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  });

  const pool = db.getPool();
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  yoga = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
    context: () => ({ env, pool, rawAuth: { authType: 'devBypass', token: USER_ID } }),
  });
});

beforeEach(reset);

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeOwner();
  await db.close();
});

/** Whether the response refused the change: a GraphQL error, or a CommonError result. */
function refused(result: GraphQLResponse, field: string): boolean {
  if (result.errors?.length) {
    return true;
  }
  const value = result.data?.[field] as { __typename?: string } | undefined;
  return value?.__typename === 'CommonError';
}

describe('gap 1: a charge with dates on both sides of the lock', () => {
  it('books or flags a payment of the open year that joins a charge invoiced in the locked year', async () => {
    // Before the lock: only the invoice of 20 Dec 2024 is there, and its ledger is stored.
    await setLedgerLock(null);
    const generated = await ledgerGenerationByCharge(
      await loadCharge(SPANNING_CHARGE),
      { insertLedgerRecordsIfNotExists: true },
      newLedgerContext() as never,
      {} as never,
    );
    expect(generated && 'message' in generated ? generated.message : null).toBeNull();
    const before = await rows<{ invoice_date: Date }>(
      `SELECT invoice_date FROM ${qualifyTable('ledger_records')} WHERE charge_id = $1`,
      [SPANNING_CHARGE],
    );
    expect(before.length).toBeGreaterThan(0);

    // The year is locked, and then the bank row of 10 Jan 2025 that pays the invoice comes in.
    await setLedgerLock(LOCK_DATE);
    await insertSpanningPayment();

    const regenerated = await graphql(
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
      { chargeIds: [SPANNING_CHARGE] },
    );
    const context = newLedgerContext();
    const status = await getChargeLedgerValidationStatus(
      await loadCharge(SPANNING_CHARGE),
      context as never,
      {} as never,
    );
    const openYearRecords = await rows(
      `SELECT id FROM ${qualifyTable('ledger_records')}
       WHERE charge_id = $1 AND invoice_date > $2 AND value_date > $2`,
      [SPANNING_CHARGE, LOCK_DATE],
    );

    // Either the January payment is in the ledger, or the charge says its ledger is out of date.
    expect({
      regenerate: regenerated.data?.regenerateLedgerRecords ?? regenerated.errors,
      status,
      openYearRecords: openYearRecords.length,
    }).toSatisfy(
      (outcome: { status: string; openYearRecords: number }) =>
        outcome.openYearRecords > 0 || outcome.status !== 'VALID',
    );
  });
});

/*
 * Gaps 2 and 3 of #5742 are open: each test below states what should hold and is marked
 * `it.fails`, so it turns red on the day the gap is closed and the mark has to come off.
 */
describe('gap 2: a document of the locked year', () => {
  const updateDocument = (fields: Record<string, unknown>) =>
    graphql(
      /* GraphQL */ `
        mutation ($documentId: UUID!, $fields: UpdateDocumentFieldsInput!) {
          updateDocument(documentId: $documentId, fields: $fields) {
            __typename
            ... on CommonError {
              message
            }
          }
        }
      `,
      { documentId: LOCKED_DOCUMENT, fields },
    );

  const storedDocument = async () =>
    (
      await rows<{ vat_amount: string; date: Date; charge_id: string | null }>(
        `SELECT vat_amount, date::text AS date, charge_id FROM ${qualifyTable('documents')} WHERE id = $1`,
        [LOCKED_DOCUMENT],
      )
    )[0];

  it.fails('keeps its VAT amount, which the VAT report of the filed month reads', async () => {
    const result = await updateDocument({ vat: { raw: 1, currency: 'ILS' } });

    expect(Number((await storedDocument())?.vat_amount)).toBe(17);
    expect(refused(result, 'updateDocument')).toBe(true);
  });

  it.fails('keeps its date: it cannot be moved out of the locked year', async () => {
    const result = await updateDocument({ date: '2025-02-01' });

    expect((await storedDocument())?.date).toBe('2024-06-30');
    expect(refused(result, 'updateDocument')).toBe(true);
  });

  it.fails('cannot be deleted', async () => {
    const result = await graphql(
      /* GraphQL */ `
        mutation ($documentId: UUID!) {
          deleteDocument(documentId: $documentId) {
            success
          }
        }
      `,
      { documentId: LOCKED_DOCUMENT },
    );

    const stored = await storedDocument();
    // put it back for the tests that follow, whatever happened
    if (!stored) {
      await withSuperuserClient(client =>
        client.query(
          `INSERT INTO ${qualifyTable('documents')}
             (id, type, serial_number, date, total_amount, currency_code, vat_amount, charge_id,
              debtor_id, creditor_id, owner_id)
           VALUES ($1, 'INVOICE', 'LLG-1', '2024-06-30', 117, 'ILS', 17, $2, $3, $4, $3)`,
          [LOCKED_DOCUMENT, LOCKED_CHARGE, OWNER_ID, SUPPLIER_ID],
        ),
      );
    }
    expect(stored).toBeDefined();
    expect(refused(result, 'deleteDocument')).toBe(true);
  });
});

describe('gap 3: a bank transaction of the locked year', () => {
  const updateTransaction = (fields: Record<string, unknown>) =>
    graphql(
      /* GraphQL */ `
        mutation ($transactionId: UUID!, $fields: UpdateTransactionInput!) {
          updateTransaction(transactionId: $transactionId, fields: $fields) {
            __typename
            ... on CommonError {
              message
            }
          }
        }
      `,
      { transactionId: LOCKED_TRANSACTION, fields },
    );

  const storedTransaction = async () =>
    (
      await rows<{ debit_date_override: string | null; is_fee: boolean; charge_id: string }>(
        `SELECT debit_date_override::text AS debit_date_override, is_fee, charge_id
         FROM ${qualifyTable('transactions')} WHERE id = $1`,
        [LOCKED_TRANSACTION],
      )
    )[0];

  it.fails('keeps its debit date: an override cannot move it into the open year', async () => {
    const result = await updateTransaction({ effectiveDate: '2025-01-05' });

    expect((await storedTransaction())?.debit_date_override).toBeNull();
    expect(refused(result, 'updateTransaction')).toBe(true);
  });

  it.fails('keeps its fee flag, which decides how the ledger books it', async () => {
    const result = await updateTransaction({ isFee: true });

    expect((await storedTransaction())?.is_fee).toBe(false);
    expect(refused(result, 'updateTransaction')).toBe(true);
  });
});

describe('gap 4: locking a year (step 8 of the annual audit)', () => {
  it('is refused while a charge of the year has no stored ledger', async () => {
    await setLedgerLock(null);
    // UNBOOKED_CHARGE has an invoice of March 2024 and no ledger records.
    const result = await graphql(
      /* GraphQL */ `
        mutation ($date: TimelessDate!) {
          lockLedgerRecords(date: $date)
        }
      `,
      { date: LOCK_DATE },
    );

    const [admin] = await rows<{ ledger_lock: string | null }>(
      `SELECT ledger_lock::text AS ledger_lock FROM ${qualifyTable('businesses_admin')} WHERE id = $1`,
      [OWNER_ID],
    );
    expect(admin?.ledger_lock).toBeNull();
    expect(result.errors?.length).toBeGreaterThan(0);
  });
});

describe('gap 5: a ledger write that started before the lock moved', () => {
  it('reads the lock date when it writes, not when its request began', async () => {
    await setLedgerLock(null);
    const context = newLedgerContext();
    // The request reads the owner's admin context while the ledger is open: every request does,
    // and a batch regeneration does it for its first charge and writes its last one minutes later.
    const adminContextProvider = context.injector.get(AdminContextProvider);
    await adminContextProvider.getVerifiedAdminContext();
    await adminContextProvider.adminContextByOwnerIdLoader.load(OWNER_ID);

    // The year is locked by someone else while that request is still working.
    await setLedgerLock(LOCK_DATE);

    const date = '2024-08-15' as TimelessDateString;
    const write = context.injector.get(LedgerProvider).insertLedgerRecords({
      ledgerRecords: [
        {
          chargeId: UNBOOKED_CHARGE,
          ownerId: OWNER_ID,
          currency: Currency.Ils,
          invoiceDate: date,
          valueDate: date,
          description: 'written after the lock',
          debitEntity1: EXPENSE_ID,
          debitLocalAmount1: '100',
          creditEntity1: SUPPLIER_ID,
          creditLocalAmount1: '100',
        } as never,
      ],
    });
    const outcome = await write.then(
      () => 'written',
      (error: Error) => error.message,
    );

    const written = await rows(
      `SELECT id FROM ${qualifyTable('ledger_records')} WHERE charge_id = $1`,
      [UNBOOKED_CHARGE],
    );
    expect(written).toHaveLength(0);
    expect(outcome).toContain('ledger lock');
  });
});

describe('gap 6: a write to a locked record that bypasses the application', () => {
  type Stored = Record<string, unknown> & { id: string; locked: boolean };
  /** The whole stored row, apart from `updated_at`, which every UPDATE touches. */
  const recordsOf = async (chargeId: string) =>
    (
      await rows<{ record: Stored }>(
        `SELECT to_jsonb(r) - 'updated_at' AS record FROM ${qualifyTable('ledger_records')} r
         WHERE charge_id = $1 ORDER BY id`,
        [chargeId],
      )
    ).map(row => row.record);
  const lockedRecord = async () => (await recordsOf(LOCKED_CHARGE))[0]!;

  /** A statement on a connection of its own, as someone with database access would run it. */
  const plainSql = (text: string, params: unknown[]) =>
    withSuperuserClient(client =>
      client.query(text, params).then(
        result => `done: ${result.rowCount}`,
        (error: Error & { code?: string }) => `${error.code}: ${error.message}`,
      ),
    );

  it.each([
    ['an amount', 'debit_local_amount1 = 999, credit_local_amount1 = 999', []],
    ['a date', `invoice_date = '2025-03-01', value_date = '2025-03-01'`, []],
    ['an account', 'debit_entity1 = credit_entity1', []],
    ['the description', `description = 'rewritten'`, []],
    ['the charge it belongs to', 'charge_id = $2', [UNBOOKED_CHARGE]],
    ['the locked flag', 'locked = FALSE', []],
  ] as const)('cannot change %s with plain SQL', async (_what, assignment, params) => {
    const before = await lockedRecord();
    expect(before.locked).toBe(true);

    const outcome = await plainSql(
      `UPDATE ${qualifyTable('ledger_records')} SET ${assignment} WHERE id = $1`,
      [before.id, ...params],
    );

    expect(outcome).toBe(`23001: Ledger record ${before.id} is locked and cannot be changed`);
    expect(await lockedRecord()).toEqual(before);
  });

  it('cannot be deleted with plain SQL', async () => {
    const before = await lockedRecord();

    const outcome = await plainSql(`DELETE FROM ${qualifyTable('ledger_records')} WHERE id = $1`, [
      before.id,
    ]);

    expect(outcome).toBe(`23001: Ledger record ${before.id} is locked and cannot be deleted`);
    expect(await lockedRecord()).toEqual(before);
  });

  it('fails a statement over many records as a whole, leaving the open ones too', async () => {
    await seedRecord(UNBOOKED_CHARGE, '2025-02-01', 'open year expense');
    const open = await recordsOf(UNBOOKED_CHARGE);
    expect(open.map(record => record.locked)).toEqual([false]);

    const outcome = await plainSql(
      `UPDATE ${qualifyTable('ledger_records')} SET description = 'rewritten' WHERE owner_id = $1`,
      [OWNER_ID],
    );

    expect(outcome).toContain('23001');
    expect(await recordsOf(UNBOOKED_CHARGE)).toEqual(open);
  });

  it('lets through an UPDATE that leaves the locked record as it was', async () => {
    const before = await lockedRecord();

    const outcome = await plainSql(
      `UPDATE ${qualifyTable('ledger_records')}
       SET description = description, charge_id = charge_id, locked = TRUE WHERE id = $1`,
      [before.id],
    );

    expect(outcome).toBe('done: 1');
    expect(await lockedRecord()).toEqual(before);
  });

  it('leaves open records free to change and to delete', async () => {
    await seedRecord(UNBOOKED_CHARGE, '2025-02-01', 'open year expense');
    const [open] = await recordsOf(UNBOOKED_CHARGE);

    expect(
      await plainSql(
        `UPDATE ${qualifyTable('ledger_records')} SET debit_local_amount1 = 50 WHERE id = $1`,
        [open!.id],
      ),
    ).toBe('done: 1');
    expect(
      await plainSql(`DELETE FROM ${qualifyTable('ledger_records')} WHERE id = $1`, [open!.id]),
    ).toBe('done: 1');
  });

  it('lets the lock move mark records, and a reopening leave them marked', async () => {
    await seedRecord(UNBOOKED_CHARGE, '2025-02-01', 'next year expense');
    const lockMutation = /* GraphQL */ `
      mutation ($date: TimelessDate!) {
        lockLedgerRecords(date: $date, overrideReason: "gap 6 test")
      }
    `;

    // the move forward marks the record of February 2025
    const moved = await graphql(lockMutation, { date: '2025-02-28' });
    expect(moved.errors).toBeUndefined();
    expect((await recordsOf(UNBOOKED_CHARGE)).map(record => record.locked)).toEqual([true]);

    // reopening moves the date only: nothing clears a mark, so the trigger has nothing to refuse
    const reopened = await graphql(
      /* GraphQL */ `
        mutation ($date: TimelessDate!) {
          unlockLedger(date: $date, reason: "gap 6 test")
        }
      `,
      { date: LOCK_DATE },
    );
    expect(reopened.errors).toBeUndefined();
    expect((await recordsOf(UNBOOKED_CHARGE)).map(record => record.locked)).toEqual([true]);
    expect((await lockedRecord()).locked).toBe(true);

    // and locking the same period again passes over the records already marked
    const again = await graphql(lockMutation, { date: '2025-02-28' });
    expect(again.errors).toBeUndefined();
  });
});

describe('gap 7: the lock date itself', () => {
  it('is locked for a business trip expense, as it is for the ledger', async () => {
    const result = await graphql(
      /* GraphQL */ `
        mutation ($fields: AddBusinessTripTravelAndSubsistenceExpenseInput!) {
          addBusinessTripTravelAndSubsistenceExpense(fields: $fields)
        }
      `,
      {
        fields: {
          businessTripId: randomUUID(),
          date: LOCK_DATE,
          valueDate: LOCK_DATE,
          amount: 10,
          currency: 'ILS',
        },
      },
    );

    // Whatever else is wrong with this expense, the refusal has to be the ledger lock's.
    expect(result.errors?.[0]?.message).toContain('ledger lock');
  });
});
