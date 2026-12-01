import { createHash } from 'node:crypto';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { DBProvider } from '../../app-providers/db.provider.js';
import { AuditLogsProvider } from '../../common/providers/audit-logs.provider.js';
import {
  alreadyAcceptedError,
  emailMismatchError,
  emailNotVerifiedError,
  expiredTokenError,
  invalidTokenError,
  mapAuth0Error,
} from '../helpers/invitations.helper.js';
import type {
  IDeleteInvitationPlaceholderUserQuery,
  IDeleteUnlinkedAccountWithoutMembershipsQuery,
  IGetInvitationByTokenQuery,
  IGetInvitationForAcceptanceQuery,
  IGetUserIdByAuth0UserIdQuery,
  IHasPendingInvitationForEmailQuery,
  IInsertAcceptedBusinessUserQuery,
  ILinkAccountAuth0IdQuery,
  ILockAuth0SubjectQuery,
  IUpdateBusinessUserAuth0IdQuery,
  IUpdateInvitationAcceptanceQuery,
} from '../types.js';
import { Auth0ManagementProvider } from './auth0-management.provider.js';
import { isAuth0UserReferenced } from './auth0-user-references.provider.js';

const updateInvitationAcceptance = sql<IUpdateInvitationAcceptanceQuery>`
  UPDATE accounter_schema.invitations
  SET accepted_at = NOW(), user_id = $userId
  WHERE id = $id;
`;

const getInvitationForAcceptance = sql<IGetInvitationForAcceptanceQuery>`
  SELECT id, user_id, business_id, role_id, email, auth0_user_id, auth0_user_created, accepted_at, expires_at
  FROM accounter_schema.invitations
  WHERE token_hash = $tokenHash
    AND accepted_at IS NULL
    AND expires_at > NOW()
  FOR UPDATE;
`;

const getInvitationByToken = sql<IGetInvitationByTokenQuery>`
  SELECT id, user_id, business_id, role_id, email, auth0_user_id, accepted_at, expires_at
  FROM accounter_schema.invitations
  WHERE token_hash = $tokenHash;
`;

// Serializes acceptances by one Auth0 subject, so two invitations accepted at once by a new user
// end with one account: the second waits, then finds the account the first linked.
const lockAuth0Subject = sql<ILockAuth0SubjectQuery>`
  SELECT pg_advisory_xact_lock(hashtextextended('accept-invitation:' || $auth0UserId!, 0));
`;

// An Auth0 subject has at most one account (unique). It may have no membership left.
const getUserIdByAuth0UserId = sql<IGetUserIdByAuth0UserIdQuery>`
  SELECT id AS user_id
  FROM accounter_schema.user_accounts
  WHERE auth0_user_id = $auth0UserId;
`;

const insertAcceptedBusinessUser = sql<IInsertAcceptedBusinessUserQuery>`
  INSERT INTO accounter_schema.business_users (user_id, auth0_user_id, business_id, role_id)
  VALUES ($userId, $auth0UserId, $ownerId, $roleId);
`;

const linkAccountAuth0Id = sql<ILinkAccountAuth0IdQuery>`
  UPDATE accounter_schema.user_accounts
  SET auth0_user_id = $auth0UserId
  WHERE id = $userId;
`;

// Kept in sync with the account until business_users.auth0_user_id is dropped.
const updateBusinessUserAuth0Id = sql<IUpdateBusinessUserAuth0IdQuery>`
  UPDATE accounter_schema.business_users
  SET auth0_user_id = $auth0UserId, updated_at = NOW()
  WHERE user_id = $userId
    AND business_id = $ownerId;
`;

const hasPendingInvitationForEmail = sql<IHasPendingInvitationForEmailQuery>`
  SELECT EXISTS (
    SELECT 1
    FROM accounter_schema.invitations
    WHERE lower(email) = lower($email)
      AND accepted_at IS NULL
      AND expires_at > NOW()
  ) AS "exists";
`;

// Removes the pending placeholder membership created alongside the invitation, once
// the invitation has been accepted by a user who already had a membership elsewhere.
// Guarded by `auth0_user_id IS NULL` so an accepted member is never deleted.
const deleteInvitationPlaceholderUser = sql<IDeleteInvitationPlaceholderUserQuery>`
  DELETE FROM accounter_schema.business_users
  WHERE user_id = $userId
    AND business_id = $ownerId
    AND auth0_user_id IS NULL;
`;

// The placeholder's account, once it has no membership left. Never one linked to Auth0.
const deleteUnlinkedAccountWithoutMemberships = sql<IDeleteUnlinkedAccountWithoutMembershipsQuery>`
  DELETE FROM accounter_schema.user_accounts ua
  WHERE ua.id = $userId
    AND ua.auth0_user_id IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM accounter_schema.business_users bu WHERE bu.user_id = ua.id
    );
`;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class AcceptInvitationsProvider {
  constructor(
    private dbProvider: DBProvider,
    private auth0ManagementProvider: Auth0ManagementProvider,
    private auditLogsProvider: AuditLogsProvider,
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
   * Accept an invitation for the signed-in caller. `authenticatedUserEmail` must be a
   * verified email (or null, in which case it is resolved from the Auth0 profile).
   */
  public async acceptInvitation(
    token: string,
    auth0UserId: string,
    authenticatedUserEmail: string | null,
  ) {
    if (!auth0UserId) {
      throw invalidTokenError();
    }

    const tokenHash = createHash('sha256').update(token).digest('hex');
    const client = await this.dbProvider.pool.connect();

    try {
      await client.query('BEGIN');

      const activeInvitationResult = await getInvitationForAcceptance.run({ tokenHash }, client);

      if (activeInvitationResult.length === 0) {
        const invitationByTokenResult = await getInvitationByToken.run({ tokenHash }, client);

        if (invitationByTokenResult.length === 0) {
          throw invalidTokenError();
        }

        const staleInvitation = invitationByTokenResult[0];

        if (staleInvitation.accepted_at) {
          throw alreadyAcceptedError();
        }

        if (new Date(staleInvitation.expires_at).getTime() <= Date.now()) {
          throw expiredTokenError();
        }

        throw invalidTokenError();
      }

      const invitation = activeInvitationResult[0];

      // The accepting user can claim only an invitation for their own email.
      const normalizedInvitationEmail = invitation.email?.trim().toLowerCase();
      let normalizedAuthenticatedEmail = authenticatedUserEmail?.trim().toLowerCase() ?? null;

      // Access tokens for custom APIs often omit `email` claims.
      // In that case, resolve the primary email from Auth0 profile for comparison.
      let unverifiedEmail: string | null = null;
      if (!normalizedAuthenticatedEmail) {
        const identity = await this.auth0ManagementProvider.getUserEmailById(auth0UserId);
        if (identity?.emailVerified && identity.email) {
          normalizedAuthenticatedEmail = identity.email.trim().toLowerCase();
        } else {
          unverifiedEmail = identity?.email?.trim().toLowerCase() || null;
        }
      }

      if (!normalizedInvitationEmail) {
        throw invalidTokenError();
      }

      if (!normalizedAuthenticatedEmail) {
        throw emailNotVerifiedError(unverifiedEmail);
      }

      if (normalizedInvitationEmail !== normalizedAuthenticatedEmail) {
        throw emailMismatchError(normalizedInvitationEmail, normalizedAuthenticatedEmail);
      }

      if (!invitation.user_id) {
        throw invalidTokenError();
      }

      const assignAuth0UserToInvitedUser = async () => {
        await linkAccountAuth0Id.run({ auth0UserId, userId: invitation.user_id }, client);
        await updateBusinessUserAuth0Id.run(
          {
            auth0UserId,
            userId: invitation.user_id,
            ownerId: invitation.business_id,
          },
          client,
        );
      };

      let userId: string;

      await lockAuth0Subject.run({ auth0UserId }, client);
      const existingUserResult = await getUserIdByAuth0UserId.run({ auth0UserId }, client);

      if (existingUserResult.length > 0) {
        userId = existingUserResult[0].user_id;

        await insertAcceptedBusinessUser.run(
          {
            userId,
            auth0UserId,
            ownerId: invitation.business_id,
            roleId: invitation.role_id,
          },
          client,
        );
      } else {
        userId = invitation.user_id;
        await assignAuth0UserToInvitedUser();
      }

      // Only an invitation placeholder is ours to unblock or delete: an Auth0 user this
      // invitation created, or an unused one provisioned by an earlier invitation and
      // reused here. Any other existing account is left untouched.
      const invitationAuth0UserId = invitation.auth0_user_id;
      if (invitationAuth0UserId) {
        try {
          if (auth0UserId !== invitationAuth0UserId) {
            // Accepted with a different account: the placeholder is no longer needed,
            // unless it has been used or is still referenced elsewhere.
            if (
              !(await isAuth0UserReferenced(client, invitationAuth0UserId, invitation.id)) &&
              (await this.auth0ManagementProvider.isUnusedInvitationUser(invitationAuth0UserId))
            ) {
              await this.auth0ManagementProvider.deleteUser(invitationAuth0UserId);
            }
          } else if (
            invitation.auth0_user_created ||
            (await this.auth0ManagementProvider.isUnusedInvitationUser(invitationAuth0UserId))
          ) {
            await this.auth0ManagementProvider.unblockUser(invitationAuth0UserId);
          }
        } catch (error) {
          throw mapAuth0Error(error);
        }
      }

      await updateInvitationAcceptance.run({ id: invitation.id, userId }, client);

      if (userId !== invitation.user_id) {
        // The invitation now points at the existing user, so the placeholder can go
        // without cascading to the invitation row.
        await deleteInvitationPlaceholderUser.run(
          { userId: invitation.user_id, ownerId: invitation.business_id },
          client,
        );
        await deleteUnlinkedAccountWithoutMemberships.run({ userId: invitation.user_id }, client);
      }

      await this.auditLogsProvider.log(
        {
          ownerId: invitation.business_id,
          userId,
          auth0UserId,
          action: 'INVITATION_ACCEPTED',
          entity: 'Invitation',
          entityId: invitation.id,
          details: {
            auth0_user_id: auth0UserId,
            business_id: invitation.business_id,
            role_id: invitation.role_id,
          },
        },
        client,
      );

      await client.query('COMMIT');

      return {
        success: true,
        businessId: invitation.business_id,
        roleId: invitation.role_id,
      };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => null);
      throw error;
    } finally {
      client.release();
    }
  }
}
