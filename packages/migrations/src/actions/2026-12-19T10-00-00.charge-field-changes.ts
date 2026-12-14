import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * A change history of each charge's own fields: which field changed, from what to what, when, and
 * who asked for it (the user, the agent client, the request). Before this nothing recorded a change
 * to a charge's type, tax category, flags or accountant status, so "who set this charge to
 * INTERNAL?" could not be answered.
 *
 * Written by triggers on `charges`, not by the server, so every path is covered: `updateCharge`,
 * `updateCharges`, `updateChargesFields`, accountant approval and its automatic APPROVED to
 * PENDING degrade, the tax category replacement, merges (which delete the merged charges), and an
 * edit made straight in the database.
 *
 * - One row per changed field, plus one row (`field = 'DELETED'`) when a charge is deleted.
 * - `charge_id` has no foreign key on purpose: the history of a deleted (merged) charge stays.
 * - `old_value` and `new_value` are the values as text (an enum label, a UUID, `true`/`false`).
 * - Who: `user_id`, `auth_type`, `agent_client` and `request_id` are read from the session settings
 *   the server's `TenantAwareDBClient` sets on every transaction (`app.current_user_id`,
 *   `app.auth_type`, `app.agent_client`, `app.request_id`). `request_id` is the id on the
 *   request's log lines. A change made outside the server has them NULL, and `db_user` names the
 *   database role that made it.
 * - RLS is the standard tenant shape. The triggers insert as the role that changed the charge, so
 *   the row passes the same write-target check the charge did. A role that is subject to RLS and
 *   has no business context set (a migration run as the table owner after lifting FORCE on
 *   `charges`) would fail that check, so the trigger records nothing for it instead of failing
 *   the change. A role that bypasses RLS (a superuser) is recorded.
 * - Rows are only ever inserted. No policy forbids an update or delete, but nothing in the server
 *   issues one.
 *
 * Reverting: the migrator is forward-only. By hand:
 * `DROP TRIGGER IF EXISTS charges_record_field_changes ON accounter_schema.charges;`
 * `DROP TRIGGER IF EXISTS charges_record_deletion ON accounter_schema.charges;`
 * `DROP FUNCTION IF EXISTS accounter_schema.record_charge_field_changes();`
 * `DROP TABLE IF EXISTS accounter_schema.charge_field_changes;`
 */
export default {
  name: '2026-12-19T10-00-00.charge-field-changes.sql',
  run: ({ sql }) => sql`
create table if not exists accounter_schema.charge_field_changes
(
    id           uuid        default uuidv7() not null
        constraint charge_field_changes_pk
            primary key,
    owner_id     uuid                         not null
        constraint charge_field_changes_owner_id_fk
            references accounter_schema.businesses
            on delete cascade,
    charge_id    uuid                         not null,
    field        text                         not null
        constraint charge_field_changes_field_check
            check (field in (
                'TYPE', 'USER_DESCRIPTION', 'TAX_CATEGORY', 'ACCOUNTANT_STATUS', 'OPTIONAL_VAT',
                'OPTIONAL_DOCUMENTS', 'IS_PROPERTY', 'INVOICE_PAYMENT_CURRENCY_DIFF', 'DELETED'
            )),
    old_value    text,
    new_value    text,
    changed_at   timestamptz default now()    not null,
    user_id      uuid,
    auth_type    text,
    agent_client text,
    request_id   text,
    db_user      text        default current_user not null
);

comment on table accounter_schema.charge_field_changes is
    'Change history of the own fields of charges, written by triggers on charges';
comment on column accounter_schema.charge_field_changes.charge_id is
    'The changed charge. No foreign key: the history of a deleted charge stays';
comment on column accounter_schema.charge_field_changes.user_id is
    'The acting user (app.current_user_id). NULL for an API key or a change made outside the server';
comment on column accounter_schema.charge_field_changes.agent_client is
    'The X-Agent-Client header of the request (app.agent_client), when an agent made the change';
comment on column accounter_schema.charge_field_changes.request_id is
    'The request id on the server log lines of the request that made the change (app.request_id)';
comment on column accounter_schema.charge_field_changes.db_user is
    'The database role that made the change';

create index if not exists charge_field_changes_charge_id_changed_at_idx
    on accounter_schema.charge_field_changes (charge_id, changed_at desc);

create index if not exists charge_field_changes_owner_id_idx
    on accounter_schema.charge_field_changes (owner_id);

alter table accounter_schema.charge_field_changes enable row level security;
alter table accounter_schema.charge_field_changes force row level security;

drop policy if exists tenant_isolation on accounter_schema.charge_field_changes;
create policy tenant_isolation on accounter_schema.charge_field_changes
    for all
    using (owner_id = any (accounter_schema.get_current_business_scope()))
    with check (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_delete on accounter_schema.charge_field_changes;
create policy tenant_isolation_delete on accounter_schema.charge_field_changes
    as restrictive
    for delete
    using (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_update on accounter_schema.charge_field_changes;
create policy tenant_isolation_update on accounter_schema.charge_field_changes
    as restrictive
    for update
    using (owner_id = accounter_schema.get_current_business_id());

create or replace function accounter_schema.record_charge_field_changes()
    returns trigger
    language plpgsql
as
$$
DECLARE
    v_row         accounter_schema.charges;
    v_business_id text := nullif(current_setting('app.current_business_id', true), '');
    v_user_id     text := nullif(current_setting('app.current_user_id', true), '');
BEGIN
    IF TG_OP = 'DELETE' THEN
        v_row := OLD;
    ELSE
        v_row := NEW;
    END IF;

    -- Insert only where the row passes the RLS check, see the migration comment
    IF v_business_id IS DISTINCT FROM v_row.owner_id::text
        AND NOT (SELECT r.rolsuper OR r.rolbypassrls FROM pg_catalog.pg_roles r WHERE r.rolname = current_user)
    THEN
        RETURN NULL;
    END IF;

    INSERT INTO accounter_schema.charge_field_changes
        (owner_id, charge_id, field, old_value, new_value, user_id, auth_type, agent_client, request_id)
    SELECT v_row.owner_id,
           v_row.id,
           c.field,
           c.old_value,
           c.new_value,
           CASE
               WHEN v_user_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                   THEN v_user_id::uuid
           END,
           nullif(current_setting('app.auth_type', true), ''),
           nullif(current_setting('app.agent_client', true), ''),
           nullif(current_setting('app.request_id', true), '')
    FROM (
        SELECT 'DELETED' AS field, OLD.type::text AS old_value, NULL::text AS new_value
        WHERE TG_OP = 'DELETE'
        UNION ALL
        SELECT v.field, v.old_value, v.new_value
        FROM (VALUES
            ('TYPE', OLD.type::text, NEW.type::text),
            ('USER_DESCRIPTION', OLD.user_description, NEW.user_description),
            ('TAX_CATEGORY', OLD.tax_category_id::text, NEW.tax_category_id::text),
            ('ACCOUNTANT_STATUS', OLD.accountant_status::text, NEW.accountant_status::text),
            ('OPTIONAL_VAT', OLD.optional_vat::text, NEW.optional_vat::text),
            ('OPTIONAL_DOCUMENTS', OLD.documents_optional_flag::text, NEW.documents_optional_flag::text),
            ('IS_PROPERTY', OLD.is_property::text, NEW.is_property::text),
            ('INVOICE_PAYMENT_CURRENCY_DIFF', OLD.invoice_payment_currency_diff::text,
                NEW.invoice_payment_currency_diff::text)
        ) AS v(field, old_value, new_value)
        WHERE TG_OP = 'UPDATE' AND v.old_value IS DISTINCT FROM v.new_value
    ) AS c;

    RETURN NULL;
END;
$$;

drop trigger if exists charges_record_field_changes on accounter_schema.charges;
create trigger charges_record_field_changes
    after update of type, user_description, tax_category_id, accountant_status, optional_vat,
        documents_optional_flag, is_property, invoice_payment_currency_diff
    on accounter_schema.charges
    for each row
    when (
        old.type is distinct from new.type
        or old.user_description is distinct from new.user_description
        or old.tax_category_id is distinct from new.tax_category_id
        or old.accountant_status is distinct from new.accountant_status
        or old.optional_vat is distinct from new.optional_vat
        or old.documents_optional_flag is distinct from new.documents_optional_flag
        or old.is_property is distinct from new.is_property
        or old.invoice_payment_currency_diff is distinct from new.invoice_payment_currency_diff
    )
execute function accounter_schema.record_charge_field_changes();

drop trigger if exists charges_record_deletion on accounter_schema.charges;
create trigger charges_record_deletion
    after delete
    on accounter_schema.charges
    for each row
execute function accounter_schema.record_charge_field_changes();
`,
} satisfies MigrationExecutor;
