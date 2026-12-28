import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { createTriggerlessPool } from '../../../../__tests__/helpers/triggerless-pool.js';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { FinancialAccountsProvider } from '../financial-accounts.provider.js';

const OWNER_ID = '00000000-0000-0000-0000-00000000ba1a';
const BANK_ACCOUNT_ID = '00000000-0000-0000-0000-00000000ba1b';
const CARD_ACCOUNT_ID = '00000000-0000-0000-0000-00000000ba1c';
const DISCOUNT_ACCOUNT_ID = '00000000-0000-0000-0000-00000000ba1d';
const OTSAR_ACCOUNT_ID = '00000000-0000-0000-0000-00000000ba1e';
const NO_BALANCE_ACCOUNT_ID = '00000000-0000-0000-0000-00000000ba1f';
const PAYONEER_ACCOUNT_ID = '00000000-0000-0000-0000-00000000ba20';
const OTHER_OWNER_ID = '00000000-0000-0000-0000-00000000ba2a';
const OTHER_OWNER_ACCOUNT_ID = '00000000-0000-0000-0000-00000000ba2b';
// The raw tables this test writes to directly, through `triggerlessPool`. Their
// insert triggers derive `transactions` rows themselves; the test builds those by
// hand instead, so it can also build the rows no trigger would give a balance (see
// NO_BALANCE).
const RAW_TABLES = [
  'poalim_ils_account_transactions',
  'poalim_foreign_account_transactions',
  'bank_discount_transactions',
  'otsar_hahayal_ils_account_transactions',
  'otsar_hahayal_foreign_account_transactions',
  'payoneer_transactions',
];

let pool: Pool;
/** Stores the raw rows without what their insert triggers make of them. */
let triggerlessPool: Pool;
let provider: FinancialAccountsProvider;
/** `transactions_raw_list` rows created here; nothing cascades to them, so they are deleted explicitly. */
const rawListIds: string[] = [];
/** Raw bank rows created here, per table. */
const rawIds: Record<string, string[]> = Object.fromEntries(RAW_TABLES.map(t => [t, []]));

function authContextProvider(): AuthContextProvider {
  return {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'apiKey' as const,
        token: 'test-token',
        tenant: { businessId: OWNER_ID },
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

/** A Poalim ILS raw row: every row carries the running balance; `serial_number` orders the day. */
async function insertRawIls(eventDate: string, serialNumber: number, balance: number) {
  const { rows } = await triggerlessPool.query<{ id: string }>(
    `INSERT INTO accounter_schema.poalim_ils_account_transactions (
       event_date, formatted_event_date, serial_number, activity_type_code, activity_description,
       text_code, reference_number, reference_catenated_number, value_date, formatted_value_date,
       event_amount, event_activity_type_code, current_balance, internal_link_code,
       original_event_create_date, transaction_type, data_group_code, expanded_event_date,
       executing_branch_number, event_id, different_date_indication, table_number, record_number,
       contra_bank_number, contra_branch_number, contra_account_number, contra_account_type_code,
       marketing_offer_context, comment_existence_switch, field_desc_display_switch,
       bank_number, branch_number, account_number)
     VALUES ($3::date, $3::date, $1::int, 1, 'test', 0, $1::bigint, 0, $3::date, $3::date,
       100, 1, $2, 0, 0, 'REGULAR', 0, $1::bigint, 0, $1::bigint, '', 0, 0, 0, 0, 0, 0,
       B'0', B'0', B'0', 12, 615, 990001)
     RETURNING id`,
    [serialNumber, balance, eventDate],
  );
  rawIds.poalim_ils_account_transactions.push(rows[0].id);
  return rows[0].id;
}

/**
 * A Poalim foreign-currency raw row, cloned from a template of the table's own
 * column defaults: only the columns the balance query reads are set here, the
 * rest take whatever a NOT NULL column of their type needs.
 */
async function insertRawForeign(eventNumber: number, balance: number) {
  const { rows: columns } = await pool.query<{ column_name: string; data_type: string }>(
    `SELECT column_name, data_type FROM information_schema.columns
     WHERE table_schema = 'accounter_schema' AND table_name = 'poalim_foreign_account_transactions'
       AND is_nullable = 'NO' AND column_default IS NULL
       AND column_name NOT IN ('current_balance', 'event_number')`,
  );
  const filler = (type: string) => {
    if (type === 'date') return `'2026-10-23'::date`;
    if (type.startsWith('timestamp')) return `'2026-10-23'::timestamp`;
    if (type === 'boolean') return 'false';
    if (type === 'bit') return `B'0'`;
    if (type === 'USER-DEFINED') return null; // enum: resolved below
    if (/char|text/.test(type)) return `'USD'`;
    return '0';
  };
  const names: string[] = [];
  const values: string[] = [];
  for (const column of columns) {
    let value = filler(column.data_type);
    if (value === null) {
      const { rows: labels } = await pool.query<{ label: string; type: string }>(
        `SELECT e.enumlabel AS label, format('%I.%I', n.nspname, t.typname) AS type
         FROM pg_attribute a
         JOIN pg_type t ON t.oid = a.atttypid
         JOIN pg_namespace n ON n.oid = t.typnamespace
         JOIN pg_enum e ON e.enumtypid = t.oid
         WHERE a.attrelid = 'accounter_schema.poalim_foreign_account_transactions'::regclass
           AND a.attname = $1
         ORDER BY (e.enumlabel = 'USD') DESC, e.enumsortorder LIMIT 1`,
        [column.column_name],
      );
      value = `'${labels[0].label}'::${labels[0].type}`;
    }
    names.push(`"${column.column_name}"`);
    values.push(value);
  }
  const { rows } = await triggerlessPool.query<{ id: string }>(
    `INSERT INTO accounter_schema.poalim_foreign_account_transactions
       (${[...names, 'current_balance', 'event_number'].join(', ')})
     VALUES (${[...values, '$1', '$2'].join(', ')})
     RETURNING id`,
    [balance, eventNumber],
  );
  rawIds.poalim_foreign_account_transactions.push(rows[0].id);
  return rows[0].id;
}

/**
 * A Discount raw row. Only `id` is NOT NULL there, so just the balance and the
 * two ordering candidates are set: `operation_order` (posting order) and
 * `operation_number` (the bank's reference), deliberately disagreeing so the
 * test shows which one the query follows.
 */
async function insertRawDiscount(
  operationOrder: number,
  operationNumber: number,
  balance: number | null,
) {
  const { rows } = await triggerlessPool.query<{ id: string }>(
    `INSERT INTO accounter_schema.bank_discount_transactions
       (operation_date, operation_order, operation_number, balance_after_operation, account_number, urn)
     VALUES ('2026-10-21', $1, $2, $3, '990002', $4)
     RETURNING id`,
    [operationOrder, operationNumber, balance, `balances-test-discount-${operationOrder}`],
  );
  rawIds.bank_discount_transactions.push(rows[0].id);
  return rows[0].id;
}

/** An Otsar Hahayal ILS raw row; only the bank's end-of-day row carries the day's closing balance. */
async function insertRawOtsar(day: string, reference: number, lastOfDay: boolean, balance: number) {
  const { rows } = await triggerlessPool.query<{ id: string }>(
    `INSERT INTO accounter_schema.otsar_hahayal_ils_account_transactions (
       account_number, account_type, branch_number, action_code, bfb_source, closing_balance,
       correspondent_account, correspondent_account_type, correspondent_bank, correspondent_branch,
       credit_amount, customer_name, date_of_business_day, date_of_registration, debit_amount,
       depositor_id, description, drill_down_url, first_transaction_of_day, last_transaction_of_day,
       name, opening_balance, operation_source, reference, salary_ind, transaction_source,
       transaction_reason, origin_reference, owner_id)
     VALUES (990003, 1, 1, 1, 'test', $2, 0, 0, 0, 0, 0, 'test', $5::date, $5::date, 0,
       0, 'test', '', false, $1, 'test', 0, 'test', $3, 0, 'test', 'test', $4, $6)
     RETURNING id`,
    [lastOfDay, balance, reference, `balances-test-otsar-${reference}`, day, OWNER_ID],
  );
  rawIds.otsar_hahayal_ils_account_transactions.push(rows[0].id);
  return rows[0].id;
}

/** An Otsar Hahayal foreign-currency raw row; the bank leaves `balance` blank on most of them. */
async function insertRawOtsarForeign(day: string, reference: string, balance: number | null) {
  const { rows } = await triggerlessPool.query<{ id: string }>(
    `INSERT INTO accounter_schema.otsar_hahayal_foreign_account_transactions
       (owner_id, account, branch, account_type, currency, opening_balance, balance, value_date,
        credit, debit, description, reference, date)
     VALUES ($1, 990003, 1, 'test', 'USD', 0, $2, $3::date, 0, 0, 'balances-test', $4, $3::date)
     RETURNING id`,
    [OWNER_ID, balance, day, reference],
  );
  rawIds.otsar_hahayal_foreign_account_transactions.push(rows[0].id);
  return rows[0].id;
}

/** A Payoneer raw row; `balance` is what was left after the activity and its fee. */
async function insertRawPayoneer(activityDate: string, balance: number | null) {
  const { rows } = await triggerlessPool.query<{ id: string }>(
    `INSERT INTO accounter_schema.payoneer_transactions
       (owner_id, account_id, transaction_id, activity_type, activity_date, currency, amount, fee,
        balance, description)
     VALUES ($1, '990006', $2, 1, $3::timestamptz, 'USD', 1, 0, $4, 'balances-test')
     RETURNING id`,
    [OWNER_ID, `balances-test-${activityDate}`, activityDate, balance],
  );
  rawIds.payoneer_transactions.push(rows[0].id);
  return rows[0].id;
}

type RawSource =
  | { poalim_ils_id: string }
  | { poalim_foreign_id: string }
  | { bank_discount_id: string }
  | { otsar_hahayal_ils_id: string }
  | { otsar_hahayal_foreign_id: string }
  | { payoneer_id: string }
  /** A source with no balance of its own (SWIFT fee, deposit, card): the id is free text, no FK. */
  | { kraken_id: string };

/**
 * A `transactions` row over one raw source. `storedBalance` is what the
 * ingestion trigger would have written to `transactions.current_balance`
 * (`0` wherever the source has none) - the query must not read it.
 */
async function insertTransaction(args: {
  accountId: string;
  currency: string;
  eventDate: string;
  storedBalance: number;
  source: RawSource;
  createdAt?: string;
  ownerId?: string;
}) {
  const ownerId = args.ownerId ?? OWNER_ID;
  const [[column, value]] = Object.entries(args.source);
  const raw = await pool.query<{ id: string }>(
    `INSERT INTO accounter_schema.transactions_raw_list (${column}) VALUES ($1) RETURNING id`,
    [value],
  );
  rawListIds.push(raw.rows[0].id);
  const charge = await pool.query<{ id: string }>(
    'INSERT INTO accounter_schema.charges (owner_id) VALUES ($1) RETURNING id',
    [ownerId],
  );
  await pool.query(
    `INSERT INTO accounter_schema.transactions (account_id, charge_id, source_id, currency, event_date,
       debit_date, amount, current_balance, source_reference, source_origin, origin_key, owner_id, created_at)
     VALUES ($1, $2, $3, $4, $5, $5, 1, $6, 'ref', 'test', 'test', $7, COALESCE($8::timestamp, now()))`,
    [
      args.accountId,
      charge.rows[0].id,
      raw.rows[0].id,
      args.currency,
      args.eventDate,
      args.storedBalance,
      ownerId,
      args.createdAt ?? null,
    ],
  );
}

/** Stands in for a SWIFT fee, a deposit or any other row whose trigger stores `0` for want of a balance. */
const noBalanceSource = (): RawSource => ({ kraken_id: `balances-test-${Math.random()}` });

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  triggerlessPool = createTriggerlessPool();
  const dbClient = new TenantAwareDBClient(new DBProvider(pool), authContextProvider());
  provider = new FinancialAccountsProvider(dbClient, {} as unknown as AdminContextProvider);

  for (const owner of [OWNER_ID, OTHER_OWNER_ID]) {
    await pool.query(
      `INSERT INTO accounter_schema.financial_entities (id, name) VALUES ($1, 'balances-test-owner')
       ON CONFLICT (id) DO NOTHING`,
      [owner],
    );
    await pool.query(
      `INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $1) ON CONFLICT (id) DO NOTHING`,
      [owner],
    );
  }
  await pool.query(
    `INSERT INTO accounter_schema.financial_accounts (id, account_number, type, owner, owner_id)
     VALUES ($1, '990001', 'BANK_ACCOUNT', $5, $5), ($2, '9901', 'CREDIT_CARD', $5, $5),
            ($3, '990002', 'BANK_ACCOUNT', $5, $5), ($4, '990003', 'BANK_ACCOUNT', $5, $5),
            ($6, '990004', 'BANK_ACCOUNT', $7, $7), ($8, '990005', 'BANK_ACCOUNT', $5, $5),
            ($9, '990006', 'BANK_ACCOUNT', $5, $5)`,
    [
      BANK_ACCOUNT_ID,
      CARD_ACCOUNT_ID,
      DISCOUNT_ACCOUNT_ID,
      OTSAR_ACCOUNT_ID,
      OWNER_ID,
      OTHER_OWNER_ACCOUNT_ID,
      OTHER_OWNER_ID,
      NO_BALANCE_ACCOUNT_ID,
      PAYONEER_ACCOUNT_ID,
    ],
  );

  // Payoneer: the time of the activity orders the day, not the order the rows were inserted in.
  for (const [activityDate, balance] of [
    ['2026-10-21T15:00:00Z', 1980],
    ['2026-10-21T09:00:00Z', 990],
    ['2026-10-22T09:00:00Z', null],
  ] as const) {
    await insertTransaction({
      accountId: PAYONEER_ACCOUNT_ID,
      currency: 'USD',
      eventDate: activityDate.slice(0, 10),
      storedBalance: balance ?? 0,
      source: { payoneer_id: await insertRawPayoneer(activityDate, balance) },
    });
  }

  // Poalim ILS: two days; on the last one the bank's serial order (2 after 1) must win over
  // insert order.
  await insertTransaction({
    accountId: BANK_ACCOUNT_ID,
    currency: 'ILS',
    eventDate: '2026-10-19',
    storedBalance: 100,
    source: { poalim_ils_id: await insertRawIls('2026-10-19', 9, 100) },
  });
  const later = await insertRawIls('2026-10-21', 2, 300);
  const earlier = await insertRawIls('2026-10-21', 1, 200);
  await insertTransaction({
    accountId: BANK_ACCOUNT_ID,
    currency: 'ILS',
    eventDate: '2026-10-21',
    storedBalance: 300,
    source: { poalim_ils_id: later },
    createdAt: '2026-10-21T08:00:00',
  });
  await insertTransaction({
    accountId: BANK_ACCOUNT_ID,
    currency: 'ILS',
    eventDate: '2026-10-21',
    storedBalance: 200,
    source: { poalim_ils_id: earlier },
    createdAt: '2026-10-21T09:00:00',
  });
  // The newest ILS row of the account is a SWIFT-fee-like row: its trigger stores 0, and the
  // account must NOT be reported as empty because of it.
  await insertTransaction({
    accountId: BANK_ACCOUNT_ID,
    currency: 'ILS',
    eventDate: '2026-10-22',
    storedBalance: 0,
    source: noBalanceSource(),
  });
  // USD on the same account is reported separately, off the Poalim foreign-currency feed;
  // `event_number` orders the day.
  for (const [eventNumber, balance] of [
    [2, 7500.5],
    [1, 5000],
  ] as const) {
    await insertTransaction({
      accountId: BANK_ACCOUNT_ID,
      currency: 'USD',
      eventDate: '2026-10-23',
      storedBalance: balance,
      source: { poalim_foreign_id: await insertRawForeign(eventNumber, balance) },
      createdAt: '2026-10-23T10:00:00',
    });
  }
  // Card accounts carry no bank balance and are left out.
  await insertTransaction({
    accountId: CARD_ACCOUNT_ID,
    currency: 'ILS',
    eventDate: '2026-10-22',
    storedBalance: 0,
    source: noBalanceSource(),
  });
  // A bank account that only ever had balance-less rows has no balance at all - not a zero one.
  await insertTransaction({
    accountId: NO_BALANCE_ACCOUNT_ID,
    currency: 'ILS',
    eventDate: '2026-10-22',
    storedBalance: 0,
    source: noBalanceSource(),
  });

  // Discount and Otsar Hahayal land in one multi-row INSERT, so same-day rows share
  // created_at exactly; only the bank's own data can separate them.
  const sameMoment = '2026-10-21T10:00:00';
  // Discount: posting order says the 400 row is later; the bank's reference number
  // says the opposite. The query must follow operation_order. The row with the
  // highest order has no balance and must be skipped rather than read as one.
  const discountRows: Array<[order: number, number: number, balance: number | null]> = [
    [1, 900, 350],
    [2, 100, 400],
    [3, 50, null],
  ];
  for (const [order, number, balance] of discountRows) {
    await insertTransaction({
      accountId: DISCOUNT_ACCOUNT_ID,
      currency: 'ILS',
      eventDate: '2026-10-21',
      storedBalance: balance ?? 0,
      source: { bank_discount_id: await insertRawDiscount(order, number, balance) },
      createdAt: sameMoment,
    });
  }
  // Otsar Hahayal ILS: on the 21st the bank marked a last row (800). The 22nd was scraped
  // before the bank closed the day, so neither of its rows is a balance and the 21st's
  // closing balance stands.
  const otsarRows: Array<[day: string, reference: number, lastOfDay: boolean, balance: number]> = [
    ['2026-10-21', 2, true, 800],
    ['2026-10-21', 1, false, 700],
    ['2026-10-22', 3, false, 0],
    ['2026-10-22', 4, false, 0],
  ];
  for (const [day, reference, lastOfDay, balance] of otsarRows) {
    await insertTransaction({
      accountId: OTSAR_ACCOUNT_ID,
      currency: 'ILS',
      eventDate: day,
      storedBalance: balance,
      source: { otsar_hahayal_ils_id: await insertRawOtsar(day, reference, lastOfDay, balance) },
      createdAt: sameMoment,
    });
  }
  // Otsar Hahayal foreign currency: the bank states a balance on the 20th and leaves it
  // blank on the 21st, where the trigger stores 0.
  const otsarForeignRows: Array<[day: string, reference: string, balance: number | null]> = [
    ['2026-10-20', 'a', 1234.5],
    ['2026-10-21', 'b', null],
  ];
  for (const [day, reference, balance] of otsarForeignRows) {
    await insertTransaction({
      accountId: OTSAR_ACCOUNT_ID,
      currency: 'USD',
      eventDate: day,
      storedBalance: balance ?? 0,
      source: { otsar_hahayal_foreign_id: await insertRawOtsarForeign(day, reference, balance) },
      createdAt: sameMoment,
    });
  }
  // Another owner's account, to exercise the ownerIds filter.
  await insertTransaction({
    accountId: OTHER_OWNER_ACCOUNT_ID,
    currency: 'ILS',
    eventDate: '2026-10-21',
    storedBalance: 9999,
    source: { bank_discount_id: await insertRawDiscount(9, 9, 9999) },
    ownerId: OTHER_OWNER_ID,
  });
});

afterAll(async () => {
  await triggerlessPool.end();
  const owners = [OWNER_ID, OTHER_OWNER_ID];
  await pool.query('DELETE FROM accounter_schema.transactions WHERE owner_id = ANY($1::uuid[])', [
    owners,
  ]);
  await pool.query('DELETE FROM accounter_schema.charges WHERE owner_id = ANY($1::uuid[])', [
    owners,
  ]);
  // The raw-list rows reference the bank rows, so they go before those.
  await pool.query(
    'DELETE FROM accounter_schema.transactions_raw_list WHERE id = ANY($1::uuid[])',
    [rawListIds],
  );
  for (const table of RAW_TABLES) {
    await pool.query(`DELETE FROM accounter_schema.${table} WHERE id = ANY($1::uuid[])`, [
      rawIds[table],
    ]);
  }
  await pool.query(
    'DELETE FROM accounter_schema.financial_accounts WHERE owner_id = ANY($1::uuid[])',
    [owners],
  );
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = ANY($1::uuid[])', [owners]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = ANY($1::uuid[])', [
    owners,
  ]);
});

describe('FinancialAccountsProvider.getLatestAccountBalances', () => {
  const balancesOf = async (accountId: string, asOfDate?: string) => {
    const rows = await provider.getLatestAccountBalances({ accountIds: [accountId], asOfDate });
    return Object.fromEntries(rows.map(r => [r.currency, r]));
  };

  it('returns the newest bank-reported balance per account and currency', async () => {
    const rows = await provider.getLatestAccountBalances({
      accountIds: [BANK_ACCOUNT_ID, CARD_ACCOUNT_ID],
    });
    expect(rows).toHaveLength(2);
    expect(rows.every(r => r.account_id === BANK_ACCOUNT_ID)).toBe(true);
    const byCurrency = Object.fromEntries(rows.map(r => [r.currency, r]));
    expect(byCurrency.ILS.source).toBe('POALIM_ILS');
    expect(byCurrency.USD.source).toBe('POALIM_FOREIGN');
    // Poalim foreign currency: event_number orders the day.
    expect(Number(byCurrency.USD.balance)).toBe(7500.5);
  });

  it('skips a newer row that carries no balance instead of reporting its stored 0', async () => {
    const { ILS } = await balancesOf(BANK_ACCOUNT_ID);
    // The 22nd holds only a SWIFT-fee-like row (current_balance 0); the balance is the 21st's,
    // by serial number.
    expect(Number(ILS.balance)).toBe(300);
    expect(ILS.event_date).toBe('2026-10-21');
  });

  it('reports nothing for a bank account no bank ever reported a balance on', async () => {
    expect(await balancesOf(NO_BALANCE_ACCOUNT_ID)).toEqual({});
  });

  it('orders a Discount day by operation_order and skips a row without a balance', async () => {
    const { ILS } = await balancesOf(DISCOUNT_ACCOUNT_ID);
    expect(Number(ILS.balance)).toBe(400);
    expect(ILS.source).toBe('BANK_DISCOUNT');
  });

  it("reads Otsar Hahayal ILS only off the bank's last row of a day", async () => {
    const { ILS } = await balancesOf(OTSAR_ACCOUNT_ID);
    // The 22nd has no end-of-day row yet, so the 21st's closing balance stands.
    expect(Number(ILS.balance)).toBe(800);
    expect(ILS.event_date).toBe('2026-10-21');
    expect(ILS.source).toBe('OTSAR_HAHAYAL_ILS');
  });

  it('reads Otsar Hahayal foreign currency only where the bank states a balance', async () => {
    const { USD } = await balancesOf(OTSAR_ACCOUNT_ID);
    expect(Number(USD.balance)).toBe(1234.5);
    expect(USD.event_date).toBe('2026-10-20');
    expect(USD.source).toBe('OTSAR_HAHAYAL_FOREIGN');
  });

  it('reads Payoneer by the time of the activity, where it states a balance', async () => {
    const { USD } = await balancesOf(PAYONEER_ACCOUNT_ID);
    expect(Number(USD.balance)).toBe(1980);
    expect(USD.event_date).toBe('2026-10-21');
    expect(USD.source).toBe('PAYONEER');
  });

  it('restricts to the given owners', async () => {
    const all = await provider.getLatestAccountBalances({});
    expect(all.map(r => r.owner_id)).toContain(OTHER_OWNER_ID);

    const mine = await provider.getLatestAccountBalances({ ownerIds: [OWNER_ID] });
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every(r => r.owner_id === OWNER_ID)).toBe(true);
  });

  it('honours asOfDate', async () => {
    const balances = await balancesOf(BANK_ACCOUNT_ID, '2026-10-20');
    // USD has no balance on or before the 20th.
    expect(Object.keys(balances)).toEqual(['ILS']);
    expect(Number(balances.ILS.balance)).toBe(100);
  });
});

describe('FinancialAccountsProvider.getAccountBalancesAtDates', () => {
  it('answers each day with the balance that stood at its end', async () => {
    const rows = await provider.getAccountBalancesAtDates({
      accountIds: [BANK_ACCOUNT_ID],
      asOfDates: ['2026-10-18', '2026-10-19', '2026-10-20', '2026-10-21', '2026-10-31'],
    });
    expect(
      rows.map(({ as_of, currency, balance, event_date }) => [
        as_of,
        currency,
        Number(balance),
        event_date,
      ]),
    ).toEqual([
      // Nothing on the 18th: the bank had not reported yet.
      ['2026-10-19', 'ILS', 100, '2026-10-19'],
      ['2026-10-20', 'ILS', 100, '2026-10-19'],
      ['2026-10-21', 'ILS', 300, '2026-10-21'],
      ['2026-10-31', 'ILS', 300, '2026-10-21'],
      ['2026-10-31', 'USD', 7500.5, '2026-10-23'],
    ]);
  });
});

describe('FinancialAccountsProvider.getLastImportedAtByAccountIdLoader', () => {
  async function newestCreatedAt(accountId: string): Promise<Date> {
    const { rows } = await pool.query<{ max: Date }>(
      'SELECT MAX(created_at) AS max FROM accounter_schema.transactions WHERE account_id = $1',
      [accountId],
    );
    return rows[0].max;
  }

  it('gives the newest insertion time of each account, in the order asked', async () => {
    const [bank, card] = await provider.getLastImportedAtByAccountIdLoader.loadMany([
      BANK_ACCOUNT_ID,
      CARD_ACCOUNT_ID,
    ]);
    expect(bank).toEqual(await newestCreatedAt(BANK_ACCOUNT_ID));
    expect(card).toEqual(await newestCreatedAt(CARD_ACCOUNT_ID));
    // The bank account's rows include ones with an older, explicit created_at: the newest wins.
    expect((bank as Date).getTime()).toBeGreaterThan(new Date('2026-10-23T10:00:00').getTime());
  });

  it('gives null for an account with no transactions', async () => {
    const none = await provider.getLastImportedAtByAccountIdLoader.load(
      '00000000-0000-0000-0000-00000000ba99',
    );
    expect(none).toBeNull();
  });
});
