import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Otsar Hahayal currency conversions now come in as one charge of type CONVERSION.
 *
 * The bank reports a conversion as two rows, one in the shekel account and one in the foreign
 * currency account, with nothing to tie them: each carries a reference of its own (the foreign
 * one is often 0). The insert handlers gave each row a common charge, so the two sides had to be
 * found, merged and retyped by hand.
 *
 * A row is a conversion when the bank's description starts with "המרת מט"ח" (the foreign side
 * reads "המרת מט"ח בשער מוסכם"). Its charge is created as CONVERSION, and it joins the charge of
 * the other side when exactly one fits (`find_otsar_hahayal_conversion_charge`):
 *
 * - an Otsar Hahayal CONVERSION charge of the same owner and account number
 * - whose only main (non-fee) transaction is in another currency, in the opposite direction, and
 *   on the same day (either of the two dates of each row)
 *
 * With two conversions on one day nothing tells which side belongs to which, so each row keeps a
 * charge of its own, typed CONVERSION, for a person to pair.
 *
 * The rest of the two handlers is as `2026-06-02T10-00-00.otsar-hahayal-fee-flagging` left them,
 * but for the foreign handler's missing-account error, which named a column the row does not have.
 * Rows already imported are not touched.
 */
// migration-conflict-allow: accounter_schema.insert_otsar_hahayal_ils_transaction_handler because this replaces the latest version of the function, adding only the conversion charge
// migration-conflict-allow: accounter_schema.insert_otsar_hahayal_foreign_transaction_handler because this replaces the latest version of the function, adding only the conversion charge
export default {
  name: '2026-12-27T16-00-00.otsar-hahayal-conversions.sql',
  run: ({ sql }) => sql`
    -- The charge that holds the other side of a conversion, when exactly one fits
    CREATE OR REPLACE FUNCTION accounter_schema.find_otsar_hahayal_conversion_charge(
        owner_id_var   UUID,
        account_id_var UUID,
        currency_var   accounter_schema.currency,
        amount_var     NUMERIC,
        event_date_var DATE,
        debit_date_var DATE
    )
      RETURNS UUID LANGUAGE plpgsql STABLE AS
    $$
    DECLARE
        charge_ids UUID[];
    BEGIN
        SELECT ARRAY_AGG(DISTINCT c.id)
        INTO charge_ids
        FROM accounter_schema.charges c
                 JOIN accounter_schema.transactions t ON t.charge_id = c.id
        WHERE c.owner_id = owner_id_var
          AND c.type = 'CONVERSION'
          AND t.owner_id = owner_id_var
          AND t.account_id = account_id_var
          AND t.source_origin = 'OTSAR_HAHAYAL'
          AND t.is_fee IS FALSE
          AND t.currency <> currency_var
          AND SIGN(t.amount) = -SIGN(amount_var)
          AND (t.event_date IN (event_date_var, debit_date_var)
            OR t.debit_date IN (event_date_var, debit_date_var))
          -- the charge still lacks its other side
          AND NOT EXISTS (SELECT 1
                          FROM accounter_schema.transactions o
                          WHERE o.charge_id = c.id
                            AND o.id <> t.id
                            AND o.is_fee IS FALSE);

        IF CARDINALITY(charge_ids) = 1 THEN
            RETURN charge_ids[1];
        END IF;
        RETURN NULL;
    END;
    $$;


    CREATE OR REPLACE FUNCTION accounter_schema.insert_otsar_hahayal_ils_transaction_handler()
      RETURNS trigger LANGUAGE plpgsql AS
    $$
    DECLARE
        merged_id         UUID;
        account_id_var    UUID;
        owner_id_var      UUID;
        charge_id_var     UUID = NULL;
        is_fee_var        BOOLEAN;
        is_conversion_var BOOLEAN;
        amount_var        NUMERIC;
    BEGIN
        -- 1. raw list record
        INSERT INTO accounter_schema.transactions_raw_list (otsar_hahayal_ils_id)
        VALUES (NEW.id)
        RETURNING id INTO merged_id;

        -- 2. account + owner
        SELECT id, owner
        INTO account_id_var, owner_id_var
        FROM accounter_schema.financial_accounts
        WHERE account_number = NEW.account_number::TEXT AND type = 'BANK_ACCOUNT';

        IF account_id_var IS NULL OR owner_id_var IS NULL THEN
            RAISE EXCEPTION 'Financial account not found or has no owner for account number: %', NEW.account_number;
        END IF;

        -- 3. check if fee
        is_fee_var := (
            NEW.description LIKE '%עמלת מסלול%'
            OR NEW.description LIKE '%עמלת מטח%'
            OR NEW.description LIKE '%עמלת בנקאות ישירה%'
        );

        amount_var := CASE
            WHEN NEW.debit_amount <> 0 THEN NEW.debit_amount * -1
            ELSE NEW.credit_amount
        END;

        -- 4. charge: a conversion joins the charge of its other side
        is_conversion_var := NOT is_fee_var AND (
            TRIM(NEW.description) LIKE 'המרת מט"ח%'
            OR TRIM(NEW.description) LIKE 'המרת מט״ח%'
        );

        IF is_conversion_var THEN
            charge_id_var := accounter_schema.find_otsar_hahayal_conversion_charge(
                owner_id_var,
                account_id_var,
                'ILS'::accounter_schema.currency,
                amount_var,
                NEW.date_of_registration::DATE,
                NEW.date_of_business_day::DATE
            );
        END IF;

        IF charge_id_var IS NULL THEN
            INSERT INTO accounter_schema.charges (owner_id, type)
            VALUES (owner_id_var,
                    CASE WHEN is_conversion_var THEN 'CONVERSION'::accounter_schema.charge_type END)
            RETURNING id INTO charge_id_var;
        END IF;

        -- 5. transaction
        INSERT INTO accounter_schema.transactions (
            owner_id,
            account_id,
            charge_id,
            source_id,
            source_description,
            currency,
            event_date,
            debit_date,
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
            NULLIF(TRIM(CONCAT_WS(' ',
                NULLIF(TRIM(NEW.name), ''),
                NULLIF(TRIM(NEW.customer_name), ''),
                NULLIF(TRIM(NEW.description), ''),
                NULLIF(TRIM(NEW.transaction_reason), '')
            )), ''),
            'ILS'::accounter_schema.currency,
            NEW.date_of_registration::DATE,
            NEW.date_of_business_day::DATE,
            amount_var,
            NEW.closing_balance,
            NEW.reference::TEXT,
            'OTSAR_HAHAYAL',
            CASE
                WHEN NEW.correspondent_account <> 0 THEN CONCAT(
                    NEW.correspondent_bank, '-',
                    NEW.correspondent_branch, '-',
                    NEW.correspondent_account,
                    ' (', NEW.correspondent_account_type, ')'
                )
                ELSE NULL
            END,
            is_fee_var,
            NEW.id
        );

        RETURN NEW;
    END;
    $$;


    CREATE OR REPLACE FUNCTION accounter_schema.insert_otsar_hahayal_foreign_transaction_handler()
      RETURNS trigger LANGUAGE plpgsql AS
    $$
    DECLARE
        merged_id         UUID;
        account_id_var    UUID;
        owner_id_var      UUID;
        charge_id_var     UUID = NULL;
        is_fee_var        BOOLEAN;
        is_conversion_var BOOLEAN;
        amount_var        NUMERIC;
    BEGIN
        -- 1. raw list record
        INSERT INTO accounter_schema.transactions_raw_list (otsar_hahayal_foreign_id)
        VALUES (NEW.id)
        RETURNING id INTO merged_id;

        -- 2. account + owner
        SELECT id, owner
        INTO account_id_var, owner_id_var
        FROM accounter_schema.financial_accounts
        WHERE account_number = NEW.account::TEXT AND type = 'BANK_ACCOUNT';

        IF account_id_var IS NULL OR owner_id_var IS NULL THEN
            RAISE EXCEPTION 'Financial account not found or has no owner for account number: %', NEW.account;
        END IF;

        -- 3. check if fee
        is_fee_var := (
            NEW.description LIKE '%עמלה בגין%'
            OR NEW.description LIKE '%עמלת העברות%'
            OR NEW.description LIKE '%עמלות מכותבים%'
            OR NEW.description LIKE '%החזר תשלום עמלות%'
        );

        amount_var := CASE
            WHEN NEW.debit <> 0 THEN NEW.debit * -1
            ELSE NEW.credit
        END;

        -- 4. charge: a conversion joins the charge of its other side
        is_conversion_var := NOT is_fee_var AND (
            TRIM(NEW.description) LIKE 'המרת מט"ח%'
            OR TRIM(NEW.description) LIKE 'המרת מט״ח%'
        );

        IF is_conversion_var THEN
            charge_id_var := accounter_schema.find_otsar_hahayal_conversion_charge(
                owner_id_var,
                account_id_var,
                NEW.currency::accounter_schema.currency,
                amount_var,
                NEW.value_date,
                NEW.date
            );
        END IF;

        IF charge_id_var IS NULL THEN
            INSERT INTO accounter_schema.charges (owner_id, type)
            VALUES (owner_id_var,
                    CASE WHEN is_conversion_var THEN 'CONVERSION'::accounter_schema.charge_type END)
            RETURNING id INTO charge_id_var;
        END IF;

        -- 5. transaction
        INSERT INTO accounter_schema.transactions (
            owner_id,
            account_id,
            charge_id,
            source_id,
            source_description,
            currency,
            event_date,
            debit_date,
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
            NULLIF(TRIM(NEW.description), ''),
            NEW.currency::accounter_schema.currency,
            NEW.value_date,
            NEW.date,
            amount_var,
            COALESCE(NEW.balance, 0),
            NEW.reference,
            'OTSAR_HAHAYAL',
            NULL,
            is_fee_var,
            NEW.id
        );

        RETURN NEW;
    END;
    $$;
  `,
} satisfies MigrationExecutor;
