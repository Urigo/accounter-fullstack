import { Injectable, Scope } from 'graphql-modules';
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { hashSecret, newSecret } from '../../../auth/secrets.js';
import { DBProvider } from '../../app-providers/db.provider.js';
import type {
  IDeleteExpiredAuthFlowsQuery,
  IFindAuthFlowQuery,
  IInsertAuthFlowQuery,
  ITakeAuthFlowQuery,
} from '../types.js';
import type { ProvenLogin } from './user-accounts.provider.js';

const insertAuthFlow = sql<IInsertAuthFlowQuery>`
  INSERT INTO accounter_schema.auth_flows (token_hash, kind, user_id, data, expires_at)
  VALUES (
    $tokenHash!,
    $kind!,
    $userId,
    $data!::jsonb,
    NOW() + $ttlSeconds!::int * INTERVAL '1 second'
  );
`;

const findAuthFlow = sql<IFindAuthFlowQuery>`
  SELECT user_id, data
  FROM accounter_schema.auth_flows
  WHERE token_hash = $tokenHash!
    AND kind = $kind!
    AND expires_at > NOW();
`;

// Deleting is what makes a flow work once: of two requests with the same token, one gets the row.
const takeAuthFlow = sql<ITakeAuthFlowQuery>`
  DELETE FROM accounter_schema.auth_flows
  WHERE token_hash = $tokenHash!
    AND kind = $kind!
  RETURNING user_id, data, expires_at > NOW() AS "is_live!";
`;

const deleteExpiredAuthFlows = sql<IDeleteExpiredAuthFlowsQuery>`
  DELETE FROM accounter_schema.auth_flows
  WHERE expires_at < NOW();
`;

/** What each kind of sign-in in progress has to remember until it ends. */
export type AuthFlowData = {
  GOOGLE: { codeVerifier: string; nonce: string; returnTo: string };
  EMAIL: {
    email: string;
    returnTo: string;
    /**
     * A Google account waiting for its address to be confirmed by this link. It counts only in the
     * browser that signed in with it, which has the secret behind `browserHash`.
     */
    google?: { subject: string; displayName: string | null; browserHash: string };
  };
  PASSKEY_SIGN_IN: Record<string, never>;
  PASSKEY_REGISTRATION: Record<string, never>;
  /** The login that was proven. It counts with the second step, and changes nothing until then. */
  SECOND_STEP: { login: ProvenLogin; returnTo: string };
  /** What the app that is being set up makes its codes from. */
  AUTHENTICATOR_APP: { secretEncrypted: string };
};

export type AuthFlowKind = keyof AuthFlowData;

/** The state of sign-ins in progress. Each entry is short-lived and works once. */
@Injectable({
  scope: Scope.Singleton,
  global: true,
})
export class AuthFlowsProvider {
  constructor(private db: DBProvider) {}

  /**
   * Remembers a flow and returns the secret that ends it. Pass `token` when something else already
   * made the secret (a passkey challenge). `userId` is set for a signed-in person adding a way to
   * sign in, and only they may finish it.
   */
  public async start<Kind extends AuthFlowKind>(params: {
    kind: Kind;
    data: AuthFlowData[Kind];
    ttlSeconds: number;
    userId?: string | null;
    token?: string;
  }): Promise<string> {
    const token = params.token ?? newSecret();
    await insertAuthFlow.run(
      {
        tokenHash: hashSecret(token),
        kind: params.kind,
        userId: params.userId ?? null,
        data: JSON.stringify(params.data),
        ttlSeconds: params.ttlSeconds,
      },
      this.db.pool,
    );
    return token;
  }

  /** What a flow remembers, which goes on. Null when it is unknown, used or expired. */
  public async find<Kind extends AuthFlowKind>(
    kind: Kind,
    token: string,
  ): Promise<{ userId: string | null; data: AuthFlowData[Kind] } | null> {
    const [flow] = await findAuthFlow.run({ tokenHash: hashSecret(token), kind }, this.db.pool);
    return flow ? { userId: flow.user_id, data: flow.data as AuthFlowData[Kind] } : null;
  }

  /**
   * Ends the flow and returns what it remembered. Null when it is unknown, used or expired. In a
   * transaction that is undone, the flow goes on.
   */
  public async take<Kind extends AuthFlowKind>(
    kind: Kind,
    token: string,
    client?: PoolClient,
  ): Promise<{ userId: string | null; data: AuthFlowData[Kind] } | null> {
    const [flow] = await takeAuthFlow.run(
      { tokenHash: hashSecret(token), kind },
      client ?? this.db.pool,
    );
    return flow?.is_live ? { userId: flow.user_id, data: flow.data as AuthFlowData[Kind] } : null;
  }

  public async deleteExpired(): Promise<void> {
    await deleteExpiredAuthFlows.run(undefined, this.db.pool);
  }
}
