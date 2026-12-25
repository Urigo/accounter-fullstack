import { describe, expect, it } from 'vitest';
import type { AuthContext } from '../../../../shared/types/auth.js';
import { discussionCountScopes } from '../discussions.helper.js';

const BUSINESS = '00000000-0000-4000-8000-0000000000aa';
const OTHER_BUSINESS = '00000000-0000-4000-8000-0000000000bb';
const USER = '00000000-0000-4000-8000-000000000101';

const contextOf = (memberships: Array<{ businessId: string; roleId: string }>) =>
  ({
    authType: 'jwt',
    tenant: { businessId: BUSINESS, roleId: memberships[0]!.roleId },
    user: { userId: USER, roleId: memberships[0]!.roleId },
    memberships,
    activeReadScope: { businessIds: memberships.map(({ businessId }) => businessId) },
  }) as unknown as AuthContext;

describe('discussionCountScopes', () => {
  it('covers the businesses where the caller is an owner or an accountant', () => {
    expect(
      discussionCountScopes(
        contextOf([
          { businessId: BUSINESS, roleId: 'accountant' },
          { businessId: OTHER_BUSINESS, roleId: 'employee' },
        ]),
      ),
    ).toEqual([{ businessId: BUSINESS, userId: USER }]);
  });

  it('covers a read-only member as it covers an accountant', () => {
    // The scope is only read from: the discussions queries. The member is not a discussion
    // member (not listed, not mentionable) and every mutation of the module is refused for it.
    expect(discussionCountScopes(contextOf([{ businessId: BUSINESS, roleId: 'demo_viewer' }]))).toEqual(
      [{ businessId: BUSINESS, userId: USER }],
    );
  });
});
