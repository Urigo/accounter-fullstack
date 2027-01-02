import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Client, type Pool } from 'pg';
import { createPool as createSlonikPool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../../../migrations/src/pg-migrator.js';
import { MIGRATIONS } from '../../../migrations/src/run-pg-migrations.js';
import { TestDatabase } from './helpers/db-setup.js';
import { assertTestDatabaseIsLocal, testDbConfig } from './helpers/test-db-config.js';

/**
 * The newest migrations have to apply the way a deploy applies them.
 *
 * A deploy runs `migration:run` against a database that already holds every tenant's rows, as the
 * role that owns the schema. That role is neither superuser nor BYPASSRLS, and the tenant tables
 * FORCE ROW LEVEL SECURITY, so their policies hold the owner too: any statement that reads
 * existing rows of such a table without a tenant session (adding a foreign key, a data `UPDATE`,
 * an `INSERT ... SELECT`) raises `No business context set`. CI migrates an empty database as
 * postgres, a superuser, which skips every policy, so such a migration passes CI and fails the
 * deploy.
 *
 * This builds the deploy's situation in a scratch database:
 *
 * 1. Every migration but the last `TAIL_SIZE` runs as postgres.
 * 2. The handover of `scripts/prod-copy-lockdown.sql` gives every object to a role of this test's
 *    own, which is neither superuser nor BYPASSRLS.
 * 3. Before each of the last `TAIL_SIZE` migrations, every table that is still empty gets one row,
 *    written as postgres (`seedEmptyTables`), and then the migration runs as that role.
 *
 * A new migration is always last, so it always runs here. `TAIL_SIZE` only has to cover what lands
 * between two deploys.
 *
 * When a migration has to read rows of a FORCE table, lift FORCE for its duration and set it again
 * at its end, as `2026-12-12T12-00-00.one-business-start-date` does. The migrator runs each
 * migration in its own transaction, so no other session sees the table without FORCE.
 */

const TAIL_SIZE = 20;

const SUFFIX = `${process.pid}_${Math.random().toString(36).slice(2, 8)}`;
const SCRATCH_DB = `accounter_rls_migrations_test_${SUFFIX}`;
// A role of its own, so this file never races `prod-copy-lockdown.integration.test.ts` over
// `accounter_local_app` (CREATE ROLE and ALTER ROLE of one role in two sessions conflict).
const OWNER_ROLE = `accounter_rls_migrator_${SUFFIX}`;

const HANDOVER_SQL = readFileSync(
  fileURLToPath(new URL('../../../../scripts/prod-copy-lockdown.sql', import.meta.url)),
  'utf8',
).replaceAll('accounter_local_app', OWNER_ROLE);

const BASE = MIGRATIONS.slice(0, MIGRATIONS.length - TAIL_SIZE);
const TAIL = MIGRATIONS.slice(MIGRATIONS.length - TAIL_SIZE);

/**
 * Values for columns whose CHECK constraint the generic sample value fails, by `table.column`, as
 * SQL expressions. When a new table stays empty in the first test, add its column here.
 */
const COLUMN_VALUES: Record<string, string> = {
  'email_ingestion_sender_tag_rules.sender_email': `'seed@example.com'`,
  'discussions.kind': `'issue'`,
  'employee_leave_balances.as_of_month': `'2026-01'`,
  'saved_report_views.report': `'BALANCE'`,
  // Its CHECK asks for a lock date on or after 31 December of the year.
  'ledger_year_end_balances.year': '2024',
  'ledger_year_end_balances.ledger_lock': `'2024-12-31'`,
  'files.storage': `'CLOUDINARY'`,
};

/**
 * Nullable columns to fill besides the required ones, for tables whose CHECK asks for exactly one
 * of several. `transactions_raw_list` holds one bank's row, so it takes a Poalim ILS one.
 */
const EXTRA_COLUMNS: Record<string, string[]> = {
  transactions_raw_list: ['poalim_ils_id'],
  discussions: ['charge_id'],
  discussion_messages: ['content'],
  employee_leave_balances: ['vacation_days'],
};

/**
 * Tables nothing writes once a migration has run, by that migration's name: the seeder leaves them
 * empty after it is applied, since a row first written then is a state no deploy meets.
 * `user_context` was copied onto `businesses_admin` by the first, and is dropped by
 * `2026-12-15T12-00-00.drop-user-context`, which refuses a context that was never copied. When the
 * copy falls out of the tail, a row seeded after it would fail that check.
 */
const RETIRED_TABLES: Record<string, string> = {
  user_context: '2026-12-14T12-00-00.admin-context-on-businesses-admin.sql',
};

function scratchUrl(user: string, password: string): string {
  return `postgres://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${testDbConfig.host}:${testDbConfig.port}/${SCRATCH_DB}`;
}

type Column = {
  name: string;
  notNull: boolean;
  hasDefault: boolean;
  type: string;
  typeName: string;
  category: string;
  enumLabel: string | null;
};

type ForeignKey = {
  columns: string[];
  refTable: string;
  refColumns: string[];
};

type Table = {
  name: string;
  forceRls: boolean;
  /** A value a CHECK allows, by column: from `= ANY (ARRAY[...])` or a `~` pattern. */
  allowed: Map<string, string>;
  columns: Column[];
  foreignKeys: ForeignKey[];
};

/** `CHECK ((status = ANY (ARRAY['NEW'::text, ...])))`, with or without casts: column, first value. */
const ALLOWED_VALUES = /^CHECK \(+(\w+)\)?(?:::[\w ]+)? = ANY \(ARRAY\[\(?'((?:[^']|'')*)'/;

/** `(month ~ '^[0-9]{4}-...$'::text)`, with or without casts: column, pattern. */
const MATCHED_PATTERNS = /\(+(\w+)\)?(?:::[\w ]+)? ~ '((?:[^']|'')*)'/g;

/** A value for each pattern the CHECK constraints use. */
const PATTERN_VALUES: Record<string, string> = {
  '^[0-9]{4}-(0[1-9]|1[0-2])$': '2024-01',
  '^[0-9]{9}$': '123456789',
};

async function readTables(client: Client): Promise<Table[]> {
  const tables = await client.query<{ name: string; force_rls: boolean }>(`
    SELECT c.relname AS name, c.relforcerowsecurity AS force_rls
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'accounter_schema' AND c.relkind IN ('r', 'p') AND NOT c.relispartition
    ORDER BY c.relname`);

  const columns = await client.query<{
    table: string;
    name: string;
    not_null: boolean;
    has_default: boolean;
    type: string;
    type_name: string;
    category: string;
    enum_label: string | null;
  }>(`
    SELECT c.relname AS table, a.attname AS name, a.attnotnull AS not_null,
      (a.atthasdef OR a.attidentity <> '' OR a.attgenerated <> '') AS has_default,
      format_type(a.atttypid, a.atttypmod) AS type,
      base.typname AS type_name, base.typcategory AS category,
      (SELECT e.enumlabel FROM pg_enum e WHERE e.enumtypid = base.oid
        ORDER BY e.enumsortorder LIMIT 1) AS enum_label
    FROM pg_attribute a
    JOIN pg_class c ON c.oid = a.attrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_type t ON t.oid = a.atttypid
    JOIN pg_type base ON base.oid = CASE WHEN t.typtype = 'd' THEN t.typbasetype ELSE t.oid END
    WHERE n.nspname = 'accounter_schema' AND c.relkind IN ('r', 'p')
      AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''
    ORDER BY c.relname, a.attnum`);

  const foreignKeys = await client.query<{
    table: string;
    ref_schema: string;
    ref_table: string;
    columns: string[];
    ref_columns: string[];
  }>(`
    SELECT c.relname AS table, rn.nspname AS ref_schema, rc.relname AS ref_table,
      ARRAY(SELECT a.attname FROM unnest(k.conkey) WITH ORDINALITY u(n, i)
        JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = u.n ORDER BY u.i)::text[] AS columns,
      ARRAY(SELECT a.attname FROM unnest(k.confkey) WITH ORDINALITY u(n, i)
        JOIN pg_attribute a ON a.attrelid = k.confrelid AND a.attnum = u.n ORDER BY u.i)::text[] AS ref_columns
    FROM pg_constraint k
    JOIN pg_class c ON c.oid = k.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_class rc ON rc.oid = k.confrelid
    JOIN pg_namespace rn ON rn.oid = rc.relnamespace
    WHERE k.contype = 'f' AND n.nspname = 'accounter_schema'
    ORDER BY c.relname, cardinality(k.conkey) DESC, k.conname`);

  const checks = await client.query<{ table: string; definition: string }>(`
    SELECT c.relname AS table, pg_get_constraintdef(k.oid) AS definition
    FROM pg_constraint k
    JOIN pg_class c ON c.oid = k.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE k.contype = 'c' AND n.nspname = 'accounter_schema'`);

  return tables.rows.map(table => ({
    name: table.name,
    forceRls: table.force_rls,
    allowed: new Map(
      checks.rows
        .filter(check => check.table === table.name)
        .flatMap(check => [
          ...[ALLOWED_VALUES.exec(check.definition)]
            .filter(match => match !== null)
            .map(match => [match[1], match[2].replaceAll("''", "'")] as const),
          ...[...check.definition.matchAll(MATCHED_PATTERNS)]
            .map(match => [match[1], PATTERN_VALUES[match[2].replaceAll("''", "'")]] as const)
            .filter((entry): entry is readonly [string, string] => entry[1] !== undefined),
        ]),
    ),
    columns: columns.rows
      .filter(column => column.table === table.name)
      .map(column => ({
        name: column.name,
        notNull: column.not_null,
        hasDefault: column.has_default,
        type: column.type,
        typeName: column.type_name,
        category: column.category,
        enumLabel: column.enum_label,
      })),
    foreignKeys: foreignKeys.rows
      .filter(fk => fk.table === table.name)
      .map(fk => ({
        columns: fk.columns,
        refTable: `${quoteIdent(fk.ref_schema)}.${quoteIdent(fk.ref_table)}`,
        refColumns: fk.ref_columns,
      })),
  }));
}

function quoteIdent(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

function quoteLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

/** A value of the column's type, or null when there is no obvious one. */
function sampleValue(table: Table, column: Column): string | null {
  const override = COLUMN_VALUES[`${table.name}.${column.name}`];
  if (override !== undefined) return `${override}::${column.type}`;
  const cast = (literal: string) => `${quoteLiteral(literal)}::${column.type}`;
  const allowed = table.allowed.get(column.name);
  if (allowed !== undefined) return cast(allowed);
  if (column.enumLabel !== null) return cast(column.enumLabel);
  switch (column.typeName) {
    case 'uuid':
      // A literal, not gen_random_uuid(): a self-reference repeats the expression (see below).
      return cast(randomUUID());
    case 'json':
    case 'jsonb':
      return cast('{}');
    case 'bytea':
      return cast('\\x00');
    case 'time':
    case 'timetz':
      return cast('12:00');
  }
  switch (column.category) {
    case 'A':
      return cast('{}');
    case 'B':
      return cast('false');
    case 'D':
      return cast('2024-01-01');
    case 'N':
      // Years are checked against a range (`year >= 2000`) in several tables.
      return cast(/year/.test(column.name) ? '2024' : '1');
    case 'S':
      return cast('x');
    case 'T':
      return cast('1 day');
    case 'V':
      return cast('0');
    default:
      return null;
  }
}

/**
 * An `INSERT` of one row into `table`. Foreign keys take their values from a row of the table they
 * reference, so the statement inserts nothing while that table is still empty. `required` fills the
 * NOT NULL columns, `extra` those and the table's `EXTRA_COLUMNS`, and `all` every column: some
 * CHECK constraints ask for one of several nullable columns.
 */
function insertStatement(table: Table, attempt: 'required' | 'extra' | 'all'): string | null {
  const extra = EXTRA_COLUMNS[table.name] ?? [];
  const wanted = table.columns.filter(
    column =>
      !column.hasDefault &&
      (attempt === 'all' ||
        column.notNull ||
        (attempt === 'extra' && extra.includes(column.name))),
  );
  const values = new Map<string, string>();
  const sources: string[] = [];
  const selfReferences: ForeignKey[] = [];
  // A foreign key column takes a referenced row's value even when it has a default: the default
  // of `businesses.id` is a new uuid, which no financial entity has.
  const filled = (name: string) =>
    wanted.some(column => column.name === name) ||
    table.columns.some(column => column.name === name && column.notNull);

  for (const [index, fk] of table.foreignKeys.entries()) {
    // A composite key is checked only when every one of its columns is set (MATCH SIMPLE), so a
    // key whose other columns stay null (`discussions`: owner_id with document_id) needs no row.
    const needed = fk.columns.every(filled);
    if (!needed) continue;
    const alias = `fk${index}`;
    const conditions = fk.columns
      .map((name, i) =>
        values.has(name) ? `${quoteIdent(fk.refColumns[i])} = ${values.get(name)}` : null,
      )
      .filter(condition => condition !== null);
    const selected = fk.refColumns.map(name => quoteIdent(name)).join(', ');
    const where = conditions.length > 0 ? ` WHERE ${conditions.join(' AND ')}` : '';
    if (fk.refTable === `"accounter_schema".${quoteIdent(table.name)}`) {
      selfReferences.push(fk);
      continue;
    }
    sources.push(
      `CROSS JOIN LATERAL (SELECT ${selected} FROM ${fk.refTable}${where} LIMIT 1) ${alias}`,
    );
    for (const [i, name] of fk.columns.entries()) {
      if (!values.has(name)) values.set(name, `${alias}.${quoteIdent(fk.refColumns[i])}`);
    }
  }

  for (const column of wanted) {
    if (values.has(column.name)) continue;
    const value = sampleValue(table, column);
    if (value === null) {
      if (column.notNull) return null;
      continue;
    }
    values.set(column.name, value);
  }

  // A row can reference itself (a business owns itself): copy the referenced columns' values.
  for (const fk of selfReferences) {
    const needed = fk.columns.some(filled);
    if (!needed) continue;
    for (const [i, name] of fk.columns.entries()) {
      const referenced = values.get(fk.refColumns[i]);
      if (referenced === undefined) {
        if (table.columns.find(column => column.name === name)?.notNull) return null;
        continue;
      }
      values.set(name, referenced);
    }
  }

  const target = `"accounter_schema".${quoteIdent(table.name)}`;
  if (values.size === 0) return `INSERT INTO ${target} DEFAULT VALUES`;
  const names = [...values.keys()].map(name => quoteIdent(name)).join(', ');
  const expressions = [...values.values()].join(', ');
  return `INSERT INTO ${target} (${names}) SELECT ${expressions} FROM (SELECT 1) seed ${sources.join(' ')}`;
}

/**
 * Give every empty table in accounter_schema one row, as postgres, so that each migration meets
 * existing rows the way it does on a deployed database. Triggers stay off (`replica`): several
 * call `get_current_business_id()`, and the rows only have to exist. Foreign keys are honoured by
 * taking their values from referenced rows, so tables fill in dependency order over a few passes.
 *
 * Tables in `RETIRED_TABLES` are left empty once their migration is applied.
 *
 * Returns the tables that are still empty, each with why its last insert failed.
 */
async function seedEmptyTables(client: Client): Promise<Array<Table & { reason: string }>> {
  const tables = await readTables(client);
  const applied = await client.query<{ name: string }>(
    `SELECT name FROM accounter_schema.migration`,
  );
  const appliedNames = new Set(applied.rows.map(row => row.name));
  const isRetired = (table: Table) =>
    RETIRED_TABLES[table.name] !== undefined && appliedNames.has(RETIRED_TABLES[table.name]);
  await client.query(`SET session_replication_role = replica`);
  try {
    let empty = tables.filter(table => !isRetired(table)).map(table => ({ ...table, reason: '' }));
    for (let pass = 0; pass < 10 && empty.length > 0; pass++) {
      const stillEmpty: typeof empty = [];
      for (const table of empty) {
        const target = `"accounter_schema".${quoteIdent(table.name)}`;
        const existing = await client.query(`SELECT 1 FROM ${target} LIMIT 1`);
        if (existing.rowCount) continue;
        let inserted = false;
        let reason = 'a required column has a type with no sample value';
        const attempts = EXTRA_COLUMNS[table.name]
          ? (['required', 'extra', 'all'] as const)
          : (['required', 'all'] as const);
        for (const attempt of attempts) {
          const statement = insertStatement(table, attempt);
          if (!statement) continue;
          try {
            const result = await client.query(statement);
            if (result.rowCount) {
              inserted = true;
              break;
            }
            reason = 'a table it references is empty';
          } catch (error) {
            // A CHECK constraint, say. The other attempt, or a later pass with more rows to
            // reference, may still do.
            reason = (error as Error).message;
          }
        }
        if (!inserted) stillEmpty.push({ ...table, reason });
      }
      if (stillEmpty.length === empty.length) return stillEmpty;
      empty = stillEmpty;
    }
    return empty;
  } finally {
    await client.query(`RESET session_replication_role`);
  }
}

async function forceTables(client: Client): Promise<string[]> {
  const res = await client.query<{ name: string }>(`
    SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'accounter_schema' AND c.relforcerowsecurity ORDER BY 1`);
  return res.rows.map(row => row.name);
}

function describeEmpty(empty: Array<Table & { reason: string }>): string[] {
  return empty.filter(table => table.forceRls).map(table => `${table.name}: ${table.reason}`);
}

describe(`the last ${TAIL_SIZE} migrations, as a deploy runs them`, () => {
  let pool: Pool;
  let superuser: Client;
  let emptyForceTables: string[] = [];
  let forceTablesBefore: string[] = [];
  let failed: string | null = null;

  beforeAll(async () => {
    assertTestDatabaseIsLocal();
    pool = await new TestDatabase().connect();
    await pool.query(`CREATE DATABASE ${SCRATCH_DB}`);

    const slonik = await createSlonikPool(
      scratchUrl(testDbConfig.user!, String(testDbConfig.password)),
    );
    try {
      await runMigrations({ slonik, migrations: [...BASE] });
    } finally {
      await slonik.end();
    }

    superuser = new Client({ ...testDbConfig, database: SCRATCH_DB });
    await superuser.connect();
    await superuser.query(HANDOVER_SQL);
    // The migrator creates objects, and checks the schema exists, which needs CREATE on the
    // database. A deploy's owner role has it.
    await superuser.query(
      `GRANT CREATE ON DATABASE ${quoteIdent(SCRATCH_DB)} TO ${quoteIdent(OWNER_ROLE)}`,
    );

    forceTablesBefore = await forceTables(superuser);
    emptyForceTables = describeEmpty(await seedEmptyTables(superuser));
  }, 180_000);

  afterAll(async () => {
    await superuser?.end();
    if (!pool) return;
    await pool.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB} WITH (FORCE)`);
    await pool.query(`DROP ROLE IF EXISTS ${quoteIdent(OWNER_ROLE)}`);
    // Pool managed by global vitest setup — do not close here.
  });

  it('runs them as an owner that RLS holds, over a row in every FORCE table', async () => {
    const role = await superuser.query<{ rolsuper: boolean; rolbypassrls: boolean }>(
      `SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = $1`,
      [OWNER_ROLE],
    );
    expect(role.rows).toEqual([{ rolsuper: false, rolbypassrls: false }]);

    // A FORCE table left empty would let a migration that reads it pass here and fail a deploy.
    // If a new table needs a value the seeder cannot produce, add it to `COLUMN_VALUES`.
    expect(emptyForceTables).toEqual([]);
  });

  for (const migration of TAIL) {
    it(`applies ${migration.name}`, async ({ skip }) => {
      if (failed) skip(`${failed} failed before it`);

      await seedEmptyTables(superuser);
      const slonik = await createSlonikPool(scratchUrl(OWNER_ROLE, OWNER_ROLE));
      try {
        await runMigrations({ slonik, migrations: [migration] });
      } catch (error) {
        failed = migration.name;
        throw error;
      } finally {
        await slonik.end();
      }

      const applied = await superuser.query(
        `SELECT 1 FROM accounter_schema.migration WHERE name = $1`,
        [migration.name],
      );
      expect(applied.rowCount).toBe(1);
    }, 60_000);
  }

  it('leaves FORCE on every table that had it, and can seed the tables they created', async ({
    skip,
  }) => {
    if (failed) skip(`${failed} failed`);

    // A migration that lifts FORCE to read rows has to set it again before it ends.
    const after = await forceTables(superuser);
    const existing = await superuser.query<{ name: string }>(`
      SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'accounter_schema'`);
    const stillThere = new Set(existing.rows.map(row => row.name));
    expect(forceTablesBefore.filter(name => stillThere.has(name) && !after.includes(name))).toEqual(
      [],
    );

    // So the next migration meets rows in them too. Add to `COLUMN_VALUES` if one stays empty.
    expect(describeEmpty(await seedEmptyTables(superuser))).toEqual([]);
  });
});
