import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { withActiveOwnerBooks } from '../active-owner-books.helper.js';

const isActiveReportOwner = vi.hoisted(() => vi.fn());
vi.mock('../../../auth/helpers/report-owner.helper.js', () => ({ isActiveReportOwner }));

const OWNER_ID = '00000000-0000-0000-0000-0000000000AA';
const injector = {} as Injector;
const forbidden = () =>
  new GraphQLError('No active business for the authenticated user', {
    extensions: { code: 'FORBIDDEN' },
  });

beforeEach(() => {
  isActiveReportOwner.mockReset();
});

describe('withActiveOwnerBooks', () => {
  describe('with an injector and an owner', () => {
    it('asks the shared owner helper, with the owner as given', async () => {
      isActiveReportOwner.mockResolvedValue(true);
      const load = vi.fn(async () => 'books');
      const outcome = await withActiveOwnerBooks({ injector, ownerId: OWNER_ID }, load, {
        noActiveBusiness: 'THROW',
        loadFailure: 'THROW',
      });
      expect(outcome).toEqual({ status: 'LOADED', data: 'books' });
      expect(isActiveReportOwner).toHaveBeenCalledWith(injector, OWNER_ID);
      expect(load).toHaveBeenCalledOnce();
    });

    it('skips another owner without loading', async () => {
      isActiveReportOwner.mockResolvedValue(false);
      const load = vi.fn(async () => 'books');
      expect(
        await withActiveOwnerBooks({ injector, ownerId: OWNER_ID }, load, {
          noActiveBusiness: 'THROW',
          loadFailure: 'CAPTURE',
        }),
      ).toEqual({ status: 'SKIPPED', reason: 'NOT_ACTIVE_OWNER' });
      expect(load).not.toHaveBeenCalled();
    });
  });

  describe('when the request has no active business (FORBIDDEN)', () => {
    it('skips with NO_ACTIVE_BUSINESS when asked to', async () => {
      isActiveReportOwner.mockRejectedValue(forbidden());
      const load = vi.fn(async () => 'books');
      expect(
        await withActiveOwnerBooks({ injector, ownerId: OWNER_ID }, load, {
          noActiveBusiness: 'SKIP',
          loadFailure: 'THROW',
        }),
      ).toEqual({ status: 'SKIPPED', reason: 'NO_ACTIVE_BUSINESS' });
      expect(load).not.toHaveBeenCalled();
    });

    it('rethrows it otherwise', async () => {
      const error = forbidden();
      isActiveReportOwner.mockRejectedValue(error);
      const load = vi.fn(async () => 'books');
      await expect(
        withActiveOwnerBooks({ injector, ownerId: OWNER_ID }, load, {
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
      isActiveReportOwner.mockRejectedValue(plain);
      await expect(
        withActiveOwnerBooks({ injector, ownerId: OWNER_ID }, async () => 1, options),
      ).rejects.toBe(plain);
      // a GraphQLError with another code is no "no active business" either
      const unauthenticated = new GraphQLError('Authentication required', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
      isActiveReportOwner.mockRejectedValue(unauthenticated);
      await expect(
        withActiveOwnerBooks({ injector, ownerId: OWNER_ID }, async () => 1, options),
      ).rejects.toBe(unauthenticated);
    },
  );

  describe('with an already-bound check', () => {
    it('uses it instead of the owner helper', async () => {
      const isActiveOwner = vi.fn(async () => true);
      expect(
        await withActiveOwnerBooks({ isActiveOwner }, async () => 42, {
          noActiveBusiness: 'THROW',
          loadFailure: 'THROW',
        }),
      ).toEqual({ status: 'LOADED', data: 42 });
      expect(isActiveOwner).toHaveBeenCalledOnce();
      expect(isActiveReportOwner).not.toHaveBeenCalled();
    });
  });

  describe('when the load fails', () => {
    const active = { isActiveOwner: async () => true };

    it('captures a GraphQLError with its message for users', async () => {
      const error = new GraphQLError('No tax rate for year');
      expect(
        await withActiveOwnerBooks(active, () => Promise.reject(error), {
          noActiveBusiness: 'THROW',
          loadFailure: 'CAPTURE',
        }),
      ).toEqual({ status: 'FAILED', error, userMessage: 'No tax rate for year' });
    });

    it('captures any other error without a user message', async () => {
      const error = new Error('connect ECONNREFUSED (secret detail)');
      const outcome = await withActiveOwnerBooks(active, () => Promise.reject(error), {
        noActiveBusiness: 'THROW',
        loadFailure: 'CAPTURE',
      });
      expect(outcome).toEqual({ status: 'FAILED', error, userMessage: null });
    });

    it('captures a non-Error rejection', async () => {
      const outcome = await withActiveOwnerBooks(active, () => Promise.reject('boom'), {
        noActiveBusiness: 'THROW',
        loadFailure: 'CAPTURE',
      });
      expect(outcome).toEqual({ status: 'FAILED', error: 'boom', userMessage: null });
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

    it('does not catch a failure of the check as a load failure', async () => {
      const error = new Error('check failed');
      await expect(
        withActiveOwnerBooks(
          { isActiveOwner: () => Promise.reject(error) },
          async () => 1,
          { noActiveBusiness: 'SKIP', loadFailure: 'CAPTURE' },
        ),
      ).rejects.toBe(error);
    });
  });
});
