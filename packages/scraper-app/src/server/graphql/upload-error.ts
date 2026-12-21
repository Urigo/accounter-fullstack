import { z } from 'zod';
import {
  isSameMissingAccount,
  MissingAccountReasonSchema,
  type MissingAccount,
  type MissingAccounts,
} from '../../shared/ws-protocol.js';
import type { ScraperUploadResult } from './client.js';
import { GraphQLHttpError } from './http-client.js';

/**
 * A failed upload to the Accounter server, with a message meant for the task row.
 *
 * A raw transport error embeds the whole request — query and every
 * transaction in the variables — in its message, which buries the one line that
 * matters (the server's error) under kilobytes of JSON. This keeps the server's
 * message and code, and nothing of the payload.
 *
 * Nor is the transport error kept as the `cause`: it holds that same request, so any log
 * that prints the error with its cause (`console.error({ err })` does) would write every
 * uploaded transaction (account numbers, amounts, balances, descriptions) to the log.
 */
export class UploadError extends Error {
  override name = 'UploadError';

  /** The accounts the server refused the upload for because they aren't set up in Accounter. */
  readonly missingAccounts?: MissingAccounts;

  /** The server's error code (`extensions.code` of its first error that has one), if it sent one. */
  readonly code?: string;

  /** The server's own message, without the operation name: what it refused, and why. */
  readonly serverMessage?: string;

  /**
   * What the task uploaded before it failed, when some of its uploads went through: the run's
   * totals and history count those rows, which are in Accounter.
   */
  partialResult?: ScraperUploadResult;

  constructor(
    message: string,
    /** Supporting lines (error code, server hint, affected table); no payload data. */
    readonly details?: string,
    options?: {
      cause?: unknown;
      missingAccounts?: MissingAccounts;
      code?: string;
      serverMessage?: string;
    },
  ) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    if (options?.missingAccounts) this.missingAccounts = options.missingAccounts;
    if (options?.code) this.code = options.code;
    if (options?.serverMessage) this.serverMessage = options.serverMessage;
  }
}

/** One account in an `ACCOUNT_NOT_SET_UP` error's `accounts`. */
const RefusedAccountSchema = z.object({
  /** Null when the upload named no number: nothing to create, so it is left out. */
  accountNumber: z.string().nullable(),
  bankNumber: z.number().optional(),
  branchNumber: z.number().optional(),
  reason: MissingAccountReasonSchema,
  setUpAs: z.array(z.object({ bankNumber: z.number(), branchNumber: z.number() })).optional(),
});

/**
 * The extensions the server sends with `ACCOUNT_NOT_SET_UP`. `accounts` says why each one was
 * refused; a server that predates it sends only `accountNumbers`, all of them not set up.
 */
const AccountNotSetUpExtensionsSchema = z.object({
  code: z.literal('ACCOUNT_NOT_SET_UP'),
  accountNumbers: z.array(z.string()),
  accounts: z.array(RefusedAccountSchema).optional(),
  accountType: z.enum(['BANK_ACCOUNT', 'CREDIT_CARD']),
  businessId: z.string().min(1),
});

/**
 * What the server's `ACCOUNT_NOT_SET_UP` errors say is missing: the number, type and reason, and
 * the bank and branch where the upload named them. A scraper that knows the account's currencies,
 * or its bank details when the upload didn't carry them, fills them in afterwards.
 */
function missingAccountsOf(
  errors: readonly { extensions?: unknown }[],
): MissingAccounts | undefined {
  let businessId: string | undefined;
  const accounts: MissingAccount[] = [];
  for (const e of errors) {
    const parsed = AccountNotSetUpExtensionsSchema.safeParse(e.extensions);
    if (!parsed.success) continue;
    const { accountType: type } = parsed.data;
    businessId ??= parsed.data.businessId;
    const refused: z.infer<typeof RefusedAccountSchema>[] =
      parsed.data.accounts ??
      parsed.data.accountNumbers.map(accountNumber => ({
        accountNumber,
        reason: 'NOT_SET_UP',
      }));
    for (const account of refused) {
      const number = account.accountNumber;
      if (number == null) continue;
      const missing: MissingAccount = {
        type,
        number,
        bankNumber: account.bankNumber ?? null,
        branchNumber: account.branchNumber ?? null,
        currencies: [],
        suggestedName: type === 'CREDIT_CARD' ? `Card ${number}` : `Account ${number}`,
        reason: account.reason,
        ...(account.setUpAs && { setUpAs: account.setUpAs }),
      };
      if (accounts.some(a => isSameMissingAccount(a, missing))) continue;
      accounts.push(missing);
    }
  }
  return businessId && accounts.length > 0 ? { businessId, accounts } : undefined;
}

/** Whether `error` is an upload refused for accounts that aren't set up in Accounter. */
export function isAccountNotSetUp(
  error: unknown,
): error is UploadError & { missingAccounts: MissingAccounts } {
  return error instanceof UploadError && error.missingAccounts !== undefined;
}

type ServerErrorExtensions = {
  code?: unknown;
  hint?: unknown;
  table?: unknown;
  constraint?: unknown;
};

function describeClientError(
  error: GraphQLHttpError,
  operation: string,
  serverUrl: string,
): UploadError {
  const { status, errors } = error;

  if (status === 401 || status === 403) {
    return new UploadError(
      `Accounter server rejected the API key (HTTP ${status}) while running ${operation}`,
      'Check the API key in the scraper settings.',
    );
  }

  if (!errors?.length) {
    // No `errors[]` to quote, so the answer itself is the clue — most often a 200 of
    // the wrong shape, which is what pointing `serverUrl` at the scraper app instead
    // of the Accounter server looks like. Name the URL and keep the client's own
    // message; without them this reads as a bare "returned HTTP 200".
    return new UploadError(
      `Accounter server at ${serverUrl} returned HTTP ${status} for ${operation}: ${error.message}`,
    );
  }

  const message = errors.map(e => e.message).join('; ');
  const details = new Set<string>();
  let code: string | undefined;
  for (const e of errors) {
    const ext = (e.extensions ?? {}) as ServerErrorExtensions;
    if (typeof ext.code === 'string') {
      details.add(`Code: ${ext.code}`);
      code ??= ext.code;
    }
    if (typeof ext.hint === 'string') details.add(`Hint: ${ext.hint}`);
    if (typeof ext.table === 'string') details.add(`Table: ${ext.table}`);
    if (typeof ext.constraint === 'string') details.add(`Constraint: ${ext.constraint}`);
  }

  const missingAccounts = missingAccountsOf(errors);
  return new UploadError(
    // The server already prefixes its own messages with the operation name.
    message.startsWith(operation) ? message : `${operation} failed: ${message}`,
    details.size > 0 ? [...details].join('\n') : undefined,
    { ...(missingAccounts && { missingAccounts }), ...(code && { code }), serverMessage: message },
  );
}

/**
 * Turns anything thrown by a GraphQL request into an {@link UploadError}.
 * `serverUrl` is only used to say where the request was headed when it never got
 * a response.
 */
export function toUploadError(error: unknown, operation: string, serverUrl: string): UploadError {
  if (error instanceof UploadError) return error;
  if (error instanceof GraphQLHttpError) return describeClientError(error, operation, serverUrl);

  const reason = error instanceof Error ? error.message : String(error);
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause.message : null;
  return new UploadError(
    `Request to the Accounter server at ${serverUrl} failed while running ${operation}: ${reason}`,
    cause && cause !== reason ? `Cause: ${cause}` : undefined,
    { cause: error },
  );
}
