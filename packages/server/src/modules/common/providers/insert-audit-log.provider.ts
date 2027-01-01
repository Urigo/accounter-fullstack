import { sql } from '@pgtyped/runtime';
import { getLogger } from '../../../observability/log.js';
import type { IInsertAuditLogParams, IInsertAuditLogQuery } from '../types.js';
import { ACCESS_ACTIONS, type AuditAction } from '../types/audit-events.js';

const { log } = getLogger(import.meta.url);

const insertAuditLog = sql<IInsertAuditLogQuery>`
  INSERT INTO accounter_schema.audit_logs (
          business_id,
          user_id,
          action,
          entity,
          entity_id,
          details,
          ip_address
        )
        VALUES ($ownerId, $userId, $action!, $entity, $entityId, $details::jsonb, $ipAddress);
`;

const accessActions: ReadonlySet<AuditAction> = new Set(ACCESS_ACTIONS);

/**
 * Stores an entry of the audit trail. In a file of its own for the code that runs before a request
 * has a business, such as signing in: `AuditLogsProvider` imports the tenant's database client,
 * which imports the providers that find out who is signed in.
 *
 * An entry about who came in, or who may, is written to the server's log as well. The log can be
 * kept where nobody who reaches the database can change it. It gets ids and the address only: the
 * details can name people.
 */
export async function writeAuditEntry(
  entry: IInsertAuditLogParams & { action: AuditAction },
  db: Parameters<typeof insertAuditLog.run>[1],
): Promise<void> {
  await insertAuditLog.run(entry, db);
  const { action, entityId, userId, ownerId, ipAddress } = entry;
  if (accessActions.has(action)) {
    log('info', 'access-event', { action, entityId, userId, businessId: ownerId, ipAddress });
  }
}
