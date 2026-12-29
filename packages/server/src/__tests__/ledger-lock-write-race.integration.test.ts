import { createRequire } from 'node:module';
import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { AdminContextProvider } from '../modules/admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../modules/app-providers/tenant-db-client.js';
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
 * A ledger write and a move of the ledger lock take turns (#5742, gap 5). Every write reads the
 * lock date inside its own transaction, with the owner's admin-context row share-locked, so a date
 * the request cached while the ledger was open is never what decides. All data here is made up.
 *
 * The tests use real connections: one holds a transaction open while the other is shown to wait.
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
                throw new Error(`${String(key)} is stubbed in the ledger lock race test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const OWNER_ID = makeUUID('business', 'ledger-lock-race-owner');
/** The business `db.seedAdmin()` creates; its admin context is the template for the owner's */
const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const USER_ID = makeUUID('user', 'ledger-lock-race-user');

const LOCK_DATE = '2024-12-31';

const SUPPLIER_ID = makeUUID('business', 'ledger-lock-race-supplier');
const EXPENSE_ID = makeUUID('tax-category', 'ledger-lock-race-expense');
const BANK_ID = makeUUID('tax-category', 'ledger-lock-race-bank');
const ACCOUNT_NUMBER = 'LEDGER-LOCK-RACE-001';

/** A charge wholly in the locked year: an invoice and its payment in June 2024. */
const LOCKED_CHARGE = makeUUID('charge', 'ledger-lock-race-locked');
const LOCKED_DOCUMENT = makeUUID('document', 'ledger-lock-race-locked');
const LOCKED_TRANSACTION = makeUUID('transaction', 'ledger-lock-race-locked');
/** A charge invoiced on 20 Dec 2024; its payment of 10 Jan 2025 arrives after the lock. */
const SPANNING_CHARGE = makeUUID('charge', 'ledger-lock-race-spanning');
const SPANNING_DOCUMENT = makeUUID('document', 'ledger-lock-race-spanning');
const SPANNING_TRANSACTION = makeUUID('transaction', 'ledger-lock-race-spanning');
/** A charge invoiced on the lock date itself, 31 Dec 2024, and paid on 2 Jan 2025. */
const LOCK_DAY_CHARGE = makeUUID('charge', 'ledger-lock-race-lock-day');
const LOCK_DAY_DOCUMENT = makeUUID('document', 'ledger-lock-race-lock-day');
const LOCK_DAY_TRANSACTION = makeUUID('transaction', 'ledger-lock-race-lock-day');
/** A charge invoiced on 15 Nov 2024 and paid on 5 Jan 2025 whose ledger was never generated. */
const UNBOOKED_CHARGE = makeUUID('charge', 'ledger-lock-race-unbooked');
const UNBOOKED_DOCUMENT = makeUUID('document', 'ledger-lock-race-unbooked');
const UNBOOKED_TRANSACTION = makeUUID('transaction', 'ledger-lock-race-unbooked');

/** The invoices as seeded: what `reset` puts back. No VAT: the test database has no VAT rates. */
const INVOICES = [
  { id: LOCKED_DOCUMENT, chargeId: LOCKED_CHARGE, date: '2024-06-30', serial: 'LLR-1' },
  { id: SPANNING_DOCUMENT, chargeId: SPANNING_CHARGE, date: '2024-12-20', serial: 'LLR-2' },
  { id: LOCK_DAY_DOCUMENT, chargeId: LOCK_DAY_CHARGE, date: LOCK_DATE, serial: 'LLR-3' },
  { id: UNBOOKED_DOCUMENT, chargeId: UNBOOKED_CHARGE, date: '2024-11-15', serial: 'LLR-4' },
];
/** The payments of the open year, which each test adds when its story reaches them. */
const OPEN_YEAR_PAYMENTS = [SPANNING_TRANSACTION, LOCK_DAY_TRANSACTION, UNBOOKED_TRANSACTION];

function invoice(
  id: string,
  chargeId: string,
  date: string,
  serial: string,
  vat: number | null = null,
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
      source_description: 'ledger lock race payment',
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
        name: 'Ledger lock race owner',
        country: CountryCode.Israel,
      }),
      createBusiness({
        id: SUPPLIER_ID,
        name: 'Ledger lock race supplier',
        country: CountryCode.Israel,
        exemptDealer: false,
        ownerId: OWNER_ID,
      }),
    ],
  },
  taxCategories: {
    taxCategories: [
      createTaxCategory({ id: EXPENSE_ID, name: 'Ledger lock race expense', ownerId: OWNER_ID }),
      createTaxCategory({ id: BANK_ID, name: 'Ledger lock race bank', ownerId: OWNER_ID }),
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
      charge(LOCKED_CHARGE, 'ledger lock race: locked year'),
      charge(SPANNING_CHARGE, 'ledger lock race: spans the lock'),
      charge(LOCK_DAY_CHARGE, 'ledger lock race: invoiced on the lock date'),
      charge(UNBOOKED_CHARGE, 'ledger lock race: spans the lock, no ledger'),
    ],
  },
  transactions: {
    transactions: [payment(LOCKED_TRANSACTION, LOCKED_CHARGE, '2024-06-30')],
  },
  documents: {
    documents: INVOICES.map(({ id, chargeId, date, serial }) => invoice(id, chargeId, date, serial)),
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

/** A bank row of the open year that pays a charge's invoice, as the fixture loader inserts one. */
async function insertPayment(transactionId: string, chargeId: string, date: string) {
  await withSuperuserClient(async client => {
    const { rows: rawRows } = await client.query<{ id: string }>(
      `INSERT INTO ${qualifyTable('transactions_raw_list')} (etherscan_id) VALUES ($1) RETURNING id`,
      [transactionId],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('transactions')}
         (id, account_id, charge_id, source_id, source_description, currency, event_date,
          debit_date, amount, current_balance, business_id, is_fee, source_reference,
          source_origin, origin_key, currency_rate, owner_id)
       SELECT $1::uuid, t.account_id, $2, $3, 'ledger lock race payment', 'ILS', $7::date,
          $7::date, -117, 0, $4, FALSE, 'TEST-REF', 'TEST', $1::text, 1, $5
       FROM ${qualifyTable('transactions')} t WHERE t.id = $6`,
      [transactionId, chargeId, rawRows[0]!.id, SUPPLIER_ID, OWNER_ID, LOCKED_TRANSACTION, date],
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

/** The source rows as seeded, no stored ledger, and no lock. */
async function reset() {
  await withSuperuserClient(async client => {
    await queryPastLedgerLockTrigger(
      client,
      `DELETE FROM ${qualifyTable('ledger_records')} WHERE owner_id = $1`,
      [OWNER_ID],
    );
    await client.query(`DELETE FROM ${qualifyTable('transactions')} WHERE id = ANY($1)`, [
      OPEN_YEAR_PAYMENTS,
    ]);
    await client.query(
      `DELETE FROM ${qualifyTable('transactions_raw_list')} WHERE etherscan_id = ANY($1)`,
      [OPEN_YEAR_PAYMENTS],
    );
    await client.query(`DELETE FROM ${qualifyTable('audit_logs')} WHERE business_id = $1`, [
      OWNER_ID,
    ]);
    for (const { id, date, serial } of INVOICES) {
      await client.query(
        `UPDATE ${qualifyTable('documents')}
         SET total_amount = 117, date = $2, serial_number = $3 WHERE id = $1`,
        [id, date, serial],
      );
    }
  });
  await setLedgerLock(null);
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
       VALUES ($1, 'Ledger lock race owner', 'business', NULL)`,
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

type StoredRecord = {
  id: string;
  invoice_date: string;
  value_date: string;
  locked: boolean;
  debit_entity1: string | null;
  credit_entity1: string | null;
  debit_local_amount1: string;
  credit_local_amount1: string;
};

const storedRecords = (chargeId: string) =>
  rows<StoredRecord>(
    `SELECT id, invoice_date::text AS invoice_date, value_date::text AS value_date, locked,
            debit_entity1, credit_entity1, debit_local_amount1, credit_local_amount1
     FROM ${qualifyTable('ledger_records')} WHERE charge_id = $1 ORDER BY invoice_date, id`,
    [chargeId],
  );

/** Stores the charge's ledger from its current rows, with no lock in the way. */
async function storeLedger(chargeId: string) {
  const generated = await ledgerGenerationByCharge(
    await loadCharge(chargeId),
    { insertLedgerRecordsIfNotExists: true },
    newLedgerContext() as never,
    {} as never,
  );
  expect(generated && 'message' in generated ? generated.message : null).toBeNull();
}

type RegenerateResult = {
  __typename: string;
  message?: string;
  validate?: { errors: string[] };
};

async function regenerate(chargeId: string): Promise<RegenerateResult> {
  const result = await graphql(
    /* GraphQL */ `
      mutation ($chargeIds: [UUID!]!) {
        regenerateLedgerRecords(chargeIds: $chargeIds) {
          __typename
          ... on CommonError {
            message
          }
          ... on Ledger {
            validate {
              errors
            }
          }
        }
      }
    `,
    { chargeIds: [chargeId] },
  );
  expect(result.errors).toBeUndefined();
  return (result.data!.regenerateLedgerRecords as RegenerateResult[])[0]!;
}

const WRITE_DATE = '2024-08-15' as TimelessDateString;

const recordInput = (chargeId: string, description: string) =>
  ({
    chargeId,
    ownerId: OWNER_ID,
    currency: Currency.Ils,
    invoiceDate: WRITE_DATE,
    valueDate: WRITE_DATE,
    description,
    debitEntity1: EXPENSE_ID,
    debitLocalAmount1: '100',
    creditEntity1: SUPPLIER_ID,
    creditLocalAmount1: '100',
  }) as never;

/**
 * A request that read the owner's admin context while the ledger was open, as every request does
 * when it begins. A batch regeneration reads it for its first charge and writes its last one
 * minutes later.
 */
async function requestThatBeganBeforeTheLock() {
  const context = newLedgerContext();
  const adminContextProvider = context.injector.get(AdminContextProvider);
  expect((await adminContextProvider.getVerifiedAdminContext()).ledgerLock ?? null).toBeNull();
  await adminContextProvider.adminContextByOwnerIdLoader.load(OWNER_ID);
  return context.injector.get(LedgerProvider);
}

/** Only the date, as a lock move that has not reached this record's flag yet would leave it. */
const setLockDateOnly = (date: string | null) =>
  withSuperuserClient(client =>
    client.query(`UPDATE ${qualifyTable('businesses_admin')} SET ledger_lock = $1 WHERE id = $2`, [
      date,
      OWNER_ID,
    ]),
  );

const storedLock = async () =>
  (
    await rows<{ ledger_lock: string | null }>(
      `SELECT ledger_lock::text AS ledger_lock FROM ${qualifyTable('businesses_admin')} WHERE id = $1`,
      [OWNER_ID],
    )
  )[0]?.ledger_lock ?? null;

const lock = (date: string) =>
  graphql(
    /* GraphQL */ `
      mutation ($date: TimelessDate!, $overrideReason: String) {
        lockLedgerRecords(date: $date, overrideReason: $overrideReason)
      }
    `,
    { date, overrideReason: 'ledger lock race test' },
  );

const outcomeOf = (write: Promise<unknown>) =>
  write.then(
    () => 'written',
    (error: Error) => error.message,
  );

/** Whether the promise is still pending after `ms`: the other side is waiting for a row lock. */
async function stillWaitingAfter(promise: Promise<unknown>, ms = 400): Promise<boolean> {
  const waited = Symbol('waited');
  const first = await Promise.race([
    promise.then(
      () => 'settled',
      () => 'settled',
    ),
    new Promise(resolve => setTimeout(() => resolve(waited), ms)),
  ]);
  return first === waited;
}

/**
 * A lock move by someone else that has written the new date and not committed yet. Returns what
 * ends it: the commit.
 */
async function lockMoveInFlight(date: string): Promise<() => Promise<void>> {
  const client = await db.getPool().connect();
  await client.query('BEGIN');
  await client.query(
    `SELECT ledger_lock FROM ${qualifyTable('businesses_admin')} WHERE id = $1 FOR UPDATE`,
    [OWNER_ID],
  );
  await client.query(
    `UPDATE ${qualifyTable('businesses_admin')} SET ledger_lock = $1 WHERE id = $2`,
    [date, OWNER_ID],
  );
  return async () => {
    try {
      await client.query('COMMIT');
    } finally {
      client.release();
    }
  };
}

describe('a write by a request that began before the year was locked', () => {
  it('is refused when it inserts records', async () => {
    const ledgerProvider = await requestThatBeganBeforeTheLock();
    await setLedgerLock(LOCK_DATE);

    const outcome = await outcomeOf(
      ledgerProvider.insertLedgerRecords({
        ledgerRecords: [recordInput(UNBOOKED_CHARGE, 'written after the lock')],
      }),
    );

    expect(outcome).toContain('ledger lock');
    expect(await storedRecords(UNBOOKED_CHARGE)).toHaveLength(0);
  });

  it('is refused when it stores the first ledger of a charge', async () => {
    const ledgerProvider = await requestThatBeganBeforeTheLock();
    await setLedgerLock(LOCK_DATE);

    const outcome = await outcomeOf(
      ledgerProvider.insertInitialLedgerRecords(UNBOOKED_CHARGE, [
        recordInput(UNBOOKED_CHARGE, 'first ledger after the lock'),
      ]),
    );

    expect(outcome).toContain('ledger lock');
    expect(await storedRecords(UNBOOKED_CHARGE)).toHaveLength(0);
  });

  it('is refused when it changes a record of the locked year', async () => {
    await storeLedger(LOCKED_CHARGE);
    const [record] = await storedRecords(LOCKED_CHARGE);
    const ledgerProvider = await requestThatBeganBeforeTheLock();
    await setLockDateOnly(LOCK_DATE);

    const outcome = await outcomeOf(
      ledgerProvider.updateLedgerRecord({
        ledgerId: record!.id,
        description: 'changed after the lock',
      } as never),
    );

    expect(outcome).toContain('ledger lock');
    expect(
      await rows(`SELECT description FROM ${qualifyTable('ledger_records')} WHERE id = $1`, [
        record!.id,
      ]),
    ).not.toEqual([{ description: 'changed after the lock' }]);
  });

  it('is refused when it deletes a record of the locked year by id', async () => {
    await storeLedger(LOCKED_CHARGE);
    const before = await storedRecords(LOCKED_CHARGE);
    const ledgerProvider = await requestThatBeganBeforeTheLock();
    await setLockDateOnly(LOCK_DATE);

    const outcome = await outcomeOf(
      ledgerProvider.deleteLedgerRecordsByIdLoader.load(before[0]!.id),
    );

    expect(outcome).toContain('ledger lock');
    expect(await storedRecords(LOCKED_CHARGE)).toEqual(before);
  });

  it('is refused when it deletes the ledger of a charge of the locked year', async () => {
    await storeLedger(LOCKED_CHARGE);
    const before = await storedRecords(LOCKED_CHARGE);
    const ledgerProvider = await requestThatBeganBeforeTheLock();
    await setLockDateOnly(LOCK_DATE);

    const outcome = await outcomeOf(ledgerProvider.deleteLedgerRecordsByChargeIds([LOCKED_CHARGE]));

    expect(outcome).toContain('ledger lock');
    expect(await storedRecords(LOCKED_CHARGE)).toEqual(before);
  });
});

describe('a write that meets a lock move under way', () => {
  it('waits for the move, then is refused by the date it left', async () => {
    const ledgerProvider = await requestThatBeganBeforeTheLock();
    const commitLockMove = await lockMoveInFlight(LOCK_DATE);

    const write = outcomeOf(
      ledgerProvider.insertLedgerRecords({
        ledgerRecords: [recordInput(UNBOOKED_CHARGE, 'written during the lock move')],
      }),
    );
    const waited = await stillWaitingAfter(write);
    await commitLockMove();

    expect(waited).toBe(true);
    expect(await write).toContain('ledger lock');
    expect(await storedRecords(UNBOOKED_CHARGE)).toHaveLength(0);
  });

  it('regenerates a charge with nothing dated in the year the move locks', async () => {
    await insertPayment(UNBOOKED_TRANSACTION, UNBOOKED_CHARGE, '2025-01-05');
    const commitLockMove = await lockMoveInFlight(LOCK_DATE);

    // the request reads its admin context now: the lock date it sees is still empty
    const regeneration = regenerate(UNBOOKED_CHARGE);
    const waited = await stillWaitingAfter(regeneration);
    await commitLockMove();
    await regeneration;

    expect(waited).toBe(true);
    const stored = await storedRecords(UNBOOKED_CHARGE);
    expect(stored.length).toBeGreaterThan(0);
    for (const record of stored) {
      expect(record.invoice_date > LOCK_DATE).toBe(true);
      expect(record.value_date > LOCK_DATE).toBe(true);
    }
  });
});

describe('a lock move that meets a write under way', () => {
  it('waits for the write, then marks what it wrote', async () => {
    const context = newLedgerContext();
    const ledgerProvider = context.injector.get(LedgerProvider);
    let finishWrite!: () => void;
    const mayFinish = new Promise<void>(resolve => {
      finishWrite = resolve;
    });
    let writeStarted!: () => void;
    const started = new Promise<void>(resolve => {
      writeStarted = resolve;
    });

    const write = context.injector.get(TenantAwareDBClient).transaction(async client => {
      const stored = await ledgerProvider.lockChargeLedger(UNBOOKED_CHARGE, client);
      expect(stored).toEqual([]);
      writeStarted();
      await mayFinish;
      await ledgerProvider.insertLedgerRecords(
        { ledgerRecords: [recordInput(UNBOOKED_CHARGE, 'written before the lock')] },
        client,
      );
    });
    await started;

    const lockMove = lock(LOCK_DATE);
    const waited = await stillWaitingAfter(lockMove, 1500);
    expect(await storedLock()).toBeNull();
    finishWrite();
    await write;
    const result = await lockMove;

    expect(waited).toBe(true);
    expect(result.errors).toBeUndefined();
    expect(await storedLock()).toBe(LOCK_DATE);
    expect((await storedRecords(UNBOOKED_CHARGE)).map(record => record.locked)).toEqual([true]);
  });
});

describe('writes and lock moves at once', () => {
  it('never deadlock', async () => {
    for (const [transactionId, chargeId] of [
      [SPANNING_TRANSACTION, SPANNING_CHARGE],
      [LOCK_DAY_TRANSACTION, LOCK_DAY_CHARGE],
      [UNBOOKED_TRANSACTION, UNBOOKED_CHARGE],
    ] as const) {
      await insertPayment(transactionId, chargeId, '2025-01-10');
    }

    const messages: string[] = [];
    const note = (value: unknown) => {
      messages.push(JSON.stringify(value) ?? String(value));
    };
    for (let round = 0; round < 6; round++) {
      await setLedgerLock(null);
      await Promise.all([
        regenerate(SPANNING_CHARGE).then(note, note),
        regenerate(LOCK_DAY_CHARGE).then(note, note),
        lock(LOCK_DATE).then(note, note),
        regenerate(UNBOOKED_CHARGE).then(note, note),
        newLedgerContext()
          .injector.get(LedgerProvider)
          .deleteLedgerRecordsByChargeIds([LOCKED_CHARGE])
          .then(note, error => note((error as Error).message)),
        regenerate(LOCKED_CHARGE).then(note, note),
      ]);
    }

    expect(messages.filter(message => /deadlock/i.test(message))).toEqual([]);
  }, 60_000);
});
