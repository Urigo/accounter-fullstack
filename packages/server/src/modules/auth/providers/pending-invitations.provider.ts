import { Injectable, Scope } from 'graphql-modules';
import { DBProvider } from '../../app-providers/db.provider.js';

export type PendingInvitation = {
  id: string;
  businessId: string;
  businessName: string | null;
  roleId: string;
  expiresAt: Date;
};

/**
 * Lists the invitations waiting for a caller who has no membership yet.
 *
 * Deliberately uses the raw pool rather than `TenantAwareDBClient`: the callers
 * this exists for have no tenant at all, so the tenant-scoped client would throw
 * UNAUTHENTICATED. That makes this a privileged read, and the only thing keeping
 * it safe is the email filter — so every entry point must pass an address the
 * identity provider has verified, never one supplied by the client.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class PendingInvitationsProvider {
  constructor(private dbProvider: DBProvider) {}

  public async getPendingInvitationsByVerifiedEmail(
    verifiedEmail: string,
  ): Promise<PendingInvitation[]> {
    const normalizedEmail = verifiedEmail.trim().toLowerCase();
    if (!normalizedEmail) {
      return [];
    }

    // `invitations` has no row-level security, so this answers without a business context.
    // Business names are not joined in here: `financial_entities` is under RLS, and with no
    // business context its policies raise instead of filtering, which would fail the whole list.
    const { rows } = await this.dbProvider.query<{
      id: string;
      business_id: string;
      role_id: string;
      expires_at: Date;
    }>(
      `SELECT id, business_id, role_id, expires_at
       FROM accounter_schema.invitations
       WHERE LOWER(email) = $1
         AND accepted_at IS NULL
         AND expires_at > NOW()
       ORDER BY created_at DESC`,
      [normalizedEmail],
    );

    if (rows.length === 0) {
      return [];
    }

    const businessNames = await this.getInvitedBusinessNames([
      ...new Set(rows.map(row => row.business_id)),
    ]);

    return rows.map(row => ({
      id: row.id,
      businessId: row.business_id,
      businessName: businessNames.get(row.business_id) ?? null,
      roleId: row.role_id,
      expiresAt: row.expires_at,
    }));
  }

  /**
   * The display names of the businesses that invited the caller.
   *
   * A business's own `financial_entities` row (its `owner_id` is NULL) is visible only to a
   * request whose business context is that business (the `allow_bootstrap_root` policy). The
   * invitee has none, so each name is read with the context set to that one business, in a
   * read-only transaction whose settings are dropped at its end. The invitation is what
   * entitles the caller to the name, and nothing else of the business is read.
   *
   * Best effort: a failure leaves the names null rather than failing the list, which is what
   * lets the invitee in.
   */
  private async getInvitedBusinessNames(businessIds: string[]): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    let client;
    try {
      client = await this.dbProvider.pool.connect();
      await client.query('BEGIN READ ONLY');
      for (const businessId of businessIds) {
        await client.query(
          `SELECT set_config('app.current_business_id', $1, true),
                  set_config('app.current_business_scope', $2, true)`,
          [businessId, `{${businessId}}`],
        );
        const { rows } = await client.query<{ name: string | null }>(
          `SELECT name FROM accounter_schema.financial_entities WHERE id = $1`,
          [businessId],
        );
        const name = rows[0]?.name;
        if (name) {
          names.set(businessId, name);
        }
      }
      await client.query('ROLLBACK');
    } catch (error) {
      console.error('Failed to read invited business names:', error);
      await client?.query('ROLLBACK').catch(() => null);
    } finally {
      client?.release();
    }
    return names;
  }
}
