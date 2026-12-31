import { GraphQLError } from 'graphql';
import { describe, expect, it } from 'vitest';
import {
  assertRoleCanBeGranted,
  DEMO_VIEWER_ROLE,
  isReadOnlyAuth,
  isReadOnlyRole,
  isReadOnlyTransactionError,
  READ_ONLY_ROLE_CODE,
  readOnlyMutationError,
  readOnlyWriteError,
  roleForReading,
} from '../read-only-role.js';

const EVERY_OTHER_ROLE = ['business_owner', 'accountant', 'employee', 'scraper', 'gmail_listener'];

describe('read-only roles', () => {
  it('knows the demo viewer, and no other role, as read-only', () => {
    expect(DEMO_VIEWER_ROLE).toBe('demo_viewer');
    expect(isReadOnlyRole(DEMO_VIEWER_ROLE)).toBe(true);
    for (const role of EVERY_OTHER_ROLE) {
      expect(isReadOnlyRole(role), role).toBe(false);
    }
    expect(isReadOnlyRole('')).toBe(false);
    expect(isReadOnlyRole(null)).toBe(false);
    expect(isReadOnlyRole(undefined)).toBe(false);
  });

  it('reads as an accountant, and leaves every other role as it is', () => {
    expect(roleForReading(DEMO_VIEWER_ROLE)).toBe('accountant');
    for (const role of EVERY_OTHER_ROLE) {
      expect(roleForReading(role)).toBe(role);
    }
  });

  it('decides by the role the request acts in', () => {
    expect(isReadOnlyAuth({ user: { roleId: DEMO_VIEWER_ROLE } })).toBe(true);
    expect(isReadOnlyAuth({ user: { roleId: 'accountant' } })).toBe(false);
    // An API key or an unauthenticated request has no read-only member behind it.
    expect(isReadOnlyAuth({ user: null })).toBe(false);
    expect(isReadOnlyAuth(null)).toBe(false);
    expect(isReadOnlyAuth(undefined)).toBe(false);
  });

  it('refuses to grant a read-only role, and no other', () => {
    for (const role of EVERY_OTHER_ROLE) {
      expect(() => assertRoleCanBeGranted(role)).not.toThrow();
    }
    let thrown: unknown;
    try {
      assertRoleCanBeGranted(DEMO_VIEWER_ROLE);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(GraphQLError);
    expect((thrown as GraphQLError).extensions['code']).toBe('BAD_USER_INPUT');
    expect((thrown as GraphQLError).message).toBe(
      'The role demo_viewer cannot be granted through the application',
    );
  });

  it('names the refused mutation, with a code of its own', () => {
    const error = readOnlyMutationError('addTag');
    expect(error.extensions).toEqual({ code: READ_ONLY_ROLE_CODE, coordinate: 'Mutation.addTag' });
    expect(READ_ONLY_ROLE_CODE).toBe('READ_ONLY_ROLE');
  });

  it("recognises Postgres' refusal of a write in a read-only transaction", () => {
    const refusal = Object.assign(new Error('cannot execute INSERT in a read-only transaction'), {
      code: '25006',
    });
    expect(isReadOnlyTransactionError(refusal)).toBe(true);
    // A unique violation, a plain error, nothing at all.
    expect(isReadOnlyTransactionError(Object.assign(new Error('duplicate'), { code: '23505' }))).toBe(
      false,
    );
    expect(isReadOnlyTransactionError(new Error('boom'))).toBe(false);
    expect(isReadOnlyTransactionError(null)).toBe(false);

    const error = readOnlyWriteError(refusal);
    expect(error.extensions).toEqual({ code: READ_ONLY_ROLE_CODE });
    expect(error.originalError).toBe(refusal);
  });
});
