import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { env } from '../environment.js';
import { cleanupExpiredInvitations, type Logger } from '../jobs/cleanup-expired-invitations.js';
import { DBProvider } from '../modules/app-providers/db.provider.js';
import { pgTypeParsers } from '../shared/helpers/pg-type-parsers.js';

const { Pool } = pg;

const logger: Logger = {
  info: (message, meta) => {
    if (meta !== undefined) {
      console.log(message, meta);
      return;
    }
    console.log(message);
  },
  error: (message, meta) => {
    if (meta !== undefined) {
      console.error(message, meta);
      return;
    }
    console.error(message);
  },
};

async function runCleanup(): Promise<void> {
  const pool = new Pool({
    user: env.postgres.user,
    password: env.postgres.password,
    host: env.postgres.host,
    port: Number(env.postgres.port),
    database: env.postgres.db,
    // `true` also verifies the server's certificate, against the CAs Node trusts.
    ssl: env.postgres.ssl,
    max: Math.min(env.postgres.max, 10),
    types: pgTypeParsers,
  });

  const db = new DBProvider(pool);

  try {
    const result = await cleanupExpiredInvitations(db, logger);
    logger.info('Invitation cleanup complete', result);
  } finally {
    await db.shutdown();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runCleanup().catch(err => {
    logger.error('Failed to run invitation cleanup script', { err });
    process.exit(1);
  });
}
