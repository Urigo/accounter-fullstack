import { describe, expect, it } from 'vitest';
import { canEditShaam6111Settings } from '../use-can-edit-settings.js';

const BUSINESS = 'business-1';
const OTHER = 'business-2';

function context(role: string, activeReadScope: string[]) {
  return {
    memberships: [
      { businessId: BUSINESS, role, businessName: 'One' },
      { businessId: OTHER, role, businessName: 'Two' },
    ],
    activeReadScope,
  };
}

describe('canEditShaam6111Settings', () => {
  it('lets an owner or accountant edit the single business in scope', () => {
    expect(canEditShaam6111Settings(context('business_owner', [BUSINESS]), BUSINESS)).toBe(true);
    expect(canEditShaam6111Settings(context('accountant', [BUSINESS]), BUSINESS)).toBe(true);
  });

  it('hides editing for a business the server would not write to', () => {
    expect(canEditShaam6111Settings(context('business_owner', [OTHER]), BUSINESS)).toBe(false);
    expect(canEditShaam6111Settings(context('business_owner', [BUSINESS, OTHER]), BUSINESS)).toBe(
      false,
    );
    expect(canEditShaam6111Settings(context('business_owner', []), BUSINESS)).toBe(false);
  });

  it('hides editing from other roles and without a user context', () => {
    expect(canEditShaam6111Settings(context('employee', [BUSINESS]), BUSINESS)).toBe(false);
    expect(canEditShaam6111Settings(null, BUSINESS)).toBe(false);
  });
});
