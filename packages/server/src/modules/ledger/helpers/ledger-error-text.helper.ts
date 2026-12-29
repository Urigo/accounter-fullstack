import { GraphQLError } from 'graphql';
import { getLogger } from '../../../observability/log.js';
import {
  ExchangeRateNotAvailableError,
  UnsupportedCurrencyError,
} from '../../exchange-rates/helpers/exchange.helper.js';

const { log } = getLogger(import.meta.url);

/** What is said in place of an error that was not written for the user */
export function unexpectedLedgerErrorText(): string {
  return 'an unexpected error';
}

/**
 * The names of the errors whose message is written for the user although they are not a
 * `GraphQLError`: a missing exchange rate is something the user can act on.
 */
export const USER_ERROR_NAMES = [
  ExchangeRateNotAvailableError.name,
  UnsupportedCurrencyError.name,
] as const;

/**
 * The text of a caught error that a ledger's `errors` may carry to the user: the message of a
 * `GraphQLError` (how the server words an error for the user) and of the exchange rate errors.
 * Anything else (an error of the code, the database or a library) is logged and replaced by a
 * general phrase, so nothing internal is shown.
 */
export function ledgerErrorTextForUser(error: unknown, logFields: Record<string, unknown>): string {
  if (
    error instanceof GraphQLError ||
    error instanceof ExchangeRateNotAvailableError ||
    error instanceof UnsupportedCurrencyError
  ) {
    return error.message;
  }
  log('warn', 'ledger-generation-unexpected-error', { ...logFields, error: String(error) });
  return unexpectedLedgerErrorText();
}
