import { DataSource, type QueryBuilder, type SelectQueryBuilder } from 'typeorm';
import type { IDatabaseConnection } from '@pgtyped/runtime';
import { ChargeEntity } from './charge.entity.js';
import { TABLE_SCHEMAS } from './tables.js';

/*
 * TypeORM as a SQL compiler only.
 *
 * A TypeORM `DataSource` owns its connections: `initialize()` opens a `pg` pool and runs queries on
 * it. Nothing may run on a connection of its own here: `TenantAwareDBClient` holds the request's
 * row-level-security session, and a query anywhere else would bypass it. So the data source below is
 * never initialized and never connects. It only knows the entities, which is all the query builders
 * need to render SQL. Each query is compiled with `getQueryAndParameters()` and sent through the
 * request's client (or the connection a caller passed in), and the raw `pg` rows come back as they
 * are: no entity hydration, so values keep the types `pg` gives them (`numeric` as string, `date` as
 * `Date`, arrays as arrays).
 */
const dataSource = new DataSource({
  type: 'postgres',
  entities: [ChargeEntity, ...TABLE_SCHEMAS],
});

/**
 * Entity metadata is built by `initialize()`, after it connects. `buildMetadatas()` is the step that
 * builds it without connecting; it is protected, hence the cast. Built once per process.
 */
const metadataReady = (
  dataSource as unknown as { buildMetadatas(): Promise<void> }
).buildMetadatas();

/** Starts a query on the (never connected) data source. */
export type NewQuery = () => SelectQueryBuilder<object>;

/** Resolves once entity metadata is in place, to the function that starts a query. */
export async function sqlBuilder(): Promise<NewQuery> {
  await metadataReady;
  return () => dataSource.createQueryBuilder();
}

/** Anything that runs SQL text with positional parameters and returns rows. */
export type Queryable = Pick<IDatabaseConnection, 'query'>;

/** Compiles the builder and runs it on `db`. */
export async function run<Row>(db: Queryable, query: QueryBuilder<object>): Promise<Row[]> {
  const [text, parameters] = query.getQueryAndParameters();
  const { rows } = await db.query(text, parameters);
  return rows as Row[];
}

/**
 * Compiled SQL, by query shape.
 *
 * Building and compiling a large query costs TypeORM milliseconds of CPU per call (it resolves and
 * rewrites every alias over the whole text), while the text itself depends only on the query's
 * shape: which filters are set, not their values, which are parameters. So the text is compiled
 * once per shape and kept, with the names of the parameters it reads, and each call only binds the
 * values (`escapeQueryWithParameters`, which also spreads `:...list` parameters).
 */
const compiledByShape = new Map<string, { sql: string; parameterNames: readonly string[] }>();
const MAX_SHAPES = 500;

/**
 * A filters object's shape: for each key, whether its value is unset, set but falsy, or truthy
 * (what the `if`s that build a query test); the keys in `literal` count with their whole value.
 */
export function shapeOf(filters: object, literal: readonly string[] = []): string {
  return JSON.stringify(
    Object.entries(filters)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, value]) => [
        key,
        literal.includes(key) ? (value ?? null) : value == null ? 0 : value ? 1 : 2,
      ]),
  );
}

/**
 * The SQL text and positional values of the query `build` makes for `values`, compiled only the
 * first time a `shape` is seen. Every parameter the built query sets must be the entry of `values`
 * of the same name (checked when compiling), so later calls of the same shape bind the same names
 * from their own `values`. `tail` is appended to the compiled text, with the parameters it reads.
 */
export function compileByShape(
  shape: string,
  build: () => QueryBuilder<object>,
  values: Readonly<Record<string, unknown>>,
  tail?: { sql: string; parameterNames: readonly string[] },
): [string, unknown[]] {
  let compiled = compiledByShape.get(shape);
  if (!compiled) {
    const query = build();
    // In this order: rendering a CTE is what copies its parameters into the outer query.
    const sql = query.getQuery();
    const parameters = query.getParameters();
    for (const [name, value] of Object.entries(parameters)) {
      if (values[name] !== value) {
        throw new Error(`Query parameter "${name}" is not the value of that name; cannot reuse it`);
      }
    }
    compiled = {
      sql: tail ? `${sql} ${tail.sql}` : sql,
      parameterNames: [...Object.keys(parameters), ...(tail?.parameterNames ?? [])],
    };
    if (compiledByShape.size >= MAX_SHAPES) {
      compiledByShape.delete(compiledByShape.keys().next().value!);
    }
    compiledByShape.set(shape, compiled);
  }
  const bound = Object.fromEntries(compiled.parameterNames.map(name => [name, values[name]]));
  return dataSource.driver.escapeQueryWithParameters(compiled.sql, bound);
}

/**
 * Joins a subquery as `LATERAL`. TypeORM has no lateral joins: a join target is a table, an
 * entity, or a subquery whose text it prints verbatim. This hands it a subquery whose text starts
 * with the keyword, which is the whole trick. Its parameters still reach the outer query.
 */
export function lateral(query: SelectQueryBuilder<object>) {
  return (): SelectQueryBuilder<object> =>
    Object.assign(Object.create(query) as SelectQueryBuilder<object>, {
      getQuery: () => `LATERAL (${query.getQuery()})`,
    });
}

/** `SELECT <expression> AS "<alias>", ...` from a record, so a CTE reads as a list of columns. */
export function selectColumns<T extends SelectQueryBuilder<object>>(
  qb: T,
  columns: Record<string, string>,
): T {
  for (const [alias, expression] of Object.entries(columns)) {
    qb.addSelect(expression, alias);
  }
  return qb;
}
