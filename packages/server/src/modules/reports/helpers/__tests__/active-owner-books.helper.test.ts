import { GraphQLError } from 'graphql';
import { describe, expect, it, vi } from 'vitest';
import { withActiveOwnerBooks } from '../active-owner-books.helper.js';

const active = async () => true;
const inactive = async () => false;
const forbidden = () =>
  new GraphQLError('No active business for the authenticated user', {
    extensions: { code: 'FORBIDDEN' },
  });

describe('withActiveOwnerBooks', () => {
  it('loads the books of the active owner', async () => {
    const isActiveOwner = vi.fn(active);
    const load = vi.fn(async () => 'books');
    expect(
      await withActiveOwnerBooks(isActiveOwner, load, {
        noActiveBusiness: 'THROW',
        loadFailure: 'THROW',
      }),
    ).toEqual({ status: 'LOADED', data: 'books' });
    expect(isActiveOwner).toHaveBeenCalledOnce();
    expect(load).toHaveBeenCalledOnce();
  });

  it('skips another owner without loading', async () => {
    const load = vi.fn(async () => 'books');
    expect(
      await withActiveOwnerBooks(inactive, load, {
        noActiveBusiness: 'THROW',
        loadFailure: 'CAPTURE',
      }),
    ).toEqual({ status: 'SKIPPED', reason: 'NOT_ACTIVE_OWNER' });
    expect(load).not.toHaveBeenCalled();
  });

  describe('when the request has no active business (FORBIDDEN)', () => {
    it('skips with NO_ACTIVE_BUSINESS when asked to', async () => {
      const load = vi.fn(async () => 'books');
      expect(
        await withActiveOwnerBooks(() => Promise.reject(forbidden()), load, {
          noActiveBusiness: 'SKIP',
          loadFailure: 'THROW',
        }),
      ).toEqual({ status: 'SKIPPED', reason: 'NO_ACTIVE_BUSINESS' });
      expect(load).not.toHaveBeenCalled();
    });

    it('rethrows it otherwise', async () => {
      const error = forbidden();
      const load = vi.fn(async () => 'books');
      await expect(
        withActiveOwnerBooks(() => Promise.reject(error), load, {
          noActiveBusiness: 'THROW',
          loadFailure: 'CAPTURE',
        }),
      ).rejects.toBe(error);
      expect(load).not.toHaveBeenCalled();
    });
  });

  it.each(['SKIP', 'THROW'] as const)(
    'always propagates any other failure of the check (noActiveBusiness: %s)',
    async noActiveBusiness => {
      const options = { noActiveBusiness, loadFailure: 'CAPTURE' } as const;
      const plain = new Error('auth context unavailable');
      await expect(
        withActiveOwnerBooks(() => Promise.reject(plain), async () => 1, options),
      ).rejects.toBe(plain);
      // a GraphQLError with another code is no "no active business" either
      const unauthenticated = new GraphQLError('Authentication required', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
      await expect(
        withActiveOwnerBooks(() => Promise.reject(unauthenticated), async () => 1, options),
      ).rejects.toBe(unauthenticated);
    },
  );

  describe('when the load fails', () => {
    it('captures the error as it is, whatever it is', async () => {
      for (const error of [new GraphQLError('No tax rate for year'), new Error('boom'), 'text']) {
        expect(
          await withActiveOwnerBooks(active, () => Promise.reject(error), {
            noActiveBusiness: 'THROW',
            loadFailure: 'CAPTURE',
          }),
        ).toEqual({ status: 'FAILED', error });
      }
    });

    it('lets it propagate unchanged when asked to', async () => {
      const error = new Error('regimes unavailable');
      await expect(
        withActiveOwnerBooks(active, () => Promise.reject(error), {
          noActiveBusiness: 'THROW',
          loadFailure: 'THROW',
        }),
      ).rejects.toBe(error);
    });

    it('does not take a failure of the check for a load failure', async () => {
      const error = new Error('check failed');
      await expect(
        withActiveOwnerBooks(() => Promise.reject(error), async () => 1, {
          noActiveBusiness: 'SKIP',
          loadFailure: 'CAPTURE',
        }),
      ).rejects.toBe(error);
    });
  });
});
