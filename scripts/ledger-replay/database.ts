import pg from 'pg';
import { isLocalDatabaseHost } from '../../packages/migrations/src/local-db-guard.js';
import type { ChargeFacts, NormalizedRecord } from './types.js';

/**
 * Everything the replay does to Postgres directly: cloning the source database, preparing a clone
 * for a server to run on, and reading what the server left in it. Only ever against a local server.
 */

export type ServerTarget = { host: string; port: number; user: string; password: string };

/** The role the replayed server connects as: a plain one, so row-level security applies to it. */
export const REPLAY_ROLE = 'accounter_replay';
const REPLAY_ROLE_PASSWORD = 'accounter_replay';

/** The user every replay request authenticates as (`X-Dev-Auth`), a member of every owner. */
export const REPLAY_USER_ID = '00000000-0000-4000-8000-00000000a1a1';

const IDENTIFIER = /^[a-z_][a-z0-9_]{0,62}$/;

export function assertLocal(target: ServerTarget): void {
  if (!isLocalDatabaseHost(target.host)) {
    throw new Error(
      `The replay only runs against a local Postgres; "${target.host}" is not local. Copy the ` +
        'database locally first (docs/operations/prod-db-local-copy.md).',
    );
  }
}

/** A database name the replay may create and drop: it derives from the source and says so. */
export function cloneName(source: string, label: string): string {
  const name = `${source}_replay_${label}`;
  if (!IDENTIFIER.test(name)) {
    throw new Error(
      `"${name}" is not a usable database name (lowercase letters, digits and _, at most 63).`,
    );
  }
  return name;
}

function quote(identifier: string): string {
  if (!IDENTIFIER.test(identifier)) {
    throw new Error(`Refusing an unexpected identifier: ${identifier}`);
  }
  return `"${identifier}"`;
}

async function withClient<T>(
  target: ServerTarget,
  database: string,
  fn: (client: pg.Client) => Promise<T>,
): Promise<T> {
  assertLocal(target);
  const client = new pg.Client({ ...target, database, ssl: false });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

export async function databaseExists(target: ServerTarget, name: string): Promise<boolean> {
  return withClient(target, 'postgres', async client => {
    const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    return (rowCount ?? 0) > 0;
  });
}

/**
 * A fresh copy of `source` named `clone`, replacing an earlier one of that name. `CREATE DATABASE …
 * TEMPLATE` needs `source` to have no other connections, so close anything connected to it first.
 */
export async function createClone(
  target: ServerTarget,
  source: string,
  clone: string,
): Promise<void> {
  if (!clone.startsWith(`${source}_replay_`)) {
    throw new Error(`Refusing to replace "${clone}": it is not a replay clone of "${source}".`);
  }
  await withClient(target, 'postgres', async client => {
    await client.query(`DROP DATABASE IF EXISTS ${quote(clone)} WITH (FORCE)`);
    await client.query(`CREATE DATABASE ${quote(clone)} TEMPLATE ${quote(source)}`);
  });
}

export async function dropClone(target: ServerTarget, source: string, clone: string) {
  if (!clone.startsWith(`${source}_replay_`)) {
    throw new Error(`Refusing to drop "${clone}": it is not a replay clone of "${source}".`);
  }
  await withClient(target, 'postgres', client =>
    client.query(`DROP DATABASE IF EXISTS ${quote(clone)} WITH (FORCE)`),
  );
}

/**
 * Where a database keeps each owner's admin context (its settings, ledger lock included), which
 * depends on the migrations it ran, not on the code running the replay: the base and the head
 * clones can differ. `2026-12-14T12-00-00.admin-context-on-businesses-admin` moved it from
 * `user_context` (one row per owner) onto the owner's `businesses_admin` row, where a row has a
 * context when `default_tax_category_id` is set.
 */
type AdminContextTables = {
  /** Where to read the context: `businesses_admin` once migrated, even while `user_context` is left. */
  current: { table: string; ownerColumn: string; hasContext: string };
  /** Every table with a `ledger_lock` column, so a clone can be unlocked for any server. */
  withLedgerLock: string[];
};

async function adminContextTables(client: pg.Client): Promise<AdminContextTables> {
  const { rows } = await client.query<{ table_name: string; column_name: string }>(
    `SELECT table_name, column_name FROM information_schema.columns
     WHERE table_schema = 'accounter_schema'
       AND table_name IN ('businesses_admin', 'user_context')
       AND column_name IN ('default_tax_category_id', 'ledger_lock')`,
  );
  const has = (table: string, column: string) =>
    rows.some(row => row.table_name === table && row.column_name === column);
  const current = has('businesses_admin', 'default_tax_category_id')
    ? {
        table: 'accounter_schema.businesses_admin',
        ownerColumn: 'id',
        hasContext: 'default_tax_category_id IS NOT NULL',
      }
    : { table: 'accounter_schema.user_context', ownerColumn: 'owner_id', hasContext: 'TRUE' };
  const withLedgerLock = ['businesses_admin', 'user_context']
    .filter(table => has(table, 'ledger_lock'))
    .map(table => `accounter_schema.${table}`);
  return { current, withLedgerLock };
}

/** The owners (tenants) in a database, those named in `only` if given. */
export async function listOwners(
  target: ServerTarget,
  database: string,
  only: string[] | null,
): Promise<string[]> {
  return withClient(target, database, async client => {
    const { table, ownerColumn, hasContext } = (await adminContextTables(client)).current;
    const { rows } = await client.query<{ owner_id: string }>(
      `SELECT ${ownerColumn} AS owner_id FROM ${table}
       WHERE ${hasContext}
         AND ($1::uuid[] IS NULL OR ${ownerColumn} = ANY($1::uuid[]))
       ORDER BY ${ownerColumn}`,
      [only],
    );
    return rows.map(row => row.owner_id);
  });
}

/**
 * Makes a clone ready for a replayed server, after its migrations ran:
 * - the replay role can read and write it, through row-level security;
 * - the replay user is a business owner of every owner in `owners`;
 * - nothing is locked, so every charge's ledger can be generated again. What was locked in the
 *   source is read before this, with the facts. A clone migrated past the move of the admin
 *   context still has `user_context` until it is dropped, and a server older than the move reads
 *   the lock there, so the lock is cleared wherever there is one.
 */
export async function prepareClone(
  target: ServerTarget,
  clone: string,
  owners: string[],
): Promise<void> {
  await withClient(target, 'postgres', async client => {
    await client.query(`
      DO $do$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${REPLAY_ROLE}') THEN
          CREATE ROLE ${REPLAY_ROLE} LOGIN PASSWORD '${REPLAY_ROLE_PASSWORD}' NOSUPERUSER NOBYPASSRLS;
        END IF;
      END $do$`);
    await client.query(`GRANT CONNECT ON DATABASE ${quote(clone)} TO ${REPLAY_ROLE}`);
  });
  await withClient(target, clone, async client => {
    const { rows } = await client.query<{ nspname: string }>(
      `SELECT nspname FROM pg_namespace
       WHERE nspname NOT LIKE 'pg\\_%' AND nspname <> 'information_schema'`,
    );
    for (const { nspname } of rows) {
      if (!IDENTIFIER.test(nspname)) {
        continue;
      }
      await client.query(`GRANT USAGE ON SCHEMA ${quote(nspname)} TO ${REPLAY_ROLE}`);
      await client.query(`GRANT ALL ON ALL TABLES IN SCHEMA ${quote(nspname)} TO ${REPLAY_ROLE}`);
      await client.query(
        `GRANT ALL ON ALL SEQUENCES IN SCHEMA ${quote(nspname)} TO ${REPLAY_ROLE}`,
      );
      await client.query(
        `GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA ${quote(nspname)} TO ${REPLAY_ROLE}`,
      );
    }
    await client.query(
      `INSERT INTO accounter_schema.businesses_admin (id, owner_id)
       SELECT owner, owner FROM unnest($1::uuid[]) AS owner
       ON CONFLICT (id) DO NOTHING`,
      [owners],
    );
    // A membership belongs to an account. A clone migrated by an older version of the code may not
    // have the accounts table yet.
    const { rows: accounts } = await client.query<{ exists: boolean }>(
      `SELECT to_regclass('accounter_schema.user_accounts') IS NOT NULL AS exists`,
    );
    if (accounts[0]?.exists) {
      await client.query(
        `INSERT INTO accounter_schema.user_accounts (id) VALUES ($1) ON CONFLICT (id) DO NOTHING`,
        [REPLAY_USER_ID],
      );
    }
    await client.query(
      `INSERT INTO accounter_schema.business_users (user_id, business_id, role_id)
       SELECT $1::uuid, owner, 'business_owner' FROM unnest($2::uuid[]) AS owner
       ON CONFLICT (user_id, business_id) DO NOTHING`,
      [REPLAY_USER_ID, owners],
    );
    for (const table of (await adminContextTables(client)).withLedgerLock) {
      await client.query(`UPDATE ${table} SET ledger_lock = NULL WHERE ledger_lock IS NOT NULL`);
    }
    // The clone is a throwaway copy, so its locked records may be opened. The trigger that refuses
    // that is removed first: a clone migrated by an older version of the code does not have it.
    await client.query(
      `DROP TRIGGER IF EXISTS ledger_records_refuse_locked_write ON accounter_schema.ledger_records`,
    );
    await client.query(
      `UPDATE accounter_schema.ledger_records SET locked = FALSE WHERE locked IS TRUE`,
    );
  });
  // The tables now hold the replay role's grants; vacuum-analyze is left to autovacuum.
}

/** The replay role's connection, for the server. */
export function replayRoleTarget(target: ServerTarget): ServerTarget {
  return { ...target, user: REPLAY_ROLE, password: REPLAY_ROLE_PASSWORD };
}

const num = (value: string | number | null): number | null =>
  value === null || value === undefined ? null : Number(value);
const day = (value: Date | string | null): string | null => {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    // `pg` reads DATE columns as local midnight.
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }
  return String(value).slice(0, 10);
};

/** What each charge of the owners is made of, and whether it was locked in this database. */
export async function readFacts(
  target: ServerTarget,
  database: string,
  owners: string[],
): Promise<Map<string, ChargeFacts>> {
  return withClient(target, database, async client => {
    const facts = new Map<string, ChargeFacts>();
    const charges = await client.query<{ id: string; owner_id: string; type: string | null }>(
      `SELECT id, owner_id, type::TEXT AS type FROM accounter_schema.charges
       WHERE owner_id = ANY($1::uuid[])`,
      [owners],
    );
    for (const row of charges.rows) {
      facts.set(row.id, {
        chargeId: row.id,
        ownerId: row.owner_id,
        type: row.type,
        documents: [],
        transactions: [],
        miscExpenses: 0,
        lockedInSource: false,
      });
    }
    const documents = await client.query<{
      charge_id: string;
      type: string;
      currency_code: string | null;
      date: Date | null;
    }>(
      `SELECT d.charge_id, d.type::TEXT AS type, d.currency_code::TEXT AS currency_code, d.date
       FROM accounter_schema.documents d
       JOIN accounter_schema.charges c ON c.id = d.charge_id
       WHERE c.owner_id = ANY($1::uuid[])`,
      [owners],
    );
    for (const row of documents.rows) {
      facts
        .get(row.charge_id)
        ?.documents.push({ type: row.type, currency: row.currency_code, date: day(row.date) });
    }
    const transactions = await client.query<{
      charge_id: string;
      currency: string | null;
      event_date: Date | null;
    }>(
      `SELECT t.charge_id, t.currency::TEXT AS currency, t.event_date
       FROM accounter_schema.transactions t
       JOIN accounter_schema.charges c ON c.id = t.charge_id
       WHERE c.owner_id = ANY($1::uuid[])`,
      [owners],
    );
    for (const row of transactions.rows) {
      facts
        .get(row.charge_id)
        ?.transactions.push({ currency: row.currency, date: day(row.event_date) });
    }
    const misc = await client.query<{ charge_id: string; count: number }>(
      `SELECT m.charge_id, count(*)::INT AS count
       FROM accounter_schema.misc_expenses m
       JOIN accounter_schema.charges c ON c.id = m.charge_id
       WHERE c.owner_id = ANY($1::uuid[])
       GROUP BY m.charge_id`,
      [owners],
    );
    for (const row of misc.rows) {
      const fact = facts.get(row.charge_id);
      if (fact) {
        fact.miscExpenses = row.count;
      }
    }
    // isChargeLocked: the charge's earliest date (ledger, transactions, documents) is on or before
    // its owner's ledger lock.
    const { table, ownerColumn } = (await adminContextTables(client)).current;
    const locked = await client.query<{ charge_id: string }>(
      `WITH dates AS (
         SELECT charge_id, invoice_date AS d FROM accounter_schema.ledger_records
         UNION ALL SELECT charge_id, value_date FROM accounter_schema.ledger_records
         UNION ALL SELECT charge_id, event_date FROM accounter_schema.transactions
         UNION ALL SELECT charge_id, debit_date FROM accounter_schema.transactions
         UNION ALL SELECT charge_id, date FROM accounter_schema.documents
       )
       SELECT c.id AS charge_id
       FROM accounter_schema.charges c
       JOIN ${table} ac ON ac.${ownerColumn} = c.owner_id
       JOIN dates ON dates.charge_id = c.id
       WHERE c.owner_id = ANY($1::uuid[]) AND ac.ledger_lock IS NOT NULL
       GROUP BY c.id, ac.ledger_lock
       HAVING min(dates.d) <= ac.ledger_lock`,
      [owners],
    );
    for (const row of locked.rows) {
      const fact = facts.get(row.charge_id);
      if (fact) {
        fact.lockedInSource = true;
      }
    }
    return facts;
  });
}

/** The ledger records of the charges, normalized, by charge. */
export async function readRecords(
  target: ServerTarget,
  database: string,
  owners: string[],
): Promise<Map<string, NormalizedRecord[]>> {
  return withClient(target, database, async client => {
    const { rows } = await client.query(
      `SELECT lr.* FROM accounter_schema.ledger_records lr
       JOIN accounter_schema.charges c ON c.id = lr.charge_id
       WHERE c.owner_id = ANY($1::uuid[])`,
      [owners],
    );
    const byCharge = new Map<string, NormalizedRecord[]>();
    for (const row of rows) {
      const record: NormalizedRecord = {
        invoiceDate: day(row.invoice_date) ?? '',
        valueDate: day(row.value_date) ?? '',
        currency: row.currency ?? '',
        debit1: row.debit_entity1 ?? null,
        debitLocal1: num(row.debit_local_amount1),
        debitForeign1: num(row.debit_foreign_amount1),
        debit2: row.debit_entity2 ?? null,
        debitLocal2: num(row.debit_local_amount2),
        debitForeign2: num(row.debit_foreign_amount2),
        credit1: row.credit_entity1 ?? null,
        creditLocal1: num(row.credit_local_amount1),
        creditForeign1: num(row.credit_foreign_amount1),
        credit2: row.credit_entity2 ?? null,
        creditLocal2: num(row.credit_local_amount2),
        creditForeign2: num(row.credit_foreign_amount2),
        description: row.description ?? null,
        reference: row.reference1 ?? row.reference ?? null,
      };
      const list = byCharge.get(row.charge_id) ?? [];
      list.push(record);
      byCharge.set(row.charge_id, list);
    }
    return byCharge;
  });
}

/** Names of the financial entities, for the report. */
export async function readEntityNames(
  target: ServerTarget,
  database: string,
): Promise<Map<string, string>> {
  return withClient(target, database, async client => {
    const { rows } = await client.query<{ id: string; name: string }>(
      'SELECT id, name FROM accounter_schema.financial_entities',
    );
    return new Map(rows.map(row => [row.id, row.name]));
  });
}

/** The role a server connects as when it must only read: `yarn taxes:replay`. */
export const READ_ONLY_ROLE = 'accounter_replay_readonly';
const READ_ONLY_ROLE_PASSWORD = 'accounter_replay_readonly';

/**
 * Makes a clone ready for a server that only reads it, after its migrations ran:
 * - the replay user is a business owner of every owner in `owners`;
 * - the read-only role can select from every table, through row-level security, and nothing else:
 *   it holds no INSERT, UPDATE or DELETE, and its transactions in this clone are read-only. A
 *   report path that writes (a stored first report, a snapshot) fails there instead of writing.
 *
 * Ledger records and locks stay as the source has them.
 */
export async function prepareReadOnlyClone(
  target: ServerTarget,
  clone: string,
  owners: string[],
): Promise<void> {
  await withClient(target, 'postgres', async client => {
    await client.query(`
      DO $do$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${READ_ONLY_ROLE}') THEN
          CREATE ROLE ${READ_ONLY_ROLE} LOGIN PASSWORD '${READ_ONLY_ROLE_PASSWORD}' NOSUPERUSER NOBYPASSRLS;
        END IF;
      END $do$`);
    await client.query(`GRANT CONNECT ON DATABASE ${quote(clone)} TO ${READ_ONLY_ROLE}`);
    await client.query(
      `ALTER ROLE ${READ_ONLY_ROLE} IN DATABASE ${quote(clone)} SET default_transaction_read_only = on`,
    );
  });
  await withClient(target, clone, async client => {
    await client.query(
      `INSERT INTO accounter_schema.business_users (user_id, business_id, role_id)
       SELECT $1::uuid, owner, 'business_owner' FROM unnest($2::uuid[]) AS owner
       ON CONFLICT (user_id, business_id) DO NOTHING`,
      [REPLAY_USER_ID, owners],
    );
    const { rows } = await client.query<{ nspname: string }>(
      `SELECT nspname FROM pg_namespace
       WHERE nspname NOT LIKE 'pg\\_%' AND nspname <> 'information_schema'`,
    );
    for (const { nspname } of rows) {
      if (!IDENTIFIER.test(nspname)) {
        continue;
      }
      await client.query(`GRANT USAGE ON SCHEMA ${quote(nspname)} TO ${READ_ONLY_ROLE}`);
      await client.query(
        `GRANT SELECT ON ALL TABLES IN SCHEMA ${quote(nspname)} TO ${READ_ONLY_ROLE}`,
      );
      await client.query(
        `GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA ${quote(nspname)} TO ${READ_ONLY_ROLE}`,
      );
    }
  });
}

/** The read-only role's connection, for the server. */
export function readOnlyRoleTarget(target: ServerTarget): ServerTarget {
  return { ...target, user: READ_ONLY_ROLE, password: READ_ONLY_ROLE_PASSWORD };
}

/**
 * The first and last month (`YYYY-MM`) each owner has anything dated in: ledger records by invoice
 * date and documents by date. An owner with neither is left out.
 */
export async function readActivityRanges(
  target: ServerTarget,
  database: string,
  owners: string[],
): Promise<Map<string, { first: string; last: string }>> {
  return withClient(target, database, async client => {
    const { rows } = await client.query<{ owner_id: string; first: string; last: string }>(
      `WITH dates AS (
         SELECT c.owner_id, lr.invoice_date AS d
         FROM accounter_schema.ledger_records lr
         JOIN accounter_schema.charges c ON c.id = lr.charge_id
         UNION ALL
         SELECT c.owner_id, d.date
         FROM accounter_schema.documents d
         JOIN accounter_schema.charges c ON c.id = d.charge_id
       )
       SELECT owner_id, to_char(min(d), 'YYYY-MM') AS first, to_char(max(d), 'YYYY-MM') AS last
       FROM dates
       WHERE owner_id = ANY($1::uuid[]) AND d IS NOT NULL
       GROUP BY owner_id`,
      [owners],
    );
    return new Map(rows.map(row => [row.owner_id, { first: row.first, last: row.last }]));
  });
}
