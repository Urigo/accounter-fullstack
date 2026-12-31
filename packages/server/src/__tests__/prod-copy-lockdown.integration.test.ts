import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg, { Client, type Pool } from 'pg';
import { createPool as createSlonikPool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runPGMigrations } from '../../../migrations/src/run-pg-migrations.js';
import { DBProvider } from '../modules/app-providers/db.provider.js';
import { TestDatabase } from './helpers/db-setup.js';
import { assertTestDatabaseIsLocal, testDbConfig } from './helpers/test-db-config.js';

/**
 * `scripts/prod-copy-lockdown.sql`, which `yarn db:fetch-prod` runs on every local copy of
 * production, has to leave the copy enforcing tenant isolation the way production does.
 *
 * A copy is restored with `--no-owner`, so postgres owns everything, and postgres is a superuser:
 * it skips every RLS policy, and so does any view it owns. This builds the same situation in a
 * scratch database (the real migrations, run as postgres), runs the file, and then reads as the
 * role the server connects to a copy with.
 *
 * The scratch database gets its own name (not `accounter_prod_*`) and is dropped afterwards. The
 * `accounter_local_app` role is cluster-wide and is left in place: a developer's own copies on the
 * same server depend on it.
 */

const LOCKDOWN_SQL = readFileSync(
  fileURLToPath(new URL('../../../../scripts/prod-copy-lockdown.sql', import.meta.url)),
  'utf8',
);
const APP_ROLE = 'accounter_local_app';
const SCRATCH_DB = `accounter_lockdown_test_${process.pid}_${Math.random().toString(36).slice(2, 8)}`;

const A = 'a0a0a0a0-0000-4000-8000-00000000000a';
const B = 'b0b0b0b0-0000-4000-8000-00000000000b';

/** Objects in accounter_schema owned by a role that skips RLS (superuser or BYPASSRLS). */
const BYPASS_OWNED_SQL = `
  SELECT count(*)::int AS n
  FROM (
    SELECT relowner AS owner FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'accounter_schema'
    UNION ALL
    SELECT proowner FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'accounter_schema'
    UNION ALL
    SELECT typowner FROM pg_type t
      JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'accounter_schema'
    UNION ALL
    SELECT nspowner FROM pg_namespace WHERE nspname = 'accounter_schema'
  ) o
  JOIN pg_roles r ON r.oid = o.owner
  WHERE r.rolsuper OR r.rolbypassrls`;

function connectScratch(user: string, password: string): Client {
  return new Client({ ...testDbConfig, database: SCRATCH_DB, user, password });
}

async function withClient<T>(client: Client, fn: (client: Client) => Promise<T>): Promise<T> {
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** As the app role, set the request settings the server sets, then run `sql`. */
async function readAsApp(scope: string[] | null, sql: string): Promise<string[]> {
  return withClient(connectScratch(APP_ROLE, APP_ROLE), async client => {
    await client.query('BEGIN');
    if (scope) {
      await client.query(`SELECT set_config('app.current_business_id', $1, true)`, [scope[0]]);
      await client.query(`SELECT set_config('app.current_business_scope', $1, true)`, [
        `{${scope.join(',')}}`,
      ]);
    }
    const res = await client.query<{ owner_id: string }>(sql);
    await client.query('ROLLBACK');
    return res.rows.map(row => row.owner_id).sort();
  });
}

const asSuperuser = () => connectScratch(testDbConfig.user!, String(testDbConfig.password));

describe('prod-copy-lockdown.sql', () => {
  let pool: Pool;

  beforeAll(async () => {
    assertTestDatabaseIsLocal();
    pool = await new TestDatabase().connect();
    await pool.query(`CREATE DATABASE ${SCRATCH_DB}`);

    const slonik = await createSlonikPool(
      `postgres://${testDbConfig.user}:${testDbConfig.password}@${testDbConfig.host}:${testDbConfig.port}/${SCRATCH_DB}`,
    );
    try {
      await runPGMigrations({ slonik });
    } finally {
      await slonik.end();
    }

    // One charge for each of two businesses, written as postgres the way the restore writes them.
    await withClient(asSuperuser(), async client => {
      // Reference data the global setup seeds into accounter_test; migrations alone leave it empty.
      await client.query(
        `INSERT INTO accounter_schema.countries (name, code) VALUES ('Israel', 'ISR')
         ON CONFLICT DO NOTHING`,
      );
      for (const id of [A, B]) {
        await client.query(
          `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
           VALUES ($1, $2, 'business', NULL)`,
          [id, `lockdown-test-${id}`],
        );
        await client.query(
          `INSERT INTO accounter_schema.businesses (id, country, owner_id) VALUES ($1, 'ISR', $1)`,
          [id],
        );
        await client.query(
          `UPDATE accounter_schema.financial_entities SET owner_id = $1 WHERE id = $1`,
          [id],
        );
        await client.query(`INSERT INTO accounter_schema.charges (owner_id) VALUES ($1)`, [id]);
      }
    });
  }, 120_000);

  afterAll(async () => {
    if (!pool) return;
    await pool.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB} WITH (FORCE)`);
    // Pool managed by global vitest setup — do not close here.
  });

  it('starts from a copy that bypasses RLS, as the restore leaves it', async () => {
    await withClient(asSuperuser(), async client => {
      const res = await client.query<{ n: number }>(BYPASS_OWNED_SQL);
      expect(res.rows[0].n).toBeGreaterThan(0);
    });
  });

  it('hands every object to a role that is subject to RLS, and can run again', async () => {
    await withClient(asSuperuser(), async client => {
      await client.query(LOCKDOWN_SQL);
      await client.query(LOCKDOWN_SQL);

      const owned = await client.query<{ n: number }>(BYPASS_OWNED_SQL);
      expect(owned.rows[0].n).toBe(0);

      const role = await client.query<{ rolsuper: boolean; rolbypassrls: boolean }>(
        `SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = $1`,
        [APP_ROLE],
      );
      expect(role.rows).toEqual([{ rolsuper: false, rolbypassrls: false }]);
    });
  });

  it('refuses a read without a business context', async () => {
    await expect(readAsApp(null, 'SELECT owner_id FROM accounter_schema.charges')).rejects.toThrow(
      /No business context set/,
    );
  });

  it('shows only the businesses in scope, through tables and through views', async () => {
    const charges = 'SELECT owner_id FROM accounter_schema.charges';
    const view = 'SELECT owner_id FROM accounter_schema.extended_charges';

    expect(await readAsApp([A], charges)).toEqual([A]);
    expect(await readAsApp([B], charges)).toEqual([B]);
    expect(await readAsApp([A, B], charges)).toEqual([A, B]);

    // A view runs with its owner's rights, so this is what a postgres-owned view leaked.
    expect(await readAsApp([A], view)).toEqual([A]);
    expect(await readAsApp([B], view)).toEqual([B]);
  });

  it('is what the server reports at startup: postgres skips RLS, the app role does not', async () => {
    const check = async (user: string, password: string) => {
      const appPool = new pg.Pool({ ...testDbConfig, database: SCRATCH_DB, user, password, max: 1 });
      // `pool.end()` resolves before its clients have closed their connections. Wait for each
      // client's `remove`, which pg-pool emits once the client has ended, so that `afterAll` does
      // not drop the database under a connection still closing: that terminates it with 57P01,
      // which reaches no listener and fails the run as an unhandled error.
      const closed: Promise<void>[] = [];
      appPool.on('connect', client => {
        closed.push(
          new Promise(resolve => {
            appPool.on('remove', removed => {
              if (removed === client) resolve();
            });
          }),
        );
      });
      try {
        return await new DBProvider(appPool).connectedRoleBypassesRls();
      } finally {
        await appPool.end();
        await Promise.all(closed);
      }
    };

    expect(await check(testDbConfig.user!, String(testDbConfig.password))).toBe(true);
    expect(await check(APP_ROLE, APP_ROLE)).toBe(false);
  });
});
