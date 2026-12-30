import { createPool, IntegrityConstraintViolationError, sql, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import z from 'zod';
import { createConnectionString } from '../connection-string.js';
import { env } from '../environment.js';
import { assertLocalDatabase } from '../local-db-guard.js';
import { runPGMigrations } from '../run-pg-migrations.js';

const TEST_DB_NAME = `accounter_migration_test_discussions_${Date.now()}`;

const id = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;

const USER = id(900);

/** Two synthetic businesses, each owning itself, with items to discuss. */
const businessA = {
  id: id(1),
  // Holds the document and the transaction below, so it cannot be deleted for other reasons.
  chargeWithItems: id(11),
  // Holds nothing: deleting it can only be refused by a discussion.
  bareCharge: id(12),
  document: id(13),
  transaction: id(14),
};
const businessB = {
  id: id(2),
  chargeWithItems: id(21),
  bareCharge: id(22),
  document: id(23),
  transaction: id(24),
};

type Statement = ReturnType<typeof sql.unsafe>;

class Rollback extends Error {}

describe('discussion tables migrations', () => {
  let rootPool: DatabasePool;
  let testPool: DatabasePool;

  beforeAll(async () => {
    assertLocalDatabase({ ...env.postgres }, 'the discussion tables migration suite');

    rootPool = await createPool(createConnectionString({ ...env.postgres, db: 'postgres' }), {
      statementTimeout: 5000,
    });
    await rootPool.query(sql.unsafe`CREATE DATABASE ${sql.identifier([TEST_DB_NAME])}`);
    testPool = await createPool(createConnectionString({ ...env.postgres, db: TEST_DB_NAME }), {
      statementTimeout: 60_000,
    });

    await runPGMigrations({ slonik: testPool });

    await testPool.transaction(async connection => {
      // Skip the fixtures' own foreign keys (accounts, raw transaction sources) and RLS. The
      // checks below run without these settings, so every key they rely on holds.
      await connection.query(sql.unsafe`SET LOCAL session_replication_role = replica`);
      await connection.query(sql.unsafe`SET LOCAL row_security = off`);
      for (const [name, business] of Object.entries({ businessA, businessB })) {
        await connection.query(sql.unsafe`
          INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
          VALUES (${business.id}, ${name}, 'business', ${business.id})
        `);
        await connection.query(sql.unsafe`
          INSERT INTO accounter_schema.businesses (id, owner_id) VALUES (${business.id}, ${business.id})
        `);
        for (const chargeId of [business.chargeWithItems, business.bareCharge]) {
          await connection.query(sql.unsafe`
            INSERT INTO accounter_schema.charges (id, owner_id) VALUES (${chargeId}, ${business.id})
          `);
        }
        await connection.query(sql.unsafe`
          INSERT INTO accounter_schema.documents (id, owner_id, charge_id)
          VALUES (${business.document}, ${business.id}, ${business.chargeWithItems})
        `);
        await connection.query(sql.unsafe`
          INSERT INTO accounter_schema.transactions (
            id, owner_id, charge_id, account_id, source_id, currency, event_date, amount,
            current_balance, source_reference, source_origin, origin_key
          ) VALUES (
            ${business.transaction}, ${business.id}, ${business.chargeWithItems}, ${business.id},
            ${business.id}, 'ILS', '2026-01-01', 100, 0, 'ref', 'test', ${business.transaction}
          )
        `);
      }
    });
  }, 180_000);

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

  /**
   * Runs the statements in one transaction that is always rolled back, so every check starts
   * from the fixture alone. Returns the constraint that refused a statement, or null when all of
   * them were accepted.
   */
  async function refusedBy(...statements: Statement[]): Promise<string | null> {
    try {
      await testPool.transaction(async connection => {
        await connection.query(sql.unsafe`SET LOCAL row_security = off`);
        for (const statement of statements) {
          await connection.query(statement);
        }
        throw new Rollback();
      });
    } catch (error) {
      if (error instanceof Rollback) {
        return null;
      }
      if (error instanceof IntegrityConstraintViolationError) {
        return error.constraint;
      }
      // ON DELETE RESTRICT fails with SQLSTATE 23001 (restrict_violation), which is not one of
      // slonik's integrity errors: up to 49.15 it passes the driver's own error through, and from
      // 49.18 it wraps that error in a `DatabaseError` as its `cause`.
      const driverError = error instanceof Error && error.cause ? error.cause : error;
      if (
        driverError instanceof Error &&
        'code' in driverError &&
        driverError.code === '23001' &&
        'constraint' in driverError &&
        typeof driverError.constraint === 'string'
      ) {
        return driverError.constraint;
      }
      throw error;
    }
    throw new Error('unreachable');
  }

  function discussion(values: {
    id?: string;
    owner: string;
    charge?: string;
    document?: string;
    transaction?: string;
    kind?: 'note' | 'issue';
    resolved?: boolean;
  }) {
    const resolved = values.resolved ?? false;
    return sql.unsafe`
      INSERT INTO accounter_schema.discussions (
        id, owner_id, charge_id, document_id, transaction_id, kind,
        resolved_at, resolved_by, resolved_by_name, started_by
      ) VALUES (
        ${values.id ?? id(500)}, ${values.owner}, ${values.charge ?? null},
        ${values.document ?? null}, ${values.transaction ?? null}, ${values.kind ?? 'issue'},
        ${resolved ? sql.unsafe`now()` : null}, ${resolved ? USER : null},
        ${resolved ? 'Resolver' : null}, ${USER}
      )
    `;
  }

  function message(values: {
    owner: string;
    discussionId?: string;
    content: string | null;
    mentions?: string[];
    removed?: boolean;
  }) {
    return sql.unsafe`
      INSERT INTO accounter_schema.discussion_messages (
        owner_id, discussion_id, author_id, author_name, content, mentions, removed_at
      ) VALUES (
        ${values.owner}, ${values.discussionId ?? id(500)}, ${USER}, 'Author', ${values.content},
        ${sql.array(values.mentions ?? [], 'uuid')}, ${values.removed ? sql.unsafe`now()` : null}
      )
    `;
  }

  it('accepts a discussion on exactly one item of its own business', async () => {
    const a = businessA;
    expect(await refusedBy(discussion({ owner: a.id, charge: a.bareCharge }))).toBeNull();
    expect(await refusedBy(discussion({ owner: a.id, document: a.document }))).toBeNull();
    expect(await refusedBy(discussion({ owner: a.id, transaction: a.transaction }))).toBeNull();
  });

  it('refuses a discussion with zero or two items', async () => {
    const a = businessA;
    expect(await refusedBy(discussion({ owner: a.id }))).toBe('discussions_one_item');
    expect(
      await refusedBy(discussion({ owner: a.id, charge: a.bareCharge, document: a.document })),
    ).toBe('discussions_one_item');
  });

  it('refuses a resolved note, and keeps the resolver only on a resolved issue', async () => {
    const a = businessA;
    expect(
      await refusedBy(
        discussion({ owner: a.id, charge: a.bareCharge, kind: 'note', resolved: true }),
      ),
    ).toBe('discussions_note_unresolved');
    expect(
      await refusedBy(discussion({ owner: a.id, charge: a.bareCharge, resolved: true })),
    ).toBeNull();
    expect(
      await refusedBy(
        discussion({ owner: a.id, charge: a.bareCharge }),
        sql.unsafe`UPDATE accounter_schema.discussions SET resolved_by = ${USER} WHERE id = ${id(500)}`,
      ),
    ).toBe('discussions_resolution_consistent');
    expect(
      await refusedBy(
        discussion({ owner: a.id, charge: a.bareCharge }),
        sql.unsafe`UPDATE accounter_schema.discussions SET kind = 'question' WHERE id = ${id(500)}`,
      ),
    ).toBe('discussions_kind_check');
  });

  it('refuses a live message with blank content, and a removed one that keeps its content', async () => {
    const a = businessA;
    const start = discussion({ owner: a.id, charge: a.bareCharge });

    expect(await refusedBy(start, message({ owner: a.id, content: 'Looks wrong' }))).toBeNull();
    expect(
      await refusedBy(start, message({ owner: a.id, content: null, removed: true })),
    ).toBeNull();

    for (const blank of ['', '   ', ' \n\t ', null]) {
      expect(await refusedBy(start, message({ owner: a.id, content: blank }))).toBe(
        'discussion_messages_content_state',
      );
    }
    expect(await refusedBy(start, message({ owner: a.id, content: 'x'.repeat(10_001) }))).toBe(
      'discussion_messages_content_state',
    );
    expect(
      await refusedBy(start, message({ owner: a.id, content: 'Looks wrong', removed: true })),
    ).toBe('discussion_messages_content_state');
    expect(
      await refusedBy(
        start,
        message({ owner: a.id, content: null, mentions: [USER], removed: true }),
      ),
    ).toBe('discussion_messages_content_state');
  });

  it("refuses a discussion on another business's charge, document or transaction", async () => {
    const a = businessA;
    const b = businessB;
    expect(await refusedBy(discussion({ owner: a.id, charge: b.bareCharge }))).toBe(
      'discussions_charge_fk',
    );
    expect(await refusedBy(discussion({ owner: a.id, document: b.document }))).toBe(
      'discussions_document_fk',
    );
    expect(await refusedBy(discussion({ owner: a.id, transaction: b.transaction }))).toBe(
      'discussions_transaction_fk',
    );
  });

  it("refuses a message under another business's discussion", async () => {
    const a = businessA;
    expect(
      await refusedBy(
        discussion({ owner: a.id, charge: a.bareCharge }),
        message({ owner: businessB.id, content: 'Looks wrong' }),
      ),
    ).toBe('discussion_messages_discussion_fk');
  });

  it('refuses deleting a charge, document or transaction that has a discussion', async () => {
    const a = businessA;
    expect(
      await refusedBy(
        discussion({ owner: a.id, charge: a.bareCharge }),
        sql.unsafe`DELETE FROM accounter_schema.charges WHERE id = ${a.bareCharge}`,
      ),
    ).toBe('discussions_charge_fk');
    expect(
      await refusedBy(
        discussion({ owner: a.id, document: a.document }),
        sql.unsafe`DELETE FROM accounter_schema.documents WHERE id = ${a.document}`,
      ),
    ).toBe('discussions_document_fk');
    expect(
      await refusedBy(
        discussion({ owner: a.id, transaction: a.transaction }),
        sql.unsafe`DELETE FROM accounter_schema.transactions WHERE id = ${a.transaction}`,
      ),
    ).toBe('discussions_transaction_fk');

    // Without a discussion, the same deletes go through: the refusals above are the discussions'.
    expect(
      await refusedBy(
        sql.unsafe`DELETE FROM accounter_schema.charges WHERE id = ${a.bareCharge}`,
        sql.unsafe`DELETE FROM accounter_schema.documents WHERE id = ${a.document}`,
        sql.unsafe`DELETE FROM accounter_schema.transactions WHERE id = ${a.transaction}`,
      ),
    ).toBeNull();
  });

  it("deletes a discussion's messages with it", async () => {
    const a = businessA;
    const remaining = await testPool
      .transaction(async connection => {
        await connection.query(sql.unsafe`SET LOCAL row_security = off`);
        await connection.query(discussion({ owner: a.id, charge: a.bareCharge }));
        await connection.query(message({ owner: a.id, content: 'Looks wrong' }));
        await connection.query(
          sql.unsafe`DELETE FROM accounter_schema.discussions WHERE id = ${id(500)}`,
        );
        const count = await connection.oneFirst(
          sql.type(z.object({ count: z.number() }))`
            SELECT count(*)::int AS count FROM accounter_schema.discussion_messages
          `,
        );
        throw new Rollback(String(count));
      })
      .catch((error: unknown) => (error instanceof Rollback ? error.message : error));
    expect(remaining).toBe('0');
  });

  it('builds valid unique (owner_id, id) indexes on charges, documents and transactions', async () => {
    const indexes = await testPool.any(
      sql.type(
        z.object({ table: z.string(), index: z.string(), valid: z.boolean(), unique: z.boolean() }),
      )`
        SELECT t.relname::text AS "table", c.relname::text AS "index",
               i.indisvalid AS valid, i.indisunique AS unique
        FROM pg_index i
        JOIN pg_class c ON c.oid = i.indexrelid
        JOIN pg_class t ON t.oid = i.indrelid
        WHERE t.relnamespace = 'accounter_schema'::regnamespace
          AND c.relname IN (
            'charges_owner_id_id_unique',
            'documents_owner_id_id_unique',
            'transactions_owner_id_id_unique'
          )
        ORDER BY t.relname
      `,
    );
    expect(indexes).toEqual([
      { table: 'charges', index: 'charges_owner_id_id_unique', valid: true, unique: true },
      { table: 'documents', index: 'documents_owner_id_id_unique', valid: true, unique: true },
      {
        table: 'transactions',
        index: 'transactions_owner_id_id_unique',
        valid: true,
        unique: true,
      },
    ]);
  });

  it('forces row level security with the tenant policies on both tables', async () => {
    const tables = await testPool.any(
      sql.type(
        z.object({ relname: z.string(), forced: z.boolean(), policies: z.array(z.string()) }),
      )`
        SELECT c.relname::text AS relname,
               c.relrowsecurity AND c.relforcerowsecurity AS forced,
               ARRAY(
                 SELECT p.polname::text FROM pg_policy p WHERE p.polrelid = c.oid ORDER BY p.polname
               ) AS policies
        FROM pg_class c
        WHERE c.relnamespace = 'accounter_schema'::regnamespace
          AND c.relname IN ('discussions', 'discussion_messages')
        ORDER BY c.relname
      `,
    );
    const policies = ['tenant_isolation', 'tenant_isolation_delete', 'tenant_isolation_update'];
    expect(tables).toEqual([
      { relname: 'discussion_messages', forced: true, policies },
      { relname: 'discussions', forced: true, policies },
    ]);
  });
});
