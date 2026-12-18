import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { copyAdminContext } from '../../../../__tests__/helpers/admin-context-builder.js';
import { TestDatabase } from '../../../../__tests__/helpers/db-setup.js';
import { makeUUID } from '../../../../demo-fixtures/helpers/deterministic-uuid.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import type { ChargesAuthorizationProvider } from '../charges-authorization.provider.js';
import { ChargesProvider } from '../charges.provider.js';

/**
 * The stored missing info (`charges_missing_info_store`) against a real database: the charges list
 * filtered by missing info reads it, the triggers mark what a write puts out of date, and the next
 * read recomputes exactly that, giving what `charges_missing_info` gives.
 */

let db: TestDatabase;
let pool: Pool;

/** The seeded admin business, whose complete admin context the owner gets a copy of. */
const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');

const OWNER = randomUUID();
const COUNTERPARTY = randomUUID();
const CHARGE = randomUUID();
const ALL_MISSING_INFO = [
  'COUNTERPARTY',
  'DOCUMENTS',
  'TRANSACTIONS',
  'DESCRIPTION',
  'TAGS',
  'VAT',
  'TAX_CATEGORY',
];

function createProvider(): ChargesProvider {
  const authContextProvider = {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'apiKey' as const,
        token: 'test-token',
        tenant: { businessId: OWNER },
        user: {
          userId: 'api-key:test',
          auth0UserId: null,
          email: '',
          roleId: 'admin',
          permissions: [],
          emailVerified: true,
          permissionsVersion: 0,
        },
      }),
  } as unknown as AuthContextProvider;
  const db = new TenantAwareDBClient(new DBProvider(pool), authContextProvider);
  return new ChargesProvider(db, {} as ChargesAuthorizationProvider);
}

/** What the charges list says the charge is missing, through the stored rows. */
async function listedMissingInfo(): Promise<string[] | null> {
  const rows = await createProvider().getChargesByFilters({
    ownerIds: [OWNER],
    missingInfo: ALL_MISSING_INFO as never,
  });
  const row = rows.find(charge => charge.id === CHARGE);
  return row ? [...((row.missing_info as string[] | null) ?? [])].sort() : null;
}

/** What `charges_missing_info` says now, computed from scratch. */
async function computedMissingInfo(): Promise<string[]> {
  const { rows } = await pool.query<{ missing_info: string[] | null }>(
    `SELECT missing_info FROM accounter_schema.charges_missing_info($1::UUID[], '{}'::UUID[])`,
    [[CHARGE]],
  );
  return [...(rows[0]?.missing_info ?? [])].sort();
}

async function storedRow() {
  const { rows } = await pool.query<{ computed_at: Date; inputs_version: string }>(
    `SELECT computed_at, inputs_version
     FROM accounter_schema.charges_missing_info_store WHERE charge_id = $1`,
    [CHARGE],
  );
  return rows[0];
}

async function dirtyMarks(): Promise<Array<{ charge_id: string | null }>> {
  const { rows } = await pool.query<{ charge_id: string | null }>(
    'SELECT charge_id FROM accounter_schema.charges_missing_info_dirty WHERE owner_id = $1',
    [OWNER],
  );
  return rows;
}

/** Changes the counterparty business, in a session that has a tenant or none. */
async function touchCounterparty(tenant: string | null) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (tenant) {
      await client.query(`SELECT set_config('app.current_business_id', $1, true)`, [tenant]);
    }
    await client.query('UPDATE accounter_schema.businesses SET id = id WHERE id = $1', [
      COUNTERPARTY,
    ]);
    await client.query('COMMIT');
  } finally {
    client.release();
  }
}

async function seedBusiness(id: string, name: string, ownerId: string | null) {
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, $2, 'business', $3)`,
    [id, name, ownerId],
  );
  await pool.query('INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $2)', [
    id,
    ownerId ?? id,
  ]);
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  pool = db.getPool();

  // `financial_entities.owner_id` references `businesses`, so the owner is created self-owned.
  await seedBusiness(OWNER, `stored-missing-info owner ${OWNER.slice(0, 8)}`, null);
  await seedBusiness(COUNTERPARTY, `stored-missing-info counterparty ${OWNER.slice(0, 8)}`, OWNER);
  // charges_missing_info reads only charges whose owner has an admin context.
  await copyAdminContext(pool, SEEDED_ADMIN_ID, OWNER);
  await pool.query('INSERT INTO accounter_schema.charges (id, owner_id) VALUES ($1, $2)', [
    CHARGE,
    OWNER,
  ]);
  // A ledger record naming the counterparty, so a change to it reaches this charge.
  await pool.query(
    `INSERT INTO accounter_schema.ledger_records
       (owner_id, charge_id, currency, invoice_date, value_date, description, debit_entity1, credit_entity1)
     VALUES ($1, $2, 'ILS', '2025-01-01', '2025-01-01', 'stored missing info', $3, $3)`,
    [OWNER, CHARGE, COUNTERPARTY],
  );
});

afterAll(async () => {
  await pool.query('DELETE FROM accounter_schema.ledger_records WHERE owner_id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.charges WHERE owner_id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.businesses_admin WHERE id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [COUNTERPARTY]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [COUNTERPARTY]);
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [OWNER]);
  // Last: the deletes above add marks of their own.
  await pool.query('DELETE FROM accounter_schema.charges_missing_info_dirty WHERE owner_id = $1', [
    OWNER,
  ]);
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

describe('stored missing info', () => {
  it('computes a charge it has not stored, as charges_missing_info does', async () => {
    expect(await storedRow()).toBeUndefined();
    const listed = await listedMissingInfo();
    expect(listed).toEqual(await computedMissingInfo());
    expect(listed).toContain('DESCRIPTION');
    expect(await storedRow()).toBeDefined();
    expect(await dirtyMarks()).toEqual([]);
  });

  it('keeps the stored row while nothing changed', async () => {
    const before = await storedRow();
    await listedMissingInfo();
    expect((await storedRow())?.computed_at).toEqual(before?.computed_at);
  });

  it('recomputes a charge after a write to it', async () => {
    await pool.query(`UPDATE accounter_schema.charges SET user_description = 'Office rent' WHERE id = $1`, [
      CHARGE,
    ]);
    expect(await dirtyMarks()).toEqual([{ charge_id: CHARGE }]);

    const listed = await listedMissingInfo();
    expect(listed).not.toContain('DESCRIPTION');
    expect(listed).toEqual(await computedMissingInfo());
    expect(await dirtyMarks()).toEqual([]);
  });

  it('marks the charges of a changed business when the write has a tenant', async () => {
    await touchCounterparty(OWNER);
    expect(await dirtyMarks()).toEqual([{ charge_id: CHARGE }]);
    await listedMissingInfo();
    expect(await dirtyMarks()).toEqual([]);
  });

  it('marks every charge of the owner when the write has no tenant', async () => {
    await touchCounterparty(null);
    expect(await dirtyMarks()).toEqual([{ charge_id: null }]);

    const before = await storedRow();
    expect(await listedMissingInfo()).toEqual(await computedMissingInfo());
    expect((await storedRow())!.computed_at.getTime()).toBeGreaterThan(before!.computed_at.getTime());
    expect(await dirtyMarks()).toEqual([]);
  });

  it('recomputes rows stored under another definition of the rule', async () => {
    await pool.query(
      `UPDATE accounter_schema.charges_missing_info_store SET inputs_version = 'old' WHERE charge_id = $1`,
      [CHARGE],
    );
    await listedMissingInfo();
    expect((await storedRow())?.inputs_version).not.toBe('old');
  });
});
