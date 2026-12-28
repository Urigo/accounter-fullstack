import { createPool, DatabasePool, sql } from 'slonik';
import { createConnectionString } from '../connection-string.js';
import { env } from '../environment.js';
import { assertLocalDatabase } from '../local-db-guard.js';
import { runPGMigrations } from '../run-pg-migrations.js';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import z from 'zod';

const TEST_DB_NAME = `accounter_migration_test_rls_${Date.now()}`;
const TEST_ROLE_NAME = `rls_test_user_${Date.now()}`;

describe('RLS All Tables Migration', () => {
  let rootPool: DatabasePool;
  let testPool: DatabasePool;

  beforeAll(async () => {
    // This suite CREATEs and DROPs a database and runs every migration into it. Against a
    // deployed server that is destructive, so refuse unless explicitly opted in. The
    // postgres-18 runbook does opt in (ALLOW_REMOTE_DB=1) to re-assert RLS on an upgraded
    // PITR-restored server -- that is the one intended non-local use.
    assertLocalDatabase({ ...env.postgres }, 'the RLS all-tables migration suite');

    // 1. Connect to default DB
    const connectionString = createConnectionString({
      ...env.postgres,
      db: 'postgres',
    });
    rootPool = await createPool(connectionString, {
      statementTimeout: 5000,
    });

    // 2. Create test DB
    try {
      await rootPool.query(sql.unsafe`CREATE DATABASE ${sql.identifier([TEST_DB_NAME])}`);
    } catch (e) {
      console.error('Failed to create test database', e);
      throw e;
    }

    // 3. Connect to test DB
    const testConnectionString = createConnectionString({
      ...env.postgres,
      db: TEST_DB_NAME,
    });
    testPool = await createPool(testConnectionString, {
        statementTimeout: 60000,
    });
  }, 30_000);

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

  it('should apply all migrations successfully', async () => {
    await runPGMigrations({ slonik: testPool });

    // Check that the specific RLS migration was recorded
    const migrationResult = await testPool.query(sql.unsafe`
      SELECT 1
      FROM accounter_schema.migration
      WHERE name LIKE '%enable-rls-all-tables%'
      LIMIT 1
    `);

    // Ensure that at least one matching migration entry exists
    expect(migrationResult.rowCount).toBe(1);
  }, 120_000);

  /**
   * Tables that carry an `owner_id` but are deliberately (or, for now, knowingly)
   * left without RLS. Keep this list as short as the truth allows — every entry is
   * a table the invariant below cannot vouch for.
   *
   * Currently empty: `bank_deposits`, the last entry, got RLS in
   * `2026-11-22T12-00-00.add-poalim-deposit-tax-events-table`.
   */
  const RLS_EXEMPT_OWNER_ID_TABLES = new Set<string>();

  /**
   * The invariant that would have caught a table losing RLS: in `accounter_schema`,
   * carrying an `owner_id` column means being tenant-scoped, and being tenant-scoped
   * means RLS both ENABLED and FORCED plus a `tenant_isolation` policy.
   *
   * ENABLE without FORCE is the failure mode worth naming: `accounter_prod_user`
   * inherits from `prod_group`, which owns these tables, and a table owner is exempt
   * from its own policies unless the table is FORCED. A table in that state looks
   * protected in the catalog and filters nothing for the application.
   *
   * Checked against the catalog rather than a hardcoded table list so a newly added
   * tenant table is covered the day it lands, without anyone remembering to add it.
   */
  it('enforces RLS on every table carrying an owner_id', async () => {
    const rows = await testPool.any(
      sql.type(
        z.object({
          relname: z.string(),
          enabled: z.boolean(),
          forced: z.boolean(),
          policies: z.array(z.string()),
        }),
      )`
        SELECT
          c.relname,
          c.relrowsecurity AS enabled,
          c.relforcerowsecurity AS forced,
          COALESCE(
            (
              SELECT array_agg(p.polname ORDER BY p.polname)
              FROM pg_catalog.pg_policy p
              WHERE p.polrelid = c.oid
            ),
            '{}'::text[]
          ) AS policies
        FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_catalog.pg_attribute a
          ON a.attrelid = c.oid
         AND a.attname = 'owner_id'
         AND NOT a.attisdropped
        WHERE n.nspname = 'accounter_schema'
          AND c.relkind = 'r'
        ORDER BY c.relname
      `,
    );

    // Guard against the query silently matching nothing (a schema or catalog change
    // that breaks the join would otherwise make every assertion below pass
    // vacuously). Deliberately not pinned to the current table count -- the point is
    // that the query returned something, and `salaries` being present is asserted
    // outright just below, so a tighter bound would only break on unrelated schema
    // changes.
    expect(rows.length).toBeGreaterThan(0);

    const covered = rows.filter(r => !RLS_EXEMPT_OWNER_ID_TABLES.has(r.relname));

    // `salaries` is the table this suite was extended for -- assert it explicitly so
    // a future edit to the exemption set cannot quietly drop it from the check.
    expect(covered.map(r => r.relname)).toContain('salaries');

    const unprotected = covered
      .filter(r => !r.enabled || !r.forced)
      .map(r => `${r.relname} (enabled=${r.enabled}, forced=${r.forced})`);
    expect(unprotected).toEqual([]);

    const unpolicied = covered
      .filter(r => !r.policies.includes('tenant_isolation'))
      .map(r => `${r.relname} (policies=[${r.policies.join(', ')}])`);
    expect(unpolicied).toEqual([]);
  }, 30_000);

  /**
   * `owner_id = <the write target>`, as `pg_get_expr` prints it. A policy pins a command to the
   * write-target business when this is its whole expression.
   */
  const WRITE_TARGET = '(owner_id = accounter_schema.get_current_business_id())';

  /**
   * Tables whose policies pin a command in a way of their own. Each entry is a table the invariant
   * below cannot vouch for by the general rule, so each says why and, where there is something to
   * hold on to, which exact expression stands in for the rule.
   */
  const WRITE_PIN_EXCEPTIONS: Record<
    string,
    Partial<Record<'insert' | 'update' | 'delete', { why: string; using?: string; check?: string }>>
  > = {
    financial_entities: {
      insert: {
        why: 'A new tenant inserts its root entity before `businesses` has the row `owner_id` references, so `allow_bootstrap_root` admits a row whose id is the current business with no owner yet.',
      },
      update: {
        why: 'That root entity then takes itself as owner, so USING also admits the request’s own ownerless root; WITH CHECK keeps every updated row in the write target.',
        using:
          '((owner_id = accounter_schema.get_current_business_id()) OR ((owner_id IS NULL) AND (id = accounter_schema.get_current_business_id())))',
        check: WRITE_TARGET,
      },
    },
    businesses: {
      insert: {
        why: '`allow_bootstrap_root` admits the business row whose id is the current business. Its primary key makes that a one-time insert: once the tenant exists, the id is taken.',
      },
    },
  };

  /**
   * Enabled, forced and policied is not the whole of it: the permissive `tenant_isolation` policy
   * reads by the request's scope, which can span several businesses, and Postgres takes the rows a
   * DELETE or an UPDATE may touch from that same USING. Unless a restrictive policy narrows them to
   * the write target, a request that reads businesses A and B and writes to A can delete B's rows,
   * or move them into A with `SET owner_id = A` (issue #4379). So for every table carrying an
   * `owner_id`, each of INSERT, UPDATE and DELETE has to be pinned to the write target:
   *
   * - by a RESTRICTIVE policy for that command whose expression is exactly the write target, or
   * - by every PERMISSIVE policy for that command being exactly the write target already (the
   *   single-business tables, which have no read scope).
   *
   * INSERT has no existing row, so its expression is WITH CHECK (USING when there is none);
   * UPDATE and DELETE are judged by USING.
   */
  it('pins INSERT, UPDATE and DELETE to the write target on every table carrying an owner_id', async () => {
    const policies = await testPool.any(
      sql.type(
        z.object({
          relname: z.string(),
          polname: z.string().nullable(),
          cmd: z.string().nullable(),
          permissive: z.boolean().nullable(),
          using: z.string().nullable(),
          check: z.string().nullable(),
        }),
      )`
        SELECT
          c.relname,
          p.polname,
          p.polcmd::text AS cmd,
          p.polpermissive AS permissive,
          pg_catalog.pg_get_expr(p.polqual, p.polrelid) AS "using",
          pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid) AS "check"
        FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_catalog.pg_attribute a
          ON a.attrelid = c.oid
         AND a.attname = 'owner_id'
         AND NOT a.attisdropped
        LEFT JOIN pg_catalog.pg_policy p ON p.polrelid = c.oid
        WHERE n.nspname = 'accounter_schema'
          AND c.relkind = 'r'
        ORDER BY c.relname, p.polname
      `,
    );

    const byTable = new Map<string, typeof policies>();
    for (const policy of policies) {
      byTable.set(policy.relname, [...(byTable.get(policy.relname) ?? []), policy]);
    }
    // The same guards as above against a query that matches nothing.
    expect(byTable.size).toBeGreaterThan(0);
    expect([...byTable.keys()]).toContain('salaries');

    // pg_policy.polcmd: r = SELECT, a = INSERT, w = UPDATE, d = DELETE, * = ALL.
    const COMMANDS = { insert: 'a', update: 'w', delete: 'd' } as const;

    const unpinned: string[] = [];
    for (const [table, tablePolicies] of byTable) {
      if (RLS_EXEMPT_OWNER_ID_TABLES.has(table)) continue;

      for (const [command, code] of Object.entries(COMMANDS) as [keyof typeof COMMANDS, string][]) {
        const applicable = tablePolicies.filter(p => p.cmd === code || p.cmd === '*');
        const restrictive = applicable.filter(p => p.permissive === false);
        const permissive = applicable.filter(p => p.permissive === true);
        // What the policy holds the row to: the new row for INSERT, the existing one otherwise.
        const expression = (p: (typeof policies)[number]) =>
          command === 'insert' ? (p.check ?? p.using) : p.using;

        const exception = WRITE_PIN_EXCEPTIONS[table]?.[command];
        if (exception) {
          // An exception with an expression must still be that restrictive policy, to the letter.
          if (exception.using || exception.check) {
            const held = restrictive.some(
              p =>
                p.using === (exception.using ?? null) && p.check === (exception.check ?? null),
            );
            if (!held) {
              unpinned.push(`${table}: ${command} (the documented exception no longer holds)`);
            }
          }
          continue;
        }

        const pinned =
          restrictive.some(p => expression(p) === WRITE_TARGET) ||
          (permissive.length > 0 && permissive.every(p => expression(p) === WRITE_TARGET));
        if (!pinned) {
          unpinned.push(`${table}: ${command}`);
        }
      }
    }

    expect(unpinned).toEqual([]);

    // An exception for a table that is gone, or that the general rule now covers, is a stale
    // entry: remove it rather than let it excuse a future regression.
    for (const table of Object.keys(WRITE_PIN_EXCEPTIONS)) {
      expect([...byTable.keys()]).toContain(table);
    }
  }, 30_000);

  it('should enforce RLS on key tables (isolation test)', async () => {
    // Test logic:
    // 1. Insert 2 businesses (as superuser/owner, bypassing RLS via NO context? No, forceful RLS blocks that too unless User is superuser).
    // Note: The test runner connects as database owner, usually superuser or owner of DB.
    // If owner of table, FORCE RLS applies. If superuser, BYPASSRLS usually applies.
    // We'll rely on being superuser in tests to setup data.

    const businessIdA = '11111111-1111-1111-1111-111111111111';
    const businessIdB = '22222222-2222-2222-2222-222222222222';

    // Insert Countries (needed for FK constraint)
    await testPool.query(sql.unsafe`
      INSERT INTO accounter_schema.countries (code, name)
      VALUES ('ISR', 'Israel')
      ON CONFLICT DO NOTHING;
    `);

    // Insert FE with NULL owner first
    await testPool.query(sql.unsafe`
      INSERT INTO accounter_schema.financial_entities (id, name, owner_id, type)
      VALUES 
        (${businessIdA}, 'Business A', NULL, 'business'),
        (${businessIdB}, 'Business B', NULL, 'business');
    `);
    
    // Insert Businesses
    // Note: businesses table MIGHT have RLS enabled and owner_id required/checked?
    // We didn't enable RLS on 'businesses' table yet? 
    // Wait, the migration loop included 'businesses'. 
    // So 'businesses' has RLS. `owner_id = current_business_id`.
    // If we insert with owner_id = ID, and context is not set, it might fail?
    // Actually, migration applies to `businesses`.
    // So we need to handle RLS on `businesses` too.
    // However, if we are superuser (test runner), we bypass RLS UNLESS `FORCE ROW LEVEL SECURITY`.
    // The migration used `FORCE ...`.
    // So we MUST set context to allow insert into `businesses`.
    // But setting context requires a valid business ID? `set_config` just sets a string. It doesn't check validity against DB.
    // So `set_config('app.current_business_id', businessIdA)` works even if businessIdA doesn't exist in DB yet.
    
    await testPool.query(sql.unsafe`
      SELECT set_config('app.current_business_id', ${businessIdA}, false);
    `);
    
    // Insert Business A
    await testPool.query(sql.unsafe`
      INSERT INTO accounter_schema.businesses (id, owner_id)
      VALUES (${businessIdA}, ${businessIdA});
    `);

    // Update FE owner
    await testPool.query(sql.unsafe`
        UPDATE accounter_schema.financial_entities 
        SET owner_id = ${businessIdA}
        WHERE id = ${businessIdA};
    `);

    await testPool.query(sql.unsafe`
      SELECT set_config('app.current_business_id', ${businessIdB}, false);
    `);

    // Insert Business B
    await testPool.query(sql.unsafe`
      INSERT INTO accounter_schema.businesses (id, owner_id)
      VALUES (${businessIdB}, ${businessIdB});
    `);

    // Update FE owner
    await testPool.query(sql.unsafe`
        UPDATE accounter_schema.financial_entities 
        SET owner_id = ${businessIdB}
        WHERE id = ${businessIdB};
    `);

    // ---------------------------------------------------------
    // RLS Verification Setup
    // ---------------------------------------------------------
    
    // Create a non-superuser role to test RLS enforcement.
    // Superusers (like the test runner) bypass RLS by default.
    // DROP OWNED BY has no IF EXISTS, so we check existence first
    const roleExists = await testPool.oneFirst(
      sql.unsafe`SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = ${TEST_ROLE_NAME})`,
    );
    if (roleExists) {
      await testPool.query(
        sql.unsafe`DROP OWNED BY ${sql.identifier([TEST_ROLE_NAME])}`,
      );
      await testPool.query(
        sql.unsafe`DROP ROLE ${sql.identifier([TEST_ROLE_NAME])}`,
      );
    }
    await testPool.query(
      sql.unsafe`CREATE ROLE ${sql.identifier([TEST_ROLE_NAME])} WITH LOGIN NOINHERIT`,
    );
    await testPool.query(
      sql.unsafe`GRANT USAGE ON SCHEMA accounter_schema TO ${sql.identifier([TEST_ROLE_NAME])}`,
    );
    await testPool.query(
      sql.unsafe`GRANT ALL ON ALL TABLES IN SCHEMA accounter_schema TO ${sql.identifier([TEST_ROLE_NAME])}`,
    );
    await testPool.query(
      sql.unsafe`GRANT ALL ON ALL SEQUENCES IN SCHEMA accounter_schema TO ${sql.identifier([TEST_ROLE_NAME])}`,
    );

    try {
        // Use a single connection/transaction to test as User A
        await testPool.connect(async (connection) => {
          try {
            // Switch to restricted user
            await connection.query(
              sql.unsafe`SET ROLE ${sql.identifier([TEST_ROLE_NAME])}`,
            );

            // 2. As Business A, insert a charge
            await connection.query(sql.unsafe`
              SELECT set_config('app.current_business_id', ${businessIdA}, false);
            `);
            
            const chargeIdA = '33333333-3333-3333-3333-333333333333';
            // Charges table does not have amount/date. It's a parent entity.
            await connection.query(sql.unsafe`
              INSERT INTO accounter_schema.charges (id, owner_id, user_description)
              VALUES (${chargeIdA}, ${businessIdA}, 'Charge A');
            `);

            // 3. Verify Visibility for A
            const resultA = await connection.query(sql.type(z.object({ id: z.string() }))`
                SELECT id FROM accounter_schema.charges
                WHERE id = ${chargeIdA}
            `);

            expect(resultA.rows).toHaveLength(1);
            expect(resultA.rows[0].id).toBe(chargeIdA);
          } finally {
            // Revert role for connection pooling safety (though transaction end resets likely)
            await connection.query(sql.unsafe`RESET ROLE`);
          }
        });

        // Test as User B
        await testPool.connect(async (connection) => {
          try {
            // Switch to restricted user
            await connection.query(
              sql.unsafe`SET ROLE ${sql.identifier([TEST_ROLE_NAME])}`,
            );

            // 4. Verify Invisibility for B
            await connection.query(sql.unsafe`
              SELECT set_config('app.current_business_id', ${businessIdB}, false);
            `);
            const chargeIdA = '33333333-3333-3333-3333-333333333333';
            const resultB = await connection.query(sql.unsafe`
                SELECT * FROM accounter_schema.charges
                WHERE id = ${chargeIdA}
            `);
            expect(resultB.rows).toHaveLength(0);

            // 5. Attempt Cross-Tenant Insert (As B, try inserting with owner_id = A)
            try {
              await connection.query(sql.unsafe`
                INSERT INTO accounter_schema.charges (id, owner_id, user_description)
                VALUES ('44444444-4444-4444-4444-444444444444', ${businessIdA}, 'Access Violation');
              `);
              throw new Error('Should have failed');
            } catch (e: any) {
                // If expected error
                if (e.message !== 'Should have failed') {
                    // Check logic or error code
                    // RLS violation usually throws "new row violates row-level security policy for table..."
                    expect(e.message).toBeTruthy();
                } else {
                    // It didn't throw
                    throw new Error('RLS failed to block cross-tenant insert');
                }
            }
          } finally {
            await connection.query(sql.unsafe`RESET ROLE`);
          }
        });
    } finally {
        const roleStillExists = await testPool.oneFirst(
          sql.unsafe`SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = ${TEST_ROLE_NAME})`,
        );
        if (roleStillExists) {
          await testPool.query(sql.unsafe`DROP OWNED BY ${sql.identifier([TEST_ROLE_NAME])}`);
          await testPool.query(sql.unsafe`DROP ROLE ${sql.identifier([TEST_ROLE_NAME])}`);
        }
    }
  }, 30_000);
});
