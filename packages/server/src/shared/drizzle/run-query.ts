import { drizzle } from 'drizzle-orm/node-postgres';
import type { IDatabaseConnection } from '@pgtyped/runtime';

/**
 * Builds queries; never connects. `drizzle.mock()` gives the full builder (select, insert, update,
 * delete, `$with`) without a client, so every query is compiled here and sent by `runQuery` on the
 * connection the provider already holds — `TenantAwareDBClient`, with the request's RLS session, or
 * a transaction's client.
 */
export const qb = drizzle.mock();

type DrizzleQuery = PromiseLike<unknown> & { toSQL(): { sql: string; params: unknown[] } };

/**
 * Runs a Drizzle query on `connection` and returns pg's rows untouched. Drizzle's own result
 * decoding is skipped on purpose: values come back exactly as pg parses them (numeric and bigint as
 * strings, dates as `Date`), as they did with pgtyped. The row type is the one Drizzle infers for
 * the query; every selected field is named after its key, so the pg row keys match it.
 */
export async function runQuery<Q extends DrizzleQuery>(
  connection: IDatabaseConnection,
  query: Q,
): Promise<Awaited<Q>> {
  const { sql, params } = query.toSQL();
  const { rows } = await connection.query(sql, params);
  return rows as Awaited<Q>;
}
