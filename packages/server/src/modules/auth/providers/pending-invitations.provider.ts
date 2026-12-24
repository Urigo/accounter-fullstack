import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { getLogger, serializeError } from '../../../observability/log.js';
import { DBProvider } from '../../app-providers/db.provider.js';
import type {
  IGetInvitedBusinessNameQuery,
  IGetPendingInvitationsByEmailQuery,
  ISetInvitedBusinessContextQuery,
} from '../types.js';

const { log } = getLogger(import.meta.url);

export type PendingInvitation = {
  id: string;
  businessId: string;
  businessName: string | null;
  roleId: string;
  expiresAt: Date;
};

// `invitations` has no row-level security, so this answers without a business context. Business
// names are not joined in here: `financial_entities` is under RLS, and with no business context its
// policies raise instead of filtering, which would fail the whole list.
const getPendingInvitationsByEmail = sql<IGetPendingInvitationsByEmailQuery>`
  SELECT id, business_id, role_id, expires_at
  FROM accounter_schema.invitations
  WHERE lower(email) = $email!
    AND accepted_at IS NULL
    AND expires_at > NOW()
  ORDER BY created_at DESC;
`;

// Transaction-local (the third argument), so the settings end with the transaction.
const setInvitedBusinessContext = sql<ISetInvitedBusinessContextQuery>`
  SELECT
    set_config('app.current_business_id', $businessId!, true) AS business_id,
    set_config('app.current_business_scope', $businessScope!, true) AS business_scope;
`;

const getInvitedBusinessName = sql<IGetInvitedBusinessNameQuery>`
  SELECT name
  FROM accounter_schema.financial_entities
  WHERE id = $businessId!;
`;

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
  scope: Scope.Singleton,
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

    const rows = await getPendingInvitationsByEmail.run(
      { email: normalizedEmail },
      this.dbProvider.pool,
    );

    if (rows.length === 0) {
      return [];
    }

    const businessNames = await this.getBusinessNames([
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
   * The display names of businesses, to show someone who invited them, or what an app they connect
   * will reach. Only for businesses the person is invited to or belongs to: nothing here checks it.
   *
   * A business's own `financial_entities` row (its `owner_id` is NULL) is visible only to a
   * request whose business context is that business (the `allow_bootstrap_root` policy). These
   * requests have none, so each name is read with the context set to that one business, in a
   * read-only transaction whose settings are dropped at its end. Nothing else of the business is
   * read.
   *
   * Best effort: a name that could not be read is missing from the answer, rather than failing
   * the list or the email that lets the invitee in.
   */
  public async getBusinessNames(businessIds: string[]): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    let client;
    try {
      client = await this.dbProvider.pool.connect();
      await client.query('BEGIN READ ONLY');
      for (const businessId of businessIds) {
        await setInvitedBusinessContext.run(
          { businessId, businessScope: `{${businessId}}` },
          client,
        );
        const [row] = await getInvitedBusinessName.run({ businessId }, client);
        const name = row?.name;
        if (name) {
          names.set(businessId, name);
        }
      }
      await client.query('ROLLBACK');
    } catch (error) {
      log('error', 'invited-business-names-failed', { error: serializeError(error) });
      await client?.query('ROLLBACK').catch(() => null);
    } finally {
      client?.release();
    }
    return names;
  }
}
