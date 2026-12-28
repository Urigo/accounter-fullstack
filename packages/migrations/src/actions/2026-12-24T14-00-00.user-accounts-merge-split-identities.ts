import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * One local user id per Auth0 identity.
 *
 * `business_users.user_id` is meant to name one person in every business they belong to, but nothing
 * enforced it. Until invitations required a signed-in user (#4664), accepting one without a session
 * linked the invitation's fresh placeholder id to the Auth0 account, even when that account already
 * had an id in another business. Such an account ended up with a different `user_id` per business.
 *
 * This migration:
 * 1. Creates `user_accounts` (`id`, `auth0_user_id UNIQUE`), the identity a membership belongs to.
 * 2. Merges every Auth0 identity's ids into one: the id of its earliest membership. Two memberships
 *    of one identity in the same business collapse into one row with the more privileged role, so an
 *    owner is never locked out.
 * 3. Repoints everything that names a merged id: invitations (invitee and inviter), audit logs (actor,
 *    the removed user of `BusinessUser` entries, and anyone their details name), permission overrides,
 *    and the dynamic report snapshot author, approval stamps (`leaf_approvals[*].setBy`), comment
 *    authors and thread resolvers, discussion authors, mentions and resolvers, saved report views,
 *    agent feedback, workspace request decisions, the employee a user is, who finalized financial
 *    statements or replaced a finalized copy, and who created or approved payroll records.
 * 4. Backfills `user_accounts` from `business_users` and points `business_users.user_id` at it.
 *
 * The foreign keys onto `business_users(user_id, business_id)` are re-added with `ON UPDATE CASCADE`,
 * so a future id change carries over to them.
 *
 * `business_users.auth0_user_id` stays for one release: the server that runs while this one is being
 * deployed still reads and writes it. It adds memberships without an account, so until the column is
 * dropped the trigger `business_users_ensure_account` creates the account and copies the Auth0 id. A
 * later migration drops both.
 *
 * Refuses to run if a local id is linked to two different Auth0 identities: which one it belongs to
 * is a decision for a person, not for a migration.
 *
 * The merge cannot be undone: the migrator runs forward only, and the original per-business ids are
 * gone afterwards. Take a backup before deploying it.
 */
export default {
  name: '2026-12-24T14-00-00.user-accounts-merge-split-identities.sql',
  run: ({ sql }) => sql`
    -- ======================================================================
    -- 1. The identity table
    -- ======================================================================
    CREATE TABLE accounter_schema.user_accounts (
      id UUID PRIMARY KEY DEFAULT uuidv7(),
      auth0_user_id TEXT UNIQUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    COMMENT ON TABLE accounter_schema.user_accounts IS
      'One row per person: the local user id that every business membership of an Auth0 identity shares';
    COMMENT ON COLUMN accounter_schema.user_accounts.id IS
      'Local user identifier, referenced by business_users.user_id';
    COMMENT ON COLUMN accounter_schema.user_accounts.auth0_user_id IS
      'Auth0 user identifier; NULL until an invited user accepts. Unique: one local id per Auth0 identity';

    CREATE TRIGGER user_accounts_updated_at
      BEFORE UPDATE ON accounter_schema.user_accounts
      FOR EACH ROW
      EXECUTE FUNCTION accounter_schema.set_updated_at();

    -- ======================================================================
    -- 2. Refuse a local id linked to two Auth0 identities
    -- ======================================================================
    DO $$
    DECLARE
      v_ambiguous INTEGER;
    BEGIN
      SELECT COUNT(*) INTO v_ambiguous
      FROM (
        SELECT user_id
        FROM accounter_schema.business_users
        GROUP BY user_id
        HAVING COUNT(DISTINCT auth0_user_id) > 1
      ) ambiguous;

      IF v_ambiguous > 0 THEN
        RAISE EXCEPTION
          '% local user id(s) are linked to more than one Auth0 identity in business_users. '
          'Resolve them by hand before running this migration.', v_ambiguous;
      END IF;
    END $$;

    -- ======================================================================
    -- 3. Merge map: every id of an identity -> the id of its earliest membership
    -- ======================================================================
    CREATE TEMP TABLE user_id_merge ON COMMIT DROP AS
    WITH identities AS (
      SELECT user_id, MAX(auth0_user_id) AS auth0_user_id, MIN(created_at) AS first_seen
      FROM accounter_schema.business_users
      GROUP BY user_id
    ),
    ranked AS (
      SELECT
        user_id,
        FIRST_VALUE(user_id) OVER (
          PARTITION BY auth0_user_id
          ORDER BY first_seen, user_id
        ) AS canonical_id
      FROM identities
      WHERE auth0_user_id IS NOT NULL
    )
    SELECT user_id AS old_id, canonical_id AS new_id
    FROM ranked
    WHERE user_id <> canonical_id;

    -- The memberships of every identity being merged, one row per business, as they will stand.
    CREATE TEMP TABLE merged_memberships ON COMMIT DROP AS
    SELECT
      COALESCE(m.new_id, bu.user_id) AS user_id,
      bu.business_id,
      MAX(bu.auth0_user_id) AS auth0_user_id,
      (ARRAY_AGG(
        bu.role_id
        ORDER BY
          CASE bu.role_id
            WHEN 'business_owner' THEN 1
            WHEN 'accountant' THEN 2
            WHEN 'employee' THEN 3
            WHEN 'scraper' THEN 4
            WHEN 'gmail_listener' THEN 5
            ELSE 6
          END,
          bu.created_at
      ))[1] AS role_id,
      MIN(bu.created_at) AS created_at,
      MAX(bu.updated_at) AS updated_at,
      COUNT(*) AS source_rows
    FROM accounter_schema.business_users bu
    LEFT JOIN user_id_merge m ON m.old_id = bu.user_id
    WHERE bu.user_id IN (SELECT old_id FROM user_id_merge UNION SELECT new_id FROM user_id_merge)
    GROUP BY 1, 2;

    DO $$
    DECLARE
      v_merged INTEGER;
      v_collapsed INTEGER;
    BEGIN
      SELECT COUNT(*) INTO v_merged FROM user_id_merge;
      SELECT COUNT(*) INTO v_collapsed FROM merged_memberships WHERE source_rows > 1;
      RAISE NOTICE 'user_accounts: merging % local user id(s) into their identity''s first id; '
        '% business membership(s) had duplicates and were collapsed', v_merged, v_collapsed;
    END $$;

    -- ======================================================================
    -- 4. Repoint everything that names a merged id
    -- ======================================================================
    ALTER TABLE accounter_schema.invitations DROP CONSTRAINT invitations_user_business_fkey;
    ALTER TABLE accounter_schema.invitations DROP CONSTRAINT invitations_invited_by_fkey;
    ALTER TABLE accounter_schema.audit_logs DROP CONSTRAINT audit_logs_user_business_fkey;
    ALTER TABLE accounter_schema.user_permission_overrides
      DROP CONSTRAINT user_permission_overrides_user_id_business_id_fkey;

    UPDATE accounter_schema.invitations i
    SET user_id = m.new_id
    FROM user_id_merge m
    WHERE i.user_id = m.old_id;

    UPDATE accounter_schema.invitations i
    SET invited_by_user_id = m.new_id
    FROM user_id_merge m
    WHERE i.invited_by_user_id = m.old_id;

    UPDATE accounter_schema.audit_logs a
    SET user_id = m.new_id
    FROM user_id_merge m
    WHERE a.user_id = m.old_id;

    UPDATE accounter_schema.audit_logs a
    SET entity_id = m.new_id::TEXT
    FROM user_id_merge m
    WHERE a.entity = 'BusinessUser'
      AND a.entity_id = m.old_id::TEXT;

    -- An entry's details can name people too: who had finalized a year that was finalized again, who
    -- changed a setting. An id is unique, so it is replaced wherever it stands, and one merged id at a
    -- time, because one entry can name several.
    DO $$
    DECLARE
      v_merge RECORD;
    BEGIN
      FOR v_merge IN SELECT old_id::TEXT AS old_id, new_id::TEXT AS new_id FROM user_id_merge
      LOOP
        UPDATE accounter_schema.audit_logs
        SET details = REPLACE(details::TEXT, v_merge.old_id, v_merge.new_id)::JSONB
        WHERE STRPOS(details::TEXT, v_merge.old_id) > 0;
      END LOOP;
    END $$;

    -- Overrides that would collide once merged: keep the canonical id's, else the earliest.
    DELETE FROM accounter_schema.user_permission_overrides
    WHERE id IN (
      SELECT id
      FROM (
        SELECT
          o.id,
          ROW_NUMBER() OVER (
            PARTITION BY COALESCE(m.new_id, o.user_id), o.business_id, o.permission_id
            ORDER BY (m.old_id IS NULL) DESC, o.created_at, o.id
          ) AS rn
        FROM accounter_schema.user_permission_overrides o
        LEFT JOIN user_id_merge m ON m.old_id = o.user_id
      ) ranked
      WHERE rn > 1
    );

    UPDATE accounter_schema.user_permission_overrides o
    SET user_id = m.new_id
    FROM user_id_merge m
    WHERE o.user_id = m.old_id;

    -- The dynamic report tables FORCE row level security, which would hide every row from a
    -- migration that runs without a tenant session.
    ALTER TABLE accounter_schema.dynamic_report_template_snapshots NO FORCE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.dynamic_report_threads NO FORCE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.dynamic_report_comments NO FORCE ROW LEVEL SECURITY;

    UPDATE accounter_schema.dynamic_report_template_snapshots s
    SET created_by = m.new_id
    FROM user_id_merge m
    WHERE s.created_by = m.old_id;

    -- Approval stamps: { "<entityId>": { "status", "setBy", "setAt", "system" }, ... }. Older rows
    -- may hold the object as a JSON string; the rewritten value is always the object.
    WITH normalized AS (
      SELECT
        s.id,
        CASE
          WHEN jsonb_typeof(s.leaf_approvals) = 'string' THEN (s.leaf_approvals #>> '{}')::JSONB
          ELSE s.leaf_approvals
        END AS approvals
      FROM accounter_schema.dynamic_report_template_snapshots s
      WHERE s.leaf_approvals IS NOT NULL
    ),
    affected AS (
      SELECT n.id, n.approvals
      FROM normalized n
      WHERE jsonb_typeof(n.approvals) = 'object'
        AND EXISTS (
          SELECT 1
          FROM jsonb_each(n.approvals) e
          JOIN user_id_merge m ON m.old_id::TEXT = e.value ->> 'setBy'
        )
    )
    UPDATE accounter_schema.dynamic_report_template_snapshots s
    SET leaf_approvals = (
      SELECT jsonb_object_agg(
        e.key,
        CASE
          WHEN m.new_id IS NULL THEN e.value
          ELSE jsonb_set(e.value, '{setBy}', to_jsonb(m.new_id::TEXT))
        END
      )
      FROM jsonb_each(a.approvals) e
      LEFT JOIN user_id_merge m ON m.old_id::TEXT = e.value ->> 'setBy'
    )
    FROM affected a
    WHERE s.id = a.id;

    UPDATE accounter_schema.dynamic_report_threads t
    SET resolved_by = m.new_id
    FROM user_id_merge m
    WHERE t.resolved_by = m.old_id;

    UPDATE accounter_schema.dynamic_report_comments c
    SET author_id = m.new_id
    FROM user_id_merge m
    WHERE c.author_id = m.old_id;

    ALTER TABLE accounter_schema.dynamic_report_template_snapshots FORCE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.dynamic_report_threads FORCE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.dynamic_report_comments FORCE ROW LEVEL SECURITY;

    -- An employee is linked to at most one user per business. Deleting the merged memberships below
    -- would unlink the employee (ON DELETE SET NULL), so the key goes first and comes back after.
    ALTER TABLE accounter_schema.employees DROP CONSTRAINT employees_user_fk;
    ALTER TABLE accounter_schema.employees NO FORCE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.saved_report_views NO FORCE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.discussion_messages NO FORCE ROW LEVEL SECURITY;

    -- Two employees of one business linked to two ids of the same person: keep the first link.
    UPDATE accounter_schema.employees e
    SET user_id = NULL
    FROM (
      SELECT
        e2.business_id,
        ROW_NUMBER() OVER (
          PARTITION BY COALESCE(m.new_id, e2.user_id), e2.owner_id
          ORDER BY (m.old_id IS NULL) DESC, e2.business_id
        ) AS rn
      FROM accounter_schema.employees e2
      LEFT JOIN user_id_merge m ON m.old_id = e2.user_id
      WHERE e2.user_id IS NOT NULL
    ) ranked
    WHERE ranked.business_id = e.business_id
      AND ranked.rn > 1;

    -- Two saved views of one report with the same name, under two ids of the same person: both stay,
    -- and the one of the merged id gets a suffix.
    UPDATE accounter_schema.saved_report_views v
    SET name = LEFT(v.name, 48) || ' (' || RIGHT(v.id::TEXT, 8) || ')'
    FROM user_id_merge m
    WHERE v.user_id = m.old_id
      AND EXISTS (
        SELECT 1
        FROM accounter_schema.saved_report_views other
        LEFT JOIN user_id_merge om ON om.old_id = other.user_id
        WHERE other.id <> v.id
          AND other.owner_id = v.owner_id
          AND other.report = v.report
          AND LOWER(other.name) = LOWER(v.name)
          AND COALESCE(om.new_id, other.user_id) = m.new_id
      );

    -- People mentioned in a message, in their order, each once.
    UPDATE accounter_schema.discussion_messages d
    SET mentions = (
      SELECT ARRAY_AGG(merged.user_id ORDER BY merged.position)
      FROM (
        SELECT COALESCE(m.new_id, mention.user_id) AS user_id, MIN(mention.position) AS position
        FROM UNNEST(d.mentions) WITH ORDINALITY AS mention(user_id, position)
        LEFT JOIN user_id_merge m ON m.old_id = mention.user_id
        GROUP BY 1
      ) merged
    )
    WHERE EXISTS (SELECT 1 FROM user_id_merge m WHERE m.old_id = ANY (d.mentions));

    ALTER TABLE accounter_schema.employees FORCE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.saved_report_views FORCE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.discussion_messages FORCE ROW LEVEL SECURITY;

    -- Every other column that names a user. Row level security is lifted where it is forced, as above,
    -- and the updated_at triggers are off: whose id a record names changed, not the record.
    DO $$
    DECLARE
      v_ref RECORD;
      v_forced BOOLEAN;
    BEGIN
      FOR v_ref IN
        SELECT *
        FROM (
          VALUES
            ('agent_feedback', 'user_id'),
            ('discussion_messages', 'author_id'),
            ('discussions', 'resolved_by'),
            ('discussions', 'started_by'),
            ('employee_fund_accounts', 'created_by'),
            ('employee_leave_balances', 'created_by'),
            ('employee_tax_profiles', 'created_by'),
            ('employee_terms', 'created_by'),
            ('employees', 'user_id'),
            ('financial_statements', 'finalized_by'),
            ('financial_statements_replaced_finals', 'finalized_by'),
            ('financial_statements_replaced_finals', 'replaced_by'),
            ('payroll_employer_settings', 'updated_by'),
            ('payroll_leave_days', 'created_by'),
            ('payroll_month_inputs', 'approved_by'),
            ('payroll_month_inputs', 'created_by'),
            ('payroll_month_inputs', 'submitted_by'),
            ('payroll_run_files', 'created_by'),
            ('payroll_runs', 'approved_by'),
            ('payroll_runs', 'created_by'),
            ('payroll_runs', 'finalized_by'),
            ('payslips', 'created_by'),
            ('saved_report_views', 'user_id'),
            ('workspace_requests', 'decided_by_user_id')
        ) AS refs(table_name, column_name)
      LOOP
        SELECT c.relforcerowsecurity INTO v_forced
        FROM pg_class c
        WHERE c.oid = FORMAT('accounter_schema.%I', v_ref.table_name)::REGCLASS;

        IF v_forced THEN
          EXECUTE FORMAT('ALTER TABLE accounter_schema.%I NO FORCE ROW LEVEL SECURITY', v_ref.table_name);
        END IF;
        EXECUTE FORMAT('ALTER TABLE accounter_schema.%I DISABLE TRIGGER USER', v_ref.table_name);

        EXECUTE FORMAT(
          'UPDATE accounter_schema.%1$I t SET %2$I = m.new_id FROM user_id_merge m WHERE t.%2$I = m.old_id',
          v_ref.table_name, v_ref.column_name
        );

        EXECUTE FORMAT('ALTER TABLE accounter_schema.%I ENABLE TRIGGER USER', v_ref.table_name);
        IF v_forced THEN
          EXECUTE FORMAT('ALTER TABLE accounter_schema.%I FORCE ROW LEVEL SECURITY', v_ref.table_name);
        END IF;
      END LOOP;
    END $$;

    -- Replace the merged identities' memberships with their merged form. Delete and insert rather
    -- than update: the updated_at trigger would otherwise stamp every row with NOW(), and the
    -- most recently updated membership is the one a user lands in.
    DELETE FROM accounter_schema.business_users
    WHERE user_id IN (SELECT old_id FROM user_id_merge UNION SELECT new_id FROM user_id_merge);

    INSERT INTO accounter_schema.business_users
      (user_id, auth0_user_id, business_id, role_id, created_at, updated_at)
    SELECT user_id, auth0_user_id, business_id, role_id, created_at, updated_at
    FROM merged_memberships;

    ALTER TABLE accounter_schema.invitations
      ADD CONSTRAINT invitations_user_business_fkey
      FOREIGN KEY (user_id, business_id)
      REFERENCES accounter_schema.business_users(user_id, business_id)
      ON UPDATE CASCADE ON DELETE CASCADE;

    ALTER TABLE accounter_schema.invitations
      ADD CONSTRAINT invitations_invited_by_fkey
      FOREIGN KEY (invited_by_user_id, invited_by_business_id)
      REFERENCES accounter_schema.business_users(user_id, business_id)
      ON UPDATE CASCADE ON DELETE SET NULL;

    ALTER TABLE accounter_schema.audit_logs
      ADD CONSTRAINT audit_logs_user_business_fkey
      FOREIGN KEY (user_id, business_id)
      REFERENCES accounter_schema.business_users(user_id, business_id)
      ON UPDATE CASCADE ON DELETE SET NULL;

    ALTER TABLE accounter_schema.user_permission_overrides
      ADD CONSTRAINT user_permission_overrides_user_id_business_id_fkey
      FOREIGN KEY (user_id, business_id)
      REFERENCES accounter_schema.business_users(user_id, business_id)
      ON UPDATE CASCADE ON DELETE CASCADE;

    -- Validating a foreign key reads the table as its owner, which forced row level security filters.
    ALTER TABLE accounter_schema.employees NO FORCE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.employees
      ADD CONSTRAINT employees_user_fk
      FOREIGN KEY (user_id, owner_id)
      REFERENCES accounter_schema.business_users(user_id, business_id)
      ON UPDATE CASCADE ON DELETE SET NULL (user_id);
    ALTER TABLE accounter_schema.employees FORCE ROW LEVEL SECURITY;

    -- ======================================================================
    -- 5. Backfill the identities and link the memberships to them
    -- ======================================================================
    INSERT INTO accounter_schema.user_accounts (id, auth0_user_id, created_at, updated_at)
    SELECT user_id, MAX(auth0_user_id), MIN(created_at), MAX(updated_at)
    FROM accounter_schema.business_users
    GROUP BY user_id;

    ALTER TABLE accounter_schema.business_users
      ADD CONSTRAINT business_users_user_account_fkey
      FOREIGN KEY (user_id)
      REFERENCES accounter_schema.user_accounts(id)
      ON UPDATE CASCADE ON DELETE RESTRICT;

    -- ======================================================================
    -- 6. Memberships written by the server this one replaces
    -- ======================================================================
    CREATE FUNCTION accounter_schema.business_users_ensure_account()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    AS $$
    BEGIN
      INSERT INTO accounter_schema.user_accounts (id)
      VALUES (NEW.user_id)
      ON CONFLICT (id) DO NOTHING;

      IF NEW.auth0_user_id IS NOT NULL THEN
        UPDATE accounter_schema.user_accounts ua
        SET auth0_user_id = NEW.auth0_user_id
        WHERE ua.id = NEW.user_id
          AND ua.auth0_user_id IS NULL
          AND NOT EXISTS (
            SELECT 1
            FROM accounter_schema.user_accounts other
            WHERE other.auth0_user_id = NEW.auth0_user_id
          );
      END IF;

      RETURN NEW;
    END $$;

    CREATE TRIGGER business_users_ensure_account
      BEFORE INSERT OR UPDATE OF auth0_user_id ON accounter_schema.business_users
      FOR EACH ROW
      EXECUTE FUNCTION accounter_schema.business_users_ensure_account();
  `,
} satisfies MigrationExecutor;
