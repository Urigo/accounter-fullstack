import type { MissingAccount, MissingAccounts } from '../shared/ws-protocol.js';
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
    if (!accounts.some(a => a.type === account.type && a.number === account.number)) {
      accounts.push(account);
    }
  }
  return { businessId: first.businessId, accounts };
}

/** The task's error for accounts that aren't set up: one message, the accounts attached. */
export function accountsNotSetUpError(missing: MissingAccounts): UploadError {
  const count = missing.accounts.length;
  return new UploadError(
    `${count} ${count === 1 ? 'account is' : 'accounts are'} not set up in Accounter for this business. Create ${count === 1 ? 'it' : 'them'} in Accounter, then run this source again.`,
    'Code: ACCOUNT_NOT_SET_UP',
    { missingAccounts: missing },
  );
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
        ils?.branchNumber ?? foreign.find(d => d.branchNumber !== null)?.branchNumber ?? null,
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
 * takes more.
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
      },
    })),
  ];
}
