import { describe, expect, it } from 'vitest';
import { getMembershipRole } from '../memberships.js';

const context = {
  memberships: [
    { businessId: 'business-1', role: 'business_owner' },
    { businessId: 'business-2', role: 'accountant' },
  ],
};

describe('getMembershipRole', () => {
  it("returns the user's role in the business", () => {
    expect(getMembershipRole(context, 'business-1')).toBe('business_owner');
    expect(getMembershipRole(context, 'business-2')).toBe('accountant');
  });

  it('returns undefined for a business the user is not a member of', () => {
    expect(getMembershipRole(context, 'business-3')).toBeUndefined();
  });

  it('returns undefined without a user context or a business', () => {
    expect(getMembershipRole(null, 'business-1')).toBeUndefined();
    expect(getMembershipRole(undefined, 'business-1')).toBeUndefined();
    expect(getMembershipRole(context, undefined)).toBeUndefined();
    expect(getMembershipRole(context, null)).toBeUndefined();
    expect(getMembershipRole(context, '')).toBeUndefined();
  });
});
