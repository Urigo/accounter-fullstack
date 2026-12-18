import { sql } from 'slonik';
import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Keeps what each charge is missing, so the missing-info filter of the charges list (and the
 * header's count of charges that need work, which is that filter) reads stored rows instead of
 * running `charges_missing_info` over every charge of the period on each request.
 *
 * - `charges_missing_info_store`: one row per charge, what `charges_missing_info` returned for it,
 *   with the inputs it was computed under. The server fills it (`ChargesProvider`), never a
 *   trigger: `charges_missing_info` takes the dividend-payment businesses from the server.
 * - `charges_missing_info_dirty`: what changed since. Triggers on every table the function reads
 *   add a row naming the charge, or with no charge for "every charge of this owner". The server
 *   recomputes those charges before it reads the store, then deletes the rows it read.
 * - `charges_missing_info_rates`: a counter that exchange-rate writes raise. Exchange rates belong
 *   to no tenant, so they cannot mark tenant rows; a stored row computed under an older counter is
 *   recomputed when its charge has an invoice whose allocation-number check can read a rate.
 *
 * The triggers only insert into the dirty table, whose insert policy accepts any row, so a write
 * works with or without a tenant session. Where marking the right charges needs to read other
 * tenant tables (a business or a security changed), a write with no tenant session (a migration)
 * marks every charge of the owner instead.
 *
 * Changing `charges_missing_info` or `documents_allocation_status` needs nothing here: every stored
 * row records a hash of both definitions, and the server recomputes the rows whose hash differs. A
 * change that makes the function read another table needs a trigger on it here.
 *
 * The migrator runs forward only. To roll back:
 * ```sql
 * DROP TABLE accounter_schema.charges_missing_info_store, accounter_schema.charges_missing_info_dirty,
 *   accounter_schema.charges_missing_info_rates;
 * -- and DROP TRIGGER for each trigger below, then the three trigger functions
 * ```
 */

/** Tables with a `charge_id` (or, for `charges`, an `id`) and an `owner_id`. */
const CHARGE_TABLES: Array<{ table: string; chargeColumn: string }> = [
  { table: 'charges', chargeColumn: 'id' },
  { table: 'transactions', chargeColumn: 'charge_id' },
  { table: 'documents', chargeColumn: 'charge_id' },
  { table: 'ledger_records', chargeColumn: 'charge_id' },
  { table: 'misc_expenses', chargeColumn: 'charge_id' },
  { table: 'charge_tags', chargeColumn: 'charge_id' },
  { table: 'charges_securities_executions', chargeColumn: 'charge_id' },
  { table: 'business_trip_charges', chargeColumn: 'charge_id' },
];

/** Tables whose rows name a business that charges are matched to. */
const BUSINESS_TABLES: Array<{ table: string; businessColumn: string }> = [
  { table: 'businesses', businessColumn: 'id' },
  { table: 'business_tax_category_match', businessColumn: 'business_id' },
];

/** Tables whose change can affect any charge of the owner. */
const OWNER_TABLES: Array<{ table: string; ownerColumn: string }> = [
  { table: 'businesses_admin', ownerColumn: 'id' },
  { table: 'businesses_securities', ownerColumn: 'owner_id' },
  { table: 'security_identifiers', ownerColumn: 'owner_id' },
  { table: 'poalim_securities_transactions', ownerColumn: 'owner_id' },
];

const TRIGGER = 'charges_missing_info_dirty';

export default {
  name: '2026-12-21T10-00-00.charges-missing-info-store.sql',
  run: async ({ connection }) => {
    await connection.query(sql.unsafe`
      CREATE TABLE IF NOT EXISTS accounter_schema.charges_missing_info_store (
        charge_id UUID PRIMARY KEY
          REFERENCES accounter_schema.charges (id) ON DELETE CASCADE,
        owner_id UUID NOT NULL,
        missing_info TEXT[] NOT NULL,
        inputs_version TEXT NOT NULL,
        rates_generation BIGINT NOT NULL,
        computed_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );

      CREATE INDEX IF NOT EXISTS charges_missing_info_store_owner_id_index
        ON accounter_schema.charges_missing_info_store (owner_id);

      COMMENT ON TABLE accounter_schema.charges_missing_info_store IS
        'What charges_missing_info returned for each charge, read by the missing-info filter of the charges list. Filled by the server; charges_missing_info_dirty says which rows are out of date. See migration 2026-12-21T10-00-00.charges-missing-info-store';

      CREATE TABLE IF NOT EXISTS accounter_schema.charges_missing_info_dirty (
        id BIGSERIAL PRIMARY KEY,
        owner_id UUID NOT NULL,
        charge_id UUID,
        marked_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
      );

      CREATE INDEX IF NOT EXISTS charges_missing_info_dirty_owner_id_index
        ON accounter_schema.charges_missing_info_dirty (owner_id);

      COMMENT ON TABLE accounter_schema.charges_missing_info_dirty IS
        'Charges whose stored missing info is out of date, added by triggers on the tables charges_missing_info reads; a row with no charge_id means every charge of the owner. Read and deleted by the server when it refreshes charges_missing_info_store';

      CREATE TABLE IF NOT EXISTS accounter_schema.charges_missing_info_rates (
        singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
        generation BIGINT NOT NULL DEFAULT 0
      );

      INSERT INTO accounter_schema.charges_missing_info_rates (singleton, generation)
      VALUES (TRUE, 0)
      ON CONFLICT (singleton) DO NOTHING;

      COMMENT ON TABLE accounter_schema.charges_missing_info_rates IS
        'Raised by every write to exchange_rates, which belong to no tenant. A stored missing-info row computed under an older value is recomputed when its charge has an invoice that may need a rate';
    `);

    // Tenant isolation. The store is derived data the server writes for any business in the
    // request's scope. Anyone may add a dirty row (the triggers run in every session, with or
    // without a tenant), but only the scope reads and deletes them.
    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.charges_missing_info_store ENABLE ROW LEVEL SECURITY;
      ALTER TABLE accounter_schema.charges_missing_info_store FORCE ROW LEVEL SECURITY;
      DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.charges_missing_info_store;
      CREATE POLICY tenant_isolation ON accounter_schema.charges_missing_info_store
        FOR ALL
        USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
        WITH CHECK (owner_id = ANY (accounter_schema.get_current_business_scope()));

      ALTER TABLE accounter_schema.charges_missing_info_dirty ENABLE ROW LEVEL SECURITY;
      ALTER TABLE accounter_schema.charges_missing_info_dirty FORCE ROW LEVEL SECURITY;
      DROP POLICY IF EXISTS tenant_isolation_select ON accounter_schema.charges_missing_info_dirty;
      DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.charges_missing_info_dirty;
      DROP POLICY IF EXISTS mark_any ON accounter_schema.charges_missing_info_dirty;
      CREATE POLICY tenant_isolation_select ON accounter_schema.charges_missing_info_dirty
        FOR SELECT
        USING (owner_id = ANY (accounter_schema.get_current_business_scope()));
      CREATE POLICY tenant_isolation_delete ON accounter_schema.charges_missing_info_dirty
        FOR DELETE
        USING (owner_id = ANY (accounter_schema.get_current_business_scope()));
      CREATE POLICY mark_any ON accounter_schema.charges_missing_info_dirty
        FOR INSERT
        WITH CHECK (TRUE);
    `);

    await connection.query(sql.unsafe`
      CREATE OR REPLACE FUNCTION accounter_schema.mark_charge_missing_info_dirty()
      RETURNS TRIGGER
      LANGUAGE plpgsql
      SECURITY INVOKER
      SET search_path = pg_catalog
      AS $$
      DECLARE
        charge_column TEXT := TG_ARGV[0];
        old_row JSONB;
        new_row JSONB;
      BEGIN
        IF TG_OP <> 'INSERT' THEN
          old_row := to_jsonb(OLD);
          IF old_row ->> charge_column IS NOT NULL AND old_row ->> 'owner_id' IS NOT NULL THEN
            INSERT INTO accounter_schema.charges_missing_info_dirty (owner_id, charge_id)
            VALUES ((old_row ->> 'owner_id')::UUID, (old_row ->> charge_column)::UUID);
          END IF;
        END IF;
        IF TG_OP <> 'DELETE' THEN
          new_row := to_jsonb(NEW);
          IF new_row ->> charge_column IS NOT NULL
            AND new_row ->> 'owner_id' IS NOT NULL
            AND (old_row IS NULL OR old_row ->> charge_column IS DISTINCT FROM new_row ->> charge_column)
          THEN
            INSERT INTO accounter_schema.charges_missing_info_dirty (owner_id, charge_id)
            VALUES ((new_row ->> 'owner_id')::UUID, (new_row ->> charge_column)::UUID);
          END IF;
        END IF;
        RETURN NULL;
      END;
      $$;

      CREATE OR REPLACE FUNCTION accounter_schema.mark_business_charges_missing_info_dirty()
      RETURNS TRIGGER
      LANGUAGE plpgsql
      SECURITY INVOKER
      SET search_path = pg_catalog
      AS $$
      DECLARE
        business_column TEXT := TG_ARGV[0];
        changed JSONB;
        v_business_id UUID;
        v_owner_id UUID;
        v_marked TEXT[] := '{}';
      BEGIN
        FOREACH changed IN ARRAY ARRAY[
          CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END,
          CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END
        ] LOOP
          CONTINUE WHEN changed IS NULL;
          v_business_id := (changed ->> business_column)::UUID;
          v_owner_id := (changed ->> 'owner_id')::UUID;
          CONTINUE WHEN v_business_id IS NULL OR v_owner_id IS NULL
            OR (v_business_id || '/' || v_owner_id) = ANY (v_marked);
          v_marked := v_marked || (v_business_id || '/' || v_owner_id);
          IF NULLIF(current_setting('app.current_business_id', TRUE), '') IS NULL THEN
            -- No tenant session to read the charges with: every charge of the owner.
            INSERT INTO accounter_schema.charges_missing_info_dirty (owner_id, charge_id)
            VALUES (v_owner_id, NULL);
          ELSE
            INSERT INTO accounter_schema.charges_missing_info_dirty (owner_id, charge_id)
            SELECT DISTINCT touched.owner_id, touched.charge_id
            FROM (
              SELECT t.owner_id, t.charge_id
              FROM accounter_schema.transactions t
              WHERE t.business_id = v_business_id
              UNION ALL
              SELECT d.owner_id, d.charge_id
              FROM accounter_schema.documents d
              WHERE v_business_id IN (d.creditor_id, d.debtor_id)
              UNION ALL
              SELECT lr.owner_id, lr.charge_id
              FROM accounter_schema.ledger_records lr
              WHERE v_business_id IN (
                lr.credit_entity1, lr.credit_entity2, lr.debit_entity1, lr.debit_entity2
              )
              UNION ALL
              SELECT me.owner_id, me.charge_id
              FROM accounter_schema.misc_expenses me
              WHERE v_business_id IN (me.creditor_id, me.debtor_id)
            ) touched
            WHERE touched.charge_id IS NOT NULL AND touched.owner_id IS NOT NULL;
          END IF;
        END LOOP;
        RETURN NULL;
      END;
      $$;

      CREATE OR REPLACE FUNCTION accounter_schema.mark_owner_missing_info_dirty()
      RETURNS TRIGGER
      LANGUAGE plpgsql
      SECURITY INVOKER
      SET search_path = pg_catalog
      AS $$
      DECLARE
        owner_column TEXT := TG_ARGV[0];
        changed JSONB;
        v_marked TEXT[] := '{}';
      BEGIN
        FOREACH changed IN ARRAY ARRAY[
          CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END,
          CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END
        ] LOOP
          CONTINUE WHEN changed IS NULL OR changed ->> owner_column IS NULL
            OR changed ->> owner_column = ANY (v_marked);
          v_marked := v_marked || (changed ->> owner_column);
          INSERT INTO accounter_schema.charges_missing_info_dirty (owner_id, charge_id)
          VALUES ((changed ->> owner_column)::UUID, NULL);
        END LOOP;
        RETURN NULL;
      END;
      $$;

      CREATE OR REPLACE FUNCTION accounter_schema.raise_missing_info_rates_generation()
      RETURNS TRIGGER
      LANGUAGE plpgsql
      SECURITY INVOKER
      SET search_path = pg_catalog
      AS $$
      BEGIN
        UPDATE accounter_schema.charges_missing_info_rates SET generation = generation + 1;
        RETURN NULL;
      END;
      $$;
    `);

    for (const { table, chargeColumn } of CHARGE_TABLES) {
      await connection.query(sql.unsafe`
        DROP TRIGGER IF EXISTS ${sql.identifier([TRIGGER])} ON accounter_schema.${sql.identifier([table])};
        CREATE TRIGGER ${sql.identifier([TRIGGER])}
          AFTER INSERT OR UPDATE OR DELETE ON accounter_schema.${sql.identifier([table])}
          FOR EACH ROW
          EXECUTE FUNCTION accounter_schema.mark_charge_missing_info_dirty(${sql.literalValue(chargeColumn)});
      `);
    }
    for (const { table, businessColumn } of BUSINESS_TABLES) {
      await connection.query(sql.unsafe`
        DROP TRIGGER IF EXISTS ${sql.identifier([TRIGGER])} ON accounter_schema.${sql.identifier([table])};
        CREATE TRIGGER ${sql.identifier([TRIGGER])}
          AFTER INSERT OR UPDATE OR DELETE ON accounter_schema.${sql.identifier([table])}
          FOR EACH ROW
          EXECUTE FUNCTION accounter_schema.mark_business_charges_missing_info_dirty(${sql.literalValue(businessColumn)});
      `);
    }
    for (const { table, ownerColumn } of OWNER_TABLES) {
      await connection.query(sql.unsafe`
        DROP TRIGGER IF EXISTS ${sql.identifier([TRIGGER])} ON accounter_schema.${sql.identifier([table])};
        CREATE TRIGGER ${sql.identifier([TRIGGER])}
          AFTER INSERT OR UPDATE OR DELETE ON accounter_schema.${sql.identifier([table])}
          FOR EACH ROW
          EXECUTE FUNCTION accounter_schema.mark_owner_missing_info_dirty(${sql.literalValue(ownerColumn)});
      `);
    }
    await connection.query(sql.unsafe`
      DROP TRIGGER IF EXISTS ${sql.identifier([TRIGGER])} ON accounter_schema.exchange_rates;
      CREATE TRIGGER ${sql.identifier([TRIGGER])}
        AFTER INSERT OR UPDATE OR DELETE ON accounter_schema.exchange_rates
        FOR EACH STATEMENT
        EXECUTE FUNCTION accounter_schema.raise_missing_info_rates_generation();
    `);
  },
} satisfies MigrationExecutor;
