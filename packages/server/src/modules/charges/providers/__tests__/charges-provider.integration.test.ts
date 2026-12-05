import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import type { ChargesAuthorizationProvider } from '../charges-authorization.provider.js';
import { ChargesProvider } from '../charges.provider.js';

/**
 * `ChargesProvider` beyond the charges list (which has suites of its own): similar charges, the
 * writes, and a charge generated on a transaction's connection.
 */

let pool: Pool;

const OWNER = randomUUID();
const SUPPLIER = randomUUID();
const CLIENT = randomUUID();
const TAG = randomUUID();

/** Each charge has one document per counterparty, dated so the newest comes first. */
const CHARGES = {
  supplierTagged: { counterparties: [SUPPLIER], date: '2025-01-10', tagged: true, description: 'a' },
  supplierUntagged: { counterparties: [SUPPLIER], date: '2025-02-10', tagged: false, description: null },
  client: { counterparties: [CLIENT], date: '2025-03-10', tagged: false, description: 'c' },
  both: { counterparties: [SUPPLIER, CLIENT], date: '2025-04-10', tagged: true, description: 'd' },
} as const;
type ChargeName = keyof typeof CHARGES;
const chargeIds = Object.fromEntries(
  Object.keys(CHARGES).map(name => [name, randomUUID()]),
) as Record<ChargeName, string>;
const nameOf = new Map(Object.entries(chargeIds).map(([name, id]) => [id, name]));

function createDb() {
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
  return new TenantAwareDBClient(new DBProvider(pool), authContextProvider);
}

function createProvider(db = createDb()) {
  const auth = {
    canWriteCharge: () => Promise.resolve(),
    canDeleteChargesByIds: () => Promise.resolve(),
  } as unknown as ChargesAuthorizationProvider;
  return new ChargesProvider(db, auth);
}

async function seed() {
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, 'charges-provider owner', 'business', NULL)`,
    [OWNER],
  );
  await pool.query('INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $1)', [OWNER]);
  for (const [id, name] of [
    [SUPPLIER, 'cp supplier'],
    [CLIENT, 'cp client'],
  ]) {
    await pool.query(
      `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
       VALUES ($1, $2, 'business', $3)`,
      [id, name, OWNER],
    );
    await pool.query('INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $2)', [
      id,
      OWNER,
    ]);
  }
  await pool.query('INSERT INTO accounter_schema.tags (id, name, owner_id) VALUES ($1, $2, $3)', [
    TAG,
    'cp tag',
    OWNER,
  ]);
  for (const [name, spec] of Object.entries(CHARGES) as [ChargeName, (typeof CHARGES)[ChargeName]][]) {
    const chargeId = chargeIds[name];
    await pool.query(
      `INSERT INTO accounter_schema.charges (id, owner_id, user_description) VALUES ($1, $2, $3)`,
      [chargeId, OWNER, spec.description],
    );
    for (const counterparty of spec.counterparties) {
      await pool.query(
        `INSERT INTO accounter_schema.documents (id, charge_id, type, date, creditor_id, debtor_id, owner_id)
         VALUES ($1, $2, 'INVOICE', $3, $4, $5, $5)`,
        [randomUUID(), chargeId, spec.date, counterparty, OWNER],
      );
    }
    if (spec.tagged) {
      await pool.query(
        'INSERT INTO accounter_schema.charge_tags (charge_id, tag_id, owner_id) VALUES ($1, $2, $3)',
        [chargeId, TAG, OWNER],
      );
    }
  }
}

async function cleanUp() {
  for (const table of ['charge_tags', 'documents', 'charges', 'tags']) {
    await pool.query(`DELETE FROM accounter_schema.${table} WHERE owner_id = $1`, [OWNER]);
  }
  await pool.query('DELETE FROM accounter_schema.businesses WHERE owner_id = $1 AND id <> $1', [
    OWNER,
  ]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE owner_id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [OWNER]);
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await seed();
});

afterAll(async () => {
  await cleanUp();
});

describe('ChargesProvider.getSimilarCharges', () => {
  const similar = async (params: Parameters<ChargesProvider['getSimilarCharges']>[0]) =>
    (await createProvider().getSimilarCharges({ ownerId: OWNER, ...params })).map(
      row => nameOf.get(row.id)!,
    );

  it('finds the charges with the same main counterparty, newest first', async () => {
    expect(await similar({ businessId: SUPPLIER, businessArray: [SUPPLIER] })).toEqual([
      'supplierUntagged',
      'supplierTagged',
    ]);
  });

  it('finds the charges with exactly the same set of counterparties', async () => {
    expect(await similar({ businessArray: [CLIENT, SUPPLIER] })).toEqual(['both']);
  });

  it('applies each narrowing filter to both ways of matching', async () => {
    expect(
      await similar({ businessId: SUPPLIER, businessArray: [SUPPLIER], withMissingTags: true }),
    ).toEqual(['supplierUntagged']);
    expect(
      await similar({ businessId: SUPPLIER, businessArray: [SUPPLIER], withMissingDescription: true }),
    ).toEqual(['supplierUntagged']);
    expect(
      await similar({ businessId: SUPPLIER, businessArray: [SUPPLIER], tagsDifferentThan: [TAG] }),
    ).toEqual([]);
    expect(
      await similar({ businessId: SUPPLIER, businessArray: [SUPPLIER], descriptionDifferentThan: 'a' }),
    ).toEqual(['supplierUntagged']);
  });
});

describe('ChargesProvider writes', () => {
  it('generates a charge with the defaults, and updates only the fields that are set', async () => {
    const provider = createProvider();
    const charge = await provider.generateCharge({ ownerId: OWNER, userDescription: 'new' });
    expect(charge).toMatchObject({
      owner_id: OWNER,
      user_description: 'new',
      type: null,
      accountant_status: 'UNAPPROVED',
      is_property: false,
      optional_vat: false,
      documents_optional_flag: false,
    });

    const updated = await provider.updateCharge({ chargeId: charge!.id, type: 'PAYROLL' });
    expect(updated).toMatchObject({ user_description: 'new', type: 'PAYROLL' });

    const [batched] = await provider.batchUpdateCharges({
      chargeIds: [charge!.id],
      isProperty: true,
    });
    expect(batched).toMatchObject({ user_description: 'new', type: 'PAYROLL', is_property: true });

    const [described] = await provider.updateChargesDescriptionAndType({
      chargeIds: [charge!.id],
      userDescriptions: ['renamed'],
      types: [null],
    });
    expect(described).toMatchObject({ user_description: 'renamed', type: 'PAYROLL' });

    const approved = await provider.updateAccountantApproval({
      chargeId: charge!.id,
      accountantStatus: 'APPROVED',
    });
    expect(approved).toMatchObject({ accountant_status: 'APPROVED' });
    provider.clearCache();
    expect(await provider.getChargeByIdLoader.load(charge!.id)).toEqual(approved);

    expect(await provider.updateCharge({ userDescription: 'no id' })).toBeUndefined();

    await provider.deleteCharge(charge!.id);
    provider.clearCache();
    expect(await provider.getChargeByIdLoader.load(charge!.id)).toBeUndefined();
  });

  it("generates a charge on the transaction's connection", async () => {
    const db = createDb();
    const provider = createProvider(db);
    let generatedId: string | undefined;
    await expect(
      db.transaction(async client => {
        const charge = await provider.generateCharge({ ownerId: OWNER }, client);
        generatedId = charge?.id;
        throw new Error('roll back');
      }),
    ).rejects.toThrow('roll back');
    expect(generatedId).toBeDefined();
    const { rows } = await pool.query('SELECT 1 FROM accounter_schema.charges WHERE id = $1', [
      generatedId,
    ]);
    expect(rows).toEqual([]);
  });
});
