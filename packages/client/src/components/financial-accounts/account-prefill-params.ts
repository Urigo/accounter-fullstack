import { Currency, FinancialAccountType } from '@/gql/graphql.js';

/**
 * A link can open the "New Account" dialog with some fields already filled in. The scraper app
 * does this for an account or card it found but Accounter doesn't have yet:
 *
 *   /businesses/<businessId>?tab=accounts&newAccount=1&type=BANK_ACCOUNT&number=12345
 *     &name=Leumi%2012345&bankNumber=10&branchNumber=800&currencies=ILS,USD
 *
 * The dialog only opens prefilled; nothing is created until the user submits it.
 */
export const NEW_ACCOUNT_PARAM = 'newAccount';

/** Every search param a prefill link sets, removed once the dialog has opened. */
export const ACCOUNT_PREFILL_PARAMS = [
  NEW_ACCOUNT_PARAM,
  'type',
  'number',
  'name',
  'bankNumber',
  'branchNumber',
  'currencies',
] as const;

/** The account types a prefill link may ask for: the ones a scraper finds. */
const PREFILL_TYPES = [FinancialAccountType.BankAccount, FinancialAccountType.CreditCard] as const;

const MAX_NAME_LENGTH = 100;
const MAX_NUMBER_LENGTH = 40;

export interface AccountPrefill {
  type?: (typeof PREFILL_TYPES)[number];
  number?: string;
  name?: string;
  bankNumber?: number;
  branchNumber?: number;
  currencies?: Currency[];
}

function nonNegativeInt(value: string | null): number | undefined {
  if (value === null || !/^\d{1,9}$/.test(value)) return undefined;
  return Number(value);
}

/**
 * Reads a prefill link's search params. Returns `null` unless the link asks for a new account
 * (`newAccount=1`). A value that doesn't fit its field is left out, and the rest is kept: the
 * user still sees and can complete the form.
 */
export function parseAccountPrefill(params: URLSearchParams): AccountPrefill | null {
  if (params.get(NEW_ACCOUNT_PARAM) !== '1') return null;

  const prefill: AccountPrefill = {};

  const type = params.get('type');
  const knownType = PREFILL_TYPES.find(t => t === type);
  if (knownType) prefill.type = knownType;

  // Account numbers are digits; a masked card number also has `x` in the middle.
  const number = params.get('number')?.trim();
  if (number && number.length <= MAX_NUMBER_LENGTH && /^[\dxX-]+$/.test(number)) {
    prefill.number = number;
  }

  const name = params.get('name')?.trim();
  if (name) prefill.name = name.slice(0, MAX_NAME_LENGTH);

  const bankNumber = nonNegativeInt(params.get('bankNumber'));
  if (bankNumber !== undefined) prefill.bankNumber = bankNumber;

  const branchNumber = nonNegativeInt(params.get('branchNumber'));
  if (branchNumber !== undefined) prefill.branchNumber = branchNumber;

  const knownCurrencies = new Set<string>(Object.values(Currency));
  const currencies = [
    ...new Set(
      (params.get('currencies') ?? '')
        .split(',')
        .map(c => c.trim().toUpperCase())
        .filter(c => knownCurrencies.has(c)),
    ),
  ] as Currency[];
  if (currencies.length > 0) prefill.currencies = currencies;

  return prefill;
}

/** The same search params without the prefill ones, so a reload doesn't open the dialog again. */
export function withoutAccountPrefill(params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const key of ACCOUNT_PREFILL_PARAMS) next.delete(key);
  return next;
}
