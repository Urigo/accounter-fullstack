import { GraphQLError } from 'graphql';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '../../../../shared/types/auth.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { AuthContextProvider } from '../auth-context.provider.js';
import { ScopeProvider } from '../scope.provider.js';

function buildProvider(authContext: AuthContext | null, adminByOwnerId: Record<string, unknown> = {}) {
  const authContextProvider = {
    getAuthContext: vi.fn().mockResolvedValue(authContext),
    requireAuthContext: vi.fn(async () => {
      if (!authContext) {
        throw new GraphQLError('Authentication required', {
          extensions: { code: 'UNAUTHENTICATED' },
        });
      }
      return authContext;
    }),
  } as unknown as AuthContextProvider;
  const loadFn = vi.fn((ownerId: string) => Promise.resolve(adminByOwnerId[ownerId] ?? null));
  const adminContextProvider = {
    adminContextByOwnerIdLoader: { load: loadFn },
  } as unknown as AdminContextProvider;
  return {
    provider: new ScopeProvider(authContextProvider, adminContextProvider),
    getAdminContextByOwnerId: loadFn,
  };
}

const authContext: AuthContext = {
  authType: 'jwt',
  tenant: { businessId: 'b-1' },
  memberships: [
    { businessId: 'b-1', roleId: 'owner' },
    { businessId: 'b-2', roleId: 'accountant' },
  ],
  activeReadScope: { businessIds: ['b-1', 'b-2'] },
};

describe('ScopeProvider.getReadScope', () => {
  it('defaults to the full authorized scope when no args are given', async () => {
    const { provider } = buildProvider(authContext);
    await expect(provider.getReadScope()).resolves.toEqual(['b-1', 'b-2']);
  });

  it('narrows to the requested args within the authorized scope', async () => {
    const { provider } = buildProvider(authContext);
    await expect(provider.getReadScope(['b-2'])).resolves.toEqual(['b-2']);
  });

  it('rejects args outside the authorized scope', async () => {
    const { provider } = buildProvider(authContext);
    await expect(provider.getReadScope(['b-9'])).rejects.toThrow(/outside the authorized read scope/);
  });

  it('throws when unauthenticated', async () => {
    const { provider } = buildProvider(null);
    await expect(provider.getReadScope()).rejects.toThrow(/Authentication required/);
  });
});

describe('ScopeProvider.resolveWriteTarget', () => {
  let provider: ScopeProvider;
  beforeEach(() => {
    provider = buildProvider(authContext).provider;
  });

  it('returns the target when it is a membership', async () => {
    await expect(provider.resolveWriteTarget('b-2')).resolves.toBe('b-2');
  });

  it('throws when no target is provided', async () => {
    await expect(provider.resolveWriteTarget(undefined)).rejects.toThrow(/explicit target businessId/);
  });

  it('throws when the target is not a membership', async () => {
    await expect(provider.resolveWriteTarget('b-9')).rejects.toThrow(/Not authorized to write/);
  });

  it('matches the membership case-insensitively and returns the canonical lowercase id', async () => {
    await expect(provider.resolveWriteTarget('B-2')).resolves.toBe('b-2');
  });
});

describe('ScopeProvider active-business and role primitives', () => {
  it('derives the active business from the tenant when there is no scope', async () => {
    const { provider } = buildProvider({
      ...authContext,
      activeReadScope: null,
    });
    await expect(provider.getActiveBusinessId()).resolves.toBe('b-1');
  });

  it('derives the active business from a single-business read scope', async () => {
    const { provider } = buildProvider({
      ...authContext,
      activeReadScope: { businessIds: ['b-2'] },
    });
    await expect(provider.getActiveBusinessId()).resolves.toBe('b-2');
  });

  it('throws FORBIDDEN when there is no active business', async () => {
    const { provider } = buildProvider({
      ...authContext,
      tenant: { businessId: null as unknown as string },
      activeReadScope: null,
    });
    await expect(provider.getActiveBusinessId()).rejects.toThrow(/No active business/);
  });

  it('throws UNAUTHENTICATED for active-business queries without auth', async () => {
    const { provider } = buildProvider(null);
    await expect(provider.getActiveBusinessId()).rejects.toThrow(/Authentication required/);
  });

  it('matches the active business case-insensitively', async () => {
    const { provider } = buildProvider(authContext);
    await expect(provider.isActiveBusiness('B-1')).resolves.toBe(true);
    await expect(provider.isActiveBusiness('b-9')).resolves.toBe(false);
  });

  it('asserts an allowed role in the specified business regardless of case', async () => {
    const { provider } = buildProvider(authContext);
    await expect(provider.assertRoleInBusiness('B-2', ['accountant'])).resolves.toBeUndefined();
    await expect(provider.assertRoleInBusiness('b-1', ['owner'])).resolves.toBeUndefined();
  });

  it('rejects a disallowed role or a business without membership', async () => {
    const { provider } = buildProvider(authContext);
    await expect(provider.assertRoleInBusiness('b-1', ['accountant'], 'test data')).rejects.toThrow(
      /does not allow access to its test data/,
    );
    await expect(provider.assertRoleInBusiness('b-9', ['owner'])).rejects.toThrow(
      /does not allow this action/,
    );
  });
});

describe('ScopeProvider.getBusinessPreference', () => {
  it('returns the requested preference for a business within scope', async () => {
    const { provider, getAdminContextByOwnerId } = buildProvider(authContext, {
      'b-2': { defaultLocalCurrency: 'USD' },
    });
    await expect(provider.getBusinessPreference('b-2', 'defaultLocalCurrency')).resolves.toBe('USD');
    expect(getAdminContextByOwnerId).toHaveBeenCalledWith('b-2');
  });

  it('returns null when the business has no admin context', async () => {
    const { provider } = buildProvider(authContext, {});
    await expect(provider.getBusinessPreference('b-2', 'defaultLocalCurrency')).resolves.toBeNull();
  });

  it('rejects a business outside the authorized read scope', async () => {
    const { provider } = buildProvider(authContext);
    await expect(
      provider.getBusinessPreference('b-9', 'defaultLocalCurrency'),
    ).rejects.toThrow(/outside the authorized read scope/);
  });
});
