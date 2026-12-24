// returns the database URL
// This is a script used for later setting DATABASE_URL environment variable for the PgTyped dependency.

// Plain `node` runs this script and strips the types itself, so the import names the `.ts` file.
import { loadEnvFiles } from '../src/shared/helpers/env-files.ts';

// Prints nothing: the caller captures this script's stdout as DATABASE_URL.
loadEnvFiles(['.env', '../../.env']);

const {
  POSTGRES_USER = 'postgres',
  POSTGRES_PASSWORD = 'postgres',
  POSTGRES_HOST = 'localhost',
  POSTGRES_PORT = 5432,
  POSTGRES_DB = 'accounter',
  POSTGRES_SSL = null,
} = process.env;

const dbUrl = `postgres://${POSTGRES_USER}:${POSTGRES_PASSWORD}@${POSTGRES_HOST}:${POSTGRES_PORT}/${POSTGRES_DB}${
  POSTGRES_SSL === '1' ? '?sslmode=require' : '?sslmode=disable'
}`;

// oxlint-disable-next-line no-console
console.log(dbUrl);
