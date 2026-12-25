import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import type { ClientInfo } from '../../../auth/client-info.js';
import { ACCESS_TOKEN_PREFIX, hashSecret, hintOf, newSecret } from '../../../auth/secrets.js';
import { DBProvider } from '../../app-providers/db.provider.js';
import type {
  IDeleteEndedAccessTokensQuery,
  IGetAccessTokenByHashQuery,
  IInsertAccessTokenQuery,
  IListAccessTokensQuery,
  IRevokeAccessTokenQuery,
  ITouchAccessTokenQuery,
} from '../types.js';
import { UserAccountsProvider } from './user-accounts.provider.js';

const MAX_NAME_LENGTH = 100;
const MAX_EXPIRY_DAYS = 365;

const insertAccessToken = sql<IInsertAccessTokenQuery>`
  INSERT INTO accounter_schema.personal_access_tokens
    (user_id, name, token_hash, token_hint, access, business_ids, expires_at)
  VALUES (
    $userId!,
    $name!,
    $tokenHash!,
    $tokenHint!,
    $access!,
    $businessIds,
    NOW() + $expiresInDays!::int * INTERVAL '1 day'
  )
  RETURNING id;
`;

const listAccessTokens = sql<IListAccessTokensQuery>`
  SELECT id, name, token_hint, access, business_ids, created_at, expires_at, last_used_at
  FROM accounter_schema.personal_access_tokens
  WHERE user_id = $userId!
    AND revoked_at IS NULL
  ORDER BY created_at DESC;
`;

const revokeAccessToken = sql<IRevokeAccessTokenQuery>`
  UPDATE accounter_schema.personal_access_tokens
  SET revoked_at = NOW()
  WHERE id = $id!
    AND user_id = $userId!
    AND revoked_at IS NULL
  RETURNING name;
`;

const getAccessTokenByHash = sql<IGetAccessTokenByHashQuery>`
  SELECT t.id, t.user_id, t.access, t.business_ids, t.last_used_at, ua.email
  FROM accounter_schema.personal_access_tokens t
  JOIN accounter_schema.user_accounts ua ON ua.id = t.user_id
  WHERE t.token_hash = $tokenHash!
    AND t.revoked_at IS NULL
    AND t.expires_at > NOW();
`;

const touchAccessToken = sql<ITouchAccessTokenQuery>`
  UPDATE accounter_schema.personal_access_tokens
  SET last_used_at = NOW()
  WHERE id = $id!;
`;

const deleteEndedAccessTokens = sql<IDeleteEndedAccessTokensQuery>`
  DELETE FROM accounter_schema.personal_access_tokens
  WHERE expires_at < NOW() - INTERVAL '90 days'
     OR revoked_at < NOW() - INTERVAL '90 days';
`;

export type AccessTokenAccess = 'READ' | 'READ_WRITE';

/** What a token that works lets its bearer do. */
export type AccessTokenUse = {
  id: string;
  userId: string;
  email: string | null;
  access: AccessTokenAccess;
  /** Null for every business of its owner. */
  businessIds: string[] | null;
};

const TOUCH_INTERVAL_MS = 60 * 60 * 1000;

const invalidArgument = (message: string) =>
  new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });

/** Tokens people make for their own programs. Each acts as its owner, with the same access or less. */
@Injectable({
  scope: Scope.Singleton,
  global: true,
})
export class AccessTokensProvider {
  constructor(
    private db: DBProvider,
    private accounts: UserAccountsProvider,
  ) {}

  /** Returns the token, which cannot be read back later. */
  public async create(params: {
    userId: string;
    name: string;
    access: AccessTokenAccess;
    businessIds: readonly string[] | null;
    /** The businesses the person belongs to: a token cannot name any other. */
    ownBusinessIds: readonly string[];
    expiresInDays: number;
    client: ClientInfo;
  }): Promise<string> {
    const { userId, access, businessIds, expiresInDays } = params;
    const name = params.name.trim();
    if (!name || name.length > MAX_NAME_LENGTH) {
      throw invalidArgument(
        `The name of an access token must have 1 to ${MAX_NAME_LENGTH} characters`,
      );
    }
    if (expiresInDays < 1 || expiresInDays > MAX_EXPIRY_DAYS) {
      throw invalidArgument(`An access token must expire within 1 to ${MAX_EXPIRY_DAYS} days`);
    }
    if (businessIds && !businessIds.length) {
      throw invalidArgument('Choose at least one business for the access token');
    }
    if (businessIds?.some(id => !params.ownBusinessIds.includes(id))) {
      throw invalidArgument('An access token can only reach businesses you belong to');
    }

    const token = `${ACCESS_TOKEN_PREFIX}${newSecret()}`;
    await this.db.transaction(async client => {
      const [{ id }] = await insertAccessToken.run(
        {
          userId,
          name,
          tokenHash: hashSecret(token),
          tokenHint: hintOf(token),
          access,
          businessIds: businessIds && [...new Set(businessIds)],
          expiresInDays,
        },
        client,
      );
      await this.accounts.recordForUser(
        'ACCESS_TOKEN_CREATED',
        userId,
        {
          client: params.client,
          entityId: id,
          details: { name, access, businessIds, expiresInDays },
        },
        client,
      );
    });
    return token;
  }

  public list(userId: string) {
    return listAccessTokens.run({ userId }, this.db.pool);
  }

  /** Does nothing when the person has no such token, or it was revoked before. */
  public async revoke(userId: string, id: string, clientInfo: ClientInfo): Promise<void> {
    await this.db.transaction(async client => {
      const [revoked] = await revokeAccessToken.run({ userId, id }, client);
      if (revoked) {
        await this.accounts.recordForUser(
          'ACCESS_TOKEN_REVOKED',
          userId,
          { client: clientInfo, entityId: id, details: { name: revoked.name } },
          client,
        );
      }
    });
  }

  /** What the token lets its bearer do. Null when it is unknown, revoked or expired. */
  public async find(token: string): Promise<AccessTokenUse | null> {
    const [row] = await getAccessTokenByHash.run({ tokenHash: hashSecret(token) }, this.db.pool);
    if (!row) {
      return null;
    }
    if (!row.last_used_at || Date.now() - row.last_used_at.getTime() > TOUCH_INTERVAL_MS) {
      await touchAccessToken.run({ id: row.id }, this.db.pool);
    }
    return {
      id: row.id,
      userId: row.user_id,
      email: row.email,
      access: row.access as AccessTokenAccess,
      businessIds: row.business_ids,
    };
  }

  public async deleteEnded(): Promise<void> {
    await deleteEndedAccessTokens.run(undefined, this.db.pool);
  }
}
