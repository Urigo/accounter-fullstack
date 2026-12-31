import { GraphQLError } from 'graphql';
import { describe, expect, it } from 'vitest';
import { assertValidUsedInYear } from '../used-in-year.helper.js';

describe('assertValidUsedInYear', () => {
  it('accepts no year and any calendar year', () => {
    expect(() => assertValidUsedInYear(null)).not.toThrow();
    expect(() => assertValidUsedInYear(undefined)).not.toThrow();
    expect(() => assertValidUsedInYear(2025)).not.toThrow();
    expect(() => assertValidUsedInYear(1)).not.toThrow();
    expect(() => assertValidUsedInYear(9999)).not.toThrow();
  });

  it.each([0, -1, 10_000, 2025.5])('rejects %s as a user input error', year => {
    expect(() => assertValidUsedInYear(year)).toThrow(GraphQLError);
    try {
      assertValidUsedInYear(year);
    } catch (error) {
      expect((error as GraphQLError).extensions.code).toBe('BAD_USER_INPUT');
    }
  });
});
