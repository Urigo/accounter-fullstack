import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { hashSecret } from '../../../auth/secrets.js';
import { DBProvider } from '../../app-providers/db.provider.js';
import type { ICountAttemptQuery, IDeleteOldRateLimitsQuery } from '../types.js';

const countAttempt = sql<ICountAttemptQuery>`
  INSERT INTO accounter_schema.auth_rate_limits AS counted (bucket, window_start)
  VALUES (
    $bucket!,
    TO_TIMESTAMP(
      FLOOR(EXTRACT(EPOCH FROM NOW()) / $windowSeconds!::int) * $windowSeconds!::int
    )
  )
  ON CONFLICT (bucket, window_start) DO UPDATE SET hits = counted.hits + 1
  RETURNING hits;
`;

const deleteOldRateLimits = sql<IDeleteOldRateLimitsQuery>`
  DELETE FROM accounter_schema.auth_rate_limits
  WHERE window_start < NOW() - INTERVAL '1 day';
`;

export type RateLimit = {
  /** What is limited, such as `email-link`. */
  action: string;
  /** Who is limited: an email address, an IP address or a user id. */
  key: string;
  limit: number;
  windowSeconds: number;
};

/**
 * Counts attempts per fixed time window, in the database so that every server instance shares the
 * count. Keys are hashed: an address someone typed is not stored just because they typed it.
 */
@Injectable({
  scope: Scope.Singleton,
  global: true,
})
export class AuthRateLimitsProvider {
  constructor(private db: DBProvider) {}

  /** Counts one attempt against every limit. False when it goes over any of them. */
  public async allow(limits: readonly RateLimit[]): Promise<boolean> {
    let allowed = true;
    for (const { action, key, limit, windowSeconds } of limits) {
      const [row] = await countAttempt.run(
        { bucket: `${action}:${hashSecret(key)}`, windowSeconds },
        this.db.pool,
      );
      allowed &&= !!row && row.hits <= limit;
    }
    return allowed;
  }

  public async deleteOld(): Promise<void> {
    await deleteOldRateLimits.run(undefined, this.db.pool);
  }
}
