import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import { resolveWriteTargetBusinessId } from '../../../../shared/helpers/auth-scope.js';
import { AuthContextProvider } from '../../providers/auth-context.provider.js';
import { ScopeProvider } from '../../providers/scope.provider.js';
import {
  assertReportOwnerRole,
  hasReportOwnerRole,
  isActiveReportOwner,
  resolveReportOwner,
  type ReportOwnerOptions,
} from '../report-owner.helper.js';

const OWNER_ID = '6f1d2c3b-0000-4000-8000-00000000abcd';
const OTHER_ID = '6f1d2c3b-0000-4000-8000-00000000ffff';

const OPTIONS: ReportOwnerOptions = {
  allowedRoles: ['business_owner', 'accountant'],
  subject: 'test data',
};

type Membership = { businessId: string; roleId: string };

const authContext = (
  businessId: string | null,
  options: { scopedIds?: string[]; memberships?: Membership[] } = {},
) => ({
  tenant: { businessId },
  activeReadScope: options.scopedIds ? { businessIds: options.scopedIds } : null,
  memberships: options.memberships,
});

function makeInjector(context: unknown) {
  const ctx = context as {
    tenant: { businessId: string | null };
    activeReadScope: { businessIds: string[] } | null;
    memberships?: Membership[];
  } | null;
  const getReadScope = vi.fn(async (ids?: string[]) => ids ?? []);
  const resolveWriteTarget = vi.fn(async (id: string) => id.toLowerCase());
  const scopeProvider = {
    getReadScope,
    resolveWriteTarget,
    getActiveBusinessId: vi.fn(async () => {
      if (!ctx) {
        throw new GraphQLError('Authentication required', {
          extensions: { code: 'UNAUTHENTICATED' },
        });
      }
      const active = resolveWriteTargetBusinessId(ctx.tenant.businessId, ctx.activeReadScope);
      if (!active) {
        throw new GraphQLError('No active business for the authenticated user', {
          extensions: { code: 'FORBIDDEN' },
        });
      }
      return active.toLowerCase();
    }),
    isActiveBusiness: vi.fn(async (id: string) => {
      if (!ctx) {
        throw new GraphQLError('Authentication required', {
          extensions: { code: 'UNAUTHENTICATED' },
        });
      }
      const active = resolveWriteTargetBusinessId(ctx.tenant.businessId, ctx.activeReadScope);
      if (!active) {
        throw new GraphQLError('No active business for the authenticated user', {
          extensions: { code: 'FORBIDDEN' },
        });
      }
      return active.toLowerCase() === id.toLowerCase();
    }),
    assertRoleInBusiness: vi.fn(async (id: string, roles: string[], subject?: string) => {
      if (!ctx) {
        throw new GraphQLError('Authentication required', {
          extensions: { code: 'UNAUTHENTICATED' },
        });
      }
      const hasRole = (ctx.memberships ?? []).some(
        member =>
          member.businessId.toLowerCase() === id.toLowerCase() && roles.includes(member.roleId),
      );
      if (!hasRole) {
        throw new GraphQLError(
          subject
            ? `Your role in business ${id.toLowerCase()} does not allow access to its ${subject}`
            : `Your role in business ${id.toLowerCase()} does not allow this action`,
          { extensions: { code: 'FORBIDDEN' } },
        );
      }
    }),
  };
  const injector = {
    get: (token: unknown) => {
      if (token === AuthContextProvider) {
        return { getAuthContext: async () => context };
      }
      if (token === ScopeProvider) {
        return scopeProvider;
      }
      throw new Error('unexpected provider');
    },
  } as unknown as Injector;
  return { injector, getReadScope, resolveWriteTarget };
}

const injectorWith = (context: unknown) => makeInjector(context).injector;

async function graphQLError(promise: Promise<unknown>): Promise<GraphQLError> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(GraphQLError);
  return error as GraphQLError;
}

describe('isActiveReportOwner', () => {
  it('matches the active business regardless of case', async () => {
    expect(
      await isActiveReportOwner(injectorWith(authContext(OWNER_ID.toUpperCase())), OWNER_ID),
    ).toBe(true);
    expect(
      await isActiveReportOwner(injectorWith(authContext(OWNER_ID)), OWNER_ID.toUpperCase()),
    ).toBe(true);
  });

  it('takes the active business from a single-business read scope', async () => {
    expect(
      await isActiveReportOwner(
        injectorWith(authContext(OTHER_ID, { scopedIds: [OWNER_ID] })),
        OWNER_ID,
      ),
    ).toBe(true);
  });

  it('does not match another business', async () => {
    expect(await isActiveReportOwner(injectorWith(authContext(OTHER_ID)), OWNER_ID)).toBe(false);
  });

  it('requires authentication', async () => {
    const error = await graphQLError(isActiveReportOwner(injectorWith(null), OWNER_ID));
    expect(error.extensions.code).toBe('UNAUTHENTICATED');
  });

  it('requires an active business', async () => {
    const error = await graphQLError(isActiveReportOwner(injectorWith(authContext(null)), OWNER_ID));
    expect(error.extensions.code).toBe('FORBIDDEN');
  });
});

describe('hasReportOwnerRole', () => {
  const ownerMembership: Membership = { businessId: OWNER_ID, roleId: 'accountant' };

  it('is true for an allowed role in the owner business', async () => {
    const injector = injectorWith(authContext(OWNER_ID, { memberships: [ownerMembership] }));
    expect(await hasReportOwnerRole(injector, OWNER_ID, OPTIONS)).toBe(true);
  });

  it('is false when the role is only held in another business', async () => {
    const injector = injectorWith(
      authContext(OWNER_ID, { memberships: [{ businessId: OTHER_ID, roleId: 'business_owner' }] }),
    );
    expect(await hasReportOwnerRole(injector, OWNER_ID, OPTIONS)).toBe(false);
  });

  it('is false for a role that is not allowed', async () => {
    const injector = injectorWith(
      authContext(OWNER_ID, { memberships: [{ businessId: OWNER_ID, roleId: 'employee' }] }),
    );
    expect(await hasReportOwnerRole(injector, OWNER_ID, OPTIONS)).toBe(false);
  });

  it('matches regardless of case on either side', async () => {
    const upperMembership = injectorWith(
      authContext(OWNER_ID, {
        memberships: [{ businessId: OWNER_ID.toUpperCase(), roleId: 'accountant' }],
      }),
    );
    expect(await hasReportOwnerRole(upperMembership, OWNER_ID, OPTIONS)).toBe(true);
    const upperOwner = injectorWith(authContext(OWNER_ID, { memberships: [ownerMembership] }));
    expect(await hasReportOwnerRole(upperOwner, OWNER_ID.toUpperCase(), OPTIONS)).toBe(true);
  });

  it('is false when memberships are undefined', async () => {
    expect(await hasReportOwnerRole(injectorWith(authContext(OWNER_ID)), OWNER_ID, OPTIONS)).toBe(
      false,
    );
  });

  it('uses only the allowed roles it is given', async () => {
    const injector = injectorWith(authContext(OWNER_ID, { memberships: [ownerMembership] }));
    expect(
      await hasReportOwnerRole(injector, OWNER_ID, { allowedRoles: ['business_owner'] }),
    ).toBe(false);
  });

  it('throws UNAUTHENTICATED without an auth context', async () => {
    const error = await graphQLError(hasReportOwnerRole(injectorWith(null), OWNER_ID, OPTIONS));
    expect(error.extensions.code).toBe('UNAUTHENTICATED');
  });
});

describe('assertReportOwnerRole', () => {
  it('accepts an allowed role in the owner business', async () => {
    const injector = injectorWith(
      authContext(OWNER_ID, { memberships: [{ businessId: OWNER_ID, roleId: 'accountant' }] }),
    );
    await expect(assertReportOwnerRole(injector, OWNER_ID, OPTIONS)).resolves.toBeUndefined();
  });

  it('matches the membership regardless of the stored case', async () => {
    const injector = injectorWith(
      authContext(OWNER_ID, {
        memberships: [{ businessId: OWNER_ID.toUpperCase(), roleId: 'business_owner' }],
      }),
    );
    await expect(assertReportOwnerRole(injector, OWNER_ID, OPTIONS)).resolves.toBeUndefined();
  });

  it('accepts an uppercase owner id', async () => {
    const injector = injectorWith(
      authContext(OWNER_ID, { memberships: [{ businessId: OWNER_ID, roleId: 'accountant' }] }),
    );
    await expect(
      assertReportOwnerRole(injector, OWNER_ID.toUpperCase(), OPTIONS),
    ).resolves.toBeUndefined();
  });

  it('rejects a role outside the allowed list, naming the subject', async () => {
    const injector = injectorWith(
      authContext(OWNER_ID, { memberships: [{ businessId: OWNER_ID, roleId: 'employee' }] }),
    );
    const error = await graphQLError(assertReportOwnerRole(injector, OWNER_ID, OPTIONS));
    expect(error.extensions.code).toBe('FORBIDDEN');
    expect(error.message).toBe(
      `Your role in business ${OWNER_ID} does not allow access to its test data`,
    );
  });

  it('rejects a business the caller has no membership in', async () => {
    const injector = injectorWith(
      authContext(OWNER_ID, { memberships: [{ businessId: OTHER_ID, roleId: 'business_owner' }] }),
    );
    const error = await graphQLError(assertReportOwnerRole(injector, OWNER_ID, OPTIONS));
    expect(error.extensions.code).toBe('FORBIDDEN');
  });

  it('rejects when there are no memberships at all', async () => {
    const error = await graphQLError(
      assertReportOwnerRole(injectorWith(authContext(OWNER_ID)), OWNER_ID, OPTIONS),
    );
    expect(error.extensions.code).toBe('FORBIDDEN');
  });

  it('uses the allowed roles it is given', async () => {
    const injector = injectorWith(
      authContext(OWNER_ID, { memberships: [{ businessId: OWNER_ID, roleId: 'accountant' }] }),
    );
    const error = await graphQLError(
      assertReportOwnerRole(injector, OWNER_ID, { ...OPTIONS, allowedRoles: ['business_owner'] }),
    );
    expect(error.extensions.code).toBe('FORBIDDEN');
  });

  it('requires authentication', async () => {
    const error = await graphQLError(assertReportOwnerRole(injectorWith(null), OWNER_ID, OPTIONS));
    expect(error.extensions.code).toBe('UNAUTHENTICATED');
  });
});

describe('resolveReportOwner', () => {
  const ownerMembership: Membership = { businessId: OWNER_ID, roleId: 'business_owner' };
  const otherMembership: Membership = { businessId: OTHER_ID, roleId: 'accountant' };

  describe('without an explicit owner', () => {
    it('returns the lowercased active business after checking the role there', async () => {
      const { injector, getReadScope } = makeInjector(
        authContext(OWNER_ID.toUpperCase(), {
          memberships: [ownerMembership],
        }),
      );
      expect(await resolveReportOwner(injector, undefined, 'read', OPTIONS)).toBe(OWNER_ID);
      expect(await resolveReportOwner(injector, null, 'write', OPTIONS)).toBe(OWNER_ID);
      expect(getReadScope).not.toHaveBeenCalled();
    });

    it('uses the business a single-business read scope switched to', async () => {
      const injector = injectorWith(
        authContext(OTHER_ID, { scopedIds: [OWNER_ID], memberships: [ownerMembership] }),
      );
      expect(await resolveReportOwner(injector, undefined, 'read', OPTIONS)).toBe(OWNER_ID);
    });

    it('rejects when the role in the active business is not allowed', async () => {
      const injector = injectorWith(
        authContext(OWNER_ID, { memberships: [{ businessId: OWNER_ID, roleId: 'employee' }] }),
      );
      const error = await graphQLError(resolveReportOwner(injector, undefined, 'read', OPTIONS));
      expect(error.extensions.code).toBe('FORBIDDEN');
    });

    it('treats an empty string like no owner', async () => {
      const injector = injectorWith(authContext(OWNER_ID, { memberships: [ownerMembership] }));
      expect(await resolveReportOwner(injector, '', 'read', OPTIONS)).toBe(OWNER_ID);
    });

    it('requires an active business', async () => {
      const error = await graphQLError(
        resolveReportOwner(injectorWith(authContext(null)), undefined, 'read', OPTIONS),
      );
      expect(error.extensions.code).toBe('FORBIDDEN');
    });
  });

  describe('read with an explicit owner', () => {
    it('checks the read scope and the role, and returns the lowercased owner', async () => {
      const { injector, getReadScope } = makeInjector(
        authContext(OTHER_ID, { memberships: [ownerMembership, otherMembership] }),
      );
      expect(await resolveReportOwner(injector, OWNER_ID.toUpperCase(), 'read', OPTIONS)).toBe(
        OWNER_ID,
      );
      expect(getReadScope).toHaveBeenCalledWith([OWNER_ID]);
    });

    it('does not need the owner to be the active business', async () => {
      const injector = injectorWith(authContext(OTHER_ID, { memberships: [ownerMembership] }));
      expect(await resolveReportOwner(injector, OWNER_ID, 'read', OPTIONS)).toBe(OWNER_ID);
    });

    it('propagates a read-scope rejection', async () => {
      const { injector, getReadScope } = makeInjector(
        authContext(OTHER_ID, { memberships: [ownerMembership] }),
      );
      getReadScope.mockRejectedValueOnce(
        new GraphQLError('outside scope', { extensions: { code: 'FORBIDDEN' } }),
      );
      const error = await graphQLError(resolveReportOwner(injector, OWNER_ID, 'read', OPTIONS));
      expect(error.message).toBe('outside scope');
    });

    it('rejects a disallowed role in the requested business', async () => {
      const injector = injectorWith(
        authContext(OTHER_ID, {
          memberships: [{ businessId: OWNER_ID, roleId: 'employee' }, otherMembership],
        }),
      );
      const error = await graphQLError(resolveReportOwner(injector, OWNER_ID, 'read', OPTIONS));
      expect(error.extensions.code).toBe('FORBIDDEN');
      expect(error.message).toContain('does not allow access to its test data');
    });
  });

  describe('write with an explicit owner', () => {
    it('returns the owner when it is the active business and the role is allowed', async () => {
      const { injector, resolveWriteTarget } = makeInjector(
        authContext(OWNER_ID, { memberships: [ownerMembership] }),
      );
      expect(await resolveReportOwner(injector, OWNER_ID.toUpperCase(), 'write', OPTIONS)).toBe(
        OWNER_ID,
      );
      expect(resolveWriteTarget).toHaveBeenCalledWith(OWNER_ID);
    });

    it('rejects a write to a business that is not the active one', async () => {
      const injector = injectorWith(
        authContext(OTHER_ID, { memberships: [ownerMembership, otherMembership] }),
      );
      const error = await graphQLError(resolveReportOwner(injector, OWNER_ID, 'write', OPTIONS));
      expect(error.extensions.code).toBe('FORBIDDEN');
      expect(error.message).toBe(
        `Switch the active business to ${OWNER_ID} to edit its test data (the active business is ${OTHER_ID})`,
      );
    });

    it('rejects a disallowed role before the active-business check', async () => {
      const injector = injectorWith(
        authContext(OTHER_ID, { memberships: [{ businessId: OWNER_ID, roleId: 'employee' }] }),
      );
      const error = await graphQLError(resolveReportOwner(injector, OWNER_ID, 'write', OPTIONS));
      expect(error.message).toContain('does not allow access to its test data');
    });

    it('propagates a write-target rejection', async () => {
      const { injector, resolveWriteTarget } = makeInjector(
        authContext(OWNER_ID, { memberships: [ownerMembership] }),
      );
      resolveWriteTarget.mockRejectedValueOnce(
        new GraphQLError('not a member', { extensions: { code: 'FORBIDDEN' } }),
      );
      const error = await graphQLError(resolveReportOwner(injector, OWNER_ID, 'write', OPTIONS));
      expect(error.message).toBe('not a member');
    });
  });
});
