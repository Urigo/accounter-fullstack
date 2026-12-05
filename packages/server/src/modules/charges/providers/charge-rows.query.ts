/**
 * The plain charge-row queries of the charges provider: read by id, insert, update, delete. They
 * live outside `charges.provider.ts` because pgtyped scans `*.provider.ts` files for `sql` tags.
 */
import { eq, getColumns, inArray, isNull, or, sql, type SQLWrapper } from 'drizzle-orm';
import { qb } from '../../../shared/drizzle/run-query.js';
import { charges, chargeTags, transactions } from '../../../shared/drizzle/schema.js';
import type {
  charge_type,
  IGenerateChargeParams,
  IUpdateAccountantApprovalParams,
  IUpdateChargeParams,
} from '../types.js';

export const chargesByIds = (ids: readonly string[]) =>
  qb
    .select()
    .from(charges)
    .where(inArray(charges.id, [...ids]));

/** The charge of each transaction. */
export const chargesByTransactionIds = (transactionIds: readonly string[]) =>
  qb
    .select({
      transaction_id: sql<string>`${transactions.id}`.as('transaction_id'),
      ...getColumns(charges),
    })
    .from(transactions)
    .leftJoin(charges, eq(transactions.charge_id, charges.id))
    .where(inArray(transactions.id, [...transactionIds]));

/** Charges without a description or without tags (one row per tag-less join row, as always). */
export const chargesMissingRequiredInfo = () =>
  qb
    .select(getColumns(charges))
    .from(charges)
    .leftJoin(chargeTags, eq(chargeTags.charge_id, charges.id))
    .where(or(isNull(charges.user_description), isNull(chargeTags.tag_id)));

/** A value sent as is, a missing one as NULL (as pgtyped sent every parameter). */
const param = (value: unknown) => sql`${value ?? null}`;

/** `COALESCE(<value>, <column>)` for each change: a null or missing change keeps the stored value. */
function keepUnlessSet(changes: Omit<IUpdateChargeParams, 'chargeId'>) {
  const keep = (value: unknown, column: SQLWrapper) => sql`COALESCE(${param(value)}, ${column})`;
  return {
    user_description: keep(changes.userDescription, charges.user_description),
    type: keep(changes.type, charges.type),
    invoice_payment_currency_diff: keep(
      changes.isInvoicePaymentDifferentCurrency,
      charges.invoice_payment_currency_diff,
    ),
    accountant_status: keep(changes.accountantStatus, charges.accountant_status),
    tax_category_id: keep(changes.taxCategoryId, charges.tax_category_id),
    optional_vat: keep(changes.optionalVAT, charges.optional_vat),
    documents_optional_flag: keep(changes.optionalDocuments, charges.documents_optional_flag),
    is_property: keep(changes.isProperty, charges.is_property),
  };
}

export const updateCharge = ({ chargeId, ...changes }: IUpdateChargeParams) =>
  qb
    .update(charges)
    .set(keepUnlessSet(changes))
    .where(eq(charges.id, param(chargeId)))
    .returning();

export const updateCharges = (
  chargeIds: readonly (string | null | void)[],
  changes: Omit<IUpdateChargeParams, 'chargeId'>,
) =>
  qb
    .update(charges)
    .set(keepUnlessSet(changes))
    .where(inArray(charges.id, chargeIds as string[]))
    .returning();

/**
 * Per-charge description and type, one statement for the whole list. The three arrays are read
 * position by position; a NULL entry keeps that charge's stored value (`pg` sends a JS null element
 * as SQL NULL).
 */
export function updateChargesDescriptionAndType(params: {
  chargeIds: string[];
  userDescriptions: Array<string | null>;
  types: Array<charge_type | null>;
}) {
  const updates = sql`unnest(
    ${sql.param(params.chargeIds)}::uuid[],
    ${sql.param(params.userDescriptions)}::text[],
    ${sql.param(params.types)}::accounter_schema.charge_type[]
  ) AS u(id, user_description, type)`;
  return qb
    .update(charges)
    .set({
      user_description: sql`COALESCE(u.user_description, ${charges.user_description})`,
      type: sql`COALESCE(u.type, ${charges.type})`,
    })
    .from(updates)
    .where(sql`${charges.id} = u.id`)
    .returning(getColumns(charges));
}

export const updateAccountantApproval = (params: IUpdateAccountantApprovalParams) =>
  qb
    .update(charges)
    .set({ accountant_status: param(params.accountantStatus) })
    .where(eq(charges.id, param(params.chargeId)))
    .returning();

/** Every column is sent, a missing value as NULL, as the hand-written INSERT did. */
export const insertCharge = (params: IGenerateChargeParams) =>
  qb
    .insert(charges)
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
    .returning();

export const deleteCharges = (chargeIds: string[]) =>
  qb.delete(charges).where(inArray(charges.id, chargeIds));
