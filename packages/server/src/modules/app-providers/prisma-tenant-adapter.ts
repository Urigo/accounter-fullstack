import type { FieldDef } from 'pg';
import {
  ColumnTypeEnum,
  type ColumnType,
  type SqlDriverAdapter,
  type SqlDriverAdapterFactory,
  type SqlQuery,
  type SqlResultSet,
  type Transaction,
} from '@prisma/driver-adapter-utils';
import { PrismaClient } from '../../__generated__/prisma/client.js';

/**
 * What the adapter sends SQL to: `TenantAwareDBClient`, or a connection a caller already holds
 * (a `transaction()` client). Its rows come back parsed by `pg`'s default type parsers.
 */
export interface PrismaQueryTarget {
  query(
    text: string,
    params?: unknown[],
  ): Promise<{ rows: Record<string, unknown>[]; fields?: FieldDef[]; rowCount?: number | null }>;
}

/** `TenantAwareDBClient.transaction`, when the target has one. */
interface TransactionCapable extends PrismaQueryTarget {
  transaction<T>(fn: (client: PrismaQueryTarget) => Promise<T>): Promise<T>;
}

const ADAPTER_NAME = '@accounter/tenant-db-adapter';

// pg type OIDs (pg_type.oid) the Prisma engine needs told apart. Every other type, enums and
// other user-defined types included, is read as text.
const OID = {
  bool: 16,
  bytea: 17,
  int8: 20,
  int2: 21,
  int4: 23,
  oid: 26,
  json: 114,
  float4: 700,
  float8: 701,
  date: 1082,
  time: 1083,
  timestamp: 1114,
  timestamptz: 1184,
  timetz: 1266,
  numeric: 1700,
  uuid: 2950,
  jsonb: 3802,
  boolArray: 1000,
  int2Array: 1005,
  int4Array: 1007,
  textArray: 1009,
  varcharArray: 1015,
  int8Array: 1016,
  float8Array: 1022,
  numericArray: 1231,
  uuidArray: 2951,
} as const;

function columnTypeOf(oid: number): ColumnType {
  switch (oid) {
    case OID.bool:
      return ColumnTypeEnum.Boolean;
    case OID.int2:
    case OID.int4:
      return ColumnTypeEnum.Int32;
    case OID.int8:
    case OID.oid:
      return ColumnTypeEnum.Int64;
    case OID.float4:
      return ColumnTypeEnum.Float;
    case OID.float8:
      return ColumnTypeEnum.Double;
    case OID.numeric:
      return ColumnTypeEnum.Numeric;
    case OID.date:
      return ColumnTypeEnum.Date;
    case OID.time:
    case OID.timetz:
      return ColumnTypeEnum.Time;
    case OID.timestamp:
    case OID.timestamptz:
      return ColumnTypeEnum.DateTime;
    case OID.json:
    case OID.jsonb:
      return ColumnTypeEnum.Json;
    case OID.uuid:
      return ColumnTypeEnum.Uuid;
    case OID.bytea:
      return ColumnTypeEnum.Bytes;
    case OID.boolArray:
      return ColumnTypeEnum.BooleanArray;
    case OID.int2Array:
    case OID.int4Array:
      return ColumnTypeEnum.Int32Array;
    case OID.int8Array:
      return ColumnTypeEnum.Int64Array;
    case OID.float8Array:
      return ColumnTypeEnum.DoubleArray;
    case OID.numericArray:
      return ColumnTypeEnum.NumericArray;
    case OID.uuidArray:
      return ColumnTypeEnum.UuidArray;
    case OID.textArray:
    case OID.varcharArray:
      return ColumnTypeEnum.TextArray;
    default:
      return ColumnTypeEnum.Text;
  }
}

function pad(value: number, width = 2): string {
  return String(value).padStart(width, '0');
}

/**
 * `pg` has already parsed the value; the engine wants the wire form for a few types. A timestamp
 * goes back as the ISO form of the instant `pg` parsed, so the `Date` the engine builds from it is
 * the one `pg` would have returned. A `date` is a local midnight in `pg` and a calendar day here.
 */
function toEngineValue(value: unknown, columnType: ColumnType): unknown {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    if (columnType === ColumnTypeEnum.Date) {
      return `${pad(value.getFullYear(), 4)}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
    }
    return value.toISOString();
  }
  if (columnType === ColumnTypeEnum.Json) {
    return JSON.stringify(value);
  }
  return value;
}

function toResultSet(result: Awaited<ReturnType<PrismaQueryTarget['query']>>): SqlResultSet {
  // A target typed without `fields` (pgtyped's `IDatabaseConnection`) still returns them at run
  // time when it is a `pg` client; reading names off the first row is only the fallback.
  const fields: { name: string; dataTypeID?: number }[] =
    result.fields ?? Object.keys(result.rows[0] ?? {}).map(name => ({ name }));
  const columnTypes = fields.map(field =>
    field.dataTypeID === undefined ? ColumnTypeEnum.Text : columnTypeOf(field.dataTypeID),
  );
  return {
    columnNames: fields.map(field => field.name),
    columnTypes,
    rows: result.rows.map(row =>
      fields.map((field, i) => toEngineValue(row[field.name], columnTypes[i]!)),
    ),
  };
}

function toPgArgs({ args, argTypes }: SqlQuery): unknown[] {
  return args.map((arg, i) =>
    typeof arg === 'string' && argTypes[i]?.scalarType === 'bytes'
      ? Buffer.from(arg, 'base64')
      : arg,
  );
}

/**
 * Carries an error the target threw through Prisma untouched. Prisma rethrows an adapter error
 * as it is unless it has a `code`, which it turns into a `PrismaClientKnownRequestError` with a
 * rewritten message; a `pg` `DatabaseError` has one. Wrapped in this (which has none) it comes
 * out of the engine as thrown, and {@link prismaOn} unwraps it, so callers see what a direct
 * `target.query` would have thrown.
 */
class TargetError extends Error {
  constructor(readonly original: unknown) {
    super('query failed', { cause: original });
  }
}

class TenantQueryable {
  readonly provider = 'postgres' as const;
  readonly adapterName = ADAPTER_NAME;

  constructor(protected readonly target: PrismaQueryTarget) {}

  protected async send(query: SqlQuery) {
    try {
      return await this.target.query(query.sql, toPgArgs(query));
    } catch (error) {
      throw new TargetError(error);
    }
  }

  async queryRaw(query: SqlQuery): Promise<SqlResultSet> {
    return toResultSet(await this.send(query));
  }

  async executeRaw(query: SqlQuery): Promise<number> {
    return (await this.send(query)).rowCount ?? 0;
  }
}

/**
 * A Prisma interactive transaction on `TenantAwareDBClient.transaction()`. That method scopes a
 * transaction to a callback, Prisma opens and closes one by calls, so the callback here waits for
 * `commit()` or `rollback()`.
 */
class TenantTransaction extends TenantQueryable implements Transaction {
  readonly options = { usePhantomQuery: false };

  constructor(
    client: PrismaQueryTarget,
    private readonly finish: (outcome: 'commit' | 'rollback') => Promise<void>,
  ) {
    super(client);
  }

  commit(): Promise<void> {
    return this.finish('commit');
  }

  rollback(): Promise<void> {
    return this.finish('rollback');
  }
}

class TenantAdapter extends TenantQueryable implements SqlDriverAdapter {
  async executeScript(script: string): Promise<void> {
    await this.target.query(script);
  }

  startTransaction(): Promise<Transaction> {
    const target = this.target as Partial<TransactionCapable>;
    if (typeof target.transaction !== 'function') {
      return Promise.reject(
        new Error('A Prisma transaction needs TenantAwareDBClient, not a single connection'),
      );
    }
    return new Promise<Transaction>((resolveTransaction, rejectTransaction) => {
      const done = target.transaction!(
        client =>
          new Promise<void>((commit, rollback) => {
            resolveTransaction(
              new TenantTransaction(client, async outcome => {
                if (outcome === 'commit') {
                  commit();
                } else {
                  rollback(new Error('Prisma transaction rolled back'));
                }
                await done.catch(() => undefined);
              }),
            );
          }),
      );
      done.catch(rejectTransaction);
    });
  }

  getConnectionInfo() {
    return { schemaName: 'accounter_schema', supportsRelationJoins: true };
  }

  async dispose(): Promise<void> {
    // The target owns its connection; there is nothing of the adapter's to release.
  }
}

/**
 * A driver adapter that sends every statement to `target` instead of opening connections of its
 * own, so Prisma queries run on the request's RLS session (or on the caller's transaction).
 */
export function tenantAdapterFactory(target: PrismaQueryTarget): SqlDriverAdapterFactory {
  return {
    provider: 'postgres',
    adapterName: ADAPTER_NAME,
    connect: async () => new TenantAdapter(target),
  };
}

/**
 * A Prisma client whose queries all go through `target`, and whose calls fail with the error the
 * target threw, as a direct `target.query` would.
 */
export function prismaOn(target: PrismaQueryTarget) {
  return new PrismaClient({ adapter: tenantAdapterFactory(target) }).$extends({
    query: {
      async $allOperations({ args, query }) {
        try {
          return await query(args);
        } catch (error) {
          throw error instanceof TargetError ? error.original : error;
        }
      },
    },
  });
}

export type TenantPrismaClient = ReturnType<typeof prismaOn>;
