import { sql } from '@pgtyped/runtime';
import type { IInsertAuditLogQuery } from '../types.js';

/**
 * The statement behind `AuditLogsProvider`. In a file of its own for the code that runs before a
 * request has a business, such as signing in: `AuditLogsProvider` imports the tenant's database
 * client, which imports the providers that find out who is signed in.
 */
export const insertAuditLog = sql<IInsertAuditLogQuery>`
  INSERT INTO accounter_schema.audit_logs (
          business_id,
          user_id,
          auth0_user_id,
          action,
          entity,
          entity_id,
          details,
          ip_address
        )
        VALUES ($ownerId, $userId, $auth0UserId, $action!, $entity, $entityId, $details::jsonb, $ipAddress);
`;
