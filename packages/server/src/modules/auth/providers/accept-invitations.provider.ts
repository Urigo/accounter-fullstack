import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { hashSecret } from '../../../auth/secrets.js';
import { getLogger, serializeError } from '../../../observability/log.js';
import { DBProvider } from '../../app-providers/db.provider.js';
import { AuditLogsProvider } from '../../common/providers/audit-logs.provider.js';
import {
  normalizeEmail,
  resolveCallerAddresses,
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
  IHasPendingInvitationQuery,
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

const hasPendingInvitation = sql<IHasPendingInvitationQuery>`
  SELECT EXISTS (
    SELECT 1
    FROM accounter_schema.invitations
    WHERE LOWER(email) = ANY ($emails!::text[])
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
   * Whether any business has an open (not accepted, not expired) invitation for one of `addresses`.
   *
   * Used for a signed-in caller who belongs to no business yet, about their own addresses, so
   * the app can tell them to open their invitation link. Says nothing about which business.
   */
  public async hasPendingInvitation(addresses: string[]): Promise<boolean> {
    const emails = addresses.map(normalizeEmail).filter(email => email !== null);
    if (!emails.length) {
      return false;
    }
    const [row] = await hasPendingInvitation.run({ emails }, this.dbProvider.pool);
    return row?.exists === true;
  }

  /**
   * Accept the invitation of an invitation link, for the signed-in caller. The link alone is not
   * enough: the address that was invited must be the caller's.
   */
  public async acceptInvitation(
    token: string,
    caller: CallerIdentity,
  ): Promise<AcceptedInvitation> {
    const invitation = await this.getOpenInvitationByToken(token);
    const { email, addresses } = await this.resolveAddresses(caller);
    if (!addresses.length) {
      throw emailNotVerifiedError(normalizeEmail(email));
    }
    const invitedEmail = normalizeEmail(invitation.email);
    if (!invitedEmail || !addresses.includes(invitedEmail)) {
      throw emailMismatchError(invitation.email, addresses[0]);
    }

    const accepted = await this.accept(invitation.id, caller, invitedEmail, 'token');
    if (!accepted) {
      // Someone accepted it, or it expired, a moment ago. Reading it again says which.
      await this.getOpenInvitationByToken(token);
      throw invalidTokenError();
    }
    return accepted;
  }

  /**
   * Accept an invitation the caller was matched to by an address of theirs, without the
   * invitation link.
   *
   * Invitation tokens are stored hashed, so a listed invitation cannot be turned back
   * into its token: this is the way in for a caller who never had the link, or lost it.
   * Where `acceptInvitation` also takes the token, here the *only* proof is the address: the
   * invitation's must be one that was shown to be the caller's.
   *
   * Every rejection is the same `unavailableInvitationError`: an unverified email, a
   * wrong recipient, an accepted or expired invitation and an unknown id all look
   * alike, so the mutation cannot be used to probe for invitation ids or addresses.
   */
  public async claimInvitation(
    invitationId: string,
    caller: CallerIdentity,
  ): Promise<AcceptedInvitation> {
    const { addresses } = await this.resolveAddresses(caller);
    if (!addresses.length) {
      throw unavailableInvitationError();
    }
    const [invitation] = await getInvitationById.run({ id: invitationId }, this.dbProvider.pool);
    const invitedEmail = normalizeEmail(invitation?.email);
    if (!invitation || !invitedEmail || !addresses.includes(invitedEmail)) {
      throw unavailableInvitationError();
    }
    const accepted = await this.accept(invitation.id, caller, invitedEmail, 'verified_email');
    if (!accepted) {
      throw unavailableInvitationError();
    }
    return accepted;
  }

  private resolveAddresses(caller: CallerIdentity) {
    return resolveCallerAddresses(this.auth0ManagementProvider, this.accounts, caller);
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
