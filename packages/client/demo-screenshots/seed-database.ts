/**
 * Recreates the screenshots database and loads the demo company into it, in one language:
 *
 *   node --import ../../scripts/register-esm.js demo-screenshots/seed-database.ts he
 *
 * The database is dropped first, so it has to be local and named `*_e2e` (`assertE2eDatabase`);
 * `E2E_POSTGRES_*` say where, as for the browser tests. Run it before the server starts: the
 * server keeps what it read of a database it was started on.
 */
import './defaults.js';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { createPool } from 'slonik';
import { runPGMigrations } from '../../migrations/src/run-pg-migrations.js';
import { seedAdminCore } from '../../server/scripts/seed-admin-context.js';
import {
  seedDemoCompany,
  type DemoCompany,
  type DemoLocale,
} from '../../server/src/demo-fixtures/company/index.js';
import { seedVATDefault } from '../../server/src/demo-fixtures/helpers/seed-vat.js';
import { seedCountries } from '../../server/src/modules/countries/helpers/seed-countries.helper.js';
import { assertE2eDatabase, E2E_USER_ID, e2eDatabase } from '../e2e/env.js';

async function recreateDatabase(): Promise<void> {
  const admin = new pg.Client({ ...e2eDatabase, database: 'postgres' });
  await admin.connect();
  try {
    // `assertE2eDatabase` restricts the name to `*_e2e`, so quoting it is enough.
    await admin.query(`DROP DATABASE IF EXISTS "${e2eDatabase.database}" WITH (FORCE)`);
    await admin.query(`CREATE DATABASE "${e2eDatabase.database}"`);
  } finally {
    await admin.end();
  }
}

async function migrate(): Promise<void> {
  const { user, password, host, port, database } = e2eDatabase;
  const slonik = await createPool(
    `postgres://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${database}`,
  );
  try {
    await runPGMigrations({ slonik });
  } finally {
    await slonik.end();
  }
}

/** A fresh database holding the demo company and one member who signs in through dev auth. */
export async function seedScreenshotDatabase(locale: DemoLocale): Promise<DemoCompany> {
  assertE2eDatabase();
  await recreateDatabase();
  await migrate();

  const client = new pg.Client(e2eDatabase);
  await client.connect();
  try {
    await client.query('BEGIN');
    await seedCountries(client as unknown as pg.PoolClient);
    await seedVATDefault(client);
    const { adminEntityId: ownerId } = await seedAdminCore(client);
    await client.query(`INSERT INTO accounter_schema.user_accounts (id) VALUES ($1)`, [
      E2E_USER_ID,
    ]);
    await client.query(
      `INSERT INTO accounter_schema.business_users (user_id, business_id, role_id)
       VALUES ($1, $2, 'business_owner')`,
      [E2E_USER_ID, ownerId],
    );
    const company = await seedDemoCompany(client, { ownerId, locale });
    await client.query('COMMIT');
    return company;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const locale: DemoLocale = process.argv[2] === 'he' ? 'he' : 'en';
  const company = await seedScreenshotDatabase(locale);
  console.log(
    `Seeded "${e2eDatabase.database}" with the demo company in ${locale}: ` +
      `${company.charges.length} charges, ${company.transactions.length} transactions, ` +
      `${company.documents.length} documents, ${company.payroll.months.length} payroll months.`,
  );
}
