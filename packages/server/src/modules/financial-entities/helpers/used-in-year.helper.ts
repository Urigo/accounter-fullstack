import { GraphQLError } from 'graphql';

/**
 * Validates a `usedInYear` filter before it reaches SQL, where `make_date` rejects a year outside
 * 1-9999 with an error the client would only see masked. A null or undefined year means no filter.
 */
export function assertValidUsedInYear(year: number | null | undefined): void {
  if (year == null) {
    return;
  }
  if (!Number.isInteger(year) || year < 1 || year > 9999) {
    throw new GraphQLError(`Invalid usedInYear ${year}: expected a calendar year (1-9999)`, {
      extensions: { code: 'BAD_USER_INPUT' },
    });
  }
}
