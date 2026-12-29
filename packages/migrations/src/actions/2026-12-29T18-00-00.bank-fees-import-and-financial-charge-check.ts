import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Bank fees that had to be marked by hand, and charges wrongly typed as financial.
 *
 * - The Poalim import marks as fees the interest charged on an overdraft and the monthly account
 *   management fees. A charge made only of fees is offered the general fees booking.
 * - A FINANCIAL charge is accounting-only. One that holds bank transactions gets no correct ledger,
 *   yet it was reported as missing nothing. It is now reported as TRANSACTIONS.
 *
 * Rows already imported are not changed.
 */
// The functions are the latest versions (2026-12-28T14-00-00, and 2026-12-14T12-00-00 for
// charges_missing_info) plus the above.
// migration-conflict-allow: accounter_schema.insert_poalim_foreign_transaction_handler because it extends the latest version
// migration-conflict-allow: accounter_schema.insert_poalim_ils_transaction_handler because it extends the latest version
// migration-conflict-allow: accounter_schema.charges_missing_info because it extends the latest version
export default {
  name: '2026-12-29T18-00-00.bank-fees-import-and-financial-charge-check.sql',
  run: ({ sql }) => sql`
create or replace function accounter_schema.insert_poalim_foreign_transaction_handler() returns trigger
    language plpgsql
as
$$
DECLARE
    merged_id          UUID;
    account_id_var     UUID;
    owner_id_var       UUID;
    charge_id_var      UUID    = NULL;
    is_conversion      BOOLEAN = false;
    is_fee             BOOLEAN = false;
    is_securities_fee  BOOLEAN = false;
BEGIN
    -- Create merged raw transactions record:
    INSERT INTO accounter_schema.transactions_raw_list (poalim_foreign_id)
    VALUES (NEW.id)
    RETURNING id INTO merged_id;

    -- get account and owner IDs
    SELECT INTO account_id_var, owner_id_var id,
                                             owner
    FROM accounter_schema.financial_accounts
    WHERE account_number = NEW.account_number::TEXT;

    -- a commission of the securities system (390), which the bank reports under the conversion code 884
    is_securities_fee = new.activity_type_code = 884 AND new.original_system_id = 390;

    -- handle conversions
    IF (new.activity_type_code in (884, 957, 1058, 1966) AND NOT is_securities_fee) THEN
        is_conversion = true;

        -- check if matching charge exists:
        SELECT t.charge_id
        INTO charge_id_var
        FROM (SELECT currency, id, reference_number, reference_catenated_number, value_date, event_amount
              FROM accounter_schema.poalim_foreign_account_transactions
              WHERE activity_type_code IN (884, 957, 1058, 1966)
                AND NOT (activity_type_code = 884 AND original_system_id = 390)
              UNION ALL
              SELECT 'ILS', id, reference_number, reference_catenated_number, value_date, event_amount
              FROM accounter_schema.poalim_ils_account_transactions
              WHERE text_code IN (22, 23, 861, 863)) AS s
                 LEFT JOIN accounter_schema.transactions_raw_list tr
                           ON COALESCE(tr.poalim_ils_id, tr.poalim_foreign_id) = s.id
                 LEFT JOIN accounter_schema.transactions t
                           ON tr.id = t.source_id
        WHERE t.charge_id IS NOT NULL
          AND t.owner_id = owner_id_var
          AND s.reference_number = NEW.reference_number
          AND s.reference_catenated_number = NEW.reference_catenated_number
          AND s.value_date = NEW.value_date;
    END IF;

    -- if no match, create new charge
    IF (charge_id_var IS NULL) THEN
        INSERT INTO accounter_schema.charges (owner_id, type)
        VALUES (owner_id_var,
                CASE WHEN is_conversion IS TRUE THEN 'CONVERSION'::accounter_schema.charge_type END)
        RETURNING id INTO charge_id_var;
    END IF;

    -- check if new record is fee
    IF ((new.activity_type_code = 1279 AND new.event_amount BETWEEN 0 AND 30)
        OR is_securities_fee
        -- interest charged on an overdraft, which is booked as a general fee
        OR new.activity_description LIKE '%ריבית חובה%')
    THEN
        is_fee = true;
    END IF;

    -- create new transaction
    INSERT INTO accounter_schema.transactions (account_id, charge_id, source_id, source_description, currency,
                                               event_date, debit_date, amount, current_balance, is_fee,
                                               source_reference, source_origin, currency_rate, counter_account,
                                               origin_key, owner_id)
    VALUES (account_id_var,
            charge_id_var,
            merged_id,
            concat_ws(' ',
                    new.activity_description,
                    new.event_details,
                    new.account_name
            ),
            new.currency,
            new.executing_date::text::date,
            new.value_date::text::date,
            (CASE
                 WHEN new.event_activity_type_code = 2 THEN (new.event_amount * -1)
                 ELSE new.event_amount END
                ),
            new.current_balance,
            is_fee,
            new.reference_number::text,
            'POALIM',
            NEW.currency_rate,
            CASE
                WHEN new.contra_account_number <> 0 THEN concat(
                        new.contra_bank_number, '-',
                        new.contra_branch_number, '-',
                        new.contra_account_number)
                ELSE NULL::text
                END, NEW.id, owner_id_var);

    RETURN NEW;
END;
$$;

create or replace function accounter_schema.insert_poalim_ils_transaction_handler() returns trigger
    language plpgsql
as
$$
DECLARE
    merged_id          UUID;
    account_id_var     UUID;
    owner_id_var       UUID;
    charge_id_var      UUID    = NULL;
    is_conversion      BOOLEAN = false;
    is_fee             BOOLEAN = false;
BEGIN
    -- Create merged raw transactions record:
    INSERT INTO accounter_schema.transactions_raw_list (poalim_ils_id)
    VALUES (NEW.id)
    RETURNING id INTO merged_id;

    -- get account and owner IDs
    SELECT INTO account_id_var, owner_id_var id,
                                             owner
    FROM accounter_schema.financial_accounts
    WHERE account_number = NEW.account_number::TEXT;

    -- handle conversions
    IF (NEW.text_code IN (22, 23, 861, 863)) THEN
        is_conversion = true;

        -- check if matching charge exists:
        SELECT t.charge_id
        INTO charge_id_var
        FROM (SELECT currency, id, reference_number, reference_catenated_number, value_date, event_amount
              FROM accounter_schema.poalim_foreign_account_transactions
              WHERE activity_type_code IN (884, 957, 1058, 1966)
                AND NOT (activity_type_code = 884 AND original_system_id = 390)) AS s
                 LEFT JOIN accounter_schema.transactions_raw_list tr
                           ON COALESCE(tr.poalim_ils_id, tr.poalim_foreign_id) = s.id
                 LEFT JOIN accounter_schema.transactions t
                           ON tr.id = t.source_id
        WHERE t.charge_id IS NOT NULL
          AND t.owner_id = owner_id_var
          AND s.reference_number = NEW.reference_number
          AND s.reference_catenated_number = NEW.reference_catenated_number
          AND s.value_date = NEW.value_date;
    END IF;

    -- if no match, create new charge
    IF (charge_id_var IS NULL) THEN
        INSERT INTO accounter_schema.charges (owner_id, type)
        VALUES (owner_id_var,
                CASE WHEN is_conversion IS TRUE THEN 'CONVERSION'::accounter_schema.charge_type END)
        RETURNING id INTO charge_id_var;
    END IF;

    -- check if new record is fee
    IF (
        (new.activity_type_code = 452 AND new.text_code IN (105, 547))
            OR (new.activity_type_code = 473 AND new.text_code IN (378, 395, 437, 502, 602, 603, 716, 771, 774))
            OR (new.activity_type_code = 471 AND new.text_code IN (615, 617))
            -- a securities commission, whatever its code: FSEC BUY FEE, FSEC SELL FEE, FSEC PYMNT FEE
            OR new.english_action_desc LIKE 'FSEC % FEE%'
            -- the monthly account management fees
            OR btrim(new.english_action_desc) IN ('MANAGEMENT FEE', 'FIX MNGMNT FEE')
            -- interest charged on an overdraft, which is booked as a general fee
            OR new.activity_description LIKE '%ריבית חובה%'
        ) THEN
        is_fee = true;
    END IF;

    -- create new transaction
    INSERT INTO accounter_schema.transactions (account_id, charge_id, source_id, source_description, currency,
                                               event_date, debit_date, amount, current_balance, source_reference,
                                               source_origin, counter_account, is_fee, origin_key, owner_id)
    VALUES (account_id_var,
            charge_id_var,
            merged_id,
            concat_ws(' ',
                    new.activity_description,
                    new.beneficiary_details_data_party_name,
                    new.beneficiary_details_data_message_detail,
                    new.english_action_desc
            ),
            'ILS',
            new.event_date::text::date,
            new.event_date::text::date,
            (CASE
                 WHEN new.event_activity_type_code = 2 THEN (new.event_amount * -1)
                 ELSE new.event_amount END
                ),
            new.current_balance,
            new.reference_number::text,
            'POALIM',
            CASE
                WHEN new.contra_account_number <> 0 THEN concat(
                        new.contra_bank_number, '-',
                        new.contra_branch_number, '-',
                        new.contra_account_number)
                ELSE NULL::text
                END,
            is_fee,
            NEW.id,
            owner_id_var);

    RETURN NEW;
END;
$$;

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
          CASE WHEN ct.charge_type = 'FINANCIAL'
            -- an accounting-only charge: bank transactions under this type get no ledger of their own
            THEN COALESCE(tx.transactions_count, 0) = 0
            ELSE
            -- documents that all total zero leave nothing to pay
            (COALESCE(tx.transactions_count, 0) = 0 AND md.all_zero_amount IS TRUE)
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
            )
          END AS transactions_are_fine,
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
`,
} satisfies MigrationExecutor;
