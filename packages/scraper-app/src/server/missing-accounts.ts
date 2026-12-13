import {
  isSameMissingAccount,
  type MissingAccount,
  type MissingAccounts,
} from '../shared/ws-protocol.js';
import { UploadError } from './graphql/upload-error.js';
import {
  LEUMI_BANK_NUMBER,
  type LeumiCreditCardData,
  type LeumiForeignData,
  type LeumiFound,
  type LeumiIlsData,
} from './scrapers/leumi.js';
import type { AccounterCandidate } from './source-gate.js';

/** Shown on an account's step when its upload was refused because it isn't set up. */
export const NOT_SET_UP_WARNING = 'Not set up in Accounter: nothing uploaded';

/** Shown on an account's step when Accounter has it, but not with these bank details. */
export const BANK_DETAILS_WARNING = "Bank details in Accounter don't match: nothing uploaded";

/** The warning for the step of an upload refused for its accounts. */
export function refusedUploadWarning(error: UploadError): string {
  const accounts = error.missingAccounts?.accounts ?? [];
  return accounts.length > 0 && accounts.every(a => a.reason !== 'NOT_SET_UP')
    ? BANK_DETAILS_WARNING
    : NOT_SET_UP_WARNING;
}

/**
 * Every account a task's uploads were refused for because it isn't set up in Accounter, so the
 * user sees all of them at once rather than one per run. `null` when there are none.
 */
export function combineMissingAccounts(errors: readonly UploadError[]): MissingAccounts | null {
  const missing = errors.flatMap(e => (e.missingAccounts ? [e.missingAccounts] : []));
  const [first] = missing;
  if (!first) return null;

  const accounts: MissingAccount[] = [];
  for (const account of missing.flatMap(m => m.accounts)) {
    if (!accounts.some(a => isSameMissingAccount(a, account))) {
      accounts.push(account);
    }
  }
  return { businessId: first.businessId, accounts };
}

function accountsNotSetUpMessage(accounts: readonly MissingAccount[]): string {
  const count = accounts.length;
  const one = count === 1;
  const noun = `${count} ${one ? 'account' : 'accounts'}`;
  const toCreate = accounts.filter(a => a.reason === 'NOT_SET_UP').length;
  if (toCreate === count) {
    return `${noun} ${one ? 'is' : 'are'} not set up in Accounter for this business. Create ${one ? 'it' : 'them'} in Accounter, then run this source again.`;
  }
  if (toCreate === 0) {
    return `${noun} ${one ? 'is' : 'are'} set up in Accounter without matching bank details. Correct ${one ? 'its' : 'their'} bank details in Accounter, then run this source again.`;
  }
  return `${noun} need fixing in Accounter for this business: create the ones that are missing and correct the bank details of the others, then run this source again.`;
}

/** The task's error for accounts that aren't set up: one message, the accounts attached. */
export function accountsNotSetUpError(missing: MissingAccounts): UploadError {
  return new UploadError(accountsNotSetUpMessage(missing.accounts), 'Code: ACCOUNT_NOT_SET_UP', {
    missingAccounts: missing,
  });
}

/**
 * Fills in what the Leumi scrape knows about each missing account: the bank, the branch where the
 * bank gives one, the currencies, and a name to start from. Each number is matched against the
 * data of its own type: Leumi accounts by their full number, cards by their last four digits.
 */
export function withLeumiDetails(
  missing: MissingAccounts,
  data: {
    ilsData: readonly LeumiIlsData[];
    foreignData: readonly LeumiForeignData[];
    creditCardData: readonly LeumiCreditCardData[];
  },
): MissingAccounts {
  const accounts = missing.accounts.map((account): MissingAccount => {
    if (account.type === 'CREDIT_CARD') {
      const cards = data.creditCardData.filter(c => c.cardLast4 === account.number);
      if (cards.length === 0) return account;
      const currencies = [
        ...new Set(cards.flatMap(c => c.transactions.map(t => t.chargeCurrency))),
      ].sort();
      return { ...account, currencies, suggestedName: `Leumi card ${account.number}` };
    }

    const ils = data.ilsData.find(d => d.accountNumber === account.number);
    const foreign = data.foreignData.filter(d => d.accountNumber === account.number);
    if (!ils && foreign.length === 0) return account;
    const currencies = [
      ...new Set([...(ils ? ['ILS'] : []), ...foreign.map(d => d.activity.currency)]),
    ];
    return {
      ...account,
      bankNumber: LEUMI_BANK_NUMBER,
      branchNumber:
        ils?.branchNumber ??
        foreign.find(d => d.branchNumber !== null)?.branchNumber ??
        account.branchNumber,
      currencies,
      suggestedName: `Leumi ${account.number}`,
    };
  });
  return { ...missing, accounts };
}

/**
 * What a Leumi scrape uploads to, as soon as Leumi has listed it: each account by its full
 * number and each card by its last four digits, the numbers the uploads name. Cards get `ILS`
 * only: their other currencies show in their transactions, which aren't read yet, and the form
 * takes more. The reason is a placeholder: Accounter's answer replaces it.
 */
export function leumiAccounterCandidates(found: LeumiFound): AccounterCandidate[] {
  return [
    ...found.accounts.map(account => ({
      id: account.accountNumber,
      account: {
        type: 'BANK_ACCOUNT' as const,
        number: account.accountNumber,
        bankNumber: LEUMI_BANK_NUMBER,
        branchNumber: account.branchNumber,
        currencies: account.currency ? [account.currency] : [],
        suggestedName: `Leumi ${account.accountNumber}`,
        reason: 'NOT_SET_UP' as const,
      },
    })),
    ...found.cards.map(card => ({
      id: card.cardLast4,
      account: {
        type: 'CREDIT_CARD' as const,
        number: card.cardLast4,
        bankNumber: null,
        branchNumber: null,
        currencies: ['ILS'],
        suggestedName: `Leumi card ${card.cardLast4}`,
        reason: 'NOT_SET_UP' as const,
      },
    })),
  ];
}
