import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Email-sender tagging rules: a tenant can say "mail sent into my ingest alias from
 * person_a@example.com tags the resulting charge with tag X".
 *
 * `email_ingestion_sender_tag_rules` holds one row per (owner, sender, tag). `sender_email` is
 * stored normalized by the server (trimmed, lower-cased, `+suffix` stripped from the local part),
 * the same normalization the control step applies to the live From header before it looks rules
 * up, so the lookup is a plain equality. A sender may map to several tags; deleting a tag deletes
 * its rules.
 *
 * Rules are resolved at control time and bound to the grant (`email_ingestion_grants.tag_ids`),
 * like `business_id` and `classification`, so the ingest step applies exactly what control
 * decided and does not trust the gateway-supplied `sender` of the ingest call. NULL `tag_ids`
 * means no rule matched (or the grant predates the column) and ingest adds no tags.
 *
 * Tenant RLS follows `2026-12-07T12-00-00.tax-incentive-regimes`. `id` defaults to `uuidv7()`, per
 * `uuidv7-id-defaults.test.ts`.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE IF EXISTS accounter_schema.email_ingestion_sender_tag_rules;
 * ALTER TABLE accounter_schema.email_ingestion_grants DROP COLUMN IF EXISTS tag_ids;`
 */
export default {
  name: '2026-12-12T10-00-00.add-email-ingestion-sender-tag-rules.sql',
  run: ({ sql }) => sql`
create table if not exists accounter_schema.email_ingestion_sender_tag_rules
(
    id           uuid        default uuidv7() not null
        constraint email_ingestion_sender_tag_rules_pk
            primary key,
    owner_id     uuid                         not null
        constraint email_ingestion_sender_tag_rules_businesses_id_fk
            references accounter_schema.businesses
            on delete cascade,
    sender_email text                         not null,
    tag_id       uuid                         not null
        constraint email_ingestion_sender_tag_rules_tags_id_fk
            references accounter_schema.tags
            on delete cascade,
    is_active    boolean     default true     not null,
    created_at   timestamptz default now()    not null,
    updated_at   timestamptz default now()    not null,
    constraint email_ingestion_sender_tag_rules_sender_email_check
        check (sender_email = lower(btrim(sender_email)) and sender_email like '%_@_%')
);

create unique index if not exists email_ingestion_sender_tag_rules_owner_sender_tag_unique
    on accounter_schema.email_ingestion_sender_tag_rules (owner_id, sender_email, tag_id);

create index if not exists email_ingestion_sender_tag_rules_active_lookup_idx
    on accounter_schema.email_ingestion_sender_tag_rules (owner_id, sender_email)
    where is_active;

create index if not exists email_ingestion_sender_tag_rules_tag_id_idx
    on accounter_schema.email_ingestion_sender_tag_rules (tag_id);

drop trigger if exists set_updated_at on accounter_schema.email_ingestion_sender_tag_rules;
create trigger set_updated_at
    before update on accounter_schema.email_ingestion_sender_tag_rules
    for each row
    execute function accounter_schema.update_general_updated_at();

alter table accounter_schema.email_ingestion_sender_tag_rules enable row level security;
alter table accounter_schema.email_ingestion_sender_tag_rules force row level security;

drop policy if exists tenant_isolation on accounter_schema.email_ingestion_sender_tag_rules;
create policy tenant_isolation on accounter_schema.email_ingestion_sender_tag_rules
    for all
    using (owner_id = any (accounter_schema.get_current_business_scope()))
    with check (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_delete on accounter_schema.email_ingestion_sender_tag_rules;
create policy tenant_isolation_delete on accounter_schema.email_ingestion_sender_tag_rules
    as restrictive
    for delete
    using (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_update on accounter_schema.email_ingestion_sender_tag_rules;
create policy tenant_isolation_update on accounter_schema.email_ingestion_sender_tag_rules
    as restrictive
    for update
    using (owner_id = accounter_schema.get_current_business_id());

alter table accounter_schema.email_ingestion_grants
    add column if not exists tag_ids uuid[];
`,
} satisfies MigrationExecutor;
