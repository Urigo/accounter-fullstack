import { sql } from 'kysely';
import { firstElement, kysely } from '../../../shared/kysely/index.js';
import type { charge_type, IGetSimilarChargesParams, IUpdateChargeParams } from '../types.js';
import {
  businessesByCharge,
  documentsByCharge,
  ledgerByCharge,
  tagsByCharge,
  transactionsByCharge,
} from './charge-aggregates.query.js';

/** Charges with an empty description or no tags (a charge with neither appears once per tag). */
export function chargesByMissingRequiredInfoQuery() {
  return kysely
    .selectFrom('accounter_schema.charges as c')
    .leftJoin('accounter_schema.charge_tags as t', 't.charge_id', 'c.id')
    .selectAll('c')
    .where(eb => eb.or([eb('c.user_description', 'is', null), eb('t.tag_id', 'is', null)]));
}

/** The fields of a charge an update can set; a null value keeps the stored one. */
export function chargeUpdate(params: Omit<IUpdateChargeParams, 'chargeId'>) {
  return kysely.updateTable('accounter_schema.charges').set(eb => ({
    user_description: eb.fn.coalesce(eb.val(params.userDescription ?? null), 'user_description'),
    type: eb.fn.coalesce(eb.val(params.type ?? null), 'type'),
    invoice_payment_currency_diff: eb.fn.coalesce(
      eb.val(params.isInvoicePaymentDifferentCurrency ?? null),
      'invoice_payment_currency_diff',
    ),
    accountant_status: eb.fn.coalesce(eb.val(params.accountantStatus ?? null), 'accountant_status'),
    tax_category_id: eb.fn.coalesce(eb.val(params.taxCategoryId ?? null), 'tax_category_id'),
    optional_vat: eb.fn.coalesce(eb.val(params.optionalVAT ?? null), 'optional_vat'),
    documents_optional_flag: eb.fn.coalesce(
      eb.val(params.optionalDocuments ?? null),
      'documents_optional_flag',
    ),
    is_property: eb.fn.coalesce(eb.val(params.isProperty ?? null), 'is_property'),
  }));
}

/**
 * Charges like a given one: the same main counterparty, or the very same set of businesses, with
 * the optional tag and description conditions. Most recent first.
 */
export function similarChargesQuery(params: IGetSimilarChargesParams) {
  const { withMissingTags, withMissingDescription, tagsDifferentThan, descriptionDifferentThan } =
    params;
  return kysely
    .with('filtered_charges', db =>
      db
        .selectFrom('accounter_schema.charges as c')
        .selectAll('c')
        .where('c.owner_id', '=', params.ownerId ?? null),
    )
    .with('transactions_by_charge', transactionsByCharge)
    .with('documents_by_charge', documentsByCharge)
    .with('businesses_by_charge', db => businessesByCharge(db, { includeMiscExpenses: false }))
    .with('tags_by_charge', tagsByCharge)
    .with('ledger_by_charge', ledgerByCharge)
    .selectFrom('filtered_charges as c')
    .leftJoin('transactions_by_charge as tbc', 'tbc.charge_id', 'c.id')
    .leftJoin('documents_by_charge as dbc', 'dbc.charge_id', 'c.id')
    .leftJoin('businesses_by_charge as bbc', 'bbc.charge_id', 'c.id')
    .leftJoin('accounter_schema.businesses as b', join =>
      join.on(eb =>
        eb.and([
          eb('b.id', '=', firstElement(eb.ref('bbc.filtered_business_array'))),
          eb(eb.fn('array_length', ['bbc.filtered_business_array', eb.lit(1)]), '=', eb.lit(1)),
        ]),
      ),
    )
    .leftJoin('tags_by_charge as tgc', 'tgc.charge_id', 'c.id')
    .leftJoin('ledger_by_charge as lbc', 'lbc.charge_id', 'c.id')
    .selectAll('c')
    .$if(withMissingTags === true, q => q.where('tgc.tags_array', 'is', null))
    .$if(withMissingDescription === true, q => q.where('c.user_description', 'is', null))
    .$if(tagsDifferentThan != null, q =>
      q.where(eb => {
        const tags = eb.cast<string[]>(eb.val(tagsDifferentThan), sql`UUID[]`);
        return eb.not(eb.and([eb('tgc.tags_array', '@>', tags), eb('tgc.tags_array', '<@', tags)]));
      }),
    )
    .$if(descriptionDifferentThan != null, q =>
      q.where(eb =>
        eb(
          'c.user_description',
          'is distinct from',
          eb.cast<string>(eb.val(descriptionDifferentThan), 'text'),
        ),
      ),
    )
    .where(eb =>
      eb.or([
        eb.and([eb('b.id', 'is not', null), eb('b.id', '=', params.businessId ?? null)]),
        eb.and([
          eb('bbc.business_array', 'is not', null),
          eb('bbc.business_array', '@>', eb.val(params.businessArray ?? null)),
          eb('bbc.business_array', '<@', eb.val(params.businessArray ?? null)),
        ]),
      ]),
    )
    .orderBy(
      eb =>
        eb.refTuple(
          eb.fn.coalesce(
            eb.fn.coalesce('dbc.min_event_date', 'dbc.min_any_event_date'),
            'tbc.min_debit_date',
            'tbc.min_event_date',
            'lbc.min_value_date',
            'lbc.min_invoice_date',
          ),
          eb.fn.coalesce(
            'tbc.min_event_date',
            eb.fn.coalesce('dbc.min_event_date', 'dbc.min_any_event_date'),
          ),
          'c.id',
        ),
      'desc',
    );
}

/**
 * Sets each listed charge's own description and/or type from parallel arrays, in one statement:
 * the arrays are read position by position, and a NULL entry is exactly the "keep this field" the
 * COALESCE reads.
 */
export function chargesDescriptionAndTypeUpdate(params: {
  chargeIds: string[];
  userDescriptions: Array<string | null>;
  types: Array<charge_type | null>;
}) {
  const updates = sql<{
    id: string;
    user_description: string | null;
    type: charge_type | null;
  }>`unnest(${params.chargeIds}::uuid[], ${params.userDescriptions}::text[], ${params.types}::accounter_schema.charge_type[])`.as<'u'>(
    sql`u(id, user_description, type)`,
  );
  return kysely
    .updateTable('accounter_schema.charges as c')
    .from(updates)
    .set(eb => ({
      user_description: eb.fn.coalesce('u.user_description', 'c.user_description'),
      type: eb.fn.coalesce('u.type', 'c.type'),
    }))
    .whereRef('c.id', '=', 'u.id')
    .returningAll('c');
}
