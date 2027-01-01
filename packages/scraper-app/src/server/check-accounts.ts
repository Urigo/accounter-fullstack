import type {
  HapoalimAccountData,
  HapoalimForeignTransactions,
  HapoalimILSTransactions,
  IsracardCardsTransactionsList,
  SwiftTransactions,
} from '@accounter/modern-poalim-scraper';
import { businessOf } from './businesses.js';
import type { CalPayload } from './payload-schemas/cal.schema.js';
import type { DiscountPayload } from './payload-schemas/discount.schema.js';
import type { MaxPayload } from './payload-schemas/max.schema.js';
import type { OtsarHahayalCreditCardData } from './scrapers/otsar-hahayal.js';
import type { Vault } from './vault.js';

export type SourceType =
  | 'poalim'
  | 'discount'
  | 'isracard'
  | 'amex'
  | 'cal'
  | 'max'
  | 'otsar-hahayal'
  | 'otsar-hahayal-credit-card'
  | 'leumi'
  | 'leumi-credit-card'
  | 'payoneer';

export type OtsarHahayalAccountsPayload = { account: string; branch: string }[];
export type OtsarHahayalCreditCardsPayload = Pick<OtsarHahayalCreditCardData, 'card'>[];

/** Leumi accounts by full number: the shekel account and one per foreign currency. */
export type LeumiAccountsPayload = { accountNumber: string }[];
export type LeumiCreditCardsPayload = { cardLast4: string }[];

/** The Payoneer account, by its account holder ID. */
export type PayoneerAccountsPayload = { accountId: string }[];

export type ValidatedPayload =
  | HapoalimAccountData[number]
  | HapoalimILSTransactions
  | HapoalimForeignTransactions
  | SwiftTransactions
  | DiscountPayload
  | IsracardCardsTransactionsList
  | CalPayload
  | MaxPayload
  | OtsarHahayalAccountsPayload
  | OtsarHahayalCreditCardsPayload
  | LeumiAccountsPayload
  | LeumiCreditCardsPayload
  | PayoneerAccountsPayload;

export type { AccountRecord } from './vault.js';

export type AccountCheckResult = {
  accepted: string[];
  ignored: string[];
  /** Not decided yet: new, pending, or accepted with no business to upload it to. */
  unknown: string[];
};

export function extractAccountIdentifiers(type: SourceType, payload: ValidatedPayload): string[] {
  switch (type) {
    case 'poalim': {
      const p = payload as HapoalimAccountData[number];
      if (!('accountNumber' in p) || !('branchNumber' in p)) {
        return [];
      }
      return [`${p.branchNumber}-${p.accountNumber}`];
    }
    case 'discount': {
      const p = payload as DiscountPayload;
      return [...new Set(p.map(entry => entry.accountNumber))];
    }
    case 'isracard':
    case 'amex': {
      const p = payload as IsracardCardsTransactionsList;
      return p.CardsTransactionsListBean.cardNumberList
        .map(c => c.match(/\d{4}/)?.[0])
        .filter((c): c is string => c !== undefined);
    }
    case 'cal': {
      const p = payload as CalPayload;
      return [...new Set(p.map(entry => entry.card))];
    }
    case 'max': {
      const p = payload as MaxPayload;
      return [...new Set(p.map(account => account.accountNumber))];
    }
    case 'otsar-hahayal': {
      const p = payload as OtsarHahayalAccountsPayload;
      return [...new Set(p.map(a => `${a.branch}-${a.account}`))];
    }
    case 'otsar-hahayal-credit-card': {
      const p = payload as OtsarHahayalCreditCardsPayload;
      return [...new Set(p.map(({ card }) => card.maskedPan))];
    }
    case 'leumi': {
      const p = payload as LeumiAccountsPayload;
      return [...new Set(p.map(a => a.accountNumber))];
    }
    case 'leumi-credit-card': {
      const p = payload as LeumiCreditCardsPayload;
      return [...new Set(p.map(c => c.cardLast4))];
    }
    case 'payoneer': {
      const p = payload as PayoneerAccountsPayload;
      return [...new Set(p.map(a => a.accountId))];
    }
  }
}

/** Sorts the payload's accounts by what the vault says about each. */
export function checkAccounts(
  type: SourceType,
  payload: ValidatedPayload,
  vault: Pick<Vault, 'accountRecords' | 'businesses'>,
): AccountCheckResult {
  const identifiers = extractAccountIdentifiers(type, payload);
  const accepted: string[] = [];
  const ignored: string[] = [];
  const unknown: string[] = [];

  for (const id of identifiers) {
    const record = vault.accountRecords.find(a => a.sourceType === type && a.accountNumber === id);
    if (record?.status === 'ignored') {
      ignored.push(id);
    } else if (record && businessOf(vault, record)) {
      accepted.push(id);
    } else {
      // New, 'pending', any future unrecognized status, and an accepted account whose business is
      // missing: which books it belongs in is the user's to say, so the run asks.
      unknown.push(id);
    }
  }

  return { accepted, ignored, unknown };
}
