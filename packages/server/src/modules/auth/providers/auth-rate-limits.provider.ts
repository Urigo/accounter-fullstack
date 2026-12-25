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

  /**
   * Counts one attempt against each limit, in their order. False when it goes over one. The limits
   * after that one are not counted: put those that others share last, and a caller who is refused
   * cannot use them up.
   */
  public async allow(limits: readonly RateLimit[]): Promise<boolean> {
    for (const { action, key, limit, windowSeconds } of limits) {
      const [row] = await countAttempt.run(
        { bucket: `${action}:${hashSecret(key)}`, windowSeconds },
        this.db.pool,
      );
      if (!row || row.hits > limit) {
        return false;
      }
    }
    return true;
  }

  public async deleteOld(): Promise<void> {
    await deleteOldRateLimits.run(undefined, this.db.pool);
  }
}
