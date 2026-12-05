import {
  DummyDriver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
  sql,
  type Compilable,
  type Expression,
  type RawBuilder,
} from 'kysely';
import type { DB } from './__generated__/database.js';

export type { DB } from './__generated__/database.js';

/**
 * Kysely as a query *builder* only. It never opens a connection: `DummyDriver` has none, so a
 * query built here can only be turned into `{ sql, parameters }` with `.compile()`, and the
 * provider runs that through {@link execute} on the `TenantAwareDBClient` it was given. That
 * client holds the request's row-level-security session, so every query has to go through it.
 *
 * The table types come from `kysely-codegen` (see `.kysely-codegenrc.json` and the
 * `kysely:codegen` script), which introspects the migrated database during `yarn generate`.
 */
export const kysely = new Kysely<DB>({
  dialect: {
    createAdapter: () => new PostgresAdapter(),
    createDriver: () => new DummyDriver(),
    createIntrospector: db => new PostgresIntrospector(db),
    createQueryCompiler: () => new PostgresQueryCompiler(),
  },
});

/**
 * What can run SQL: the request's `TenantAwareDBClient`, the client of one of its `transaction()`
 * scopes, or a pgtyped `IDatabaseConnection` handed in by a caller.
 */
export interface SqlRunner {
  query(text: string, params: unknown[]): Promise<{ rows: unknown[] }>;
}

/** Compiles a Kysely query and runs it on `runner`; resolves to its rows, typed as Kysely infers them. */
export async function execute<O>(runner: SqlRunner, query: Compilable<O>): Promise<O[]> {
  const { sql: text, parameters } = query.compile();
  const { rows } = await runner.query(text, [...parameters]);
  return rows as O[];
}

/**
 * `ARRAY[a, b, ...]` over column references or expressions. Kysely has no builder for the array
 * constructor (`eb.val([...])` sends a JS array as one parameter instead).
 */
export function pgArray<T>(items: readonly Expression<T | null>[]): RawBuilder<T[]> {
  return sql<T[]>`ARRAY[${sql.join(items)}]`;
}

/** `array[1]`: Kysely has no builder for an array subscript. */
export function firstElement<T>(array: Expression<T[] | null>): RawBuilder<T | null> {
  return sql<T | null>`${array}[1]`;
}

/** `'{}'::UUID[]` */
export const EMPTY_UUID_ARRAY = sql<string[]>`'{}'::UUID[]`;

/**
 * An inline SQL literal, for the constants of a query (enum labels, `0`). Kysely sends a plain
 * value as a parameter and types it strictly against the other operand (a `bigint` count is a
 * string, an enum label is a union), so this is typed `never`, which fits any operand.
 */
export function lit(value: string | number): RawBuilder<never> {
  return sql.lit(value) as RawBuilder<never>;
}
