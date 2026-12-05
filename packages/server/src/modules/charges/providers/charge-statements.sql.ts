import { sql } from '@sequelize/core';
import {
  compile,
  fromBoundQuery,
  sqlCompiler,
  type CompiledQuery,
} from '../../../shared/helpers/sequelize-sql.js';
import {
  Charge,
  CHARGE_UPDATE_COLUMNS,
  type charge_type,
  type IGenerateChargeParams,
  type IUpdateAccountantApprovalParams,
  type IUpdateChargeParams,
} from './charges.models.js';

/**
 * The charges provider's plain statements, compiled from the `Charge` model. The provider runs
 * them through its `TenantAwareDBClient`. (They live here, not in the provider, because pgtyped
 * reads every `sql` tag in `*.provider.ts` files as one of its own queries.)
 */

const charges = sql.identifier(Charge);
const { queryGenerator } = sqlCompiler;

/**
 * `column IN ($1, $2, …)`, a missing id being a NULL. An empty list is a syntax error in Postgres,
 * as it was with pgtyped; Sequelize's where builder would quietly turn it into `IN (NULL)`.
 */
const idIn = (column: string, ids: readonly (string | null | void)[]) =>
  sql`${sql.col(column)} IN ${sql.list(ids.map(id => id ?? null))}`;

// The generator honours these at runtime, but its (still hand-written) typings only declare
// `parameterStyle` and `replacements`.
type StatementOptions = Parameters<typeof queryGenerator.updateQuery>[3];
/** `RETURNING *`-equivalent: every column of the model. */
const RETURNING = { returning: true } as StatementOptions;
/** `omitNull` drops null and undefined values from the SET list. */
const KEEP_NULLS_AND_RETURN = { omitNull: true, returning: true } as StatementOptions;

export function selectChargesByIds(ids: readonly string[]): CompiledQuery {
  return compile(sql`SELECT * FROM ${charges} WHERE ${idIn('id', ids)}`);
}

export function selectChargesByTransactionIds(transactionIds: readonly string[]): CompiledQuery {
  return compile(sql`
    SELECT t.id AS transaction_id, c.* FROM accounter_schema.transactions t
    LEFT JOIN ${charges} c ON t.charge_id = c.id
    WHERE ${idIn('t.id', transactionIds)}`);
}

/** Charges with no description, or with no tags. */
export function selectChargesMissingRequiredInfo(): CompiledQuery {
  return compile(sql`
    SELECT c.* FROM ${charges} c
    LEFT JOIN accounter_schema.charge_tags t ON t.charge_id = c.id
    WHERE c.user_description IS NULL OR t.tag_id IS NULL`);
}

/** `UPDATE … SET` the columns given a value; a null or missing value keeps the stored one. */
export function updateCharges(
  fields: Omit<IUpdateChargeParams, 'chargeId'>,
  ids: string | null | void | readonly (string | null | void)[],
): CompiledQuery {
  const where = Array.isArray(ids)
    ? idIn('id', ids)
    : { id: (ids as string | null | void) ?? null };
  const changes: Record<string, unknown> = {};
  for (const [field, column] of Object.entries(CHARGE_UPDATE_COLUMNS)) {
    changes[column] = fields[field as keyof typeof CHARGE_UPDATE_COLUMNS];
  }
  const update = (values: Record<string, unknown>) =>
    queryGenerator.updateQuery(Charge.table, values, where, KEEP_NULLS_AND_RETURN);
  const query = update(changes);
  // Nothing to set: still touch the rows, so the updated_at trigger fires and RETURNING has them.
  return fromBoundQuery(query.query ? query : update({ id: sql.col('id') }));
}

/**
 * Sets each charge's description and type in one statement, reading the three arrays position by
 * position; a NULL entry keeps that charge's stored value.
 */
export function updateDescriptionsAndTypes(params: {
  chargeIds: string[];
  userDescriptions: Array<string | null>;
  types: Array<charge_type | null>;
}): CompiledQuery {
  return compile(sql`
    UPDATE ${charges} c
    SET
      user_description = COALESCE(u.user_description, c.user_description),
      type = COALESCE(u.type, c.type)
    FROM unnest(
      ${params.chargeIds}::uuid[],
      ${params.userDescriptions}::text[],
      ${params.types}::accounter_schema.charge_type[]
    ) AS u(id, user_description, type)
    WHERE c.id = u.id
    RETURNING c.*`);
}

export function updateAccountantStatus(params: IUpdateAccountantApprovalParams): CompiledQuery {
  return fromBoundQuery(
    queryGenerator.updateQuery(
      Charge.table,
      { accountant_status: params.accountantStatus ?? null },
      { id: params.chargeId ?? null },
      RETURNING,
    ),
  );
}

export function insertCharge(params: IGenerateChargeParams): CompiledQuery {
  return fromBoundQuery(
    queryGenerator.insertQuery(
      Charge.table,
      {
        owner_id: params.ownerId ?? null,
        type: params.type ?? null,
        accountant_status: params.accountantStatus ?? null,
        user_description: params.userDescription ?? null,
        tax_category_id: params.taxCategoryId ?? null,
        optional_vat: params.optionalVAT ?? null,
        documents_optional_flag: params.optionalDocuments ?? null,
        is_property: params.isProperty ?? null,
      },
      undefined,
      RETURNING,
    ),
  );
}

export function deleteCharges(ids: readonly string[]): CompiledQuery {
  return compile(sql`DELETE FROM ${charges} WHERE ${idIn('id', ids)}`);
}
