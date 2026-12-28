import { GraphQLError } from 'graphql';
import type { AuthContextProvider } from '../providers/auth-context.provider.js';

/** The answer to a change that is asked for with credentials that only read. */
export function readOnlyAccessError(): GraphQLError {
  return new GraphQLError(
    'This access is only for reading. To make changes, the person it belongs to has to create an access token that allows them, or connect the app again and allow changes.',
    { extensions: { code: 'FORBIDDEN' } },
  );
}

/**
 * Whether the caller's credentials allow only reading. Some queries also store what they worked
 * out, like the first VAT report of a month. Such a caller gets an answer too, and nothing is
 * stored. Postgres refuses what a query forgets here (see `TenantAwareDBClient`), unless it writes
 * on a connection of its own.
 */
export async function isReadOnlyAccess(
  auth: Pick<AuthContextProvider, 'getAuthContext'>,
): Promise<boolean> {
  return (await auth.getAuthContext())?.readOnly ?? false;
}
