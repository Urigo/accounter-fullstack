import { DBProvider } from '../modules/app-providers/db.provider.js';
import { Auth0ManagementProvider } from '../modules/auth/providers/auth0-management.provider.js';
import { deletePlaceholder } from '../modules/auth/providers/placeholder-accounts.provider.js';
import { insertAuditLog } from '../modules/common/providers/insert-audit-log.provider.js';

export interface Logger {
  info(message: string, meta?: unknown): void;
  error(message: string, meta?: unknown): void;
}

/** Deletes the invitation if nobody accepted it meanwhile. Returns whether it did. */
function deleteExpired(db: DBProvider, invitationId: string): Promise<boolean> {
  return db.transaction(async client => {
    const { rows } = await client.query<{ user_id: string; business_id: string }>(
      `DELETE FROM accounter_schema.invitations
       WHERE id = $1
         AND accepted_at IS NULL
         AND expires_at < NOW()
       RETURNING user_id, business_id`,
      [invitationId],
    );
    if (!rows[0]) {
      return false;
    }
    const { user_id: userId, business_id: businessId } = rows[0];
    await deletePlaceholder(client, { userId, businessId });
    await insertAuditLog.run(
      {
        ownerId: businessId,
        userId: null,
        auth0UserId: null,
        action: 'INVITATION_EXPIRED_CLEANUP',
        entity: 'Invitation',
        entityId: invitationId,
        details: null,
        ipAddress: null,
      },
      client,
    );
    return true;
  });
}

export async function cleanupExpiredInvitations(
  db: DBProvider,
  auth0: Pick<Auth0ManagementProvider, 'deleteInvitationUser'>,
  logger: Logger,
): Promise<{ deleted: number; errors: number }> {
  let deleted = 0;
  let errors = 0;

  const { rows: expired } = await db.query<{ id: string; auth0_user_id: string | null }>(
    `SELECT id, auth0_user_id
     FROM accounter_schema.invitations
     WHERE accepted_at IS NULL
       AND expires_at < NOW()`,
  );
  for (const invitation of expired) {
    try {
      if (await deleteExpired(db, invitation.id)) {
        deleted++;
      }
      // Only invitations from before Accounter sent its own emails have a user in Auth0.
      if (invitation.auth0_user_id) {
        await auth0.deleteInvitationUser(invitation.auth0_user_id);
      }
    } catch (err) {
      logger.error('Failed to cleanup invitation', { invitationId: invitation.id, err });
      errors++;
    }
  }

  return { deleted, errors };
}
