/* oxlint-disable @typescript-eslint/no-explicit-any */
import { Injectable, Scope } from 'graphql-modules';
import { Pool, type PoolClient, type QueryResultBase, type QueryResultRow } from 'pg';
import 'reflect-metadata';
import { holdConnection } from './hold-connection.js';

type TypedQueryResult<Entity> = QueryResultBase & { rows: Entity[]; rowCount: number }; // NOTE: rowCount added to workaround pgTyped issue

function beginStatement({
  readOnly,
  snapshot,
}: {
  readOnly?: boolean;
  snapshot?: boolean;
}): string {
  if (snapshot) {
    return 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY';
  }
  return readOnly ? 'BEGIN READ ONLY' : 'BEGIN';
}

/**
 * DBProvider - Singleton connection pool manager for PostgreSQL database access.
 *
 * This provider manages the PostgreSQL connection pool and provides two access patterns:
 *
 * 1. **System-level access** (migrations, background jobs):
 *    - Use the `pool` property directly for operations that bypass Row-Level Security (RLS)
 *    - Example: `dbProvider.pool.query('SELECT * FROM table')`
 *
 * 2. **Request-level access** (GraphQL operations):
 *    - MUST use TenantAwareDBClient wrapper (next phase)
 *    - Enforces RLS by setting transaction-scoped variables
 *    - Never access `pool` directly from resolvers
 *
 * @example System-level usage (migrations)
 * ```typescript
 * const dbProvider = injector.get(DBProvider);
 * await dbProvider.pool.query('CREATE TABLE ...');
 * ```
 *
 * @example Request-level usage (GraphQL resolvers)
 * ```typescript
 * // DO NOT use DBProvider directly in resolvers!
 * // Use TenantAwareDBClient instead:
 * const db = context.db; // TenantAwareDBClient instance
 * await db.query('SELECT * FROM charges'); // Automatically filtered by RLS
 * ```
 */
@Injectable({
  scope: Scope.Singleton,
})
export class DBProvider {
  /**
   * PostgreSQL connection pool.
   *
   * **IMPORTANT**: Direct pool access should only be used for:
   * - Database migrations
   * - Background jobs that operate across all tenants
   * - System-level administrative operations
   *
   * GraphQL resolvers MUST use TenantAwareDBClient to ensure Row-Level Security.
   */
  constructor(public pool: Pool) {
    if (!pool) {
      throw new Error('DBProvider: Pool instance is required');
    }
  }

  /**
   * Execute a query against the database.
   *
   * **WARNING**: This method bypasses Row-Level Security (RLS).
   * Only use for system-level operations. GraphQL resolvers should use TenantAwareDBClient.
   *
   * @param queryStatement - SQL query string
   * @param values - Query parameters (optional)
   * @returns Query result with typed rows
   * @throws Error if database connection not initialized
   */
  public async query<Entity extends QueryResultRow>(
    queryStatement: string,
    values?: any[] | undefined,
  ): Promise<TypedQueryResult<Entity>> {
    if (!this.pool) {
      throw new Error('DB connection not initialized');
    }

    const result = await this.pool.query(queryStatement, values);
    return { ...result, rowCount: result.rowCount ?? 0 };
  }

  /**
   * Runs `run` in a transaction on a connection of its own, and undoes it all if it throws.
   *
   * With `snapshot`, which also makes it read only, every query sees the database as it was at the
   * first one, whatever is saved meanwhile.
   *
   * **WARNING**: like `pool`, this bypasses Row-Level Security (RLS). For what belongs to a business,
   * use `TenantAwareDBClient.transaction`.
   */
  public async transaction<T>(
    run: (client: PoolClient) => Promise<T>,
    options: { readOnly?: boolean; snapshot?: boolean } = {},
  ): Promise<T> {
    const { client, release } = await holdConnection(this.pool);
    let broken: Error | undefined;
    try {
      await client.query(beginStatement(options));
      const result = await run(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch((rollbackError: Error) => {
        broken = rollbackError;
      });
      throw error;
    } finally {
      // The pool closes a broken connection instead of handing it to the next request.
      release(broken);
    }
  }

  /**
   * Check database connection health.
   *
   * Executes a simple `SELECT 1` query to verify the database is accessible.
   * Useful for readiness probes and monitoring.
   *
   * @returns Promise<boolean> - true if database is healthy, false otherwise
   */
  public async healthCheck(): Promise<boolean> {
    try {
      const result = await this.pool.query('SELECT 1 as health');
      return result.rows[0]?.health === 1;
    } catch {
      return false;
    }
  }

  /**
   * Whether the role the pool connects as skips row-level security: a superuser or a `BYPASSRLS`
   * role. For such a role Postgres ignores every tenant-isolation policy, `FORCE` or not, so each
   * request sees every tenant's rows whatever business scope it sets. Production connects as a
   * role that does not; the dev database and the tests connect as `postgres`, which does.
   */
  public async connectedRoleBypassesRls(): Promise<boolean> {
    const result = await this.pool.query<{ bypasses: boolean }>(
      `SELECT rolsuper OR rolbypassrls AS bypasses FROM pg_roles WHERE rolname = current_user`,
    );
    return result.rows[0]?.bypasses === true;
  }

  /**
   * Gracefully shut down the database connection pool.
   * Should be called during application termination (SIGTERM/SIGINT).
   */
  public async shutdown(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
    }
  }
}
