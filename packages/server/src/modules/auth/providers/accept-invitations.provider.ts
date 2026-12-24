import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { hashSecret } from '../../../auth/secrets.js';
import { getLogger, serializeError } from '../../../observability/log.js';
import { DBProvider } from '../../app-providers/db.provider.js';
import { AuditLogsProvider } from '../../common/providers/audit-logs.provider.js';
import {
  normalizeEmail,
  resolveCallerEmail,
  type CallerIdentity,
} from '../helpers/caller-email.helper.js';
import {
  alreadyAcceptedError,
  alreadyMemberError,
  emailMismatchError,
  emailNotVerifiedError,
  expiredTokenError,
  invalidTokenError,
  unavailableInvitationError,
} from '../helpers/invitations.helper.js';
import type {
  IGetInvitationByIdQuery,
  IGetInvitationByTokenQuery,
  IHasPendingInvitationForEmailQuery,
  IInsertAcceptedBusinessUserQuery,
  ILockOpenInvitationQuery,
  IUpdateInvitationAcceptanceQuery,
} from '../types.js';
import { Auth0ManagementProvider } from './auth0-management.provider.js';
import { deletePlaceholder } from './placeholder-accounts.provider.js';
import { UserAccountsProvider } from './user-accounts.provider.js';

const { log } = getLogger(import.meta.url);

const getInvitationByToken = sql<IGetInvitationByTokenQuery>`
  SELECT id, email, accepted_at, expires_at
  FROM accounter_schema.invitations
  WHERE token_hash = $tokenHash!;
`;

const getInvitationById = sql<IGetInvitationByIdQuery>`
  SELECT id, email
  FROM accounter_schema.invitations
  WHERE id = $id!;
`;

const lockOpenInvitation = sql<ILockOpenInvitationQuery>`
  SELECT id, user_id, business_id, role_id, auth0_user_id
  FROM accounter_schema.invitations
  WHERE id = $id!
    AND accepted_at IS NULL
    AND expires_at > NOW()
  FOR UPDATE;
`;

const insertAcceptedBusinessUser = sql<IInsertAcceptedBusinessUserQuery>`
  INSERT INTO accounter_schema.business_users (user_id, business_id, role_id)
  VALUES ($userId!, $businessId!, $roleId!)
  ON CONFLICT (user_id, business_id) DO NOTHING
  RETURNING user_id;
`;

const updateInvitationAcceptance = sql<IUpdateInvitationAcceptanceQuery>`
  UPDATE accounter_schema.invitations
  SET accepted_at = NOW(), user_id = $userId!
  WHERE id = $id!;
`;

const hasPendingInvitationForEmail = sql<IHasPendingInvitationForEmailQuery>`
  SELECT EXISTS (
    SELECT 1
    FROM accounter_schema.invitations
    WHERE lower(email) = lower($email)
      AND accepted_at IS NULL
      AND expires_at > NOW()
  ) AS "exists!";
`;

/**
 * What proved the claimant's right to the invitation, recorded in the audit entry: possession of
 * the invitation link's token, or (claimInvitation) only a verified email matching the invited one.
 * If an invitation ever reaches the wrong person, for example through a typo in the invited address
 * that is a real mailbox, this is what tells the two apart.
 */
type InvitationAcceptanceMethod = 'token' | 'verified_email';

type AcceptedInvitation = { success: true; businessId: string; roleId: string };

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class AcceptInvitationsProvider {
  constructor(
    private dbProvider: DBProvider,
    private auth0ManagementProvider: Auth0ManagementProvider,
    private auditLogsProvider: AuditLogsProvider,
    private accounts: UserAccountsProvider,
  ) {}

  /**
   * Whether any business has an open (not accepted, not expired) invitation for `email`.
   *
   * Used for a signed-in caller who belongs to no business yet, about their own address, so
   * the app can tell them to open their invitation link. Says nothing about which business.
   */
  public async hasPendingInvitationForEmail(email: string): Promise<boolean> {
    const normalizedEmail = email.trim();
    if (!normalizedEmail) {
      return false;
    }
    const [row] = await hasPendingInvitationForEmail.run(
      { email: normalizedEmail },
      this.dbProvider.pool,
    );
    return row?.exists === true;
  }

  /**
   * Accept the invitation of an invitation link, for the signed-in caller. The link alone is not
   * enough: the caller's verified email must be the one that was invited.
   */
  public async acceptInvitation(
    token: string,
    caller: CallerIdentity,
  ): Promise<AcceptedInvitation> {
    const invitation = await this.getOpenInvitationByToken(token);
    const { email, emailVerified } = await resolveCallerEmail(this.auth0ManagementProvider, caller);
    const callerEmail = normalizeEmail(email);
    if (!callerEmail || !emailVerified) {
      throw emailNotVerifiedError(callerEmail);
    }
    const invitedEmail = normalizeEmail(invitation.email);
    if (invitedEmail !== callerEmail) {
      throw emailMismatchError(invitation.email, callerEmail);
    }

    const accepted = await this.accept(invitation.id, caller, callerEmail, 'token');
    if (!accepted) {
      // Someone accepted it, or it expired, a moment ago. Reading it again says which.
      await this.getOpenInvitationByToken(token);
      throw invalidTokenError();
    }
    return accepted;
  }

  /**
   * Accept an invitation the caller was matched to by verified email, without the
   * invitation link.
   *
   * Invitation tokens are stored hashed, so a listed invitation cannot be turned back
   * into its token: this is the way in for a caller who never had the link, or lost it.
   * Where `acceptInvitation` also takes the token, here the *only* proof is the verified
   * email, so the caller must have a verified address and it must be the invitation's.
   *
   * Every rejection is the same `unavailableInvitationError`: an unverified email, a
   * wrong recipient, an accepted or expired invitation and an unknown id all look
   * alike, so the mutation cannot be used to probe for invitation ids or addresses.
   */
  public async claimInvitation(
    invitationId: string,
    caller: CallerIdentity,
  ): Promise<AcceptedInvitation> {
    const { email, emailVerified } = await resolveCallerEmail(this.auth0ManagementProvider, caller);
    const callerEmail = emailVerified ? normalizeEmail(email) : null;
    if (!callerEmail) {
      throw unavailableInvitationError();
    }
    const [invitation] = await getInvitationById.run({ id: invitationId }, this.dbProvider.pool);
    if (!invitation || normalizeEmail(invitation.email) !== callerEmail) {
      throw unavailableInvitationError();
    }
    const accepted = await this.accept(invitation.id, caller, callerEmail, 'verified_email');
    if (!accepted) {
      throw unavailableInvitationError();
    }
    return accepted;
  }

  private async getOpenInvitationByToken(token: string) {
    const [invitation] = await getInvitationByToken.run(
      { tokenHash: hashSecret(token) },
      this.dbProvider.pool,
    );
    if (!invitation) {
      throw invalidTokenError();
    }
    if (invitation.accepted_at) {
      throw alreadyAcceptedError();
    }
    if (invitation.expires_at.getTime() <= Date.now()) {
      throw expiredTokenError();
    }
    return invitation;
  }

  /**
   * Makes the caller a member of the business that invited them, once it is known that the
   * invitation is for them. Null when the invitation is no longer open.
   */
  private async accept(
    invitationId: string,
    caller: CallerIdentity,
    verifiedEmail: string,
    method: InvitationAcceptanceMethod,
  ): Promise<AcceptedInvitation | null> {
    const userId = await this.accounts.openForCaller(caller, verifiedEmail);
    const invitation = await this.dbProvider.transaction(async client => {
      const [open] = await lockOpenInvitation.run({ id: invitationId }, client);
      if (!open) {
        return null;
      }

      const { id, business_id: businessId, role_id: roleId } = open;
      const [membership] = await insertAcceptedBusinessUser.run(
        { userId, businessId, roleId },
        client,
      );
      if (!membership) {
        throw alreadyMemberError();
      }
      // The invitation moves to the caller first, because it goes when its placeholder does.
      await updateInvitationAcceptance.run({ id, userId }, client);
      await deletePlaceholder(client, { userId: open.user_id, businessId });

      await this.auditLogsProvider.log(
        {
          ownerId: businessId,
          userId,
          auth0UserId: caller.auth0UserId ?? undefined,
          action: 'INVITATION_ACCEPTED',
          entity: 'Invitation',
          entityId: id,
          details: { business_id: businessId, role_id: roleId, method },
        },
        client,
      );
      return open;
    });
    if (!invitation) {
      return null;
    }

    if (invitation.auth0_user_id) {
      await this.auth0ManagementProvider
        .deleteInvitationUser(invitation.auth0_user_id)
        .catch(error =>
          log('error', 'auth0-invitation-user-not-deleted', { error: serializeError(error) }),
        );
    }
    return { success: true, businessId: invitation.business_id, roleId: invitation.role_id };
  }
}
