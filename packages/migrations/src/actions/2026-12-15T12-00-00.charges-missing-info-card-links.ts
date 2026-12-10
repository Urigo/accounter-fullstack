import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Card debits linked to their card statements, in `charges_missing_info`.
 *
 * `charges_missing_info` is recreated as `2026-12-14T12-00-00.admin-context-on-businesses-admin`
 * left it (reading the admin context from `businesses_admin`), with two additions that mirror the
 * server's charge type and ledger:
 *
 * - A charge that holds a bank transaction with a stored link in `creditcard_statement_links` (of
 *   the charge's own owner) is a card debit (`CREDITCARD_BANK`), next to the card-issuer rule. This
 *   also covers issuers with no business in the admin context, and debits whose counterparty is
 *   not the issuer. As a card debit it needs no documents.
 * - Such a linked card debit with no invoice, credit invoice, invoice-receipt or receipt needs no
 *   tax category: the ledger books it against the linked card accounts. Its counterparty (the
 *   debit's business) is still required.
 *
 * Rebuilt from: `2026-12-14T12-00-00.admin-context-on-businesses-admin`, the newest definition of
 * charges_missing_info when this was written. Everything else in the function is copied from it
 * unchanged. This migration runs after it and replaces the whole function, so a newer replacement
 * of charges_missing_info that lands on main before this one would be silently undone: before
 * merging, re-diff this body against main's newest definition and rebuild it from that one if the
 * function changed. The conflict check cannot tie the allow below to one base migration, so the
 * reason names it, and `__tests__/charges-missing-info-card-links.test.ts` fails when another
 * definition of the function runs between that one and this.
 *
 * This replaces the 2026-12-14 definition of charges_missing_info on purpose:
 * migration-conflict-allow: accounter_schema.charges_missing_info because it is rebuilt from 2026-12-14T12-00-00.admin-context-on-businesses-admin only, adding the card link rules
 */
export default {
  name: '2026-12-15T12-00-00.charges-missing-info-card-links.sql',
  run: ({ sql }) => sql`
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
      ),

      -- Charges that hold a bank transaction with a stored link to the card statement(s) it
      -- settles, all of the charge's own owner
      mi_card_links AS (
        SELECT DISTINCT t.charge_id
        FROM accounter_schema.creditcard_statement_links l
        JOIN accounter_schema.transactions t
          ON t.id = l.bank_transaction_id
          AND t.owner_id = l.owner_id
        JOIN mi_charges c ON c.id = t.charge_id AND c.owner_id = l.owner_id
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
      LEFT JOIN mi_card_links card_link ON card_link.charge_id = c.id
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
          ])
            -- a card debit linked to its card statement(s), whatever its counterparty
            OR card_link.charge_id IS NOT NULL
            THEN 'CREDITCARD_BANK'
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
            OR tc.tax_category_id IS NOT NULL
            -- a linked card debit with no invoice or receipt is booked against the linked card
            -- accounts, so it needs no tax category (its counterparty is still required above)
            OR (
              ct.charge_type = 'CREDITCARD_BANK'
              AND card_link.charge_id IS NOT NULL
              AND COALESCE(md.invoices_count, 0) + COALESCE(md.receipts_count, 0) = 0
            ) AS tax_category_is_fine
        OFFSET 0
      ) r;
    END;

    COMMENT ON FUNCTION accounter_schema.charges_missing_info(UUID[], UUID[]) IS
      'What each of the given charges is missing (COUNTERPARTY, DOCUMENTS, TRANSACTIONS, DESCRIPTION, TAGS, VAT, TAX_CATEGORY), in that order; an empty array when nothing is. The one definition of the rule: the charge page and the charges list filter both read it';
  `,
} satisfies MigrationExecutor;
