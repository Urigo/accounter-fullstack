import { sql } from 'kysely';
import {
  businessesByCharge,
  documentsByCharge,
  ledgerByCharge,
  tagsByCharge,
  transactionsByCharge,
} from './charges-by-filters.query.js';
import { chargesDb } from './charges.entities.js';

export interface SimilarChargesFilters {
  ownerId?: string | null | void;
  businessId?: string | null | void;
  businessArray?: string[] | null | void;
  withMissingTags?: boolean | null | void;
  withMissingDescription?: boolean | null | void;
  tagsDifferentThan?: string[] | null | void;
  descriptionDifferentThan?: string | null | void;
}

/**
 * The owner's charges with the same counterparty (the same main business, or the same set of
 * businesses), newest first. It reuses the aggregate CTEs of the charges list over the owner's
 * charges; it reads only their dates, businesses and tags.
 */
export function similarChargesQuery(p: SimilarChargesFilters) {
  return (
    chargesDb
      .with('filtered_charges', qc =>
        qc
          .selectFrom('charges as c')
          .selectAll('c')
          .where(sql<boolean>`c.owner_id = ${p.ownerId ?? null}`),
      )
      .with('transactions_by_charge', transactionsByCharge)
      .with('documents_by_charge', documentsByCharge)
      .with('businesses_by_charge', qc => businessesByCharge(qc, { miscExpenses: false }))
      .with('tags_by_charge', tagsByCharge)
      .with('ledger_by_charge', ledgerByCharge)
      .selectFrom('filtered_charges as c')
      .leftJoin('transactions_by_charge as tbc', 'tbc.charge_id', 'c.id')
      .leftJoin('documents_by_charge as dbc', 'dbc.charge_id', 'c.id')
      .leftJoin('businesses_by_charge as bbc', 'bbc.charge_id', 'c.id')
      .leftJoin('businesses as b', join =>
        join
          .on(sql<boolean>`b.id = bbc.filtered_business_array[1]`)
          .on(sql<boolean>`array_length(bbc.filtered_business_array, 1) = 1`),
      )
      .leftJoin('tags_by_charge as tgc', 'tgc.charge_id', 'c.id')
      .leftJoin('ledger_by_charge as lbc', 'lbc.charge_id', 'c.id')
      .selectAll('c')
      .$if(!!p.withMissingTags, qb => qb.where('tgc.tags_array', 'is', null))
      .$if(!!p.withMissingDescription, qb => qb.where('c.user_description', 'is', null))
      .$if(p.tagsDifferentThan != null, qb =>
        qb.where(
          sql<boolean>`NOT ((tgc.tags_array @> ${p.tagsDifferentThan}::UUID[])
          AND (tgc.tags_array <@ ${p.tagsDifferentThan}::UUID[]))`,
        ),
      )
      .$if(p.descriptionDifferentThan != null, qb =>
        qb.where(sql<boolean>`c.user_description IS DISTINCT FROM ${p.descriptionDifferentThan}`),
      )
      // Kysely ANDs a raw predicate in as written, without parentheses, so the OR needs its own.
      .where(
        sql<boolean>`(
        (b.id IS NOT NULL AND b.id = ${p.businessId ?? null})
        OR (
          bbc.business_array IS NOT NULL
          AND bbc.business_array @> ${p.businessArray ?? null}::UUID[]
          AND bbc.business_array <@ ${p.businessArray ?? null}::UUID[]
        )
      )`,
      )
      .orderBy(
        sql`(
        COALESCE(
          COALESCE(dbc.min_event_date, dbc.min_any_event_date),
          tbc.min_debit_date,
          tbc.min_event_date,
          lbc.min_value_date,
          lbc.min_invoice_date
        ),
        COALESCE(tbc.min_event_date, COALESCE(dbc.min_event_date, dbc.min_any_event_date)),
        c.id
      )`,
        'desc',
      )
  );
}
