import { randomInt, randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { qualifyTable } from './test-db-config.js';

type Column = { name: string; type: string; maxLength: number | null; firstLabel: string | null };

/**
 * Stores rows with made-up values, for tests that walk through tables without knowing them: also
 * through one that is added after the test was written.
 *
 * `pool` is a triggerless one (`createTriggerlessPool`), so the rows need nothing that they refer to.
 */
export class MadeUpRows {
  private constructor(
    private readonly pool: Pool,
    /** The columns of each table that a row cannot do without, or that only one row can. */
    private readonly required: ReadonlyMap<string, Column[]>,
  ) {}

  static async connect(pool: Pool): Promise<MadeUpRows> {
    const { rows } = await pool.query<Column & { table: string }>(`
      SELECT c.table_name AS table, c.column_name AS name, c.udt_name AS type,
        c.character_maximum_length AS "maxLength",
        (
          SELECT e.enumlabel
          FROM pg_enum e
          JOIN pg_type t ON t.oid = e.enumtypid
          WHERE t.typname = c.udt_name
          ORDER BY e.enumsortorder
          LIMIT 1
        ) AS "firstLabel"
      FROM information_schema.columns c
      WHERE c.table_schema = 'accounter_schema'
        AND c.is_generated = 'NEVER'
        AND c.is_identity = 'NO'
        AND (
          (c.is_nullable = 'NO' AND c.column_default IS NULL)
          OR EXISTS (
            SELECT 1
            FROM pg_index i
            WHERE i.indrelid = format('%I.%I', c.table_schema, c.table_name)::regclass
              AND i.indnullsnotdistinct
              AND c.ordinal_position = ANY (i.indkey::int2[])
          )
        )`);
    return new MadeUpRows(pool, Map.groupBy(rows, ({ table }) => table) as Map<string, Column[]>);
  }

  /** Stores a row with these values, and made-up ones for what else it needs. Returns the row. */
  async add(table: string, given: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const values = { ...given };
    for (const column of this.required.get(table) ?? []) {
      if (!(column.name in values)) {
        values[column.name] = madeUp(column);
      }
    }
    const names = Object.keys(values).map(name => `"${name}"`);
    const places = names.map((_, index) => `$${index + 1}`);
    const row =
      names.length > 0
        ? `(${names.join(', ')}) VALUES (${places.join(', ')})`
        : 'DEFAULT VALUES';
    const { rows } = await this.pool.query(
      `INSERT INTO ${qualifyTable(table)} ${row} RETURNING *`,
      Object.values(values),
    );
    return rows[0];
  }

  /** The same, or null where a rule of the table (a `CHECK`) does not take made-up values. */
  async tryAdd(table: string, given: Record<string, unknown>) {
    try {
      return await this.add(table, given);
    } catch (error) {
      if ((error as { code?: string }).code === '23514') {
        return null;
      }
      throw error;
    }
  }
}

/** Different each time, where a table could ask for that. */
function madeUp({ type, maxLength, firstLabel }: Column): unknown {
  if (firstLabel !== null) {
    return firstLabel;
  }
  switch (type) {
    case 'uuid':
      return randomUUID();
    case 'bool':
      return false;
    case 'bit':
      return '0';
    case 'int2':
      return randomInt(1, 30_000);
    case 'int4':
    case 'int8':
      return randomInt(1, 2_000_000_000);
    case 'numeric':
    case 'float4':
    case 'float8':
      return 1;
    case 'date':
    case 'timestamp':
    case 'timestamptz':
      return '2026-01-15';
    case 'json':
    case 'jsonb':
      return '{}';
    case 'bytea':
      return Buffer.from('made up');
    default:
      return type.startsWith('_') ? '{}' : randomUUID().slice(0, maxLength ?? undefined);
  }
}
