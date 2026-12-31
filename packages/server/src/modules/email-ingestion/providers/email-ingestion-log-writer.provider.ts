import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { DBProvider } from '../../app-providers/db.provider.js';
import type { IngestOutcome } from '../contracts.js';
import {
  capHeader,
  EMAIL_INGESTION_LOG_RETENTION_DAYS,
  EMAIL_INGESTION_LOG_SERVER_ERROR,
  parseEmailTreatmentSummary,
} from '../helpers/email-ingestion-log.helper.js';
import { withTenantContext } from '../helpers/email-ingestion-tenant-context.helper.js';
import type {
  IDeleteExpiredEmailIngestionLogQuery,
  IUpdateEmailIngestionLogForIngestQuery,
  IUpsertEmailIngestionLogForControlQuery,
} from '../types.js';

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

// A control retry for the same delivery (same correlation id) refreshes the row and points it at
// the newer grant. The outcome is left alone: it belongs to the ingest step.
const upsertEmailIngestionLogForControl = sql<IUpsertEmailIngestionLogForControlQuery>`
  INSERT INTO accounter_schema.email_ingestion_log
    (owner_id, correlation_id, grant_jti, message_id, received_at, from_address, from_name, subject, classification, business_id)
  VALUES ($ownerId!, $correlationId, $grantJti, $messageId!, $receivedAt, $fromAddress, $fromName, $subject, $classification, $businessId)
  ON CONFLICT (owner_id, correlation_id) WHERE correlation_id IS NOT NULL
  DO UPDATE SET
    grant_jti = EXCLUDED.grant_jti,
    message_id = EXCLUDED.message_id,
    from_address = EXCLUDED.from_address,
    from_name = EXCLUDED.from_name,
    subject = EXCLUDED.subject,
    classification = EXCLUDED.classification,
    business_id = EXCLUDED.business_id
  RETURNING id
`;

const deleteExpiredEmailIngestionLog = sql<IDeleteExpiredEmailIngestionLogQuery>`
  DELETE FROM accounter_schema.email_ingestion_log
   WHERE owner_id = $ownerId
     AND received_at < now() - make_interval(days => $retentionDays::int)
`;

// The charge is linked only when it exists and belongs to the tenant: for INSERTED the ingest id
// is the new charge id, unless nothing new was persisted; for DUPLICATE it is the charge of the
// first delivery, which may since have been deleted or merged away.
const updateEmailIngestionLogForIngest = sql<IUpdateEmailIngestionLogForIngestQuery>`
  UPDATE accounter_schema.email_ingestion_log
     SET outcome = $outcome,
         reason_code = $reasonCode,
         document_count = $documentCount,
         treatment = $treatment,
         charge_id = (
           SELECT c.id
             FROM accounter_schema.charges c
            WHERE c.id = $chargeCandidateId
              AND c.owner_id = $ownerId
         )
   WHERE owner_id = $ownerId
     AND grant_jti = $grantJti
  RETURNING id
`;

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

export type RecordControlInput = {
  tenantId: string;
  correlationId?: string | null;
  grantJti: string;
  messageId: string;
  /** ISO-8601 receipt time from the gateway; the server time is used when missing or invalid. */
  receivedAt?: string | null;
  fromAddress?: string | null;
  fromName?: string | null;
  subject?: string | null;
  classification?: string | null;
  businessId?: string | null;
};

export type RecordIngestInput = {
  tenantId: string;
  grantJti: string;
  /** Null when the ingest step threw instead of answering. */
  outcome: IngestOutcome | null;
  reasonCode?: string | null;
  documentCount: number;
  /** The ingest id (INSERTED) or existing ingest id (DUPLICATE); linked only if it is a charge. */
  chargeCandidateId?: string | null;
  /** The gateway's treatment summary, as received; parsed and capped before it is stored. */
  treatment?: unknown;
};

function parseReceivedAt(value: string | null | undefined): Date {
  if (value) {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
      return date;
    }
  }
  return new Date();
}

function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// ---------------------------------------------------------------------------
// Writer: control plane
// ---------------------------------------------------------------------------

/**
 * Writes the per-business email log from the gateway control plane, where there is no user
 * session: every write runs on a client pinned to the email's tenant (see
 * {@link withTenantContext}), so the table's RLS holds the tenant to its own rows.
 *
 * Logging is best effort. Both methods catch and log their own failures and resolve to false, so
 * a problem with the log never fails control or ingest.
 */
@Injectable({
  scope: Scope.Singleton,
  global: true,
})
export class EmailIngestionLogWriterProvider {
  constructor(private dbProvider: DBProvider) {}

  /**
   * Record that control accepted an email for the tenant, and drop the tenant's rows past the
   * retention period in the same transaction.
   */
  async recordControl(input: RecordControlInput): Promise<boolean> {
    try {
      await withTenantContext(this.dbProvider.pool, input.tenantId, async client => {
        await upsertEmailIngestionLogForControl.run(
          {
            ownerId: input.tenantId,
            correlationId: capHeader(input.correlationId, 200),
            grantJti: input.grantJti,
            messageId: capHeader(input.messageId, 1000) ?? '',
            receivedAt: parseReceivedAt(input.receivedAt),
            fromAddress: capHeader(input.fromAddress, 320),
            fromName: capHeader(input.fromName, 200),
            subject: capHeader(input.subject, 500),
            classification: input.classification ?? null,
            businessId: input.businessId ?? null,
          },
          client,
        );
        await deleteExpiredEmailIngestionLog.run(
          { ownerId: input.tenantId, retentionDays: EMAIL_INGESTION_LOG_RETENTION_DAYS },
          client,
        );
      });
      return true;
    } catch (err) {
      console.error(
        `[email-ingestion] failed to write the email log at control (correlationId=${
          input.correlationId ?? 'none'
        }): ${describeError(err)}`,
      );
      return false;
    }
  }

  /** Record the ingest step's answer on the row control wrote for the same grant. */
  async recordIngest(input: RecordIngestInput): Promise<boolean> {
    try {
      const rows = await withTenantContext(this.dbProvider.pool, input.tenantId, client =>
        updateEmailIngestionLogForIngest.run(
          {
            ownerId: input.tenantId,
            grantJti: input.grantJti,
            outcome: input.outcome,
            reasonCode:
              input.reasonCode ?? (input.outcome ? null : EMAIL_INGESTION_LOG_SERVER_ERROR),
            documentCount: input.documentCount,
            chargeCandidateId: input.chargeCandidateId ?? null,
            treatment: parseEmailTreatmentSummary(input.treatment),
          },
          client,
        ),
      );
      return rows.length > 0;
    } catch (err) {
      console.error(
        `[email-ingestion] failed to write the email log at ingest (grant=${input.grantJti}): ${describeError(err)}`,
      );
      return false;
    }
  }
}
