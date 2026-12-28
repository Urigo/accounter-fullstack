import { Inject, Injectable, Scope } from 'graphql-modules';
import { createLocalJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { sql } from '@pgtyped/runtime';
import { isBadTokenError } from '../../../auth/auth0-token.js';
import { GRANT_CLAIM, WRITE_SCOPE } from '../../../auth/oauth/scopes.js';
import { ENVIRONMENT } from '../../../shared/tokens.js';
import type { Environment } from '../../../shared/types/index.js';
import { DBProvider } from '../../app-providers/db.provider.js';
import type { IGetGrantOwnerQuery } from '../types.js';
import type { AccessTokenUse } from './access-tokens.provider.js';
import { OAuthSigningKeysProvider } from './oauth-signing-keys.provider.js';

const getGrantOwner = sql<IGetGrantOwnerQuery>`
  SELECT ua.id, ua.email
  FROM accounter_schema.oauth_records g
  JOIN accounter_schema.user_accounts ua ON ua.id = g.user_id
  WHERE g.model = $grantModel!
    AND g.id = $grantId!
    AND g.user_id = $userId!
    AND g.expires_at > NOW();
`;

/** Checks the access tokens our OAuth server gave to AI assistants. */
@Injectable({
  scope: Scope.Singleton,
  global: true,
})
export class McpTokensProvider {
  private keys: Promise<JWTVerifyGetKey> | null = null;

  constructor(
    @Inject(ENVIRONMENT) private env: Environment,
    private db: DBProvider,
    private signingKeys: OAuthSigningKeysProvider,
  ) {}

  /**
   * What the token lets its bearer do. Null when it is not one of ours, expired, or no longer
   * allowed: the grant is looked up every time, so disconnecting an app works at once.
   */
  public async find(token: string): Promise<AccessTokenUse | null> {
    const { signIn } = this.env;
    if (!signIn?.mcp) {
      return null;
    }
    let claims;
    try {
      const { payload } = await jwtVerify(token, await this.publicKeys(), {
        issuer: signIn.publicUrl,
        audience: signIn.mcp.resourceUrl,
        algorithms: ['RS256'],
        typ: 'at+jwt',
        requiredClaims: ['sub', 'exp', GRANT_CLAIM],
      });
      claims = payload;
    } catch (error) {
      if (isBadTokenError(error)) {
        return null;
      }
      throw error;
    }

    const [owner] = await getGrantOwner.run(
      { grantModel: 'Grant', grantId: String(claims[GRANT_CLAIM]), userId: claims.sub! },
      this.db.pool,
    );
    if (!owner) {
      return null;
    }
    return {
      id: String(claims[GRANT_CLAIM]),
      userId: owner.id,
      email: owner.email,
      access: String(claims['scope']).split(' ').includes(WRITE_SCOPE) ? 'READ_WRITE' : 'READ',
      businessIds: null,
    };
  }

  private publicKeys(): Promise<JWTVerifyGetKey> {
    this.keys ??= this.signingKeys
      .list()
      .then(keys =>
        createLocalJWKSet({
          keys: keys.map(({ kty, n, e, kid, alg, use }) => ({ kty, n, e, kid, alg, use })),
        }),
      )
      .catch(error => {
        this.keys = null;
        throw error;
      });
    return this.keys;
  }
}
