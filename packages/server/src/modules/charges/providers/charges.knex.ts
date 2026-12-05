// knex is CommonJS: Node's ESM loader exposes only its default export.
import knex, { type Knex } from 'knex';
import type { IDatabaseConnection } from '@pgtyped/runtime';
// Registers `accounter_schema.charges` with Knex, so queries on that table infer their rows.
import type {} from '../charges-query.types.js';

/**
 * Knex as a query compiler only. It has no connection and never opens one: every query is compiled
 * to `$n` SQL and sent through the caller's connection, normally the request's
 * `TenantAwareDBClient`, so row-level security applies exactly as it does to any other query.
 */
export const qb = knex({ client: 'pg' });

/** The rows a Knex query resolves to, as Knex infers them from `knex/types/tables`. */
export type RowsOf<Q> = Q extends PromiseLike<infer Rows> ? Rows : never;

/** Runs a query whose row type Knex infers (a query on the plain `accounter_schema.charges`). */
export async function rows<Q extends Knex.QueryBuilder>(
  db: IDatabaseConnection,
  query: Q,
): Promise<RowsOf<Q>> {
  return (await rowsAs<unknown>(db, query)) as RowsOf<Q>;
}

/** Runs a query whose row type Knex cannot infer (aliases, joins, computed columns). */
export async function rowsAs<Row>(
  db: IDatabaseConnection,
  query: Knex.QueryBuilder | Knex.Raw,
): Promise<Row[]> {
  const { sql, bindings } = query.toSQL().toNative();
  const result = await db.query(sql, bindings as unknown[]);
  return result.rows as Row[];
}

/**
 * Knex refuses `undefined` bindings, where pg sends them as NULL; the old pgtyped queries relied on
 * that, so lists and values that may hold `undefined` go through these.
 */
export const orNull = <T>(value: T | null | undefined | void): T | null => value ?? null;
export const listOrNull = <T>(values: readonly (T | null | undefined | void)[]): (T | null)[] =>
  values.map(orNull);
