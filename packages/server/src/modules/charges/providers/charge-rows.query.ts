import { sql } from 'kysely';
import type {
  charge_type,
  IBatchUpdateChargesParams,
  IGenerateChargeParams,
  IGetChargesByTransactionIdsResult,
  IUpdateAccountantApprovalParams,
  IUpdateChargeParams,
} from '../types.js';
import { chargesDb, type ChargeRow } from './charges.entities.js';

/*
 * The plain charge-row statements of `ChargesProvider`. They live outside `*.provider.ts` because
 * pgtyped's codegen reads every `sql` tagged template in those files as one of its own queries.
 */

/**
 * A value bound as a parameter, `NULL` when unset. pgtyped sent an unset parameter as `NULL`;
 * Kysely leaves an `undefined` key out of an insert or update instead, which would write the column
 * default or keep the stored value. Typed as the column's type so the builders accept it.
 */
const param = <T>(value: T | null | undefined | void) => sql<T>`${value ?? null}`;
/** `COALESCE($value, column)`: the new value, or the stored one when it is unset. */
const unlessNull = <T>(value: T | null | undefined | void, column: string) =>
  sql<T>`COALESCE(${value ?? null}, ${sql.ref(column)})`;
/** An id list as given: a null entry matches nothing, as it did. */
const idList = (ids: readonly (string | null | void)[]) => ids as string[];

export const chargesByIds = (ids: readonly string[]) =>
  chargesDb.selectFrom('charges').selectAll().where('id', 'in', ids);

export const chargesByTransactionIds = (transactionIds: readonly string[]) =>
  chargesDb
    .selectFrom('transactions as t')
    .leftJoin('charges as c', 't.charge_id', 'c.id')
    .select('t.id as transaction_id')
    .selectAll('c')
    .where('t.id', 'in', transactionIds)
    // pgtyped typed the charge columns non-null although the join can miss; kept for callers.
    .$castTo<IGetChargesByTransactionIdsResult>();

/** One row per charge and tag, so a charge with no description comes once per tag. */
export const chargesMissingRequiredInfo = () =>
  chargesDb
    .selectFrom('charges as c')
    .leftJoin('charge_tags as t', 't.charge_id', 'c.id')
    .selectAll('c')
    .where(eb => eb.or([eb('c.user_description', 'is', null), eb('t.tag_id', 'is', null)]));

/** The SET list of `updateCharge` and `batchUpdateCharges`: each unset field keeps its value. */
const chargeChanges = (params: Omit<IUpdateChargeParams, 'chargeId'>) => ({
  user_description: unlessNull(params.userDescription, 'user_description'),
  type: unlessNull(params.type, 'type'),
  invoice_payment_currency_diff: unlessNull(
    params.isInvoicePaymentDifferentCurrency,
    'invoice_payment_currency_diff',
  ),
  accountant_status: unlessNull(params.accountantStatus, 'accountant_status'),
  tax_category_id: unlessNull(params.taxCategoryId, 'tax_category_id'),
  optional_vat: unlessNull(params.optionalVAT, 'optional_vat'),
  documents_optional_flag: unlessNull(params.optionalDocuments, 'documents_optional_flag'),
  is_property: unlessNull(params.isProperty, 'is_property'),
});

export const updateCharge = (params: IUpdateChargeParams) =>
  chargesDb
    .updateTable('charges')
    .set(chargeChanges(params))
    // A missing id matches no row, as `id = NULL` did.
    .where('id', '=', param(params.chargeId))
    .returningAll();

export const batchUpdateCharges = (params: IBatchUpdateChargesParams) =>
  chargesDb
    .updateTable('charges')
    .set(chargeChanges(params))
    .where('id', 'in', idList(params.chargeIds))
    .returningAll();

/**
 * Per-charge description and type, one statement for the whole list. The three arrays are read
 * position by position; a NULL entry keeps that charge's stored value.
 */
export const updateChargesDescriptionAndType = (params: {
  chargeIds: string[];
  userDescriptions: Array<string | null>;
  types: Array<charge_type | null>;
}) =>
  chargesDb
    .updateTable('charges as c')
    .from(
      sql`unnest(
        ${params.chargeIds}::uuid[],
        ${params.userDescriptions}::text[],
        ${params.types}::accounter_schema.charge_type[]
      )`.as(sql`u(id, user_description, type)`),
    )
    .set({
      user_description: sql`COALESCE(u.user_description, c.user_description)`,
      type: sql`COALESCE(u.type, c.type)`,
    })
    .where(sql<boolean>`c.id = u.id`)
    .returningAll('c')
    // The raw `unnest(...)` source hides the table types from Kysely; `c.*` is a whole charge row.
    .$castTo<ChargeRow>();

export const updateAccountantApproval = (params: IUpdateAccountantApprovalParams) =>
  chargesDb
    .updateTable('charges')
    .set({ accountant_status: param(params.accountantStatus) })
    .where('id', '=', param(params.chargeId))
    .returningAll();

/** Every column is written, `NULL` where unset, as pgtyped did (no column defaults apply). */
export const insertCharge = (params: IGenerateChargeParams) =>
  chargesDb
    .insertInto('charges')
    .values({
      owner_id: param(params.ownerId),
      type: param(params.type),
      accountant_status: param(params.accountantStatus),
      user_description: param(params.userDescription),
      tax_category_id: param(params.taxCategoryId),
      optional_vat: param(params.optionalVAT),
      documents_optional_flag: param(params.optionalDocuments),
      is_property: param(params.isProperty),
    })
    .returningAll();

export const deleteCharges = (chargeIds: string[]) =>
  chargesDb.deleteFrom('charges').where('id', 'in', chargeIds);
