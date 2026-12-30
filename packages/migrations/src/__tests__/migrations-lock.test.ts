import { setTimeout as sleep } from 'node:timers/promises';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createConnectionString } from '../connection-string.js';
import { env } from '../environment.js';
import { assertLocalDatabase } from '../local-db-guard.js';
import { withMigrationsLock } from '../migrations-lock.js';

// Two pools stand for two servers that start at the same time.
describe('withMigrationsLock', () => {
  let one: DatabasePool;
  let other: DatabasePool;

  beforeAll(async () => {
    assertLocalDatabase({ ...env.postgres }, 'the migrations lock suite');
    one = await createPool(createConnectionString(env.postgres));
    other = await createPool(createConnectionString(env.postgres));
  });

  afterAll(async () => {
    await one?.end();
    await other?.end();
  });

  it('lets one migrator work at a time', async () => {
    const seen: string[] = [];
    const work = (name: string) => async () => {
      seen.push(`${name} starts`);
      await sleep(150);
      seen.push(`${name} ends`);
    };

    await Promise.all([
      withMigrationsLock(one, work('one'), 10),
      withMigrationsLock(other, work('other'), 10),
    ]);

    expect([
      ['one starts', 'one ends', 'other starts', 'other ends'],
      ['other starts', 'other ends', 'one starts', 'one ends'],
    ]).toContainEqual(seen);
  });

  it('is free again after a migration failed, and passes the failure on', async () => {
    const failing = withMigrationsLock(one, () => Promise.reject(new Error('column exists')));
    await expect(failing).rejects.toThrow('column exists');

    await expect(withMigrationsLock(other, async () => 'done', 10)).resolves.toBe('done');
  });
});
