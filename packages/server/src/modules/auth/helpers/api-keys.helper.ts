import { GraphQLError } from 'graphql';
import { getLogger, serializeError } from '../../../observability/log.js';

const { log } = getLogger(import.meta.url);

export const ALLOWED_API_KEY_ROLES = ['scraper', 'gmail_listener', 'netsuite_bank_feed'] as const;

export type ApiKeyAction = 'generate' | 'list' | 'revoke';

const ACTION_ERRORS: Record<ApiKeyAction, { code: string; summary: string }> = {
  generate: { code: 'API_KEY_GENERATION_FAILED', summary: 'Failed to generate API key' },
  list: { code: 'API_KEY_LIST_FAILED', summary: 'Failed to list API keys' },
  revoke: { code: 'API_KEY_REVOCATION_FAILED', summary: 'Failed to revoke API key' },
};

/** Postgres constraints an API key write can trip, in words a user can act on. */
const CONSTRAINT_REASONS: Record<string, string> = {
  audit_logs_user_business_fkey: 'your user is not a member of the selected business',
  api_keys_business_id_fkey: 'the selected business was not found',
  api_keys_role_id_fkey: 'the selected role does not exist',
};

type PgError = Error & { code?: unknown; constraint?: unknown };

/** A user-safe reason for a database error, or null when it is not one we can explain. */
function describeDatabaseError(error: unknown): string | null {
  if (!(error instanceof Error)) {
    return null;
  }
  const { code, constraint } = error as PgError;
  const constraintName = typeof constraint === 'string' ? constraint : null;
  switch (code) {
    case '23503':
      return (
        (constraintName && CONSTRAINT_REASONS[constraintName]) ??
        'it refers to a record that does not exist'
      );
    case '23505':
      return 'a conflicting record already exists, please try again';
    default:
      return null;
  }
}

/**
 * Turns whatever an API key operation threw into the error the client sees.
 *
 * `GraphQLError`s are already meant for the client and pass through unchanged. Anything else (a
 * database error, a bug) is logged in full, since it is otherwise lost, and replaced by an error
 * that keeps the operation's stable code and adds a reason when the failure is one we recognize.
 * Unrecognized failures carry no internals; the log line has them.
 */
export function toApiKeyError(error: unknown, action: ApiKeyAction): GraphQLError {
  if (error instanceof GraphQLError) {
    return error;
  }

  const { code, summary } = ACTION_ERRORS[action];
  const constraint = (error as PgError | null)?.constraint;
  log('error', `api-key-${action}-failed`, {
    error: serializeError(error),
    ...(typeof constraint === 'string' ? { constraint } : {}),
  });

  const reason = describeDatabaseError(error) ?? 'an unexpected server error occurred';
  return new GraphQLError(`${summary}: ${reason}`, { extensions: { code } });
}
