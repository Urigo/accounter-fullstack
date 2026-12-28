import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { hashSecret } from '../../../auth/secrets.js';
import { DBProvider } from '../../app-providers/db.provider.js';
import type {
  IConsumeOAuthRecordQuery,
  IDeleteExpiredOAuthRecordsQuery,
  IDeleteOAuthGrantQuery,
  IDeleteOAuthRecordQuery,
  IDeleteOtherOAuthGrantsQuery,
  IFindOAuthRecordQuery,
  IKeepOAuthRecordQuery,
  INoteOAuthRedirectQuery,
  ISaveOAuthRecordQuery,
  Json,
} from '../types.js';

const saveOAuthRecord = sql<ISaveOAuthRecordQuery>`
  INSERT INTO accounter_schema.oauth_records
    (model, id, payload, grant_id, user_id, expires_at)
  VALUES (
    $model!,
    $id!,
    $payload!,
    $grantId,
    $userId,
    NOW() + $ttlSeconds!::int * INTERVAL '1 second'
  )
  ON CONFLICT (model, id) DO UPDATE
  SET payload = EXCLUDED.payload,
      grant_id = EXCLUDED.grant_id,
      user_id = EXCLUDED.user_id,
      expires_at = EXCLUDED.expires_at;
`;

const findOAuthRecord = sql<IFindOAuthRecordQuery>`
  SELECT payload, consumed_at
  FROM accounter_schema.oauth_records
  WHERE model = $model!
    AND id = $id!
    AND expires_at > NOW();
`;

const consumeOAuthRecord = sql<IConsumeOAuthRecordQuery>`
  UPDATE accounter_schema.oauth_records
  SET consumed_at = NOW()
  WHERE model = $model!
    AND id = $id!
    AND consumed_at IS NULL
  RETURNING id;
`;

const keepOAuthRecord = sql<IKeepOAuthRecordQuery>`
  UPDATE accounter_schema.oauth_records
  SET expires_at = GREATEST(expires_at, NOW() + $ttlSeconds!::int * INTERVAL '1 second')
  WHERE model = $model!
    AND id = $id!;
`;

const noteOAuthRedirect = sql<INoteOAuthRedirectQuery>`
  UPDATE accounter_schema.oauth_records
  SET redirect_uri = $redirectUri!
  WHERE model = $grantModel!
    AND id = $grantId!;
`;

const deleteOAuthRecord = sql<IDeleteOAuthRecordQuery>`
  DELETE FROM accounter_schema.oauth_records
  WHERE model = $model!
    AND id = $id!;
`;

const deleteOAuthGrant = sql<IDeleteOAuthGrantQuery>`
  DELETE FROM accounter_schema.oauth_records WHERE grant_id = $grantId!;
`;

const deleteOtherOAuthGrants = sql<IDeleteOtherOAuthGrantsQuery>`
  DELETE FROM accounter_schema.oauth_records
  WHERE grant_id IN (
    SELECT id FROM accounter_schema.oauth_records
    WHERE model = $grantModel!
      AND user_id = $userId!
      AND payload ->> 'clientId' = $clientId!
      AND id <> $keptGrantId!
  );
`;

const deleteExpiredOAuthRecords = sql<IDeleteExpiredOAuthRecordsQuery>`
  DELETE FROM accounter_schema.oauth_records WHERE expires_at < NOW();
`;

export type OAuthRecord = {
  payload: Record<string, unknown>;
  /** When it was used, for what works once. */
  consumedAt: Date | null;
};

/**
 * What the OAuth server (`src/auth/oauth`) remembers between requests. The identifier of a code or
 * a token is the secret itself, so this keeps only a hash of any identifier.
 */
@Injectable({
  scope: Scope.Singleton,
  global: true,
})
export class OAuthRecordsProvider {
  constructor(private db: DBProvider) {}

  public async save(
    model: string,
    identifier: string,
    record: {
      payload: Record<string, unknown>;
      /** The grant the record belongs to. A grant belongs to itself. */
      grant: string | null;
      userId: string | null;
      ttlSeconds: number;
    },
  ): Promise<void> {
    const { payload, grant, userId, ttlSeconds } = record;
    await saveOAuthRecord.run(
      {
        model,
        id: hashSecret(identifier),
        payload: payload as Json,
        grantId: grant && hashSecret(grant),
        userId,
        ttlSeconds,
      },
      this.db.pool,
    );
  }

  public async find(model: string, identifier: string): Promise<OAuthRecord | null> {
    const [row] = await findOAuthRecord.run({ model, id: hashSecret(identifier) }, this.db.pool);
    return row
      ? { payload: row.payload as Record<string, unknown>, consumedAt: row.consumed_at }
      : null;
  }

  /** Marks the record as used. False when it was already. */
  public async consume(model: string, identifier: string): Promise<boolean> {
    const rows = await consumeOAuthRecord.run({ model, id: hashSecret(identifier) }, this.db.pool);
    return rows.length > 0;
  }

  /** Lets the record live for at least this long from now. */
  public async keep(model: string, identifier: string, ttlSeconds: number): Promise<void> {
    await keepOAuthRecord.run({ model, id: hashSecret(identifier), ttlSeconds }, this.db.pool);
  }

  public async delete(model: string, identifier: string): Promise<void> {
    await deleteOAuthRecord.run({ model, id: hashSecret(identifier) }, this.db.pool);
  }

  /**
   * Notes where a grant sends the person back to. The library keeps that only until the app has its
   * tokens, and an app may register several addresses, of which the person was shown this one.
   */
  public async noteRedirect(grant: string, redirectUri: string): Promise<void> {
    await noteOAuthRedirect.run(
      { grantModel: 'Grant', grantId: hashSecret(grant), redirectUri },
      this.db.pool,
    );
  }

  /** Deletes a grant with every code and token that came of it. */
  public async deleteGrant(grant: string): Promise<void> {
    await deleteOAuthGrant.run({ grantId: hashSecret(grant) }, this.db.pool);
  }

  /** Deletes what the person allowed the app before the grant `keep`. */
  public async deleteOtherGrants(params: {
    userId: string;
    clientId: string;
    keep: string;
  }): Promise<void> {
    const { userId, clientId, keep } = params;
    await deleteOtherOAuthGrants.run(
      { grantModel: 'Grant', userId, clientId, keptGrantId: hashSecret(keep) },
      this.db.pool,
    );
  }

  public async deleteExpired(): Promise<void> {
    await deleteExpiredOAuthRecords.run(undefined, this.db.pool);
  }
}
