import { describe, expect, it } from 'vitest';
import type { AuthPrincipal } from '../token.js';
import {
  buildAuthContext,
  coerceMembership,
  dedupeMemberships,
  IdentityMappingError,
  narrowReadScope,
  readScopeFromMemberships,
  resolveAuthContext,
  resolveRequestedReadScope,
} from '../identity.js';

function principal(overrides: Partial<AuthPrincipal> = {}): AuthPrincipal {
  return {
    subject: 'user-1',
    issuer: 'https://api.example.com',
    audience: 'aud',
    scopes: ['read:charges'],
    email: 'a@b.com',
    expiresAt: undefined,
    claims: { sub: 'user-1' },
    ...overrides,
  };
}

// The internal membership shape. Row *payload* keys stay `businessId` in the
// fixtures below — those are external and unrenamed.
const M = (memberBusinessId: string, roleId = 'accountant') => ({ memberBusinessId, roleId });

describe('readScopeFromMemberships', () => {
  it('is every business, de-duplicated and order-preserving', () => {
    expect(readScopeFromMemberships([M('b1'), M('b2'), M('b1')])).toEqual({
      memberBusinessIds: ['b1', 'b2'],
    });
  });
});

describe('narrowReadScope', () => {
  const memberships = [M('b1'), M('b2'), M('b3')];

  it('returns the requested subset (de-duplicated, order preserved)', () => {
    expect(narrowReadScope(memberships, ['b2', 'b1', 'b2'])).toEqual({ memberBusinessIds: ['b2', 'b1'] });
  });

  it('returns null when any requested id is outside memberships', () => {
    expect(narrowReadScope(memberships, ['b2', 'bX'])).toBeNull();
  });
});

describe('dedupeMemberships', () => {
  it('keeps the first occurrence per business id', () => {
    expect(dedupeMemberships([M('b1', 'r1'), M('b1', 'r2'), M('b2', 'r3')])).toEqual([
      M('b1', 'r1'),
      M('b2', 'r3'),
    ]);
  });
});

describe('buildAuthContext', () => {
  it('maps a user with multiple businesses to context + default scope', () => {
    const ctx = buildAuthContext(principal(), [M('b1'), M('b2')]);
    expect(ctx.userId).toBe('user-1');
    expect(ctx.email).toBe('a@b.com');
    expect(ctx.roles).toEqual(['read:charges']);
    expect(ctx.memberships).toEqual([M('b1'), M('b2')]);
    expect(ctx.defaultReadScope).toEqual({ memberBusinessIds: ['b1', 'b2'] });
  });

  it('accepts a valid user with no memberships (empty scope)', () => {
    const ctx = buildAuthContext(principal(), []);
    expect(ctx.memberships).toEqual([]);
    expect(ctx.defaultReadScope).toEqual({ memberBusinessIds: [] });
  });

  it('throws IdentityMappingError when the subject is missing', () => {
    expect(() => buildAuthContext(principal({ subject: '' }), [M('b1')])).toThrow(
      IdentityMappingError,
    );
  });
});

describe('resolveRequestedReadScope', () => {
  const ctx = buildAuthContext(principal(), [M('b1'), M('b2'), M('b3')]);

  it('defaults to all memberships when nothing is requested', () => {
    expect(resolveRequestedReadScope(ctx)).toEqual({ memberBusinessIds: ['b1', 'b2', 'b3'] });
    expect(resolveRequestedReadScope(ctx, [])).toEqual({ memberBusinessIds: ['b1', 'b2', 'b3'] });
  });

  it('narrows to a requested subset', () => {
    expect(resolveRequestedReadScope(ctx, ['b3', 'b1'])).toEqual({ memberBusinessIds: ['b3', 'b1'] });
  });

  it('returns null for a requested id outside the memberships', () => {
    expect(resolveRequestedReadScope(ctx, ['b1', 'bX'])).toBeNull();
  });
});

describe('coerceMembership', () => {
  it('maps a row of the server', () => {
    expect(coerceMembership({ businessId: 'b1', roleId: 'admin' })).toEqual(M('b1', 'admin'));
  });

  it.each([[null], [undefined], [42], ['b1'], [{}], [{ roleId: 'x' }], [{ businessId: '' }], [['b1', 'r1']]])(
    'refuses %j',
    row => {
      expect(coerceMembership(row)).toBeNull();
    },
  );

  it('coerces a numeric roleId but rejects rows with object/array roles', () => {
    // A present-but-non-primitive role marks a malformed row: it is dropped
    // entirely rather than coerced to '', so its business id cannot slip into the
    // derived read scope. A missing role is still allowed (empty role).
    expect(coerceMembership({ businessId: 'b1', roleId: 7 })).toEqual(M('b1', '7'));
    expect(coerceMembership({ businessId: 'b2', roleId: { nested: true } })).toBeNull();
    expect(coerceMembership({ businessId: 'b3', roleId: ['array-role'] })).toBeNull();
    expect(coerceMembership({ businessId: 'b4' })).toEqual(M('b4', ''));
  });

  it.each([
    ['Acme', 'Acme'],
    [{ nested: true }, undefined],
    [null, undefined],
    [undefined, undefined],
  ])('takes the name %j as %j, and never drops a membership over it', (businessName, expected) => {
    // Unlike roleId, the display name is not load-bearing for authorization, so
    // a bad name must never cost the caller access to a real business — it is
    // simply treated as "no name".
    expect(coerceMembership({ businessId: 'b1', roleId: 'accountant', businessName })).toEqual({
      ...M('b1'),
      businessName: expected,
    });
  });
});

describe('resolveAuthContext', () => {
  it('takes the memberships from the source, never from the token', async () => {
    const ctx = await resolveAuthContext(
      principal({ claims: { sub: 'user-1', memberships: [{ businessId: 'b9', roleId: 'admin' }] } }),
      async () => [M('b1'), M('b2')],
    );
    expect(ctx.defaultReadScope).toEqual({ memberBusinessIds: ['b1', 'b2'] });
    // and narrowing works against the resolved memberships
    expect(resolveRequestedReadScope(ctx, ['b2'])).toEqual({ memberBusinessIds: ['b2'] });
  });
});
