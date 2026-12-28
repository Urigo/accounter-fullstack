import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import { Auth0ManagementProvider } from '../../providers/auth0-management.provider.js';
import { BusinessUsersProvider } from '../../providers/business-users.provider.js';
import { findMemberUserIdByEmail } from '../member-by-email.helper.js';

const BUSINESS = '00000000-0000-0000-0000-0000000000b1';
const OTHER_BUSINESS = '00000000-0000-0000-0000-0000000000b2';

function injectorWith(
  verifiedIds: string[],
  memberships: Record<string, { user_id: string; business_id: string }[]>,
  knownMemberId: string | null = null,
) {
  const auth0 = { getVerifiedUserIdsByEmail: vi.fn().mockResolvedValue(verifiedIds) };
  const businessUsers = {
    getMemberIdByEmail: vi.fn().mockResolvedValue(knownMemberId),
    getBusinessUsersByAuth0IdsLoader: {
      load: vi.fn(async (id: string) => memberships[id] ?? []),
    },
  };
  const injector = {
    get: (token: unknown) => {
      if (token === Auth0ManagementProvider) return auth0;
      if (token === BusinessUsersProvider) return businessUsers;
      throw new Error('unexpected provider');
    },
  } as unknown as Injector;
  return { injector, auth0, businessUsers };
}

describe('findMemberUserIdByEmail', () => {
  it('needs nothing from Auth0 for a member whose address is known here', async () => {
    const { injector, auth0, businessUsers } = injectorWith([], {}, 'user-owner');

    await expect(findMemberUserIdByEmail(injector, BUSINESS, ' Owner@Example.com ')).resolves.toBe(
      'user-owner',
    );
    expect(businessUsers.getMemberIdByEmail).toHaveBeenCalledWith(BUSINESS, 'owner@example.com');
    expect(auth0.getVerifiedUserIdsByEmail).not.toHaveBeenCalled();
  });

  it('finds the member of the business among the logins of the email', async () => {
    const { injector, auth0 } = injectorWith(['auth0|a', 'google-oauth2|b'], {
      'auth0|a': [{ user_id: 'user-other', business_id: OTHER_BUSINESS }],
      'google-oauth2|b': [{ user_id: 'user-owner', business_id: BUSINESS }],
    });

    await expect(findMemberUserIdByEmail(injector, BUSINESS, ' Owner@Example.com ')).resolves.toBe(
      'user-owner',
    );
    expect(auth0.getVerifiedUserIdsByEmail).toHaveBeenCalledWith('owner@example.com');
  });

  it('returns null when the email signs in only to other businesses', async () => {
    const { injector } = injectorWith(['auth0|a'], {
      'auth0|a': [{ user_id: 'user-other', business_id: OTHER_BUSINESS }],
    });

    await expect(findMemberUserIdByEmail(injector, BUSINESS, 'a@example.com')).resolves.toBeNull();
  });

  it('returns null when no verified login has the email', async () => {
    const { injector } = injectorWith([], {});

    await expect(findMemberUserIdByEmail(injector, BUSINESS, 'new@example.com')).resolves.toBeNull();
  });
});
