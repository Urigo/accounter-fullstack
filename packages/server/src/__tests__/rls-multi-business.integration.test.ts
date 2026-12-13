import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TestDatabase } from './helpers/db-setup.js';

/**
 * Verifies the multi-business RLS migration:
 * - `get_current_business_scope()` parses the `app.current_business_scope`
 *   array setting and falls back to the single business context when unset.
 * - tenant_isolation policies read via the scope array (USING) while writes
 *   stay pinned to the single business (WITH CHECK).
 *
 * This file asserts the helper behavior and the policy definitions (via
 * pg_policies). The actual row filtering is exercised under a non-superuser role
 * in rls-read-visibility.integration.test.ts (USING / reads) and
 * rls-write-target.integration.test.ts (WITH CHECK / writes) — the test DB
 * connects as a superuser (BYPASSRLS), so those tests drop to a non-privileged
 * role to make Postgres evaluate the policies.
 */
describe('multi-business RLS scope', () => {
  let db: TestDatabase;

  const A = '11111111-1111-1111-1111-111111111111';
  const B = '22222222-2222-2222-2222-222222222222';

  beforeAll(async () => {
    db = new TestDatabase();
    await db.connect();
  });

  afterAll(async () => {
    // Pool managed by global vitest setup — do not close here.
  });

  it('parses the business scope array setting', async () => {
    await db.withTransaction(async client => {
      await client.query(`SELECT set_config('app.current_business_id', $1, true)`, [A]);
      await client.query(`SELECT set_config('app.current_business_scope', $1, true)`, [
        `{${A},${B}}`,
      ]);

      const res = await client.query(
        `SELECT accounter_schema.get_current_business_scope() AS scope`,
      );
      expect(res.rows[0].scope).toEqual([A, B]);
    });
  });

  it('falls back to the single business context when scope is unset', async () => {
    await db.withTransaction(async client => {
      await client.query(`SELECT set_config('app.current_business_id', $1, true)`, [A]);
      await client.query(`SELECT set_config('app.current_business_scope', '', true)`);

      const res = await client.query(
        `SELECT accounter_schema.get_current_business_scope() AS scope`,
      );
      expect(res.rows[0].scope).toEqual([A]);
    });
  });

  it('uses the scope array for reads and the single business for writes', async () => {
    await db.withTransaction(async client => {
      const res = await client.query(
        `SELECT qual, with_check
         FROM pg_policies
         WHERE schemaname = 'accounter_schema'
           AND tablename = 'charges'
           AND policyname = 'tenant_isolation'`,
      );
      expect(res.rows).toHaveLength(1);
      expect(res.rows[0].qual).toContain('get_current_business_scope');
      expect(res.rows[0].with_check).toContain('get_current_business_id');
    });
  });

  /**
   * Tables whose rows deliberately stay visible to the single write-target business only.
   * Every other `tenant_isolation` policy must read through the request's scope.
   */
  const SINGLE_BUSINESS_READ_TABLES = new Set([
    // Per-tenant email-ingestion plumbing, resolved for one business at a time.
    'email_ingestion_dedup_fingerprints',
    'email_ingestion_grants',
    'email_ingestion_idempotency_keys',
    'email_ingestion_quarantine',
    // Stored provider credentials are used only by the business that owns them.
    'provider_credentials',
  ]);

  // Two tables were left reading through `get_current_business_id()` when the scope switch
  // landed (the securities tables, then the Otsar Hahayal ones), and the Leumi tables were
  // created that way afterwards. Checking the catalog rather than a table list catches the next
  // one the day it lands.
  it('reads every tenant_isolation table through the scope, unless it is single-business by design', async () => {
    await db.withTransaction(async client => {
      const res = await client.query<{ tablename: string; qual: string | null }>(
        `SELECT tablename, qual
         FROM pg_policies
         WHERE schemaname = 'accounter_schema'
           AND policyname = 'tenant_isolation'
           AND permissive = 'PERMISSIVE'
         ORDER BY tablename`,
      );
      expect(res.rows.map(row => row.tablename)).toContain('charges');

      const pinned = res.rows
        .filter(row => !SINGLE_BUSINESS_READ_TABLES.has(row.tablename))
        .filter(row => !row.qual?.includes('get_current_business_scope'))
        .map(row => row.tablename);
      expect(pinned).toEqual([]);

      // Keep the allowlist honest: a listed table that now reads through the scope belongs off it.
      const widened = res.rows
        .filter(row => SINGLE_BUSINESS_READ_TABLES.has(row.tablename))
        .filter(row => row.qual?.includes('get_current_business_scope'))
        .map(row => row.tablename);
      expect(widened).toEqual([]);
    });
  });
});
