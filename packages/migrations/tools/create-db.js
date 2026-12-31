import pgPromise from 'pg-promise';
// Plain `node` runs this script and strips the types itself, so the import names the `.ts` file.
import { loadEnvFiles } from '../src/env-files.ts';

loadEnvFiles(['.env', '../../.env']);

const {
  POSTGRES_USER = 'postgres',
  POSTGRES_PASSWORD = 'postgres',
  POSTGRES_HOST = 'localhost',
  POSTGRES_PORT = 5432,
  POSTGRES_DB: dbName = 'accounter',
  POSTGRES_SSL = '',
} = process.env;

const useSsl = ['1', 'true', 'require'].includes(POSTGRES_SSL.trim().toLowerCase());

const db = pgPromise()({
  host: POSTGRES_HOST,
  port: Number(POSTGRES_PORT),
  // Connect to the default 'postgres' database to manage other databases
  database: 'postgres',
  user: POSTGRES_USER,
  password: POSTGRES_PASSWORD,
  // `true` also verifies the server's certificate, as the migrations themselves do.
  ssl: useSsl,
});

const log = console.log;

try {
  await probe();
  const existing = await db.query(`SELECT 1 FROM pg_database WHERE datname = '${dbName}'`);
  if (existing.length) {
    log(`Database "${dbName}" already exists`);
  } else {
    log(`Creating "${dbName}" database`);
    await db.query(`CREATE DATABASE ${dbName}`);
  }
  process.exit(0);
} catch (error) {
  console.error(error);
  process.exit(1);
}

/**
 * Wait until the database answers.
 *
 * @param {number} numberOfRetries
 * @returns {Promise<void>}
 */
async function probe(numberOfRetries = 0) {
  try {
    await db.any(`SELECT 1`);
  } catch (error) {
    if (numberOfRetries === 15) {
      throw new Error('Database not ready after 15 retries. Exiting.', { cause: error });
    }
    log('Database not ready. Retry in 1000ms\nReason:\n' + error);
    await new Promise(resolve => setTimeout(resolve, 1000));
    await probe(numberOfRetries + 1);
  }
}
