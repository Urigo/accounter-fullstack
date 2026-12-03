import { GraphQLError } from 'graphql';

/** The error code an upload is refused with when an account or card it names is not set up. */
export const ACCOUNT_NOT_SET_UP = 'ACCOUNT_NOT_SET_UP';

export type MissingAccountType = 'BANK_ACCOUNT' | 'CREDIT_CARD';

/**
 * The `extensions` of an `ACCOUNT_NOT_SET_UP` error. The scraper reads them to offer creating
 * the missing accounts in Accounter, so every source refuses with this same shape.
 */
export type AccountNotSetUpExtensions = {
  code: typeof ACCOUNT_NOT_SET_UP;
  /** The numbers exactly as the insert trigger looks them up in `financial_accounts`. */
  accountNumbers: string[];
  /** The `financial_accounts.type` each of them needs. */
  accountType: MissingAccountType;
  /** The business the upload is for: the API key's own business. */
  businessId: string;
};

export function accountNotSetUpError(
  message: string,
  extensions: Omit<AccountNotSetUpExtensions, 'code'>,
): GraphQLError {
  return new GraphQLError(message, {
    extensions: { code: ACCOUNT_NOT_SET_UP, ...extensions } satisfies AccountNotSetUpExtensions,
  });
}
