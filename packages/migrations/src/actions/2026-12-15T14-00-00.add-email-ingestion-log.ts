import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * A per-business log of the email that reached the v2 ingest pipeline, so a business owner can
 * see what happened to each email sent to their ingest address. Before this the only record was
 * the gateway's container logs and `email_ingestion_quarantine`, neither visible in the app.
 *
 * The control step writes one row per email (`requestIngestControl`), the ingest step updates it
 * with the outcome (`ingestEmail`). Bodies and files are never stored, only the headers below and
 * a short treatment summary from the gateway (which attachments were kept, whether the body was
 * rendered, what the configured internal links returned).
 *
 * - `correlation_id` is the gateway's id for one delivery. It is unique per owner when set, so a
 *   control retry updates the same row instead of adding one.
 * - `grant_jti` is the latest grant control issued for the row; ingest finds its row by it.
 * - `outcome` is NULL until ingest answers. A row that stays NULL means the gateway never reached
 *   ingest (or ingest failed before it could answer).
 *
 * Retention is 180 days: the control step deletes the tenant's older rows when it writes a new
 * one. Nothing reads this table for idempotency or dedup.
 *
 * Tenant RLS follows `2026-12-12T10-00-00.add-email-ingestion-sender-tag-rules`. `id` defaults to
 * `uuidv7()`, per `uuidv7-id-defaults.test.ts`.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE IF EXISTS accounter_schema.email_ingestion_log;`
 */
export default {
  name: '2026-12-15T14-00-00.add-email-ingestion-log.sql',
  run: ({ sql }) => sql`
create table if not exists accounter_schema.email_ingestion_log
(
    id             uuid        default uuidv7() not null
        constraint email_ingestion_log_pk
            primary key,
    owner_id       uuid                         not null
        constraint email_ingestion_log_owner_id_fk
            references accounter_schema.businesses
            on delete cascade,
    correlation_id text,
    grant_jti      text,
    message_id     text                         not null,
    received_at    timestamptz default now()    not null,
    from_address   text,
    from_name      text,
    subject        text,
    classification text,
    business_id    uuid
        constraint email_ingestion_log_business_id_fk
            references accounter_schema.businesses
            on delete set null,
    outcome        text,
    reason_code    text,
    document_count integer,
    charge_id      uuid
        constraint email_ingestion_log_charge_id_fk
            references accounter_schema.charges
            on delete set null,
    treatment      jsonb,
    created_at     timestamptz default now()    not null,
    updated_at     timestamptz default now()    not null,
    constraint email_ingestion_log_outcome_check
        check (outcome in ('inserted', 'duplicate', 'quarantined', 'rejected', 'ignored')),
    constraint email_ingestion_log_document_count_check
        check (document_count >= 0)
);

create index if not exists email_ingestion_log_owner_received_idx
    on accounter_schema.email_ingestion_log (owner_id, received_at desc);

create unique index if not exists email_ingestion_log_owner_correlation_unique
    on accounter_schema.email_ingestion_log (owner_id, correlation_id)
    where correlation_id is not null;

create index if not exists email_ingestion_log_owner_grant_idx
    on accounter_schema.email_ingestion_log (owner_id, grant_jti)
    where grant_jti is not null;

create index if not exists email_ingestion_log_business_id_idx
    on accounter_schema.email_ingestion_log (business_id);

create index if not exists email_ingestion_log_charge_id_idx
    on accounter_schema.email_ingestion_log (charge_id);

drop trigger if exists set_updated_at on accounter_schema.email_ingestion_log;
create trigger set_updated_at
    before update on accounter_schema.email_ingestion_log
    for each row
    execute function accounter_schema.update_general_updated_at();

alter table accounter_schema.email_ingestion_log enable row level security;
alter table accounter_schema.email_ingestion_log force row level security;

drop policy if exists tenant_isolation on accounter_schema.email_ingestion_log;
create policy tenant_isolation on accounter_schema.email_ingestion_log
    for all
    using (owner_id = any (accounter_schema.get_current_business_scope()))
    with check (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_delete on accounter_schema.email_ingestion_log;
create policy tenant_isolation_delete on accounter_schema.email_ingestion_log
    as restrictive
    for delete
    using (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_update on accounter_schema.email_ingestion_log;
create policy tenant_isolation_update on accounter_schema.email_ingestion_log
    as restrictive
    for update
    using (owner_id = accounter_schema.get_current_business_id());
`,
} satisfies MigrationExecutor;
