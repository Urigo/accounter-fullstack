import { Inject, Injectable, Scope } from 'graphql-modules';
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import type { ClientInfo } from '../../../auth/client-info.js';
import { isSecondStepRequired } from '../../../auth/config.js';
import { hashSecret, newSecret } from '../../../auth/secrets.js';
import { ENVIRONMENT } from '../../../shared/tokens.js';
import type { Environment } from '../../../shared/types/index.js';
import { DBProvider } from '../../app-providers/db.provider.js';
import type {
  IAddSecondStepQuery,
  IDeleteEndedSessionsQuery,
  IEndOtherSessionsQuery,
  IEndSessionByTokenQuery,
  IEndSessionQuery,
  IGetSessionByTokenQuery,
  IInsertSessionQuery,
  IIsSessionOpenQuery,
  IListOpenSessionsQuery,
  ITouchSessionQuery,
} from '../types.js';
import type { SecondStep } from './second-step.provider.js';

/** A session ends this long after the sign-in, however much it is used. */
export const SESSION_MAX_AGE_DAYS = 30;
/** How recent a sign-in must be to change the ways to sign in, or to make an access token. */
const RECENT_SIGN_IN_MS = 15 * 60 * 1000;

const insertSession = sql<IInsertSessionQuery>`
  INSERT INTO accounter_schema.user_sessions
    (token_hash, user_id, method, second_step, expires_at, ip_address, user_agent)
  VALUES (
    $tokenHash!,
    $userId!,
    $method!,
    $secondStep,
    NOW() + $maxAgeDays!::int * INTERVAL '1 day',
    $ipAddress,
    $userAgent
  )
  RETURNING id;
`;

// Signed out on the server too after a week without a request.
const getSessionByToken = sql<IGetSessionByTokenQuery>`
  SELECT s.id, s.user_id, s.method, s.second_step, s.created_at, s.last_seen_at, s.expires_at,
    ua.email,
    EXISTS (
      SELECT FROM accounter_schema.user_authenticator_apps app WHERE app.user_id = s.user_id
    ) AS "has_app!"
  FROM accounter_schema.user_sessions s
  JOIN accounter_schema.user_accounts ua ON ua.id = s.user_id
  WHERE s.token_hash = $tokenHash!
    AND s.revoked_at IS NULL
    AND s.expires_at > NOW()
    AND s.last_seen_at > NOW() - INTERVAL '7 days';
`;

const touchSession = sql<ITouchSessionQuery>`
  UPDATE accounter_schema.user_sessions
  SET last_seen_at = NOW()
  WHERE id = $id!;
`;

const listOpenSessions = sql<IListOpenSessionsQuery>`
  SELECT s.id, s.method, s.second_step, s.created_at, s.last_seen_at, s.expires_at, s.ip_address,
    s.user_agent,
    EXISTS (
      SELECT FROM accounter_schema.user_authenticator_apps app WHERE app.user_id = s.user_id
    ) AS "has_app!"
  FROM accounter_schema.user_sessions s
  WHERE s.user_id = $userId!
    AND s.revoked_at IS NULL
    AND s.expires_at > NOW()
    AND s.last_seen_at > NOW() - INTERVAL '7 days'
  ORDER BY s.last_seen_at DESC;
`;

const isSessionOpen = sql<IIsSessionOpenQuery>`
  SELECT EXISTS (
    SELECT FROM accounter_schema.user_sessions WHERE id = $id! AND revoked_at IS NULL
  ) AS "open!";
`;

const addSecondStep = sql<IAddSecondStepQuery>`
  UPDATE accounter_schema.user_sessions
  SET second_step = COALESCE(second_step, $secondStep!)
  WHERE id = $id!;
`;

const endSession = sql<IEndSessionQuery>`
  UPDATE accounter_schema.user_sessions
  SET revoked_at = NOW()
  WHERE id = $id!
    AND user_id = $userId!
    AND revoked_at IS NULL
  RETURNING id;
`;

const endSessionByToken = sql<IEndSessionByTokenQuery>`
  UPDATE accounter_schema.user_sessions
  SET revoked_at = NOW()
  WHERE token_hash = $tokenHash!
    AND revoked_at IS NULL
  RETURNING id, user_id;
`;

const endOtherSessions = sql<IEndOtherSessionsQuery>`
  UPDATE accounter_schema.user_sessions
  SET revoked_at = NOW()
  WHERE user_id = $userId!
    AND ($exceptId::uuid IS NULL OR id <> $exceptId::uuid)
    AND revoked_at IS NULL
  RETURNING id;
`;

const deleteEndedSessions = sql<IDeleteEndedSessionsQuery>`
  DELETE FROM accounter_schema.user_sessions
  WHERE expires_at < NOW() - INTERVAL '7 days'
     OR revoked_at < NOW() - INTERVAL '7 days'
     OR last_seen_at < NOW() - INTERVAL '14 days';
`;

export type SignInMethod = 'GOOGLE' | 'EMAIL' | 'PASSKEY';

/** A signed-in browser. */
export type UserSession = {
  id: string;
  userId: string;
  method: SignInMethod;
  createdAt: Date;
  expiresAt: Date;
  /** The person's main address, verified. */
  email: string | null;
};

const TOUCH_INTERVAL_MS = 60 * 60 * 1000;

type Steps = { method: string; second_step: string | null; has_app: boolean };

/** A passkey takes the device and its owner, so it is two steps in one. */
const tookTwoSteps = ({ method, second_step }: Steps) =>
  method === 'PASSKEY' || second_step !== null;

@Injectable({
  scope: Scope.Singleton,
  global: true,
})
export class UserSessionsProvider {
  constructor(
    @Inject(ENVIRONMENT) private env: Environment,
    private db: DBProvider,
  ) {}

  /** Signs a browser in. The secret is returned once, for the cookie; the database has its hash. */
  public async start(
    params: {
      userId: string;
      method: SignInMethod;
      secondStep?: SecondStep | null;
      from: ClientInfo;
    },
    client?: PoolClient,
  ): Promise<{ id: string; secret: string; maxAgeSeconds: number }> {
    const secret = newSecret();
    const [row] = await insertSession.run(
      {
        tokenHash: hashSecret(secret),
        userId: params.userId,
        method: params.method,
        secondStep: params.secondStep ?? null,
        maxAgeDays: SESSION_MAX_AGE_DAYS,
        ipAddress: params.from.ipAddress,
        userAgent: params.from.userAgent,
      },
      client ?? this.db.pool,
    );
    return { id: row.id, secret, maxAgeSeconds: SESSION_MAX_AGE_DAYS * 24 * 60 * 60 };
  }

  /**
   * The open session behind a cookie, or null. Asks the database every time, so a session that was
   * ended stops working with the next request.
   */
  public async find(secret: string): Promise<UserSession | null> {
    const [row] = await getSessionByToken.run({ tokenHash: hashSecret(secret) }, this.db.pool);
    if (!row) {
      return null;
    }
    if (!this.counts(row)) {
      // For good: it must not come back when the person removes the app, or the day is put off.
      await this.end(row.user_id, row.id);
      return null;
    }
    // At most once an hour: a write on every request would buy nothing.
    if (Date.now() - row.last_seen_at.getTime() > TOUCH_INTERVAL_MS) {
      await touchSession.run({ id: row.id }, this.db.pool);
    }
    return {
      id: row.id,
      userId: row.user_id,
      method: row.method as SignInMethod,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      email: row.email,
    };
  }

  public async listOpen(userId: string) {
    const sessions = await listOpenSessions.run({ userId }, this.db.pool);
    return sessions.filter(session => this.counts(session));
  }

  /** Whether nobody ended the session meanwhile, for a change that waited for another one. */
  public async isOpen(id: string, client: PoolClient): Promise<boolean> {
    const [{ open }] = await isSessionOpen.run({ id }, client);
    return open;
  }

  /** The person in the session showed a second step after all, by setting it up. */
  public async addSecondStep(
    id: string,
    secondStep: SecondStep,
    client: PoolClient,
  ): Promise<void> {
    await addSecondStep.run({ id, secondStep }, client);
  }

  /** Ends one of the person's own sessions. False when there is no such open session. */
  public async end(userId: string, id: string, client?: PoolClient): Promise<boolean> {
    const rows = await endSession.run({ userId, id }, client ?? this.db.pool);
    return rows.length > 0;
  }

  public async endBySecret(secret: string): Promise<{ id: string; userId: string } | null> {
    const [row] = await endSessionByToken.run({ tokenHash: hashSecret(secret) }, this.db.pool);
    return row ? { id: row.id, userId: row.user_id } : null;
  }

  /** Ends every session of the person but one, or all of them. Returns how many there were. */
  public async endOthers(
    userId: string,
    exceptId: string | null,
    client?: PoolClient,
  ): Promise<number> {
    const rows = await endOtherSessions.run({ userId, exceptId }, client ?? this.db.pool);
    return rows.length;
  }

  public async deleteEnded(): Promise<void> {
    await deleteEndedSessions.run(undefined, this.db.pool);
  }

  /**
   * False for a session that began with a login alone, when signing in takes two steps by now: the
   * account has an app, or everybody needs a second step.
   */
  private counts(session: Steps): boolean {
    return tookTwoSteps(session) || !(session.has_app || isSecondStepRequired(this.env.signIn));
  }
}

/** Whether the person proved who they are recently enough to change how they get in. */
export function isRecentSignIn(session: UserSession | null): session is UserSession {
  return !!session && Date.now() - session.createdAt.getTime() < RECENT_SIGN_IN_MS;
}
