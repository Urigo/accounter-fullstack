import { sql, type FragmentSqlToken } from 'slonik';
import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * The admin context moves onto the admin business (#5229, step 2 of 3).
 *
 * A tenant's settings (its authorities, tax categories, financial-account businesses, locality,
 * ledger lock, securities context) lived in `user_context`, one row per owner, beside the
 * `businesses_admin` row of the same business. They become columns of `businesses_admin`, and
 * `user_context` is left in place, unread and unwritten, for step 3 to drop.
 *
 * - Every column moves, with its default and its foreign key, apart from `owner_id` (the admin
 *   business's own `id`) and the deprecated `foreign_securities_business_id` and
 *   `foreign_securities_fees_category_id` (#4676): `securities_context` superseded them and nothing
 *   reads them.
 * - The settings `user_context` required (NOT NULL without a default) are nullable on
 *   `businesses_admin`, since an admin business may have no context yet. The CHECK
 *   `businesses_admin_admin_context_complete` keeps what NOT NULL guaranteed: a business has all
 *   of them or none. `default_tax_category_id IS NOT NULL` is what "has an admin context" means.
 * - `locality` joins those required settings instead of defaulting to `'ISR'` as it did: a default
 *   would point every existing admin business at a country row that a fresh database has not
 *   seeded yet.
 * - An owner with a `user_context` row and no `businesses_admin` row gets one first, as in step 1.
 * - `documents_allocation_status`, `charges_missing_info` and the Payoneer insert trigger read the
 *   settings from `businesses_admin` from now on, still only for a business that has an admin
 *   context.
 *
 * The migrator runs forward only. Rolling back the code needs nothing from the database:
 * `user_context` still holds the settings as they were when this ran. To roll back the schema too,
 * first copy any setting changed since then back to `user_context`, then run again the function
 * bodies of `2026-12-13T12-00-00.documents-allocation-status-function` and
 * `2026-12-03T12-00-00.add-payoneer-transactions`, then:
 * ```sql
 * ALTER TABLE accounter_schema.businesses_admin
 *   DROP CONSTRAINT IF EXISTS businesses_admin_admin_context_complete,
 *   DROP CONSTRAINT IF EXISTS businesses_admin_securities_context_is_object;
 * -- and DROP COLUMN IF EXISTS for each column in ADMIN_CONTEXT_COLUMNS below
 * COMMENT ON TABLE accounter_schema.user_context IS NULL;
 * ```
 */

type AdminContextColumn = {
  name: string;
  definition: FragmentSqlToken;
  /** NOT NULL without a default on `user_context`: all set or none (see the CHECK above) */
  required?: true;
};

const businessId = (name: string, required?: true): AdminContextColumn => ({
  name,
  definition: sql.fragment`UUID REFERENCES accounter_schema.businesses (id)`,
  required,
});

const taxCategoryId = (name: string, required?: true): AdminContextColumn => ({
  name,
  definition: sql.fragment`UUID REFERENCES accounter_schema.tax_categories (id)`,
  required,
});

/** In the order of `user_context`, without `owner_id` and the deprecated `foreign_securities_*` */
export const ADMIN_CONTEXT_COLUMNS: AdminContextColumn[] = [
  {
    name: 'default_local_currency',
    definition: sql.fragment`accounter_schema.currency NOT NULL DEFAULT 'ILS'`,
  },
  {
    name: 'default_fiat_currency_for_crypto_conversions',
    definition: sql.fragment`accounter_schema.currency NOT NULL DEFAULT 'USD'`,
  },
  taxCategoryId('default_tax_category_id', true),
  businessId('vat_business_id', true),
  taxCategoryId('input_vat_tax_category_id', true),
  taxCategoryId('output_vat_tax_category_id', true),
  businessId('tax_business_id', true),
  taxCategoryId('tax_expenses_tax_category_id', true),
  businessId('social_security_business_id', true),
  taxCategoryId('exchange_rate_tax_category_id', true),
  taxCategoryId('income_exchange_rate_tax_category_id', true),
  taxCategoryId('exchange_rate_revaluation_tax_category_id', true),
  taxCategoryId('fee_tax_category_id', true),
  taxCategoryId('general_fee_tax_category_id', true),
  taxCategoryId('fine_tax_category_id', true),
  taxCategoryId('untaxable_gifts_tax_category_id', true),
  taxCategoryId('balance_cancellation_tax_category_id', true),
  taxCategoryId('development_foreign_tax_category_id', true),
  taxCategoryId('development_local_tax_category_id', true),
  taxCategoryId('accumulated_depreciation_tax_category_id'),
  taxCategoryId('rnd_depreciation_expenses_tax_category_id'),
  taxCategoryId('gnm_depreciation_expenses_tax_category_id'),
  taxCategoryId('marketing_depreciation_expenses_tax_category_id'),
  taxCategoryId('bank_deposit_interest_income_tax_category_id'),
  taxCategoryId('business_trip_tax_category_id'),
  {
    name: 'business_trip_tag_id',
    definition: sql.fragment`UUID REFERENCES accounter_schema.tags (id)`,
  },
  taxCategoryId('expenses_to_pay_tax_category_id', true),
  taxCategoryId('expenses_in_advance_tax_category_id', true),
  taxCategoryId('income_to_collect_tax_category_id', true),
  taxCategoryId('income_in_advance_tax_category_id'),
  taxCategoryId('zkufot_expenses_tax_category_id'),
  taxCategoryId('zkufot_income_tax_category_id'),
  taxCategoryId('social_security_expenses_tax_category_id'),
  taxCategoryId('salary_expenses_tax_category_id'),
  taxCategoryId('training_fund_expenses_tax_category_id'),
  taxCategoryId('pension_fund_expenses_tax_category_id'),
  taxCategoryId('compensation_fund_expenses_tax_category_id'),
  businessId('batched_employees_business_id'),
  businessId('batched_funds_business_id'),
  businessId('tax_deductions_business_id'),
  taxCategoryId('recovery_reserve_expenses_tax_category_id'),
  taxCategoryId('recovery_reserve_tax_category_id'),
  taxCategoryId('vacation_reserve_expenses_tax_category_id'),
  taxCategoryId('vacation_reserve_tax_category_id'),
  businessId('poalim_business_id'),
  businessId('discount_business_id'),
  businessId('isracard_business_id'),
  businessId('amex_business_id'),
  businessId('cal_business_id'),
  businessId('etana_business_id'),
  businessId('kraken_business_id'),
  businessId('etherscan_business_id'),
  businessId('swift_business_id'),
  businessId('bank_deposit_business_id'),
  businessId('dividend_withholding_tax_business_id'),
  taxCategoryId('dividend_tax_category_id'),
  taxCategoryId('salary_excess_expenses_tax_category_id', true),
  { name: 'ledger_lock', definition: sql.fragment`DATE` },
  {
    name: 'locality',
    definition: sql.fragment`VARCHAR REFERENCES accounter_schema.countries (code)`,
    required: true,
  },
  taxCategoryId('property_output_vat_tax_category_id'),
  { name: 'initial_accounter_year', definition: sql.fragment`SMALLINT` },
  businessId('otsar_hahayal_business_id'),
  businessId('otsar_hahayal_credit_card_business_id'),
  { name: 'securities_context', definition: sql.fragment`JSONB NOT NULL DEFAULT '{}'::jsonb` },
  taxCategoryId('bank_deposit_withholding_tax_category_id'),
  taxCategoryId('depreciation_disposal_gain_tax_category_id'),
  taxCategoryId('depreciation_disposal_loss_tax_category_id'),
  taxCategoryId('depreciation_correction_tax_category_id'),
  businessId('payoneer_business_id'),
];

// migration-conflict-allow: accounter_schema.documents_allocation_status because it reads the admin context from businesses_admin now, with the rest of its body unchanged
// migration-conflict-allow: accounter_schema.charges_missing_info because it reads the admin context from businesses_admin now, with the rest of its body unchanged
// migration-conflict-allow: accounter_schema.insert_payoneer_transaction_handler because it reads the Payoneer business from businesses_admin now, with the rest of its body unchanged

const column = (name: string) => sql.identifier([name]);

export default {
  name: '2026-12-14T12-00-00.admin-context-on-businesses-admin.sql',
  run: async ({ connection }) => {
    // The data steps run with no tenant session, so FORCE RLS would hide every row from them.
    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.businesses_admin NO FORCE ROW LEVEL SECURITY
    `);
    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.user_context NO FORCE ROW LEVEL SECURITY
    `);

    const addedAdminBusinesses = await connection.query(sql.unsafe`
      INSERT INTO accounter_schema.businesses_admin (id, owner_id)
      SELECT uc.owner_id, uc.owner_id
      FROM accounter_schema.user_context uc
      ON CONFLICT (id) DO NOTHING
    `);
    if (addedAdminBusinesses.rowCount > 0) {
      console.log(
        `Added a businesses_admin row for ${addedAdminBusinesses.rowCount} owner(s) that had only a user_context row.`,
      );
    }

    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.businesses_admin
        ${sql.join(
          ADMIN_CONTEXT_COLUMNS.map(
            c => sql.fragment`ADD COLUMN IF NOT EXISTS ${column(c.name)} ${c.definition}`,
          ),
          sql.fragment`, `,
        )}
    `);

    const copied = await connection.query(sql.unsafe`
      UPDATE accounter_schema.businesses_admin ba
      SET ${sql.join(
        ADMIN_CONTEXT_COLUMNS.map(c => sql.fragment`${column(c.name)} = uc.${column(c.name)}`),
        sql.fragment`, `,
      )}
      FROM accounter_schema.user_context uc
      WHERE uc.owner_id = ba.id
    `);
    console.log(`Copied the admin context of ${copied.rowCount} business(es) to businesses_admin.`);

    const required = ADMIN_CONTEXT_COLUMNS.filter(c => c.required).map(c => column(c.name));
    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.businesses_admin
        DROP CONSTRAINT IF EXISTS businesses_admin_admin_context_complete,
        ADD CONSTRAINT businesses_admin_admin_context_complete
          CHECK (
            num_nonnulls(${sql.join(required, sql.fragment`, `)}) = 0
            OR num_nulls(${sql.join(required, sql.fragment`, `)}) = 0
          ),
        DROP CONSTRAINT IF EXISTS businesses_admin_securities_context_is_object,
        ADD CONSTRAINT businesses_admin_securities_context_is_object
          CHECK (jsonb_typeof(securities_context) = 'object')
    `);

    await connection.query(sql.unsafe`
      COMMENT ON COLUMN accounter_schema.businesses_admin.default_tax_category_id IS
        'Set exactly when the business has an admin context: the settings that context requires are all set or all empty (CHECK businesses_admin_admin_context_complete).'
    `);
    await connection.query(sql.unsafe`
      COMMENT ON TABLE accounter_schema.user_context IS
        'Deprecated: superseded by the admin context columns of businesses_admin (#5229), and no longer read or written. To be dropped.'
    `);

    // As in `2026-12-13T12-00-00.documents-allocation-status-function`, the latest definition of
    // both functions, reading the settings from businesses_admin. Joined only where the business
    // has an admin context, as user_context was.
    await connection.query(sql.unsafe`
    CREATE OR REPLACE FUNCTION accounter_schema.documents_allocation_status(document_ids UUID[])
    RETURNS TABLE (document_id UUID, status TEXT)
    LANGUAGE sql
    STABLE
    SECURITY INVOKER
    SET plan_cache_mode = force_custom_plan
    BEGIN ATOMIC
      SELECT
        d.id,
        CASE
          WHEN d.type NOT IN ('INVOICE', 'INVOICE_RECEIPT') OR COALESCE(d.vat_amount, 0) = 0
            THEN 'NOT_REQUIRED'
          WHEN d.date IS NULL OR COALESCE(d.total_amount, 0) = 0 OR d.currency_code IS NULL
            THEN 'INCOMPLETE'
          WHEN d.date < '2025-01-01' THEN 'NOT_REQUIRED'
          WHEN COALESCE(d.allocation_number, '') <> '' THEN 'PRESENT'
          WHEN amount.local_amount IS NULL THEN 'NO_RATE'
          WHEN amount.local_amount < CASE
              WHEN d.date < '2026-01-01' THEN 20000
              WHEN d.date < '2026-06-01' THEN 10000
              ELSE 5000
            END
            THEN 'NOT_REQUIRED'
          ELSE 'MISSING'
        END
      FROM accounter_schema.documents d
      JOIN accounter_schema.businesses_admin ac
        ON ac.id = d.owner_id AND ac.default_tax_category_id IS NOT NULL
      -- the latest rates on or before the document's date, read only when the amount needs them
      LEFT JOIN LATERAL (
        SELECT er.*
        FROM accounter_schema.exchange_rates er
        WHERE d.currency_code IS DISTINCT FROM ac.default_local_currency
          AND d.date >= '2025-01-01'
          AND COALESCE(d.allocation_number, '') = ''
          AND er.exchange_date <= d.date
        ORDER BY er.exchange_date DESC
        LIMIT 1
      ) er ON TRUE
      CROSS JOIN LATERAL (
        SELECT (abs(d.total_amount) - abs(d.vat_amount)) * CASE
            WHEN d.currency_code = ac.default_local_currency THEN 1
            ELSE CASE d.currency_code
              WHEN 'USD' THEN er.usd
              WHEN 'EUR' THEN er.eur
              WHEN 'GBP' THEN er.gbp
              WHEN 'CAD' THEN er.cad
              WHEN 'JPY' THEN er.jpy
              WHEN 'AUD' THEN er.aud
              WHEN 'SEK' THEN er.sek
            END::DOUBLE PRECISION
          END AS local_amount
      ) amount
      WHERE d.id = ANY (document_ids);
    END;

    COMMENT ON FUNCTION accounter_schema.documents_allocation_status(UUID[]) IS
      'Whether each of the given invoices needs an allocation number and has one: NOT_REQUIRED, PRESENT, MISSING, INCOMPLETE (no date, amount or currency to tell) or NO_RATE (no exchange rate to convert its amount at). The one definition of the rule: ledger generation, document validation and charges_missing_info read it';

    CREATE OR REPLACE FUNCTION accounter_schema.charges_missing_info(
      charge_ids UUID[],
      dividend_payment_business_ids UUID[] DEFAULT '{}'
    )
    RETURNS TABLE (charge_id UUID, missing_info TEXT[])
    LANGUAGE sql
    STABLE
    SECURITY INVOKER
    SET plan_cache_mode = force_custom_plan
    BEGIN ATOMIC
      WITH
      mi_charges AS MATERIALIZED (
        SELECT c.*
        FROM accounter_schema.charges c
        WHERE c.id = ANY (charge_ids)
      ),

      -- Whether each document of the charges needs an allocation number and has one; see
      -- documents_allocation_status
      mi_allocation AS (
        SELECT s.document_id, s.status
        FROM accounter_schema.documents_allocation_status(ARRAY(
          SELECT d.id
          FROM accounter_schema.documents d
          JOIN mi_charges c ON c.id = d.charge_id
        )) s
      ),

      -- Transactions: how many, whether one lacks a counterparty or a debit date, and how many
      -- accounts they come from (more than one makes an internal transfer)
      mi_transactions AS (
        SELECT
          t.charge_id,
          count(*) AS transactions_count,
          bool_or(
            t.business_id IS NULL OR COALESCE(t.debit_date_override, t.debit_date) IS NULL
          ) AS invalid_transactions,
          count(DISTINCT t.account_id) AS accounts_count
        FROM accounter_schema.transactions t
        JOIN mi_charges c ON c.id = t.charge_id
        GROUP BY t.charge_id
      ),

      -- Every business a charge touches, other than its owner: transaction counterparties, both
      -- sides of its documents, ledger and misc-expense entities. main_ids leaves out fees, which
      -- the ledger and misc expenses count as.
      mi_businesses AS (
        SELECT
          touched.charge_id,
          array_remove(array_agg(DISTINCT touched.business_id), touched.owner_id) AS all_ids,
          array_remove(
            COALESCE(
              array_agg(DISTINCT touched.business_id) FILTER (WHERE touched.is_fee IS NOT TRUE),
              '{}'::UUID[]
            ),
            touched.owner_id
          ) AS main_ids
        FROM (
          SELECT t.charge_id, c.owner_id, t.business_id, t.is_fee
          FROM accounter_schema.transactions t
          JOIN mi_charges c ON c.id = t.charge_id
          UNION
          SELECT d.charge_id, c.owner_id, unnest(ARRAY[d.creditor_id, d.debtor_id]), FALSE
          FROM accounter_schema.documents d
          JOIN mi_charges c ON c.id = d.charge_id
          UNION
          SELECT
            lr.charge_id,
            c.owner_id,
            unnest(ARRAY[lr.credit_entity1, lr.credit_entity2, lr.debit_entity1, lr.debit_entity2]),
            TRUE
          FROM accounter_schema.ledger_records lr
          JOIN mi_charges c ON c.id = lr.charge_id
          UNION
          SELECT me.charge_id, c.owner_id, unnest(ARRAY[me.creditor_id, me.debtor_id]), TRUE
          FROM accounter_schema.misc_expenses me
          JOIN mi_charges c ON c.id = me.charge_id
        ) touched (charge_id, owner_id, business_id, is_fee)
        WHERE touched.business_id IS NOT NULL
        GROUP BY touched.charge_id, touched.owner_id
      ),

      -- The securities businesses of the tenant
      mi_security_businesses AS (
        SELECT bs.id FROM accounter_schema.businesses_securities bs
      ),

      -- Whether a charge books securities executions directly, and the securities of those it does
      -- when it is a securities charge (by Poalim key, else by ISIN)
      mi_executions AS (
        SELECT
          cse.charge_id,
          array_remove(
            array_agg(DISTINCT COALESCE(by_key.business_id, by_isin.business_id)),
            NULL
          ) AS linked_business_ids
        FROM accounter_schema.charges_securities_executions cse
        JOIN mi_charges c ON c.id = cse.charge_id
        LEFT JOIN accounter_schema.poalim_securities_transactions pst
          ON pst.id = cse.execution_id
          AND pst.owner_id = c.owner_id
          AND c.type = 'FOREIGN_SECURITIES'
        LEFT JOIN accounter_schema.security_identifiers by_key
          ON by_key.owner_id = c.owner_id
          AND by_key.identifier_type = 'POALIM_SECURITY_KEY'
          AND by_key.identifier_value = pst.security
        LEFT JOIN accounter_schema.security_identifiers by_isin
          ON by_key.business_id IS NULL
          AND by_isin.owner_id = c.owner_id
          AND by_isin.identifier_type = 'ISIN'
          AND by_isin.identifier_value = NULLIF(pst.isin, '')
        GROUP BY cse.charge_id
      ),

      -- The securities whose trades in a charge net to zero in every currency
      mi_offsetting AS (
        SELECT offsetting.charge_id, array_agg(offsetting.business_id) AS business_ids
        FROM (
          SELECT nets.charge_id, nets.business_id
          FROM (
            SELECT t.charge_id, t.business_id, round(sum(t.amount)::NUMERIC, 2) AS net
            FROM accounter_schema.transactions t
            JOIN mi_charges c ON c.id = t.charge_id
            JOIN mi_security_businesses sb ON sb.id = t.business_id
            WHERE t.is_fee IS NOT TRUE
            GROUP BY t.charge_id, t.business_id, t.currency
          ) nets
          GROUP BY nets.charge_id, nets.business_id
          HAVING bool_and(nets.net = 0)
        ) offsetting
        GROUP BY offsetting.charge_id
      ),

      -- Documents: invoices and receipts, their VAT (signed from the side of the owner), whether
      -- one is incomplete, whether an invoice lacks the allocation number it needs, and whether
      -- they all total exactly zero
      mi_documents AS (
        SELECT
          d.charge_id,
          count(*) FILTER (WHERE d.type IN ('INVOICE', 'INVOICE_RECEIPT', 'CREDIT_INVOICE'))
            AS invoices_count,
          count(*) FILTER (WHERE d.type IN ('RECEIPT', 'INVOICE_RECEIPT')) AS receipts_count,
          COALESCE(
            sum(d.vat_amount::NUMERIC * CASE WHEN d.debtor_id = c.owner_id THEN -1 ELSE 1 END)
              FILTER (WHERE d.type IN ('INVOICE', 'INVOICE_RECEIPT', 'CREDIT_INVOICE')),
            sum(d.vat_amount::NUMERIC * CASE WHEN d.debtor_id = c.owner_id THEN -1 ELSE 1 END)
              FILTER (WHERE d.type IN ('RECEIPT', 'INVOICE_RECEIPT'))
          ) AS vat_amount,
          bool_or(NOT CASE
            WHEN d.type = 'UNPROCESSED' THEN FALSE
            WHEN d.type = 'OTHER' THEN TRUE
            ELSE d.debtor_id IS NOT NULL
              AND d.creditor_id IS NOT NULL
              AND d.date IS NOT NULL
              AND d.total_amount IS NOT NULL
              AND d.currency_code IS NOT NULL
              AND COALESCE(d.serial_number, '') <> ''
              AND d.charge_id IS NOT NULL
              AND (
                d.type NOT IN ('INVOICE', 'CREDIT_INVOICE', 'INVOICE_RECEIPT')
                OR d.vat_amount IS NOT NULL
              )
          END) AS has_invalid,
          -- an invoice that needs an allocation number and has none, lacks what tells whether it
          -- needs one, or has no rate to convert its amount at
          bool_or(alloc.status IN ('MISSING', 'INCOMPLETE', 'NO_RATE'))
            AS missing_allocation_number,
          bool_and(COALESCE(d.total_amount = 0, FALSE)) AS all_zero_amount
        FROM accounter_schema.documents d
        JOIN mi_charges c ON c.id = d.charge_id
        LEFT JOIN mi_allocation alloc ON alloc.document_id = d.id
        GROUP BY d.charge_id
      ),

      -- What each entity nets to in the stored ledger of a charge, in local currency
      mi_ledger_nets AS (
        SELECT lr.charge_id, side.entity_id, sum(side.amount) AS net
        FROM accounter_schema.ledger_records lr
        JOIN mi_charges c ON c.id = lr.charge_id
        CROSS JOIN LATERAL (VALUES
          (lr.debit_entity1, lr.debit_local_amount1::NUMERIC),
          (lr.debit_entity2, lr.debit_local_amount2::NUMERIC),
          (lr.credit_entity1, -(lr.credit_local_amount1::NUMERIC)),
          (lr.credit_entity2, -(lr.credit_local_amount2::NUMERIC))
        ) side (entity_id, amount)
        WHERE side.entity_id IS NOT NULL
        GROUP BY lr.charge_id, side.entity_id
      ),

      mi_tagged AS (
        SELECT DISTINCT ct.charge_id
        FROM accounter_schema.charge_tags ct
        JOIN mi_charges c ON c.id = ct.charge_id
      ),

      mi_business_trips AS (
        SELECT DISTINCT btc.charge_id
        FROM accounter_schema.business_trip_charges btc
        JOIN mi_charges c ON c.id = btc.charge_id
      )

      SELECT
        c.id AS charge_id,
        array_remove(ARRAY[
          CASE WHEN NOT r.business_is_fine THEN 'COUNTERPARTY' END,
          CASE WHEN NOT r.documents_are_fine THEN 'DOCUMENTS' END,
          CASE WHEN NOT r.transactions_are_fine THEN 'TRANSACTIONS' END,
          CASE WHEN NOT r.description_is_fine THEN 'DESCRIPTION' END,
          CASE WHEN NOT r.tags_are_fine THEN 'TAGS' END,
          CASE WHEN NOT r.vat_is_fine THEN 'VAT' END,
          CASE WHEN NOT r.tax_category_is_fine THEN 'TAX_CATEGORY' END
        ]::TEXT[], NULL) AS missing_info
      FROM mi_charges c
      JOIN accounter_schema.businesses_admin ac
        ON ac.id = c.owner_id AND ac.default_tax_category_id IS NOT NULL
      LEFT JOIN mi_transactions tx ON tx.charge_id = c.id
      LEFT JOIN mi_businesses mb ON mb.charge_id = c.id
      LEFT JOIN mi_executions mx ON mx.charge_id = c.id
      LEFT JOIN mi_offsetting mo ON mo.charge_id = c.id
      LEFT JOIN mi_documents md ON md.charge_id = c.id
      LEFT JOIN mi_tagged tagged ON tagged.charge_id = c.id
      LEFT JOIN mi_business_trips trip ON trip.charge_id = c.id
      -- the single candidate, when it is a business
      LEFT JOIN accounter_schema.businesses single
        ON cardinality(mb.main_ids) = 1 AND single.id = mb.main_ids[1]
      -- The candidates for main counterparty: the businesses other than fees, and the securities
      -- of executions the charge books directly
      CROSS JOIN LATERAL (
        SELECT
          COALESCE(mb.main_ids, '{}'::UUID[]) AS sql_main,
          COALESCE(mb.main_ids, '{}'::UUID[]) || ARRAY(
            SELECT unnest(COALESCE(mx.linked_business_ids, '{}'::UUID[]))
            EXCEPT
            SELECT unnest(COALESCE(mb.main_ids, '{}'::UUID[]))
          ) AS candidates,
          COALESCE(mb.all_ids, '{}'::UUID[]) || COALESCE(mx.linked_business_ids, '{}'::UUID[])
            AS all_business_ids,
          (SELECT COALESCE(array_agg(sb.id), '{}'::UUID[]) FROM mi_security_businesses sb)
            AS security_ids
        OFFSET 0
      ) cand
      -- When a security carries exposure, the securities that net to zero give way
      CROSS JOIN LATERAL (
        SELECT
          CASE WHEN cardinality(cand.candidates) > 1 AND kept && cand.security_ids
            THEN kept ELSE cand.candidates
          END AS main_ids
        FROM (
          SELECT ARRAY(
            SELECT u FROM unnest(cand.candidates) u
            WHERE NOT u = ANY (COALESCE(mo.business_ids, '{}'::UUID[]))
          ) AS kept
          OFFSET 0
        ) k
        OFFSET 0
      ) narrowed
      -- The main counterparty, and whether the charge validly spans several securities
      CROSS JOIN LATERAL (
        SELECT
          CASE
            WHEN cardinality(cand.candidates) > cardinality(cand.sql_main)
              THEN CASE WHEN cardinality(narrowed.main_ids) = 1 THEN narrowed.main_ids[1] END
            ELSE COALESCE(
              single.id,
              CASE WHEN cardinality(cand.sql_main) > 1 AND cardinality(narrowed.main_ids) = 1
                THEN narrowed.main_ids[1]
              END
            )
          END AS main_business_id,
          cardinality(narrowed.main_ids) > 1
            AND narrowed.main_ids <@ cand.security_ids AS spans_several_securities
        OFFSET 0
      ) biz
      -- The tax category: the charge's own, else that of its main counterparty
      LEFT JOIN accounter_schema.business_tax_category_match tcm
        ON tcm.business_id = biz.main_business_id AND tcm.owner_id = c.owner_id
      CROSS JOIN LATERAL (
        SELECT COALESCE(c.tax_category_id, tcm.tax_category_id) AS tax_category_id
        OFFSET 0
      ) tc
      -- The charge type: its own, else derived from its businesses and accounts
      CROSS JOIN LATERAL (
        SELECT COALESCE(c.type, CASE
          WHEN trip.charge_id IS NOT NULL THEN 'BUSINESS_TRIP'
          WHEN ac.bank_deposit_business_id IS NOT NULL
            AND (biz.main_business_id = ac.bank_deposit_business_id
                 OR ac.bank_deposit_business_id = ANY (cand.all_business_ids)) THEN 'BANK_DEPOSIT'
          WHEN biz.main_business_id = ANY (cand.security_ids)
            OR cand.all_business_ids && cand.security_ids
            OR lower(ac.securities_context ->> 'foreignSecuritiesBusinessId')
              = ANY ((cand.all_business_ids || biz.main_business_id)::TEXT[])
            THEN 'FOREIGN_SECURITIES'
          WHEN COALESCE(tx.accounts_count, 0) > 1 THEN 'INTERNAL'
          WHEN cand.all_business_ids && (
            ARRAY[ac.dividend_withholding_tax_business_id] || dividend_payment_business_ids
          ) THEN 'DIVIDEND'
          WHEN biz.main_business_id = ac.vat_business_id THEN 'VAT'
          WHEN biz.main_business_id = ANY (ARRAY[
            ac.isracard_business_id,
            ac.amex_business_id,
            ac.cal_business_id,
            ac.otsar_hahayal_credit_card_business_id
          ]) THEN 'CREDITCARD_BANK'
          ELSE 'COMMON'
        END::accounter_schema.charge_type) AS charge_type,
        COALESCE(tc.tax_category_id = ac.general_fee_tax_category_id, FALSE) AS is_general_fees
        OFFSET 0
      ) ct
      CROSS JOIN LATERAL (
        SELECT
          -- a securities charge can book executions with no cash leg (stock distributions)
          ct.charge_type = 'FOREIGN_SECURITIES' AND mx.charge_id IS NOT NULL
            AS books_security_executions,
          ct.charge_type = 'FOREIGN_SECURITIES' AND biz.spans_several_securities
            AS is_multi_security,
          ct.charge_type IN ('INTERNAL', 'PAYROLL', 'FINANCIAL') OR ct.is_general_fees
            AS business_not_required
        OFFSET 0
      ) req
      LEFT JOIN accounter_schema.businesses b
        ON NOT req.business_not_required AND b.id = biz.main_business_id
      LEFT JOIN mi_ledger_nets ledger
        ON ledger.charge_id = c.id AND ledger.entity_id = biz.main_business_id
      CROSS JOIN LATERAL (
        SELECT ct.charge_type NOT IN (
            'PAYROLL', 'INTERNAL', 'DIVIDEND', 'CONVERSION', 'VAT', 'CREDITCARD_BANK', 'FINANCIAL',
            'BUSINESS_TRIP', 'BANK_DEPOSIT', 'FOREIGN_SECURITIES'
          )
          AND NOT ct.is_general_fees
          AND b.no_invoices_required IS NOT TRUE
          AND c.documents_optional_flag IS NOT TRUE AS should_have_documents
        OFFSET 0
      ) sd
      CROSS JOIN LATERAL (
        SELECT
          req.business_not_required
            OR b.id IS NOT NULL
            OR (req.books_security_executions AND biz.main_business_id IS NULL)
            OR req.is_multi_security AS business_is_fine,
          NOT sd.should_have_documents
            OR (
              md.has_invalid IS NOT TRUE
              AND (
                COALESCE(md.invoices_count, 0) > 0
                OR (b.can_settle_with_receipt IS TRUE AND COALESCE(md.receipts_count, 0) > 0)
              )
              AND md.missing_allocation_number IS NOT TRUE
            ) AS documents_are_fine,
          ct.charge_type = 'FINANCIAL'
            -- documents that all total zero leave nothing to pay
            OR (COALESCE(tx.transactions_count, 0) = 0 AND md.all_zero_amount IS TRUE)
            -- a counterparty at zero in the stored ledger, in local currency, is settled without
            -- a transaction (paid from a prepaid balance, or an invoice cancelled by its credit
            -- note)
            OR (
              COALESCE(tx.transactions_count, 0) = 0
              AND COALESCE(abs(ledger.net) < 0.005, FALSE)
            )
            OR (
              (COALESCE(tx.transactions_count, 0) >= 1 OR req.books_security_executions)
              AND tx.invalid_transactions IS NOT TRUE
            ) AS transactions_are_fine,
          -- trimmed as String.prototype.trim does: whitespace and line terminators
          length(btrim(
            COALESCE(c.user_description, ''),
            (SELECT string_agg(chr(code), '') FROM unnest(
              ARRAY[9, 10, 11, 12, 13, 32, 160, 5760, 8232, 8233, 8239, 8287, 12288, 65279]
              || ARRAY(SELECT generate_series(8192, 8202))
            ) code)
          )) > 0 AS description_is_fine,
          tagged.charge_id IS NOT NULL AS tags_are_fine,
          NOT sd.should_have_documents
            OR ct.is_general_fees
            OR (
              md.vat_amount IS NOT NULL
              AND (
                c.optional_vat IS TRUE
                OR (b.id IS NOT NULL AND (
                  b.country IS DISTINCT FROM ac.locality
                  OR b.exempt_dealer IS TRUE
                  OR b.optional_vat IS TRUE
                ))
                OR md.vat_amount <> 0
              )
            ) AS vat_is_fine,
          ct.charge_type IN ('PAYROLL', 'INTERNAL', 'FOREIGN_SECURITIES')
            OR tc.tax_category_id IS NOT NULL AS tax_category_is_fine
        OFFSET 0
      ) r;
    END;

    COMMENT ON FUNCTION accounter_schema.charges_missing_info(UUID[], UUID[]) IS
      'What each of the given charges is missing (COUNTERPARTY, DOCUMENTS, TRANSACTIONS, DESCRIPTION, TAGS, VAT, TAX_CATEGORY), in that order; an empty array when nothing is. The one definition of the rule: the charge page and the charges list filter both read it';
    `);

    // As in `2026-12-03T12-00-00.add-payoneer-transactions`, reading the Payoneer business from
    // businesses_admin
    await connection.query(sql.unsafe`
    CREATE OR REPLACE FUNCTION accounter_schema.insert_payoneer_transaction_handler()
      RETURNS trigger LANGUAGE plpgsql AS
    $$
    DECLARE
        merged_id            UUID;
        account_id_var       UUID;
        owner_id_var         UUID;
        charge_id_var        UUID;
        fee_business_id_var  UUID;
        currency_var         accounter_schema.currency;
        local_timestamp_var  TIMESTAMP;
        description_var      TEXT;
    BEGIN
        -- 1. raw list record
        INSERT INTO accounter_schema.transactions_raw_list (payoneer_id)
        VALUES (NEW.id)
        RETURNING id INTO merged_id;

        -- 2. account + owner (the Payoneer account holder ID, within the uploading owner)
        SELECT id, owner
        INTO account_id_var, owner_id_var
        FROM accounter_schema.financial_accounts
        WHERE account_number = NEW.account_id
          AND type = 'BANK_ACCOUNT'
          AND owner = NEW.owner_id;

        IF account_id_var IS NULL OR owner_id_var IS NULL THEN
            RAISE EXCEPTION 'Financial account not found or has no owner for Payoneer account: %', NEW.account_id;
        END IF;

        currency_var := NEW.currency::accounter_schema.currency;
        local_timestamp_var := NEW.activity_date AT TIME ZONE 'Asia/Jerusalem';
        description_var := NULLIF(TRIM(CONCAT_WS(' | ',
            NULLIF(TRIM(NEW.description), ''),
            NULLIF(TRIM(NEW.payment_description), '')
        )), '');

        SELECT payoneer_business_id
        INTO fee_business_id_var
        FROM accounter_schema.businesses_admin
        WHERE id = owner_id_var;

        -- 3. charge
        INSERT INTO accounter_schema.charges (owner_id)
        VALUES (owner_id_var)
        RETURNING id INTO charge_id_var;

        -- 4. main transaction: the gross payment / the amount sent, before Payoneer's fee
        INSERT INTO accounter_schema.transactions (
            owner_id,
            account_id,
            charge_id,
            source_id,
            source_description,
            currency,
            event_date,
            debit_date,
            debit_timestamp,
            amount,
            current_balance,
            source_reference,
            source_origin,
            counter_account,
            is_fee,
            origin_key
        ) VALUES (
            owner_id_var,
            account_id_var,
            charge_id_var,
            merged_id,
            description_var,
            currency_var,
            local_timestamp_var::DATE,
            local_timestamp_var::DATE,
            local_timestamp_var,
            NEW.amount - NEW.fee,
            COALESCE(NEW.balance, 0) - NEW.fee,
            NEW.transaction_id,
            'PAYONEER',
            NEW.target_account,
            FALSE,
            NEW.id::TEXT
        );

        -- 5. fee transaction
        IF NEW.fee <> 0 THEN
            INSERT INTO accounter_schema.transactions (
                owner_id,
                account_id,
                charge_id,
                source_id,
                source_description,
                currency,
                event_date,
                debit_date,
                debit_timestamp,
                amount,
                current_balance,
                business_id,
                source_reference,
                source_origin,
                counter_account,
                is_fee,
                origin_key
            ) VALUES (
                owner_id_var,
                account_id_var,
                charge_id_var,
                merged_id,
                CONCAT('Payoneer fee: ', description_var),
                currency_var,
                local_timestamp_var::DATE,
                local_timestamp_var::DATE,
                local_timestamp_var,
                NEW.fee,
                COALESCE(NEW.balance, 0),
                fee_business_id_var,
                NEW.transaction_id,
                'PAYONEER',
                'PAYONEER_fee',
                TRUE,
                NEW.id::TEXT || '_fee'
            );
        END IF;

        RETURN NEW;
    END;
    $$;
    `);

    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.businesses_admin FORCE ROW LEVEL SECURITY
    `);
    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.user_context FORCE ROW LEVEL SECURITY
    `);
  },
} satisfies MigrationExecutor;
