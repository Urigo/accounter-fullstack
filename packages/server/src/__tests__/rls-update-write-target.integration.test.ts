import type { Pool, PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TestDatabase } from './helpers/db-setup.js';
import { dropRlsRole, ensureRlsRole, runAsRlsRole } from './helpers/rls-role.js';
import { withTestTransaction } from './helpers/test-transaction.js';

/**
 * UPDATE is pinned to the write-target business on the legacy tenant tables
 * (`2026-12-30T10-00-00.rls-pin-update-to-write-target`, issue #4379).
 *
 * Every case runs as a request that reads businesses A and B and writes to A. Before the
 * migration such a request could move a row of B into A with `UPDATE ... SET owner_id = A`: the
 * permissive policy takes the rows an UPDATE may touch from the read scope and checks only the new
 * row against the write target.
 *
 * The queries under test run as a non-superuser role (see helpers/rls-role.ts). The pool's
 * `postgres` has BYPASSRLS, so a case that did not drop privileges would prove nothing.
 */

const A = 'a4379a00-0000-4000-8000-00000000000a';
const B = 'b4379b00-0000-4000-8000-00000000000b';
/** A tenant that does not exist yet: the bootstrap cases create it. */
const NEW_TENANT = 'c4379c00-0000-4000-8000-00000000000c';

const RLS_VIOLATION = '42501';

const GRANTS = [
  { table: 'sort_codes', privileges: 'SELECT, UPDATE' },
  { table: 'financial_entities', privileges: 'SELECT, INSERT, UPDATE' },
  { table: 'businesses', privileges: 'SELECT, INSERT, UPDATE' },
  { table: 'charges_bank_deposits', privileges: 'SELECT, INSERT, UPDATE' },
];

/** The session of a request that reads `scope` and writes to `writeTarget`. */
async function setContext(client: PoolClient, writeTarget: string, scope: string[]) {
  await client.query(
    `SELECT set_config('app.current_business_id', $1, true),
            set_config('app.current_business_scope', $2, true)`,
    [writeTarget, `{${scope.join(',')}}`],
  );
}

async function insertBusiness(client: PoolClient, id: string) {
  await client.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, $2, 'business', NULL)`,
    [id, `tenant ${id}`],
  );
  await client.query(
    `INSERT INTO accounter_schema.businesses (id, country, owner_id) VALUES ($1, 'ISR', $1)`,
    [id],
  );
  await client.query(`UPDATE accounter_schema.financial_entities SET owner_id = $1 WHERE id = $1`, [
    id,
  ]);
}

/** Businesses A and B with one sort code each, created as the superuser inside the transaction. */
async function seedTenants(client: PoolClient) {
  await client.query(
    `INSERT INTO accounter_schema.countries (code, name) VALUES ('ISR', 'Israel')
     ON CONFLICT DO NOTHING`,
  );
  await insertBusiness(client, A);
  await insertBusiness(client, B);
  await client.query(
    `INSERT INTO accounter_schema.sort_codes (key, name, owner_id)
     VALUES (994379, 'code of A', $1), (994379, 'code of B', $2)`,
    [A, B],
  );
}

describe('RLS: UPDATE is pinned to the write-target business', () => {
  let pool: Pool;

  beforeAll(async () => {
    pool = await new TestDatabase().connect();
    await ensureRlsRole(pool, { grants: GRANTS });
  });

  afterAll(async () => {
    if (pool) await dropRlsRole(pool);
    // Pool is managed by the global vitest setup — do not close it here.
  });

  /** Seeds the tenants, then runs `fn` as a request that reads A and B and writes to A. */
  const asRequestOfA = <T>(fn: (client: PoolClient) => Promise<T>) =>
    withTestTransaction(pool, async client => {
      await seedTenants(client);
      await setContext(client, A, [A, B]);
      return fn(client);
    });

  const sortCodeOwners = async (client: PoolClient) => {
    const { rows } = await client.query<{ owner_id: string; name: string }>(
      `SELECT owner_id, name FROM accounter_schema.sort_codes WHERE key = 994379 ORDER BY owner_id`,
    );
    return rows;
  };

  describe('a legacy table (sort_codes)', () => {
    it('does not move a row of another in-scope business into the write target', () =>
      asRequestOfA(async client => {
        const moved = await runAsRlsRole(client, () =>
          client.query(
            `UPDATE accounter_schema.sort_codes SET owner_id = $1, key = 994380
             WHERE key = 994379 AND owner_id = $2`,
            [A, B],
          ),
        );

        expect(moved.rowCount).toBe(0);
        expect(await sortCodeOwners(client)).toEqual([
          { owner_id: A, name: 'code of A' },
          { owner_id: B, name: 'code of B' },
        ]);
      }));

    it('does not update a row of another in-scope business in place', () =>
      asRequestOfA(async client => {
        const updated = await runAsRlsRole(client, () =>
          client.query(
            `UPDATE accounter_schema.sort_codes SET name = 'renamed' WHERE key = 994379`,
          ),
        );

        // Only the write target's row: B's is readable and still not updatable.
        expect(updated.rowCount).toBe(1);
        expect(await sortCodeOwners(client)).toEqual([
          { owner_id: A, name: 'renamed' },
          { owner_id: B, name: 'code of B' },
        ]);
      }));

    it('still reads the other business, and locks only the rows of the write target', () =>
      asRequestOfA(async client => {
        const { read, locked } = await runAsRlsRole(client, async () => ({
          read: await client.query(
            `SELECT owner_id FROM accounter_schema.sort_codes WHERE key = 994379`,
          ),
          locked: await client.query(
            `SELECT owner_id FROM accounter_schema.sort_codes WHERE key = 994379 FOR UPDATE`,
          ),
        }));

        expect(read.rowCount).toBe(2);
        expect(locked.rows).toEqual([{ owner_id: A }]);
      }));
  });

  describe('financial_entities', () => {
    it('does not move the root entity of another in-scope business', () =>
      asRequestOfA(async client => {
        const moved = await runAsRlsRole(client, () =>
          client.query(`UPDATE accounter_schema.financial_entities SET owner_id = $1 WHERE id = $2`, [
            A,
            B,
          ]),
        );

        expect(moved.rowCount).toBe(0);
      }));

    it('refuses to hand the own root entity to another business', () =>
      asRequestOfA(async client => {
        await expect(
          runAsRlsRole(client, () =>
            client.query(
              `UPDATE accounter_schema.financial_entities SET owner_id = $1 WHERE id = $2`,
              [B, A],
            ),
          ),
        ).rejects.toMatchObject({ code: RLS_VIOLATION });
      }));

    it('updates an own entity', () =>
      asRequestOfA(async client => {
        const updated = await runAsRlsRole(client, () =>
          client.query(`UPDATE accounter_schema.financial_entities SET name = 'A Ltd' WHERE id = $1`, [
            A,
          ]),
        );

        expect(updated.rowCount).toBe(1);
      }));

    // The statements of `bootstrapNewClient` and `seedAdminCore`, in their order. The root entity
    // starts with no owner, and an UPDATE policy that only admitted `owner_id = <current>` would
    // make the last statement match no row and report success.
    it('lets a new tenant take ownership of its root entity', () =>
      withTestTransaction(pool, async client => {
        await client.query(
          `INSERT INTO accounter_schema.countries (code, name) VALUES ('ISR', 'Israel')
           ON CONFLICT DO NOTHING`,
        );
        await setContext(client, NEW_TENANT, [NEW_TENANT]);

        const selfOwned = await runAsRlsRole(client, async () => {
          await client.query(
            `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
             VALUES ($1, 'New tenant', 'business', NULL)`,
            [NEW_TENANT],
          );
          await client.query(
            `INSERT INTO accounter_schema.businesses (id, country, owner_id)
             VALUES ($1, 'ISR', $1)`,
            [NEW_TENANT],
          );
          return client.query(
            `UPDATE accounter_schema.financial_entities SET owner_id = $1 WHERE id = $1`,
            [NEW_TENANT],
          );
        });

        expect(selfOwned.rowCount).toBe(1);
        const { rows } = await client.query(
          `SELECT owner_id FROM accounter_schema.financial_entities WHERE id = $1`,
          [NEW_TENANT],
        );
        expect(rows).toEqual([{ owner_id: NEW_TENANT }]);
      }));

    it('does not let a request take an ownerless entity that is not its root', () =>
      asRequestOfA(async client => {
        await client.query(
          `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
           VALUES ($1, 'Ownerless', 'business', NULL)`,
          [NEW_TENANT],
        );

        const taken = await runAsRlsRole(client, () =>
          client.query(`UPDATE accounter_schema.financial_entities SET owner_id = $1 WHERE id = $2`, [
            A,
            NEW_TENANT,
          ]),
        );

        expect(taken.rowCount).toBe(0);
      }));
  });

  describe('businesses', () => {
    it('does not move the business row of another in-scope business', () =>
      asRequestOfA(async client => {
        const moved = await runAsRlsRole(client, () =>
          client.query(`UPDATE accounter_schema.businesses SET owner_id = $1 WHERE id = $2`, [A, B]),
        );

        expect(moved.rowCount).toBe(0);
      }));
  });

  // BankDepositChargesProvider's upsert, which sets `owner_id` on conflict. On a row of another
  // in-scope business it used to move the row; now it is an error rather than a quiet no-op,
  // because Postgres checks the UPDATE policy of an ON CONFLICT DO UPDATE against the existing row.
  describe('charges_bank_deposits upsert', () => {
    const UPSERT = `
      INSERT INTO accounter_schema.charges_bank_deposits (id, new_deposit_id, owner_id, account_id)
      VALUES ($1, NULL, $2, $3)
      ON CONFLICT (id) DO UPDATE
        SET new_deposit_id = EXCLUDED.new_deposit_id,
            owner_id = EXCLUDED.owner_id,
            account_id = EXCLUDED.account_id`;

    async function seedDepositCharge(client: PoolClient, ownerId: string) {
      const charge = await client.query<{ id: string }>(
        `INSERT INTO accounter_schema.charges (owner_id) VALUES ($1) RETURNING id`,
        [ownerId],
      );
      const account = await client.query<{ id: string }>(
        `INSERT INTO accounter_schema.financial_accounts (account_number, type, owner_id)
         VALUES ($1, 'BANK_ACCOUNT', $2) RETURNING id`,
        [`4379-${ownerId.slice(0, 1)}`, ownerId],
      );
      const ids = { chargeId: charge.rows[0].id, accountId: account.rows[0].id };
      await client.query(
        `INSERT INTO accounter_schema.charges_bank_deposits (id, owner_id, account_id)
         VALUES ($1, $2, $3)`,
        [ids.chargeId, ownerId, ids.accountId],
      );
      return ids;
    }

    it('raises on a row of another in-scope business instead of moving it', () =>
      withTestTransaction(pool, async client => {
        await seedTenants(client);
        const { chargeId, accountId } = await seedDepositCharge(client, B);
        await setContext(client, A, [A, B]);

        await expect(
          runAsRlsRole(client, () => client.query(UPSERT, [chargeId, A, accountId])),
        ).rejects.toMatchObject({ code: RLS_VIOLATION });

        const { rows } = await client.query(
          `SELECT owner_id FROM accounter_schema.charges_bank_deposits WHERE id = $1`,
          [chargeId],
        );
        expect(rows).toEqual([{ owner_id: B }]);
      }));

    it('still updates a row of the write target', () =>
      withTestTransaction(pool, async client => {
        await seedTenants(client);
        const { chargeId, accountId } = await seedDepositCharge(client, A);
        await setContext(client, A, [A, B]);

        const upserted = await runAsRlsRole(client, () =>
          client.query(UPSERT, [chargeId, A, accountId]),
        );

        expect(upserted.rowCount).toBe(1);
      }));
  });
});
