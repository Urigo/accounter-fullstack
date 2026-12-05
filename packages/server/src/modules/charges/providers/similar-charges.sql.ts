import { sql, type Literal } from '@sequelize/core';
import {
  businessesByCharge,
  cte,
  documentsByCharge,
  ledgerByCharge,
  tagsByCharge,
  transactionsByCharge,
} from './charge-aggregates.sql.js';
import type { IGetSimilarChargesParams } from './charges.models.js';

/**
 * The owner's charges with the same counterparty as the one being categorized (its main business,
 * or exactly the same set of businesses), optionally only those still missing tags or a
 * description, or whose tags / description differ from the given ones. Newest first.
 */
export function similarChargesQuery(params: IGetSimilarChargesParams): Literal {
  const ctes = [
    cte(
      'owner_charges',
      sql`SELECT c.* FROM accounter_schema.charges c WHERE c.owner_id = ${params.ownerId ?? null}`,
    ),
    cte('transactions_by_charge', transactionsByCharge('owner_charges')),
    cte('documents_by_charge', documentsByCharge('owner_charges')),
    cte('businesses_by_charge', businessesByCharge('owner_charges', { withMiscExpenses: false })),
    cte('tags_by_charge', tagsByCharge('owner_charges')),
    cte('ledger_by_charge', ledgerByCharge('owner_charges')),
  ];
  const { tagsDifferentThan, descriptionDifferentThan } = params;
  const predicates = [
    params.withMissingTags === true && sql`tgc.tags_array IS NULL`,
    params.withMissingDescription === true && sql`c.user_description IS NULL`,
    tagsDifferentThan != null &&
      sql`NOT ((tgc.tags_array @> ${tagsDifferentThan}) AND (tgc.tags_array <@ ${tagsDifferentThan}))`,
    descriptionDifferentThan != null &&
      sql`c.user_description IS DISTINCT FROM ${descriptionDifferentThan}`,
    sql`(b.id IS NOT NULL AND b.id = ${params.businessId ?? null})
      OR (
        bbc.business_array IS NOT NULL
        AND bbc.business_array @> ${params.businessArray ?? null}
        AND bbc.business_array <@ ${params.businessArray ?? null}
      )`,
  ].filter((predicate): predicate is Literal => !!predicate);

  return sql`
    WITH ${sql.join(ctes, ',\n')}
    SELECT c.*
    FROM owner_charges c
    LEFT JOIN transactions_by_charge tbc ON tbc.charge_id = c.id
    LEFT JOIN documents_by_charge dbc ON dbc.charge_id = c.id
    LEFT JOIN businesses_by_charge bbc ON bbc.charge_id = c.id
    LEFT JOIN accounter_schema.businesses b
      ON b.id = bbc.filtered_business_array[1]
      AND array_length(bbc.filtered_business_array, 1) = 1
    LEFT JOIN tags_by_charge tgc ON tgc.charge_id = c.id
    LEFT JOIN ledger_by_charge lbc ON lbc.charge_id = c.id
    WHERE ${sql.join(
      predicates.map(predicate => sql`(${predicate})`),
      ' AND ',
    )}
    ORDER BY (
      COALESCE(
        COALESCE(dbc.min_event_date, dbc.min_any_event_date),
        tbc.min_debit_date,
        tbc.min_event_date,
        lbc.min_value_date,
        lbc.min_invoice_date
      ),
      COALESCE(tbc.min_event_date, COALESCE(dbc.min_event_date, dbc.min_any_event_date)),
      c.id
    ) DESC`;
}
