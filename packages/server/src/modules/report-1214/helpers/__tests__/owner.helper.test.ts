import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { ScopeProvider } from '../../../auth/providers/scope.provider.js';
import { REPORT_1214_ROLES, resolveReport1214Owner } from '../owner.helper.js';

const OWNER_ID = '6f1d2c3b-0000-4000-8000-00000000abcd';
const OTHER_ID = '6f1d2c3b-0000-4000-8000-00000000ffff';

/** An injector whose `AuthContextProvider` returns `authContext` and whose scope checks pass. */
function injectorWith(authContext: unknown): Injector {
  return {
    get: (token: unknown) => {
      if (token === AuthContextProvider) {
        return { getAuthContext: async () => authContext };
      }
      if (token === ScopeProvider) {
        return { getReadScope: async () => [], resolveWriteTarget: async (id: string) => id };
      }
      throw new Error('unexpected provider');
    },
  } as unknown as Injector;
}

const authContext = (
  businessId: string | null,
  scopedIds?: string[],
  memberships?: { businessId: string; roleId: string }[],
) => ({
  tenant: { businessId },
  activeReadScope: scopedIds ? { businessIds: scopedIds } : null,
  memberships,
});

describe('resolveReport1214Owner', () => {
  it('allows the business owner and accountant roles', async () => {
    expect([...REPORT_1214_ROLES]).toEqual(['business_owner', 'accountant']);
    for (const roleId of REPORT_1214_ROLES) {
      const injector = injectorWith(
        authContext(OWNER_ID, undefined, [{ businessId: OWNER_ID, roleId }]),
      );
      expect(await resolveReport1214Owner(injector, OWNER_ID, 'read')).toBe(OWNER_ID);
    }
  });

  it('keeps the 1214 error messages', async () => {
    const injector = injectorWith(
      authContext(OTHER_ID, undefined, [
        { businessId: OWNER_ID, roleId: 'business_owner' },
        { businessId: OTHER_ID, roleId: 'employee' },
      ]),
    );
    const roleError = await resolveReport1214Owner(injector, OTHER_ID, 'read').catch(
      (e: GraphQLError) => e,
    );
    expect((roleError as GraphQLError).message).toBe(
      `Your role in business ${OTHER_ID} does not allow access to its 1214 data`,
    );
    const switchError = await resolveReport1214Owner(injector, OWNER_ID, 'write').catch(
      (e: GraphQLError) => e,
    );
    expect((switchError as GraphQLError).message).toBe(
      `Switch the active business to ${OWNER_ID} to edit its 1214 data (the active business is ${OTHER_ID})`,
    );
  });
});
