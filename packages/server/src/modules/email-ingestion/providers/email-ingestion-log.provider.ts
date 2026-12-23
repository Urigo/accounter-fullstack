import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import {
  EMAIL_INGESTION_LOG_RETENTION_DAYS,
  EMAIL_INGESTION_LOG_SERVER_ERROR,
  EMAIL_INGESTION_LOG_STALE_MINUTES,
} from '../helpers/email-ingestion-log.helper.js';
import type {
  ICountEmailIngestionLogQuery,
  IListEmailIngestionLogQuery,
  IListEmailIngestionLogResult,
} from '../types.js';

// The control plane writes this log; see email-ingestion-log-writer.provider.ts.

const listEmailIngestionLog = sql<IListEmailIngestionLogQuery>`
  SELECT id, owner_id, correlation_id, message_id, received_at, from_address, from_name, subject,
         classification, business_id, outcome, reason_code, document_count, charge_id, treatment
    FROM accounter_schema.email_ingestion_log
   WHERE owner_id = ANY($ownerIds::uuid[])
     AND received_at >= now() - make_interval(days => $retentionDays::int)
     AND (
       $problemsOnly::boolean IS NOT TRUE
       OR outcome IN ('quarantined', 'rejected')
       OR reason_code = $serverErrorCode
       OR (document_count = 0 AND outcome IS DISTINCT FROM 'ignored')
       OR (outcome IS NULL AND received_at < now() - make_interval(mins => $staleMinutes::int))
     )
   ORDER BY received_at DESC, id DESC
   LIMIT $limit
  OFFSET $offset
`;

const countEmailIngestionLog = sql<ICountEmailIngestionLogQuery>`
  SELECT count(*)::int AS "total!"
    FROM accounter_schema.email_ingestion_log
   WHERE owner_id = ANY($ownerIds::uuid[])
     AND received_at >= now() - make_interval(days => $retentionDays::int)
     AND (
       $problemsOnly::boolean IS NOT TRUE
       OR outcome IN ('quarantined', 'rejected')
       OR reason_code = $serverErrorCode
       OR (document_count = 0 AND outcome IS DISTINCT FROM 'ignored')
       OR (outcome IS NULL AND received_at < now() - make_interval(mins => $staleMinutes::int))
     )
`;

// ---------------------------------------------------------------------------
// Reader: the business owner's view
// ---------------------------------------------------------------------------

export type EmailIngestionLogPage = {
  items: IListEmailIngestionLogResult[];
  totalCount: number;
};

export const EMAIL_INGESTION_LOG_MAX_LIMIT = 200;

/**
 * Reads the email log for the businesses in the caller's scope, newest first. Runs on
 * TenantAwareDBClient, so the table's RLS applies on top of the explicit owner filter.
 */
@Injectable({ scope: Scope.Operation })
export class EmailIngestionLogProvider {
  constructor(private db: TenantAwareDBClient) {}

  async list(args: {
    ownerIds: readonly string[];
    problemsOnly?: boolean | null;
    limit?: number | null;
    offset?: number | null;
  }): Promise<EmailIngestionLogPage> {
    if (args.ownerIds.length === 0) {
      return { items: [], totalCount: 0 };
    }
    const filter = {
      ownerIds: [...args.ownerIds],
      problemsOnly: args.problemsOnly ?? false,
      retentionDays: EMAIL_INGESTION_LOG_RETENTION_DAYS,
      staleMinutes: EMAIL_INGESTION_LOG_STALE_MINUTES,
      serverErrorCode: EMAIL_INGESTION_LOG_SERVER_ERROR,
    };
    const limit = Math.min(Math.max(args.limit ?? 50, 0), EMAIL_INGESTION_LOG_MAX_LIMIT);
    const offset = Math.max(args.offset ?? 0, 0);

    const [items, counts] = await Promise.all([
      limit > 0
        ? listEmailIngestionLog.run({ ...filter, limit, offset }, this.db)
        : Promise.resolve([]),
      countEmailIngestionLog.run(filter, this.db),
    ]);
    return { items, totalCount: counts[0]?.total ?? 0 };
  }
}
