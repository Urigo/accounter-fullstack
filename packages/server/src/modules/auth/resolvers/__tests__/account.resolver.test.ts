import { expect, it, vi } from 'vitest';
import { accountResolvers } from '../account.resolver.js';

it('replaces no recovery codes that it could not show', async () => {
  const createRecoveryCodes = vi.fn();
  const provider = {
    createRecoveryCodes,
    get: () => Promise.reject(new Error('The database is away')),
  };
  const resolve = accountResolvers.Mutation!.createRecoveryCodes as unknown as (
    ...args: unknown[]
  ) => Promise<unknown>;

  await expect(resolve({}, {}, { injector: { get: () => provider } })).rejects.toThrow('away');
  expect(createRecoveryCodes).not.toHaveBeenCalled();
});
