import { createPool, sql, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import z from 'zod';
import oneBusinessStartDate from '../actions/2026-12-12T12-00-00.one-business-start-date.js';
import { createConnectionString } from '../connection-string.js';
import { env } from '../environment.js';
import { assertLocalDatabase } from '../local-db-guard.js';
import { runMigrations } from '../pg-migrator.js';
import { MIGRATIONS } from '../run-pg-migrations.js';

const TEST_DB_NAME = `accounter_migration_test_start_date_${Date.now()}`;

/** The migration before the one under test: the fixture is seeded into the schema it leaves. */
const PREVIOUS_MIGRATION = MIGRATIONS[MIGRATIONS.indexOf(oneBusinessStartDate) - 1]!.name;

const id = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;

/** Synthetic tenants, one per case. Each owns itself. */
const tenants = {
  // All three dates set and different: the never-shown edit wins, and the merge is logged.
  disagree: {
    id: id(1),
    adminRow: { registration_date: '2019-05-05', business_registration_start_date: '2018-03-03' },
    dateEstablished: '2020-01-01',
  },
  // Only a user_context row: an admin business row is added, holding its date.
  contextOnly: { id: id(2), adminRow: null, dateEstablished: '2021-07-07' },
  // Both rows, same date: nothing to log.
  agree: {
    id: id(3),
    adminRow: { registration_date: '2022-02-02', business_registration_start_date: null },
    dateEstablished: '2022-02-02',
  },
  // Only an admin business row: its date is kept as it is.
  adminOnly: {
    id: id(4),
    adminRow: { registration_date: '2023-03-03', business_registration_start_date: null },
    dateEstablished: undefined,
  },
  // No date anywhere but the legacy column: it is filled from there.
  establishedOnly: {
    id: id(5),
    adminRow: { registration_date: null, business_registration_start_date: null },
    dateEstablished: '2024-04-04',
  },
};

const DROPPED_ADMIN_COLUMNS = [
  'business_registration_start_date',
  'password',
  'username_vat_website',
  'website_login_screenshot',
  'wizcloud_token',
  'wizcloud_company_id',
  'tax_siduri_number_2021',
  'tax_siduri_number_2022',
  'pinkas_social_security_2021',
  'pinkas_social_security_2022',
  'tax_pinkas_number_2020',
  'nikuim',
  'advance_tax_rate',
  'vat_report_cadence',
];

describe('one business start date migration', () => {
  let rootPool: DatabasePool;
  let testPool: DatabasePool;
  const warnings: string[] = [];

  beforeAll(async () => {
    assertLocalDatabase({ ...env.postgres }, 'the business start date migration suite');

    rootPool = await createPool(createConnectionString({ ...env.postgres, db: 'postgres' }), {
      statementTimeout: 5000,
    });
    await rootPool.query(sql.unsafe`CREATE DATABASE ${sql.identifier([TEST_DB_NAME])}`);
    testPool = await createPool(createConnectionString({ ...env.postgres, db: TEST_DB_NAME }), {
      statementTimeout: 60_000,
    });

    await runMigrations({ slonik: testPool, migrations: [...MIGRATIONS], runTo: PREVIOUS_MIGRATION });

    await testPool.transaction(async connection => {
      // Skip the configuration FKs of user_context (no tax category fixtures needed) and RLS.
      await connection.query(sql.unsafe`SET LOCAL session_replication_role = replica`);
      await connection.query(sql.unsafe`SET LOCAL row_security = off`);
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
            INSERT INTO accounter_schema.businesses_admin (
              id, owner_id, registration_date, business_registration_start_date, password
            ) VALUES (
              ${tenant.id}, ${tenant.id}, ${tenant.adminRow.registration_date},
              ${tenant.adminRow.business_registration_start_date}, 'plaintext'
            )
          `);
        }
        if (tenant.dateEstablished !== undefined) {
          const placeholder = tenant.id;
          await connection.query(sql.unsafe`
            INSERT INTO accounter_schema.user_context (
              owner_id, date_established, default_tax_category_id, vat_business_id,
              input_vat_tax_category_id, output_vat_tax_category_id, tax_business_id,
              tax_expenses_tax_category_id, social_security_business_id,
              exchange_rate_tax_category_id, income_exchange_rate_tax_category_id,
              exchange_rate_revaluation_tax_category_id, fee_tax_category_id,
              general_fee_tax_category_id, fine_tax_category_id, untaxable_gifts_tax_category_id,
              balance_cancellation_tax_category_id, development_foreign_tax_category_id,
              development_local_tax_category_id, expenses_to_pay_tax_category_id,
              expenses_in_advance_tax_category_id, income_to_collect_tax_category_id,
              salary_excess_expenses_tax_category_id
            ) VALUES (
              ${tenant.id}, ${tenant.dateEstablished}, ${placeholder}, ${placeholder},
              ${placeholder}, ${placeholder}, ${placeholder}, ${placeholder}, ${placeholder},
              ${placeholder}, ${placeholder}, ${placeholder}, ${placeholder}, ${placeholder},
              ${placeholder}, ${placeholder}, ${placeholder}, ${placeholder}, ${placeholder},
              ${placeholder}, ${placeholder}, ${placeholder}, ${placeholder}
            )
          `);
        }
      }
    });

    const warn = vi.spyOn(console, 'warn').mockImplementation((message: unknown) => {
      warnings.push(String(message));
    });
    try {
      // Up to this migration only: the next ones copy the placeholder ids above into columns whose
      // foreign keys hold.
      await runMigrations({
        slonik: testPool,
        migrations: [...MIGRATIONS],
        runTo: oneBusinessStartDate.name,
      });
    } finally {
      warn.mockRestore();
    }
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
    read: (connection: Parameters<Parameters<DatabasePool['transaction']>[0]>[0]) => Promise<T>,
  ) {
    return testPool.transaction(async connection => {
      await connection.query(sql.unsafe`SET LOCAL row_security = off`);
      return read(connection);
    });
  }

  it('keeps one start date per admin business, and adds the missing admin business', async () => {
    const rows = await asSuperuser(connection =>
      connection.any(
        sql.type(z.object({ id: z.string(), registration_date: z.string().nullable() }))`
          SELECT id, registration_date::text AS registration_date
          FROM accounter_schema.businesses_admin
          ORDER BY id
        `,
      ),
    );
    expect(rows).toEqual([
      { id: tenants.disagree.id, registration_date: '2018-03-03' },
      { id: tenants.contextOnly.id, registration_date: '2021-07-07' },
      { id: tenants.agree.id, registration_date: '2022-02-02' },
      { id: tenants.adminOnly.id, registration_date: '2023-03-03' },
      { id: tenants.establishedOnly.id, registration_date: '2024-04-04' },
    ]);
  });

  it('logs every value of a business whose dates disagreed, and only those', async () => {
    const entries = await asSuperuser(connection =>
      connection.any(
        sql.type(
          z.object({
            business_id: z.string(),
            entity: z.string(),
            entity_id: z.string(),
            details: z.record(z.string(), z.unknown()),
          }),
        )`
          SELECT business_id, entity, entity_id, details
          FROM accounter_schema.audit_logs
          WHERE action = 'BUSINESS_START_DATE_MERGED'
        `,
      ),
    );
    expect(entries).toEqual([
      {
        business_id: tenants.disagree.id,
        entity: 'businesses_admin',
        entity_id: tenants.disagree.id,
        details: {
          migration: '2026-12-12T12-00-00.one-business-start-date',
          kept: '2018-03-03',
          'businesses_admin.business_registration_start_date': '2018-03-03',
          'user_context.date_established': '2020-01-01',
          'businesses_admin.registration_date': '2019-05-05',
        },
      },
    ]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(tenants.disagree.id);
  });

  it('drops the other start date columns and the dead admin columns', async () => {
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
    const adminColumns = columns
      .filter(c => c.table_name === 'businesses_admin')
      .map(c => c.column_name);
    const contextColumns = columns
      .filter(c => c.table_name === 'user_context')
      .map(c => c.column_name);

    expect(adminColumns).toContain('registration_date');
    expect(adminColumns).toContain('tax_nikuim_pinkas_number');
    for (const dropped of DROPPED_ADMIN_COLUMNS) {
      expect(adminColumns).not.toContain(dropped);
    }
    expect(contextColumns).not.toContain('date_established');
    expect(contextColumns).toContain('initial_accounter_year');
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
