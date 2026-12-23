import { GraphQLError } from 'graphql';

/**
 * Logs an unexpected error and returns what to throw to the client instead: the message and a code.
 *
 * Yoga passes a `GraphQLError` on as it is, `extensions` included, so the error itself must not go
 * in there: a `pg` error's `detail` and `where` can carry row values and SQL.
 */
export function emailIngestionServerFault(message: string, error: unknown): GraphQLError {
  console.error(`[email-ingestion] ${message}:`, error);
  return new GraphQLError(message, { extensions: { code: 'INTERNAL_SERVER_ERROR' } });
}
