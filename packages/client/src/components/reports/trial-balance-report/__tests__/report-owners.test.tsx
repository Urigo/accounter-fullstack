import type { PropsWithChildren } from 'react';
import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { UserContext, type UserInfo } from '../../../../providers/user-context.js';
import { activeBusinessIdOf, useFilterWithOwners } from '../report-owners.js';
import type { TrialBalanceReportFilters } from '../trial-balance-report-filters.js';

const memberships = ['alpha', 'beta', 'gamma'].map(businessId => ({
  businessId,
  role: 'business_owner',
}));

describe('activeBusinessIdOf', () => {
  it('is the primary business while it is in scope, whatever the order of the scope', () => {
    expect(activeBusinessIdOf({ memberships, activeReadScope: ['alpha', 'beta'] })).toBe('alpha');
    expect(activeBusinessIdOf({ memberships, activeReadScope: ['beta', 'alpha'] })).toBe('alpha');
  });

  it('is the first business in scope when the primary one is not', () => {
    expect(activeBusinessIdOf({ memberships, activeReadScope: ['gamma', 'beta'] })).toBe('gamma');
  });

  it('is unknown before the user context is there', () => {
    expect(activeBusinessIdOf(undefined)).toBeUndefined();
  });
});

describe('useFilterWithOwners', () => {
  const wrapper = ({ children }: PropsWithChildren) => (
    <UserContext.Provider
      value={{
        userContext: {
          context: { memberships, activeReadScope: ['beta', 'alpha'], adminBusinessId: 'beta' },
        } as unknown as UserInfo,
        setUserContext: () => void 0,
      }}
    >
      {children}
    </UserContext.Provider>
  );
  const ownersOf = (filter: TrialBalanceReportFilters) =>
    renderHook(() => useFilterWithOwners(filter), { wrapper }).result.current.ownerIds;

  it('names the active business when no owner is chosen', () => {
    expect(ownersOf({})).toEqual(['alpha']);
    expect(ownersOf({ ownerIds: [] })).toEqual(['alpha']);
  });

  it('keeps the owners that were chosen', () => {
    expect(ownersOf({ ownerIds: ['beta'] })).toEqual(['beta']);
    expect(ownersOf({ ownerIds: ['beta', 'alpha'] })).toEqual(['beta', 'alpha']);
  });
});
