/**
 * The database work of `yarn local:tenant` (`./local-tenant.ts`), apart from its entry point so an
 * integration test can run it against the test database.
 *
 * What it reuses:
 * - `seedAdminCore` (`yarn seed:admin-context`'s admin context: the business, its authorities and
 *   tax categories, the admin context on `businesses_admin`), named after `--name`, its id
 *   derived like `bootstrapNewClient` derives it.
 * - `seedCountries`, the full countries table, as the vitest global setup seeds it.
 * - The SQL of `AdminBusinessesProvider.insertAdminBusiness`, `BusinessUsersProvider` and
 *   `ApiKeysProvider.generateApiKey` (key format, SHA-256 hash, audit entry). Those providers need
 *   an authenticated GraphQL operation (`ApiKeysProvider` requires a business owner,
 *   `bootstrapNewClient` a super-admin and Auth0), so the script issues the same statements itself.
 *
 * Idempotent: the business id derives from the name, every insert is `ON CONFLICT DO NOTHING`, an
 * existing owner is reused unless `--rotate-owner` is passed, and an active API key is reported,
 * not replaced (its value cannot be shown again), unless `--rotate-api-key` is passed.
 *
 * `seedAdminCore` and `seedCountries` are imported dynamically: their modules load the repo `.env`
 * when imported, and the entry point must check its target before that happens.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Client, PoolClient } from 'pg';
import { makeUUID } from '../packages/server/src/shared/helpers/deterministic-uuid.js';
import { API_KEY_NAME, LOCAL_TENANT_COMMAND } from './local-tenant-options.js';

export type TenantClient = PoolClient | Client;

export type LocalTenantInput = {
  name: string;
  governmentId: string;
  registrationDate: string;
  rotateApiKey: boolean;
  /** Replace the dev-auth owner's user id with a new random one, keeping the tenant's data. */
  rotateOwner: boolean;
};

export type TenantResult = {
  created: boolean;
  businessId: string;
  businessName: string;
  ownerUserId: string;
  /**
   * Whether the owner's user id is the one earlier versions of this script derived from the
   * business name, which anyone with the repo can compute (see {@link legacyOwnerUserId}).
   */
  ownerUserIdIsPredictable: boolean;
  /** The owner id `--rotate-owner` replaced, which no longer authenticates; `null` otherwise. */
  replacedOwnerUserId: string | null;
  apiKey: { id: string; plaintext: string | null; createdAt: Date };
  revokedKeys: number;
};

/**
 * The owner id earlier versions of this script gave every tenant: a v5 UUID of the business id,
 * under a fixed namespace. Under dev auth that id is the whole credential, so it must not be
 * predictable; new owners get a random id. Kept only to warn about tenants created before.
 */
export function legacyOwnerUserId(businessId: string): string {
  return makeUUID('user', `local-tenant-owner:${businessId}`);
}

export async function assertMigrated(client: TenantClient): Promise<void> {
  const { rows } = await client.query<{ business_users: string | null; roles: number }>(
    `SELECT to_regclass('accounter_schema.business_users')::text AS business_users,
            (SELECT count(*)::int FROM accounter_schema.roles
              WHERE id IN ('business_owner', 'scraper')) AS roles`,
  );
  if (!rows[0]?.business_users || rows[0].roles !== 2) {
    throw new Error(
      'The database is not migrated (no business_users table or roles). Run the migrations first.',
    );
  }
}

/** Create (or report) the tenant in one transaction, committed only if every step succeeds. */
export async function createTenant(
  client: TenantClient,
  input: LocalTenantInput,
): Promise<TenantResult> {
  await client.query('BEGIN');
  try {
    const result = await writeTenant(client, input);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

/**
 * The statements of {@link createTenant}, for a caller that already holds a transaction: the
 * RLS context is set with `set_config(..., true)`, which lasts until that transaction ends.
 */
export async function writeTenant(
  client: TenantClient,
  { name, governmentId, registrationDate, rotateApiKey, rotateOwner }: LocalTenantInput,
): Promise<TenantResult> {
  const [{ seedAdminCore }, { seedCountries }] = await Promise.all([
    import('../packages/server/scripts/seed-admin-context.js'),
    import('../packages/server/src/modules/countries/helpers/seed-countries.helper.js'),
  ]);

  const businessId = makeUUID('business', name);

  // Pin the RLS context to the new tenant before its first row exists (the
  // `allow_bootstrap_root` policy), as `bootstrapNewClient` and `scripts/seed.ts` do. Needed on
  // a non-superuser connection; harmless on the docker compose superuser.
  await client.query(
    `SELECT set_config('app.current_business_id', $1, true),
            set_config('app.current_business_scope', ARRAY[$1]::text, true)`,
    [businessId],
  );

  const existing = await client.query(
    `SELECT 1 FROM accounter_schema.businesses_admin WHERE id = $1 AND default_tax_category_id IS NOT NULL`,
    [businessId],
  );
  const created = existing.rowCount === 0;

  await seedCountries(client);
  // Also creates the businesses_admin row (business_users and api_keys reference it), with the
  // registration date unless it already has one.
  await seedAdminCore(client, { name, registrationDate });

  // `bootstrapNewClient` requires it, and the admin record exposes it as non-null, as it does
  // the registration date: without them the business's Admin and Accounts tabs do not load. An
  // existing value is kept.
  await client.query(
    `UPDATE accounter_schema.businesses SET vat_number = COALESCE(vat_number, $2) WHERE id = $1`,
    [businessId, governmentId],
  );

  // The owner. No Auth0 user: dev auth resolves the membership by user_id alone, so the id is the
  // whole credential and must not be guessable. A re-run reuses the owner it created before,
  // unless asked to replace its id.
  const existingOwner = await existingLocalOwner(client, businessId);
  const replacedOwnerUserId = rotateOwner ? existingOwner : null;
  const ownerUserId = existingOwner && !rotateOwner ? existingOwner : randomUUID();
  await client.query(
    `INSERT INTO accounter_schema.business_users (user_id, auth0_user_id, business_id, role_id)
     VALUES ($1, NULL, $2, 'business_owner')
     ON CONFLICT (user_id, business_id) DO NOTHING`,
    [ownerUserId, businessId],
  );
  if (replacedOwnerUserId) {
    await replaceOwner(client, businessId, replacedOwnerUserId, ownerUserId);
  }

  let revokedKeys = 0;
  if (rotateApiKey) {
    const revoked = await client.query(
      `UPDATE accounter_schema.api_keys SET revoked_at = NOW()
       WHERE business_id = $1 AND name = $2 AND revoked_at IS NULL`,
      [businessId, API_KEY_NAME],
    );
    revokedKeys = revoked.rowCount ?? 0;
  }

  const active = await client.query<{ id: string; created_at: Date }>(
    `SELECT id, created_at FROM accounter_schema.api_keys
     WHERE business_id = $1 AND name = $2 AND role_id = 'scraper' AND revoked_at IS NULL
     ORDER BY created_at DESC LIMIT 1`,
    [businessId, API_KEY_NAME],
  );

  let apiKey: TenantResult['apiKey'];
  if (active.rows[0]) {
    apiKey = { id: active.rows[0].id, plaintext: null, createdAt: active.rows[0].created_at };
  } else {
    // ApiKeysProvider.generateApiKey: 64 random bytes as hex, stored as its SHA-256.
    const plaintext = randomBytes(64).toString('hex');
    const keyHash = createHash('sha256').update(plaintext).digest('hex');
    const inserted = await client.query<{ id: string; created_at: Date }>(
      `INSERT INTO accounter_schema.api_keys (business_id, role_id, key_hash, name)
       VALUES ($1, 'scraper', $2, $3)
       RETURNING id, created_at`,
      [businessId, keyHash, API_KEY_NAME],
    );
    const row = inserted.rows[0];
    await client.query(
      `INSERT INTO accounter_schema.audit_logs
         (business_id, user_id, auth0_user_id, action, entity, entity_id, details, ip_address)
       VALUES ($1, $2, NULL, 'API_KEY_CREATED', 'ApiKey', $3, $4::jsonb, NULL)`,
      [
        businessId,
        ownerUserId,
        row.id,
        JSON.stringify({ name: API_KEY_NAME, roleId: 'scraper', source: LOCAL_TENANT_COMMAND }),
      ],
    );
    apiKey = { id: row.id, plaintext, createdAt: row.created_at };
  }

  return {
    created,
    businessId,
    businessName: name,
    ownerUserId,
    ownerUserIdIsPredictable: ownerUserId === legacyOwnerUserId(businessId),
    replacedOwnerUserId,
    apiKey,
    revokedKeys,
  };
}

/**
 * The tenant's dev-auth owner, oldest first: a business owner with no Auth0 user who is not the
 * placeholder member of an invitation still pending (an invited owner has no Auth0 user either
 * until they accept).
 */
async function existingLocalOwner(
  client: TenantClient,
  businessId: string,
): Promise<string | null> {
  const { rows } = await client.query<{ user_id: string }>(
    `SELECT bu.user_id FROM accounter_schema.business_users bu
     WHERE bu.business_id = $1 AND bu.role_id = 'business_owner' AND bu.auth0_user_id IS NULL
       AND NOT EXISTS (
         SELECT 1 FROM accounter_schema.invitations i
         WHERE i.business_id = bu.business_id AND i.user_id = bu.user_id AND i.accepted_at IS NULL
       )
     ORDER BY bu.created_at, bu.user_id
     LIMIT 1`,
    [businessId],
  );
  return rows[0]?.user_id ?? null;
}

/**
 * Every column that holds a business user's id, with the column naming the business it belongs
 * to. Those that are a foreign key to `business_users` (`audit_logs`, `invitations`,
 * `user_permission_overrides`, `employees`) would be nulled or deleted with the old membership;
 * the rest have no key and would be left pointing at an id that no longer exists.
 * `scripts/__tests__/local-tenant.integration.test.ts` fails when the schema gains a user column
 * this list does not name.
 */
export const USER_REFERENCES = [
  { table: 'audit_logs', column: 'user_id', business: 'business_id' },
  { table: 'invitations', column: 'user_id', business: 'business_id' },
  { table: 'invitations', column: 'invited_by_user_id', business: 'invited_by_business_id' },
  { table: 'user_permission_overrides', column: 'user_id', business: 'business_id' },
  { table: 'employees', column: 'user_id', business: 'owner_id' },
  { table: 'agent_feedback', column: 'user_id', business: 'owner_id' },
  { table: 'dynamic_report_comments', column: 'author_id', business: 'owner_id' },
  { table: 'dynamic_report_template_snapshots', column: 'created_by', business: 'owner_id' },
  { table: 'dynamic_report_threads', column: 'resolved_by', business: 'owner_id' },
  { table: 'employee_fund_accounts', column: 'created_by', business: 'owner_id' },
  { table: 'employee_tax_profiles', column: 'created_by', business: 'owner_id' },
  { table: 'employee_terms', column: 'created_by', business: 'owner_id' },
  { table: 'payroll_employer_settings', column: 'updated_by', business: 'owner_id' },
  { table: 'payroll_month_inputs', column: 'created_by', business: 'owner_id' },
  { table: 'payroll_month_inputs', column: 'submitted_by', business: 'owner_id' },
  { table: 'payroll_month_inputs', column: 'approved_by', business: 'owner_id' },
  { table: 'payroll_run_files', column: 'created_by', business: 'owner_id' },
  { table: 'payroll_runs', column: 'created_by', business: 'owner_id' },
  { table: 'payroll_runs', column: 'approved_by', business: 'owner_id' },
  { table: 'payroll_runs', column: 'finalized_by', business: 'owner_id' },
  { table: 'payslips', column: 'created_by', business: 'owner_id' },
] as const;

/**
 * Move the tenant's dev-auth owner from `oldUserId` to `newUserId`, which must already be a
 * member: point everything the old id wrote or holds at the new one, then remove the old
 * membership, so the old id stops authenticating and nothing of the tenant's is lost.
 */
async function replaceOwner(
  client: TenantClient,
  businessId: string,
  oldUserId: string,
  newUserId: string,
): Promise<void> {
  for (const { table, column, business } of USER_REFERENCES) {
    await client.query(
      `UPDATE accounter_schema.${table} SET ${column} = $3 WHERE ${business} = $1 AND ${column} = $2`,
      [businessId, oldUserId, newUserId],
    );
  }
  await client.query(
    `DELETE FROM accounter_schema.business_users WHERE business_id = $1 AND user_id = $2`,
    [businessId, oldUserId],
  );
}
