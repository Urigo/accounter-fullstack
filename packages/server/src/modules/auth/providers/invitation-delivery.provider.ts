import { Inject, Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { invitationEmail } from '../../../auth/emails.js';
import { getLogger, serializeError } from '../../../observability/log.js';
import { ENVIRONMENT } from '../../../shared/tokens.js';
import type { Environment } from '../../../shared/types/index.js';
import { DBProvider } from '../../app-providers/db.provider.js';
import type { IMarkInvitationEmailedQuery } from '../types.js';
import { AuthRateLimitsProvider } from './auth-rate-limits.provider.js';
import { Auth0ManagementProvider } from './auth0-management.provider.js';
import { EmailProvider } from './email.provider.js';
import { INVITATION_EXPIRATION_DAYS } from './invitations.provider.js';
import { PendingInvitationsProvider } from './pending-invitations.provider.js';

const { log } = getLogger(import.meta.url);

const MAX_EMAILS_PER_BUSINESS_PER_DAY = 50;

const markInvitationEmailed = sql<IMarkInvitationEmailedQuery>`
  UPDATE accounter_schema.invitations
  SET email_sent_at = NOW()
  WHERE id = $id!;
`;

/** An invitation that was just stored, with its token. */
export type NewInvitation = { id: string; businessId: string; email: string; token: string };

/** Gets a stored invitation to the person it is for. */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class InvitationDeliveryProvider {
  constructor(
    @Inject(ENVIRONMENT) private env: Environment,
    private db: DBProvider,
    private email: EmailProvider,
    private rateLimits: AuthRateLimitsProvider,
    private pendingInvitations: PendingInvitationsProvider,
    private auth0ManagementProvider: Auth0ManagementProvider,
  ) {}

  /**
   * Emails the invitation and returns whether it was sent. If not, whoever made it has to pass its
   * link on, so this never throws. Call it once the invitation is committed.
   */
  public async deliver(invitation: NewInvitation): Promise<boolean> {
    const [sent] = await Promise.all([
      this.sendEmail(invitation).catch(error => {
        log('error', 'invitation-email-failed', {
          invitationId: invitation.id,
          error: serializeError(error),
        });
        return false;
      }),
      // Left by an earlier invitation, it would keep the person from signing up with Auth0.
      this.auth0ManagementProvider
        .deleteInvitationUsersByEmail(invitation.email)
        .catch(error =>
          log('error', 'auth0-invitation-user-not-deleted', { error: serializeError(error) }),
        ),
    ]);
    return sent;
  }

  private async sendEmail({ id, businessId, email, token }: NewInvitation): Promise<boolean> {
    const { frontendUrl } = this.env.general;
    if (!this.email.isConfigured || !frontendUrl) {
      return false;
    }
    const allowed = await this.rateLimits.allow([
      {
        action: 'invitation-email',
        key: businessId,
        limit: MAX_EMAILS_PER_BUSINESS_PER_DAY,
        windowSeconds: 24 * 60 * 60,
      },
    ]);
    if (!allowed) {
      log('warn', 'invitation-email-limit-reached', { invitationId: id, businessId });
      return false;
    }
    const names = await this.pendingInvitations.getBusinessNames([businessId]);
    await this.email.send(
      invitationEmail({
        to: email,
        businessName: names.get(businessId) ?? null,
        link: new URL(`/accept-invitation/${token}`, frontendUrl).href,
        days: INVITATION_EXPIRATION_DAYS,
      }),
    );
    await markInvitationEmailed.run({ id }, this.db.pool);
    return true;
  }
}
