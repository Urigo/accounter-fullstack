import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import type { ClientInfo } from '../../../auth/client-info.js';
import { WRITE_SCOPE } from '../../../auth/oauth/scopes.js';
import { DBProvider } from '../../app-providers/db.provider.js';
import type { IDisconnectAppQuery, IListConnectedAppsQuery } from '../types.js';
import type { AccessTokenAccess } from './access-tokens.provider.js';
import { UserAccountsProvider } from './user-accounts.provider.js';

// A grant is what a person allowed an app. Its refresh tokens carry its id, and each use makes one.
// One without an address was never finished, so no token came of it.
const listConnectedApps = sql<IListConnectedAppsQuery>`
  SELECT g.id, g.created_at, g.expires_at AS "expires_at!",
    g.redirect_uri AS "redirect_uri!",
    g.payload -> 'resources' AS allowed_scopes,
    c.payload ->> 'client_name' AS client_name,
    (
      SELECT MAX(t.created_at)
      FROM accounter_schema.oauth_records t
      WHERE t.grant_id = g.id
        AND t.model = 'RefreshToken'
    ) AS last_used_at
  FROM accounter_schema.oauth_records g
  LEFT JOIN accounter_schema.oauth_records c
    ON c.model = 'Client'
    AND c.id = ENCODE(SHA256(CONVERT_TO(g.payload ->> 'clientId', 'UTF8')), 'hex')
  WHERE g.model = $grantModel!
    AND g.user_id = $userId!
    AND g.redirect_uri IS NOT NULL
    AND g.expires_at > NOW()
  ORDER BY g.created_at DESC;
`;

const disconnectApp = sql<IDisconnectAppQuery>`
  DELETE FROM accounter_schema.oauth_records
  WHERE grant_id = $grantId!
    AND user_id = $userId!
  RETURNING model, payload ->> 'clientId' AS client_id;
`;

export type ConnectedApp = {
  id: string;
  name: string | null;
  address: string | null;
  access: AccessTokenAccess;
  connectedAt: Date;
  lastUsedAt: Date | null;
  expiresAt: Date;
};

/** The apps, such as AI assistants, that a person let act for them through the OAuth server. */
@Injectable({
  scope: Scope.Singleton,
  global: true,
})
export class ConnectedAppsProvider {
  constructor(
    private db: DBProvider,
    private accounts: UserAccountsProvider,
  ) {}

  public async list(userId: string): Promise<ConnectedApp[]> {
    const rows = await listConnectedApps.run({ userId, grantModel: 'Grant' }, this.db.pool);
    return rows.map(row => ({
      id: row.id,
      name: row.client_name,
      address: addressOf(row.redirect_uri),
      access: accessOf(row.allowed_scopes as Record<string, string>),
      connectedAt: row.created_at,
      lastUsedAt: row.last_used_at,
      expiresAt: row.expires_at,
    }));
  }

  /** Takes back what the person allowed the app, with every token it has. */
  public async disconnect(userId: string, id: string, clientInfo: ClientInfo): Promise<void> {
    await this.db.transaction(async client => {
      const deleted = await disconnectApp.run({ userId, grantId: id }, client);
      const grant = deleted.find(({ model }) => model === 'Grant');
      if (grant) {
        await this.accounts.recordForUser(
          'APP_DISCONNECTED',
          userId,
          { client: clientInfo, entityId: id, details: { clientId: grant.client_id } },
          client,
        );
      }
    });
  }
}

/** What a grant allows, from the scopes it has for each server that takes its tokens. */
function accessOf(allowedScopes: Record<string, string>): AccessTokenAccess {
  const scopes = Object.values(allowedScopes).flatMap(scope => scope.split(' '));
  return scopes.includes(WRITE_SCOPE) ? 'READ_WRITE' : 'READ';
}

/**
 * Where an app sends people back to, as they are told: the name of a website, or the whole address
 * of an app that has a scheme of its own. Null when it is a program on their own computer.
 */
export function addressOf(redirectUri: string): string | null {
  const { protocol, host, href } = new URL(redirectUri);
  if (protocol === 'http:') {
    // Which an app can register only on localhost.
    return null;
  }
  return protocol === 'https:' ? host : href;
}

/**
 * The page of a website that an app sends people back to, null when it is no website. Anybody may
 * have a page on some of them, `script.google.com` for one, so the name alone can mislead.
 */
export function pageOf(redirectUri: string): string | null {
  const { protocol, href } = new URL(redirectUri);
  return protocol === 'https:' ? href : null;
}
