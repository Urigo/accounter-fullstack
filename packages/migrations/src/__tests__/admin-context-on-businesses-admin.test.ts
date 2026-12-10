import { createPool, sql, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import z from 'zod';
import adminContextOnBusinessesAdmin, {
  ADMIN_CONTEXT_COLUMNS,
} from '../actions/2026-12-14T12-00-00.admin-context-on-businesses-admin.js';
import { createConnectionString } from '../connection-string.js';
import { env } from '../environment.js';
import { assertLocalDatabase } from '../local-db-guard.js';
import { runMigrations } from '../pg-migrator.js';
import { MIGRATIONS } from '../run-pg-migrations.js';

const TEST_DB_NAME = `accounter_migration_test_admin_context_${Date.now()}`;

/** The migration before the one under test: the fixture is seeded into the schema it leaves. */
const PREVIOUS_MIGRATION =
  MIGRATIONS[MIGRATIONS.indexOf(adminContextOnBusinessesAdmin) - 1]!.name;

const id = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;

/** Synthetic tenants, one per case. Each owns itself. */
const tenants = {
  // An admin business and a user_context row: the context moves onto the admin business.
  both: { id: id(1), adminRow: true, context: true },
  // Only a user_context row: an admin business row is added, holding the context.
  contextOnly: { id: id(2), adminRow: false, context: true },
  // Only an admin business row: it has no admin context.
  adminOnly: { id: id(3), adminRow: true, context: false },
};

const TAX_CATEGORY_ID = id(10);
const OTHER_TAX_CATEGORY_ID = id(11);
const TAG_ID = id(12);

const DEPRECATED_COLUMNS = ['foreign_securities_business_id', 'foreign_securities_fees_category_id'];

describe('admin context on businesses_admin migration', () => {
  let rootPool: DatabasePool;
  let testPool: DatabasePool;

  beforeAll(async () => {
    assertLocalDatabase({ ...env.postgres }, 'the admin context migration suite');

    rootPool = await createPool(createConnectionString({ ...env.postgres, db: 'postgres' }), {
      statementTimeout: 5000,
    });
    await rootPool.query(sql.unsafe`CREATE DATABASE ${sql.identifier([TEST_DB_NAME])}`);
    testPool = await createPool(createConnectionString({ ...env.postgres, db: TEST_DB_NAME }), {
      statementTimeout: 60_000,
    });

    await runMigrations({ slonik: testPool, migrations: [...MIGRATIONS], runTo: PREVIOUS_MIGRATION });

    await testPool.transaction(async connection => {
      // Skip RLS and the foreign keys of the fixture's own rows. The migration's copy checks the
      // keys it adds, so every id the context points to exists.
      await connection.query(sql.unsafe`SET LOCAL session_replication_role = replica`);
      await connection.query(sql.unsafe`SET LOCAL row_security = off`);
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.countries (code, name) VALUES ('ISR', 'Israel')
      `);
      for (const [name, tenant] of Object.entries(tenants)) {
        await connection.query(sql.unsafe`
          INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
          VALUES (${tenant.id}, ${name}, 'business', ${tenant.id})
        `);
        await connection.query(sql.unsafe`
          INSERT INTO accounter_schema.businesses (id, owner_id) VALUES (${tenant.id}, ${tenant.id})
        `);
        if (tenant.adminRow) {
          await connection.query(sql.unsafe`
            INSERT INTO accounter_schema.businesses_admin (id, owner_id, registration_date)
            VALUES (${tenant.id}, ${tenant.id}, '2020-02-02')
          `);
        }
      }
      for (const taxCategoryId of [TAX_CATEGORY_ID, OTHER_TAX_CATEGORY_ID]) {
        await connection.query(sql.unsafe`
          INSERT INTO accounter_schema.tax_categories (id, owner_id)
          VALUES (${taxCategoryId}, ${tenants.both.id})
        `);
      }
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.tags (id, name, owner_id)
        VALUES (${TAG_ID}, 'business trip', ${tenants.both.id})
      `);

      for (const tenant of [tenants.both, tenants.contextOnly]) {
        const tc = TAX_CATEGORY_ID;
        const business = tenant.id;
        await connection.query(sql.unsafe`
          INSERT INTO accounter_schema.user_context (
            owner_id, default_local_currency, locality, default_tax_category_id, vat_business_id,
            input_vat_tax_category_id, output_vat_tax_category_id, tax_business_id,
            tax_expenses_tax_category_id, social_security_business_id,
            exchange_rate_tax_category_id, income_exchange_rate_tax_category_id,
            exchange_rate_revaluation_tax_category_id, fee_tax_category_id,
            general_fee_tax_category_id, fine_tax_category_id, untaxable_gifts_tax_category_id,
            balance_cancellation_tax_category_id, development_foreign_tax_category_id,
            development_local_tax_category_id, expenses_to_pay_tax_category_id,
            expenses_in_advance_tax_category_id, income_to_collect_tax_category_id,
            salary_excess_expenses_tax_category_id, payoneer_business_id,
            depreciation_correction_tax_category_id, business_trip_tag_id, ledger_lock,
            initial_accounter_year, securities_context, foreign_securities_business_id,
            foreign_securities_fees_category_id
          ) VALUES (
            ${tenant.id}, 'EUR', 'ISR', ${tc}, ${business}, ${tc}, ${tc}, ${business}, ${tc},
            ${business}, ${tc}, ${tc}, ${tc}, ${tc}, ${tc}, ${tc}, ${tc}, ${tc}, ${tc}, ${tc},
            ${tc}, ${tc}, ${tc}, ${tc}, ${business}, ${OTHER_TAX_CATEGORY_ID}, ${TAG_ID},
            '2024-12-31', 2019, '{"sortCode": 990}'::jsonb, ${business}, ${tc}
          )
        `);
      }
    });

    // Up to this migration only: a later one drops user_context, which the checks compare against.
    await runMigrations({
      slonik: testPool,
      migrations: [...MIGRATIONS],
      runTo: adminContextOnBusinessesAdmin.name,
    });
  }, 180_000);

  afterAll(async () => {
    if (testPool) {
      await testPool.end();
    }
    if (rootPool) {
      try {
        await rootPool.query(sql.unsafe`
          SELECT pg_terminate_backend(pg_stat_activity.pid)
          FROM pg_stat_activity
          WHERE pg_stat_activity.datname = ${TEST_DB_NAME}
            AND pid <> pg_backend_pid();
        `);
        await rootPool.query(sql.unsafe`DROP DATABASE IF EXISTS ${sql.identifier([TEST_DB_NAME])}`);
      } catch (e) {
        console.error('Failed to cleanup test database', e);
      }
      await rootPool.end();
    }
  });

  async function asSuperuser<T>(
    run: (connection: Parameters<Parameters<DatabasePool['transaction']>[0]>[0]) => Promise<T>,
  ) {
    return testPool.transaction(async connection => {
      await connection.query(sql.unsafe`SET LOCAL row_security = off`);
      return run(connection);
    });
  }

  it('adds every user_context column but the owner and the deprecated ones', async () => {
    const columns = await asSuperuser(connection =>
      connection.any(
        sql.type(z.object({ table_name: z.string(), column_name: z.string() }))`
          SELECT table_name, column_name
          FROM information_schema.columns
          WHERE table_schema = 'accounter_schema'
            AND table_name IN ('businesses_admin', 'user_context')
        `,
      ),
    );
    const adminColumns = new Set(
      columns.filter(c => c.table_name === 'businesses_admin').map(c => c.column_name),
    );
    const contextColumns = columns
      .filter(c => c.table_name === 'user_context')
      .map(c => c.column_name)
      .filter(c => c !== 'owner_id');

    expect(contextColumns.filter(c => !adminColumns.has(c)).sort()).toEqual(
      [...DEPRECATED_COLUMNS].sort(),
    );
    expect(ADMIN_CONTEXT_COLUMNS.map(c => c.name).sort()).toEqual(
      contextColumns.filter(c => !DEPRECATED_COLUMNS.includes(c)).sort(),
    );
  });

  it('copies each context to its admin business, adding the missing admin business', async () => {
    const mismatches = await asSuperuser(connection =>
      connection.any(
        sql.type(z.object({ id: z.string(), copied: z.boolean() }))`
          SELECT
            uc.owner_id AS id,
            COALESCE(
              to_jsonb(ba) @> (
                to_jsonb(uc) - 'owner_id' - 'foreign_securities_business_id'
                  - 'foreign_securities_fees_category_id'
              ),
              FALSE
            ) AS copied
          FROM accounter_schema.user_context uc
          LEFT JOIN accounter_schema.businesses_admin ba ON ba.id = uc.owner_id
          ORDER BY uc.owner_id
        `,
      ),
    );
    expect(mismatches).toEqual([
      { id: tenants.both.id, copied: true },
      { id: tenants.contextOnly.id, copied: true },
    ]);
  });

  it('keeps what the admin business had, and leaves one without a context empty', async () => {
    const rows = await asSuperuser(connection =>
      connection.any(
        sql.type(
          z.object({
            id: z.string(),
            registration_date: z.string().nullable(),
            default_tax_category_id: z.string().nullable(),
            locality: z.string().nullable(),
            default_local_currency: z.string(),
            securities_context: z.unknown(),
          }),
        )`
          SELECT id, registration_date::text AS registration_date, default_tax_category_id,
            locality, default_local_currency::text AS default_local_currency, securities_context
          FROM accounter_schema.businesses_admin
          ORDER BY id
        `,
      ),
    );
    expect(rows).toEqual([
      {
        id: tenants.both.id,
        registration_date: '2020-02-02',
        default_tax_category_id: TAX_CATEGORY_ID,
        locality: 'ISR',
        default_local_currency: 'EUR',
        securities_context: { sortCode: 990 },
      },
      {
        id: tenants.contextOnly.id,
        registration_date: null,
        default_tax_category_id: TAX_CATEGORY_ID,
        locality: 'ISR',
        default_local_currency: 'EUR',
        securities_context: { sortCode: 990 },
      },
      {
        id: tenants.adminOnly.id,
        registration_date: '2020-02-02',
        default_tax_category_id: null,
        locality: null,
        default_local_currency: 'ILS',
        securities_context: {},
      },
    ]);
  });

  it('refuses a partial admin context', async () => {
    await expect(
      asSuperuser(connection =>
        connection.query(sql.unsafe`
          UPDATE accounter_schema.businesses_admin
          SET default_tax_category_id = ${TAX_CATEGORY_ID}
          WHERE id = ${tenants.adminOnly.id}
        `),
      ),
    ).rejects.toMatchObject({ constraint: 'businesses_admin_admin_context_complete' });

    await expect(
      asSuperuser(connection =>
        connection.query(sql.unsafe`
          UPDATE accounter_schema.businesses_admin
          SET vat_business_id = NULL
          WHERE id = ${tenants.both.id}
        `),
      ),
    ).rejects.toMatchObject({ constraint: 'businesses_admin_admin_context_complete' });
  });

  it('keeps the foreign keys of the context', async () => {
    await expect(
      asSuperuser(connection =>
        connection.query(sql.unsafe`
          UPDATE accounter_schema.businesses_admin
          SET payoneer_business_id = ${id(99)}
          WHERE id = ${tenants.both.id}
        `),
      ),
    ).rejects.toThrow(/foreign key/);
  });

  it('points the functions that read the context at businesses_admin', async () => {
    const readers = await asSuperuser(connection =>
      connection.any(
        sql.type(z.object({ proname: z.string() }))`
          SELECT p.proname::text AS proname
          FROM pg_proc p
          WHERE p.pronamespace = 'accounter_schema'::regnamespace
            AND (
              pg_get_functiondef(p.oid) ~ 'user_context'
              OR EXISTS (
                SELECT 1 FROM pg_depend d
                WHERE d.classid = 'pg_proc'::regclass
                  AND d.objid = p.oid
                  AND d.refobjid = 'accounter_schema.user_context'::regclass
              )
            )
        `,
      ),
    );
    expect(readers).toEqual([]);
  });

  it('forces row level security again on both tables', async () => {
    const tables = await asSuperuser(connection =>
      connection.any(
        sql.type(z.object({ relname: z.string(), relforcerowsecurity: z.boolean() }))`
          SELECT relname::text AS relname, relforcerowsecurity
          FROM pg_class
          WHERE relnamespace = 'accounter_schema'::regnamespace
            AND relname IN ('businesses_admin', 'user_context')
          ORDER BY relname
        `,
      ),
    );
    expect(tables).toEqual([
      { relname: 'businesses_admin', relforcerowsecurity: true },
      { relname: 'user_context', relforcerowsecurity: true },
    ]);
  });
});
