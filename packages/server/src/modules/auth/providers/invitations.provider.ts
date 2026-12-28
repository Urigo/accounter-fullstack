import { randomBytes, randomUUID } from 'node:crypto';
import DataLoader from 'dataloader';
import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { hashSecret } from '../../../auth/secrets.js';
import { getLogger, serializeError } from '../../../observability/log.js';
import type { AuthContext, TenantContext } from '../../../shared/types/auth.js';
import type { NoOptionalField } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { AuditLogsProvider } from '../../common/providers/audit-logs.provider.js';
import { invitationPendingError } from '../helpers/invitations.helper.js';
import type {
  IDeleteExpiredInvitationsQuery,
  IDeleteInvitationQuery,
  IGetActiveInvitationsByEmailsQuery,
  IInsertInvitationQuery,
  IListInvitationsQuery,
} from '../types.js';
import { AuthContextProvider } from './auth-context.provider.js';
import { Auth0ManagementProvider } from './auth0-management.provider.js';
import { BusinessUsersProvider } from './business-users.provider.js';
import { deletePlaceholder } from './placeholder-accounts.provider.js';

const { log } = getLogger(import.meta.url);

export const INVITATION_EXPIRATION_DAYS = 7;

// Validated auth context: business owner with a resolved tenant business id.
type ValidatedAuthContext = NoOptionalField<AuthContext, 'user'> & {
  tenant: NoOptionalField<TenantContext, 'businessId'>;
};

/** Stored invitation as listed for management (never exposes the one-time token). */
export type BusinessInvitationRecord = {
  id: string;
  email: string;
  roleId: string;
  expiresAt: Date;
  emailSentAt: Date | null;
};

const getActiveInvitationsByEmails = sql<IGetActiveInvitationsByEmailsQuery>`
  SELECT id, email
  FROM accounter_schema.invitations
  WHERE business_id = $ownerId
    AND lower(email) = ANY(SELECT lower(u) FROM unnest($emails::varchar[]) AS u)
    AND accepted_at IS NULL
    AND expires_at > NOW();`;

// Strictly tenant-scoped: only pending (not yet accepted) invitations for the
// current business are listed. The one-time token is never selected.
const listInvitations = sql<IListInvitationsQuery>`
  SELECT id, email, role_id, expires_at, email_sent_at
  FROM accounter_schema.invitations
  WHERE business_id = $ownerId
    AND accepted_at IS NULL
  ORDER BY created_at DESC;
`;

// Strictly tenant-scoped: the business id guard prevents revoking an invitation
// that belongs to another tenant. Only pending invitations can be revoked.
const deleteInvitation = sql<IDeleteInvitationQuery>`
  DELETE FROM accounter_schema.invitations
  WHERE id = $invitationId
    AND business_id = $ownerId
    AND accepted_at IS NULL
  RETURNING id, user_id, auth0_user_id;
`;

// One that expired stays until the daily clean-up, and there is room for one per address.
const deleteExpiredInvitations = sql<IDeleteExpiredInvitationsQuery>`
  DELETE FROM accounter_schema.invitations
  WHERE business_id = $ownerId!
    AND email = $email!
    AND accepted_at IS NULL
    AND expires_at <= NOW()
  RETURNING user_id;
`;

const insertInvitation = sql<IInsertInvitationQuery>`
  INSERT INTO accounter_schema.invitations (
    user_id,
    business_id,
    email,
    role_id,
    token_hash,
    invited_by_user_id,
    invited_by_business_id,
    expires_at
  )
  VALUES (
    $userId!,
    $ownerId!,
    $email!,
    $roleId!,
    $tokenHash!,
    $invitedByUserId!,
    $ownerId!,
    NOW() + $expiresInDays!::int * INTERVAL '1 day'
  )
  ON CONFLICT (business_id, email) WHERE accepted_at IS NULL DO NOTHING
  RETURNING id, email, business_id, role_id, expires_at;
`;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class InvitationsProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
    private businessUsersProvider: BusinessUsersProvider,
    private auditLogsProvider: AuditLogsProvider,
    private authContextProvider: AuthContextProvider,
    private auth0ManagementProvider: Auth0ManagementProvider,
  ) {}

  private async batchInvitationsByEmails(emails: readonly string[]) {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const invitations = await getActiveInvitationsByEmails.run(
      {
        emails: [...emails],
        ownerId,
      },
      this.db,
    );
    return emails.map(email =>
      invitations.filter(t => t.email.toLowerCase() === email.toLowerCase()),
    );
  }

  public getInvitationByEmailLoader = new DataLoader(
    (emails: readonly string[]) => this.batchInvitationsByEmails(emails),
    {
      cacheKeyFn: email => email.toLowerCase(),
    },
  );

  /**
   * Stores an invitation and returns it with its token, which cannot be read back later. Nobody is
   * told yet: that is `InvitationDeliveryProvider`, after the transaction this runs in.
   */
  public async insertInvitation({
    email,
    roleId,
    invitedByUserId,
    ownerId,
  }: {
    email: string;
    roleId: string;
    invitedByUserId: string;
    ownerId: string;
  }) {
    return this.db.transaction(async client => {
      for (const expired of await deleteExpiredInvitations.run({ ownerId, email }, client)) {
        await deletePlaceholder(client, { userId: expired.user_id, businessId: ownerId });
      }

      const token = randomBytes(32).toString('hex');
      // Whoever accepts takes the place of this user. Until then it keeps the invited role.
      const placeholderUserId = randomUUID();
      await this.businessUsersProvider.insertBusinessUser(
        { userId: placeholderUserId, roleId, ownerId },
        client,
      );

      const [invitation] = await insertInvitation.run(
        {
          userId: placeholderUserId,
          ownerId,
          email,
          roleId,
          tokenHash: hashSecret(token),
          invitedByUserId,
          expiresInDays: INVITATION_EXPIRATION_DAYS,
        },
        client,
      );
      if (!invitation) {
        throw invitationPendingError();
      }

      await this.auditLogsProvider.log(
        {
          ownerId,
          userId: invitedByUserId,
          action: 'INVITATION_CREATED',
          entity: 'Invitation',
          entityId: invitation.id,
          details: { email, roleId },
        },
        client,
      );

      return {
        id: invitation.id,
        email: invitation.email,
        businessId: invitation.business_id,
        roleId: invitation.role_id,
        expiresAt: invitation.expires_at,
        token,
      };
    });
  }

  /**
   * List the pending invitations for the current business.
   * Restricted to business owners and strictly scoped to the caller's tenant.
   * The one-time invitation token is never exposed.
   */
  public async listInvitations(): Promise<BusinessInvitationRecord[]> {
    const authContext = await this.requireBusinessOwner();

    const rows = await listInvitations.run({ ownerId: authContext.tenant.businessId }, this.db);

    return rows.map(row => ({
      id: row.id,
      email: row.email,
      roleId: row.role_id,
      expiresAt: row.expires_at,
      emailSentAt: row.email_sent_at,
    }));
  }

  /**
   * Revoke (hard-delete) a pending invitation.
   * Restricted to business owners and strictly scoped to the caller's tenant, so
   * an invitation belonging to another business can never be revoked. Already
   * accepted invitations are not revocable. The placeholder user created alongside
   * the invitation is removed too, so it does not linger as a ghost user.
   * Returns false when no matching pending invitation exists in the current business.
   */
  public async revokeInvitation(invitationId: string): Promise<boolean> {
    const authContext = await this.requireBusinessOwner();
    const ownerId = authContext.tenant.businessId;

    const revoked = await this.db.transaction(async client => {
      const [invitation] = await deleteInvitation.run({ invitationId, ownerId }, client);
      if (!invitation) {
        return null;
      }

      await deletePlaceholder(client, { userId: invitation.user_id, businessId: ownerId });

      await this.auditLogsProvider.log(
        {
          ownerId,
          userId: authContext.user.userId,
          auth0UserId: authContext.user.auth0UserId ?? undefined,
          action: 'INVITATION_REVOKED',
          entity: 'Invitation',
          entityId: invitation.id,
          details: { revoked: true },
        },
        client,
      );

      return invitation;
    });
    if (revoked?.auth0_user_id) {
      await this.auth0ManagementProvider
        .deleteInvitationUser(revoked.auth0_user_id)
        .catch(error =>
          log('error', 'auth0-invitation-user-not-deleted', { error: serializeError(error) }),
        );
    }
    return !!revoked;
  }

  private async requireBusinessOwner(): Promise<ValidatedAuthContext> {
    const authContext = await this.authContextProvider.getAuthContext();

    if (!authContext) {
      throw new GraphQLError('Authentication required', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }

    const { user, tenant, ...restOfAuthContext } = authContext;

    if (!tenant?.businessId) {
      throw new GraphQLError('Authentication required', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }

    if (!user) {
      throw new GraphQLError('Authentication required', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }

    if (user.roleId !== 'business_owner') {
      throw new GraphQLError('Requires role: business_owner', {
        extensions: { code: 'FORBIDDEN' },
      });
    }

    return { ...restOfAuthContext, user, tenant };
  }
}
