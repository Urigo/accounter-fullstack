import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import {
  dropRlsRole,
  ensureRlsRole,
  RLS_TEST_ROLE,
} from '../../../../__tests__/helpers/rls-role.js';
import { testDbConfig } from '../../../../__tests__/helpers/test-db-config.js';
import { pgTypeParsers } from '../../../../shared/helpers/pg-type-parsers.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { AnnualAuditProvider } from '../annual-audit.provider.js';

/**
 * Recording a trial balance export under row-level security, without the resolver's own checks in
 * front of it: one business's request must not write another's audit, whatever owner it names.
 */

const OWNER_ID = '00000000-0000-0000-0000-0000000009c0';
const OTHER_OWNER_ID = '00000000-0000-0000-0000-0000000009cf';
const OWNERS = [OWNER_ID, OTHER_OWNER_ID];
const YEAR = 2031;

let pool: Pool;
/** Runs as a role that is not a superuser, so the table's policies apply. */
let rlsPool: Pool;
const dbClients: TenantAwareDBClient[] = [];

/** The provider in a request acting for `businessId`. */
function providerFor(businessId: string): AnnualAuditProvider {
  const auth = {
    getAuthContext: async () => ({
      authType: 'apiKey',
      token: 'test-token',
      tenant: { businessId },
      user: { userId: 'api-key:test', roleId: 'accountant' },
    }),
  } as unknown as AuthContextProvider;
  const db = new TenantAwareDBClient(new DBProvider(rlsPool), auth);
  dbClients.push(db);
  return new AnnualAuditProvider({} as never, {} as never, db);
}

const storedOwners = async () =>
  (
    await pool.query<{ owner_id: string }>(
      'SELECT owner_id FROM accounter_schema.annual_audit_step_status WHERE owner_id = ANY($1)',
      [OWNERS],
    )
  ).rows.map(row => row.owner_id);

const removeSteps = () =>
  pool.query('DELETE FROM accounter_schema.annual_audit_step_status WHERE owner_id = ANY($1)', [
    OWNERS,
  ]);

async function removeOwners() {
  await removeSteps();
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = ANY($1)', [OWNERS]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = ANY($1)', [OWNERS]);
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await removeOwners();
  for (const id of OWNERS) {
    await pool.query(
      `INSERT INTO accounter_schema.financial_entities (id, name, type)
       VALUES ($1, $2, 'business')`,
      [id, `Export example ${id.slice(-2)}`],
    );
    await pool.query(
      `INSERT INTO accounter_schema.businesses (id, country, owner_id) VALUES ($1, 'ISR', $1)`,
      [id],
    );
  }
  await ensureRlsRole(pool, {
    grants: [{ table: 'annual_audit_step_status', privileges: 'SELECT, INSERT, UPDATE' }],
  });
  rlsPool = new Pool({ ...testDbConfig, max: 2, types: pgTypeParsers });
  rlsPool.on('connect', client => {
    void client.query(`SET ROLE ${RLS_TEST_ROLE}`);
  });
});

beforeEach(removeSteps);

afterAll(async () => {
  await Promise.all(dbClients.map(client => client.dispose()));
  await rlsPool?.end();
  await dropRlsRole(pool);
  await removeOwners();
});

describe('recordTrialBalanceExport under row-level security', () => {
  it("records the request's own business", async () => {
    await providerFor(OWNER_ID).recordTrialBalanceExport(OWNER_ID, YEAR);
    expect(await storedOwners()).toEqual([OWNER_ID]);
  });

  it("cannot create another business's step", async () => {
    await expect(
      providerFor(OTHER_OWNER_ID).recordTrialBalanceExport(OWNER_ID, YEAR),
    ).rejects.toThrow(/row-level security/);
    expect(await storedOwners()).toEqual([]);
  });

  it("cannot change the date another business's step already has", async () => {
    await providerFor(OWNER_ID).recordTrialBalanceExport(OWNER_ID, YEAR);
    const evidence = () =>
      pool.query('SELECT evidence_json FROM accounter_schema.annual_audit_step_status WHERE owner_id = $1', [OWNER_ID]);
    const before = (await evidence()).rows;
    await expect(
      providerFor(OTHER_OWNER_ID).recordTrialBalanceExport(OWNER_ID, YEAR),
    ).rejects.toThrow(/row-level security/);
    expect((await evidence()).rows).toEqual(before);
  });
});
