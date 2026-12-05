import { DataTypes, Sequelize, type BaseSqlExpression, type ModelStatic } from '@sequelize/core';
import { PostgresDialect } from '@sequelize/postgres';

/**
 * Sequelize used as a SQL compiler only.
 *
 * Every query the server sends must go through the request's `TenantAwareDBClient` (or the client
 * of an open transaction), because that is the connection carrying the row-level-security session.
 * Sequelize normally owns its connections, so this instance is never asked to run anything: its
 * pool stays empty and it opens no connection. Its query generator and `sql` expression builders
 * turn models and expressions into SQL text with positional parameters, and {@link runQuery} sends
 * that through whatever connection the caller holds. Rows therefore come back exactly as `pg`
 * parses them for the rest of the server (see `pg-type-parsers.ts`), not as Sequelize would.
 *
 * `noTypeValidation` keeps values as they are: Sequelize would otherwise reject a malformed uuid in
 * JavaScript, where Postgres used to (and still does) reject it.
 */
export const sqlCompiler = new Sequelize({
  dialect: PostgresDialect,
  logging: false,
  noTypeValidation: true,
});

/** SQL text with `$1`-style placeholders and the values they stand for. */
export interface CompiledQuery {
  text: string;
  values: unknown[];
}

/**
 * Anything that runs a statement and resolves to its rows: `TenantAwareDBClient`, the `PoolClient`
 * a `transaction()` scope hands out, or pgtyped's `IDatabaseConnection`.
 */
export interface QueryRunner {
  query(text: string, values: unknown[]): Promise<{ rows: unknown[] }>;
}

/**
 * A data type that binds a value exactly as given. Without it Sequelize guesses a type for every
 * value interpolated into a `sql` literal, and it cannot guess one for an empty array or an array
 * that starts with a null (`Could not guess type of value`), both of which `pg` sends fine. It
 * would also format a `Date` its own way instead of `pg`'s.
 */
class BindAsIs extends DataTypes.ABSTRACT<unknown> {
  toSql(): string {
    return '';
  }
  toBindableValue(value: unknown): unknown {
    return value;
  }
  validate(): void {}
}
const BIND_AS_IS = new BindAsIs();

/**
 * Compiles a Sequelize `sql` expression, binding every value as a positional parameter. Values in
 * `sql` literals are bound as they are; operands of `sql.where` are bound the way Sequelize's
 * where builder types them.
 */
export function compile(expression: BaseSqlExpression): CompiledQuery {
  const values: unknown[] = [];
  const text = sqlCompiler.queryGenerator.formatSqlExpression(expression, {
    type: BIND_AS_IS,
    bindParam: value => {
      values.push(value);
      return `$${values.length}`;
    },
  });
  return { text, values };
}

/**
 * Takes the output of Sequelize's own statement builders (`insertQuery`, `updateQuery`), whose
 * parameters are named `$sequelize_1`, `$sequelize_2`, … in order, and renumbers them `$1`, `$2`, …
 * for `pg`.
 */
export function fromBoundQuery(query: {
  query: string;
  bind?: Record<string, unknown> | undefined;
}): CompiledQuery {
  const bind = query.bind ?? {};
  const values = Object.keys(bind).map((_, index) => bind[`sequelize_${index + 1}`]);
  return { text: query.query.replaceAll(/\$sequelize_(\d+)/g, '$$$1'), values };
}

/** Sends a compiled query through the caller's connection and returns its rows. */
export async function runQuery<Row>(db: QueryRunner, query: CompiledQuery): Promise<Row[]> {
  const result = await db.query(query.text, query.values);
  return result.rows as Row[];
}

/** Registers models with the compiler, so their table names and columns resolve. */
export function registerModels(...models: ModelStatic[]): void {
  sqlCompiler.addModels(models);
}
