import { sql, type Column, type GetColumnData, type SQL, type SQLWrapper } from 'drizzle-orm';

type Field = Column | SQL | SQL.Aliased;

type FieldValue<F> =
  F extends SQL.Aliased<infer T>
    ? T
    : F extends SQL<infer T>
      ? T
      : F extends Column
        ? GetColumnData<F>
        : never;

/**
 * Names every field after its key (`<expr> AS "<key>"`). `runQuery` returns pg's rows as they are,
 * so a field must be named after the key it is read by; Drizzle itself only aliases raw SQL.
 */
export function named<T extends Record<string, Field>>(
  fields: T,
): { [K in keyof T]: SQL.Aliased<FieldValue<T[K]>> } {
  return Object.fromEntries(
    Object.entries(fields).map(([key, field]) => [key, sql`${field}`.as(key)]),
  ) as { [K in keyof T]: SQL.Aliased<FieldValue<T[K]>> };
}

/** `<aggregate> FILTER (WHERE <condition>)` */
export function filtered<T>(aggregate: SQL<T>, condition: SQLWrapper): SQL<T> {
  return sql<T>`${aggregate} FILTER (WHERE ${condition})`;
}

/** `COALESCE(a, b, ...)` */
export function coalesce<T>(...values: SQLWrapper[]): SQL<T> {
  return sql<T>`COALESCE(${sql.join(values, sql`, `)})`;
}

/** `ARRAY['A', 'B']::<type>[]` for a list of enum values known at compile time. */
export function enumArray(type: string, values: readonly string[]): SQL {
  return sql.raw(`ARRAY[${values.map(value => `'${value}'`).join(', ')}]::${type}[]`);
}

/**
 * A one-row step of a per-row computation: `(SELECT <fields> [FROM <from>] OFFSET 0) "<name>"`, to
 * join LATERAL, plus a reference to each of its fields. `OFFSET 0` keeps Postgres from inlining the
 * step into every expression that reads it, so each step is computed once per row.
 */
export function step<T extends Record<string, SQL>>(
  name: string,
  fields: T,
  from?: SQL,
): { source: SQL } & { [K in keyof T]: T[K] } {
  const list = sql.join(
    Object.entries(fields).map(([key, field]) => sql`${field} AS ${sql.identifier(key)}`),
    sql`, `,
  );
  const refs = Object.fromEntries(
    Object.keys(fields).map(key => [key, sql`${sql.identifier(name)}.${sql.identifier(key)}`]),
  ) as { [K in keyof T]: T[K] };
  return {
    source: sql`(SELECT ${list}${from ? sql` FROM ${from}` : sql``} OFFSET 0) ${sql.identifier(name)}`,
    ...refs,
  };
}
