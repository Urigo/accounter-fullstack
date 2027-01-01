import { GraphQLError } from 'graphql';

/**
 * A transaction whose COMMIT may or may not have been applied: the connection was lost while the
 * COMMIT was in flight, so Postgres may have committed it without the reply reaching us.
 *
 * Such a failure must not be treated as a rollback. Never replay the work (it may be saved twice),
 * and never delete what its rows point to, such as uploaded files (they may be saved, and would
 * lose their file).
 */

/** SQLSTATE 08007, transaction_resolution_unknown: Postgres itself cannot say whether it committed. */
export const TRANSACTION_RESOLUTION_UNKNOWN = '08007';

/** The `extensions.code` of the GraphQL error for a commit whose outcome is unknown. */
export const TRANSACTION_OUTCOME_UNKNOWN = 'TRANSACTION_OUTCOME_UNKNOWN';

/**
 * A connection-level failure while COMMIT was in flight, raised by code that runs its own
 * transactions on a raw pool connection (v2 email ingestion). Carried as its own type rather than
 * as message text, since the original message is preserved in it.
 */
export class UnknownCommitOutcomeError extends Error {
  override name = 'UnknownCommitOutcomeError';
}

/** The error `TenantAwareDBClient` throws for a commit whose outcome is unknown. */
export function transactionOutcomeUnknown(cause: unknown): GraphQLError {
  return new GraphQLError(
    'The connection to the database was lost while the transaction was being committed, so it may or may not have been saved.',
    { extensions: { code: TRANSACTION_OUTCOME_UNKNOWN }, originalError: asError(cause) },
  );
}

/**
 * True when a COMMIT that threw `error` may still have been applied.
 *
 * Postgres rejecting the COMMIT (a deferred constraint, a serialization failure: a SQLSTATE outside
 * the connection classes) rolled the transaction back, and pg refusing to send it on a connection
 * it already knows is broken or closed ("not queryable") sent nothing. Anything else, such as the
 * socket dying while the COMMIT was in flight, leaves the outcome unknown.
 */
export function commitMayHaveApplied(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return true;
  }
  const code = (error as { code?: unknown }).code;
  if (code === TRANSACTION_RESOLUTION_UNKNOWN) {
    return true;
  }
  if (/not queryable/i.test(error.message)) {
    return false;
  }
  // Only an answer from Postgres carries a SQLSTATE, and pg gives it a `severity`. A Node socket
  // error carries an errno in `code` instead, which can look like one (EPIPE): the socket died.
  const isSqlState = 'severity' in error && typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code);
  // Class 08 is connection_exception, class 57P the server shutting the connection down
  return !isSqlState || code.startsWith('08') || code.startsWith('57P');
}

/**
 * True when `error`, or an error it wraps (`cause`, `originalError`), is a commit whose outcome is
 * unknown: from `TenantAwareDBClient`, from a raw-pool transaction, or SQLSTATE 08007.
 */
export function isUnknownCommitOutcome(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current instanceof Error && !seen.has(current)) {
    seen.add(current);
    if (
      current instanceof UnknownCommitOutcomeError ||
      (current as { code?: unknown }).code === TRANSACTION_RESOLUTION_UNKNOWN ||
      (current instanceof GraphQLError && current.extensions?.code === TRANSACTION_OUTCOME_UNKNOWN)
    ) {
      return true;
    }
    current =
      current instanceof GraphQLError && current.originalError
        ? current.originalError
        : current.cause;
  }
  return false;
}

function asError(value: unknown): Error | undefined {
  return value instanceof Error ? value : undefined;
}
