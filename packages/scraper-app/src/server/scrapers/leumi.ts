import { max as maxDate, subMonths } from 'date-fns';
import { z } from 'zod';
import { init } from '@accounter/modern-poalim-scraper';
import type {
  LeumiCreditCardTransaction,
  LeumiForeignAccountActivity,
  LeumiIlsTransaction,
  LeumiResult,
} from '@accounter/modern-poalim-scraper';
import type { ServerMessage } from '../../shared/ws-protocol.js';
import type { LeumiAccountSchema } from '../vault.js';

export type LeumiCreds = z.infer<typeof LeumiAccountSchema>;

/** Bank Leumi's number in the Israeli banks list. */
export const LEUMI_BANK_NUMBER = 10;

/** The bank's own currency codes, as its card statements use them. */
const CURRENCY_BY_BANK_CODE: Record<string, string> = { '1': 'USD', '49': 'EUR', '80': 'ILS' };

export type LeumiIlsData = {
  /** Full account number: what the financial account in Accounter is set up with. */
  accountNumber: string;
  /** For the progress view only; `null` when the bank's masked number has none to read. */
  branchNumber: number | null;
  transactions: LeumiIlsTransaction[];
};

export type LeumiForeignData = {
  /** Full number of the foreign-currency account; each currency has its own. */
  accountNumber: string;
  /** For the progress view only; `null` when the bank's masked number has none to read. */
  branchNumber: number | null;
  activity: LeumiForeignAccountActivity;
};

/**
 * The fields of a card row that are stored. Shekel and foreign-currency rows both have
 * them; the foreign ones carry two more that are not used.
 */
export type LeumiCardRow = Pick<
  LeumiCreditCardTransaction,
  | 'CardTransactionId'
  | 'DateDealUTC'
  | 'DebitCardDebitPeriodUTC'
  | 'DebitCardFirmName'
  | 'DealDescription'
  | 'AmountDouble'
  | 'TransactionCurrency'
  | 'NextPaymentAmountDouble'
  | 'TypeOfTransaction'
>;

export type LeumiCreditCardData = {
  cardLast4: string;
  relatedAccountNumber: string;
  transactions: {
    /** ISO code of the currency the row is debited in. */
    chargeCurrency: string;
    tableId: number;
    transaction: LeumiCardRow;
  }[];
};

type LeumiAccount = {
  accountIndex: number;
  number: string;
  branchNumber: number | null;
  currencyCode: string | null;
};

/** An account Leumi listed, before any of its transactions are read. */
export type LeumiFoundAccount = {
  accountNumber: string;
  branchNumber: number | null;
  kind: 'ils' | 'foreign';
  /** ISO code; `null` when the bank's code is not one this app knows. */
  currency: string | null;
};

export type LeumiFoundCard = { cardLast4: string; relatedAccountNumber: string };

export type LeumiFound = { accounts: LeumiFoundAccount[]; cards: LeumiFoundCard[] };

/**
 * Called once Leumi has listed the accounts and cards, before any transactions are read. It
 * may hold the scrape open while the user deals with them, and resolves with the account
 * numbers and card digits not to fetch: the ones the user ignores.
 */
export type LeumiGate = (found: LeumiFound) => Promise<ReadonlySet<string>>;

export type LeumiScraperResult = {
  ilsData: LeumiIlsData[];
  foreignData: LeumiForeignData[];
  creditCardData: LeumiCreditCardData[];
};

/**
 * The scraper returns what the bank sent even when it does not match the schema. This
 * app stores what it reads, so a mismatch stops the run instead: the bank changed
 * something and the mapping below can no longer be trusted. Only where the mismatch is
 * and what kind it is are reported, never the values.
 */
function unwrap<T>(what: string, result: LeumiResult<T>): T {
  if (result.isValid === false) {
    const issues = [
      ...new Set(
        (result.errors ?? []).map(
          issue =>
            `${issue.path.map(part => (typeof part === 'number' ? '[]' : String(part))).join('.')}: ${issue.message}`,
        ),
      ),
    ];
    throw new Error(
      `Leumi ${what} did not match the expected shape; nothing was uploaded. ${issues.slice(0, 10).join('; ')}`,
    );
  }
  return result.data;
}

/**
 * The ID the progress view keys an account's steps by. It builds the same string from the
 * `task-accounts-found` message, so the per-account messages must use it too.
 */
export function leumiProgressId(branchNumber: number | null, accountNumber: string): string {
  return branchNumber === null ? accountNumber : `${branchNumber}-${accountNumber}`;
}

/**
 * The branch, read off the bank's masked account number (`700-…`). A foreign-currency
 * account's own masked number does not start with it, so its parent account's masked
 * number is tried next. `null` when neither has one: the branch is only shown, never
 * uploaded, so a missing one is left out rather than guessed.
 */
export function leumiBranchNumber(...maskedNumbers: (string | null)[]): number | null {
  for (const masked of maskedNumbers) {
    const branch = masked?.match(/(?<!\d)(\d{1,3})-/)?.[1];
    if (branch) return Number(branch);
  }
  return null;
}

/** First-of-month cycle dates from `from` through the month after `to`, newest last. */
export function leumiCycleDates(from: Date, to: Date): string[] {
  const cycles: string[] = [];
  const cursor = new Date(from.getFullYear(), from.getMonth(), 1);
  // A cycle is named by the month it is debited in, so this month's purchases sit in the
  // next month's cycle.
  const end = new Date(to.getFullYear(), to.getMonth() + 1, 1);
  while (cursor <= end) {
    const yyyy = cursor.getFullYear();
    const mm = String(cursor.getMonth() + 1).padStart(2, '0');
    cycles.push(`${yyyy}-${mm}-01T00:00:00`);
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return cycles;
}

/**
 * The windows a shekel-account range is read in, newest first: a month each at most, every one
 * sharing its first day with the next one's last (rows read twice are dropped by
 * `mergeLeumiIlsWindows`).
 *
 * Leumi answers a "between dates" request for a long range with only about its last three months,
 * and says nothing about what it left out: a 24-month run stored three months of an account two
 * years old. Asked a month at a time, it serves the whole range.
 */
export function leumiIlsWindows(from: Date, to: Date): { fromDate: Date; toDate: Date }[] {
  const windows: { fromDate: Date; toDate: Date }[] = [];
  let toDate = to;
  while (toDate >= from) {
    const fromDate = maxDate([from, subMonths(toDate, 1)]);
    windows.push({ fromDate, toDate });
    if (fromDate <= from) break;
    toDate = fromDate;
  }
  return windows;
}

/**
 * The booked rows of every window, newest first, each once. A row is told apart the way Accounter
 * stores it (bank reference, amount and the balance after it), so a row on the day two windows
 * share is kept once, and two rows that only share a reference are both kept.
 */
export function mergeLeumiIlsWindows(windows: LeumiIlsTransaction[][]): LeumiIlsTransaction[] {
  const seen = new Set<string>();
  const merged: LeumiIlsTransaction[] = [];
  for (const rows of windows) {
    for (const row of rows) {
      const key = `${row.FITID}|${row.Amount}|${row.RunningBalance}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(row);
    }
  }
  return merged;
}

/** `27/11/24`, the foreign-currency page's own format, as a local date. */
export function parseLeumiShortDate(text: string): Date {
  const match = text.match(/^(\d{2})\/(\d{2})\/(\d{2})$/);
  if (!match) throw new Error(`Not a Leumi date: "${text}"`);
  return new Date(2000 + Number(match[3]), Number(match[2]) - 1, Number(match[1]));
}

/** A foreign-currency account's currency, from the bank's code; `null` when it isn't known. */
export function leumiAccountCurrency(bankCode: string | null): string | null {
  if (bankCode === null) return null;
  return CURRENCY_BY_BANK_CODE[String(Number(bankCode))] ?? null;
}

export function leumiChargeCurrency(bankCode: string): string {
  const currency = CURRENCY_BY_BANK_CODE[String(Number(bankCode))];
  if (!currency) {
    throw new Error(`Leumi card statement uses an unknown currency code: ${bankCode}`);
  }
  return currency;
}

export async function scrapeLeumi(
  creds: LeumiCreds,
  dateFrom: Date,
  dateTo: Date,
  headless: boolean,
  emit: (msg: ServerMessage) => void,
  gate?: LeumiGate,
): Promise<LeumiScraperResult> {
  const { leumi, close } = await init({ headless });

  try {
    const scraper = await leumi({ username: creds.username, password: creds.password });

    const groups = unwrap('accounts', await scraper.getAllAccounts()).RequestsItems;
    const accountsOf = (group: string): LeumiAccount[] =>
      (groups.find(item => item.requestDescription === group)?.AccountsItems ?? []).map(account => {
        // There for real accounts; the bank leaves it empty only on the client-number
        // entries, which are not asked for here.
        if (!account.number) {
          throw new Error(`Leumi reported an account without a number in ${group}`);
        }
        return {
          accountIndex: account.accountIndex,
          number: account.number,
          branchNumber: leumiBranchNumber(
            account.maskedNumber,
            account.maskedParentForeignAccNumber,
          ),
          currencyCode: account.currencyCode,
        };
      });
    const checking = accountsOf('CheckingAccounts');
    const foreign = accountsOf('ForeignAccounts');

    emit({
      type: 'task-accounts-found',
      sourceId: creds.id,
      accounts: [...checking, ...foreign].map(account => ({
        accountNumber: account.number,
        branchNumber: account.branchNumber,
        bankNumber: LEUMI_BANK_NUMBER,
      })),
    });

    // Every card first: with the accounts, they are what the gate looks at.
    const cards: (LeumiFoundCard & { accountIndex: number; cardIndex: number })[] = [];
    for (const account of checking) {
      const items = unwrap('credit cards', await scraper.getCreditCards(account.accountIndex));
      // Cards of other issuers only debit this account; the bank has no transactions for them.
      for (const card of items.CreditCardsItems ?? []) {
        cards.push({
          accountIndex: account.accountIndex,
          cardIndex: card.CardIndex,
          cardLast4: card.CardLast4Digits,
          relatedAccountNumber: card.RelatedAccountNumber,
        });
      }
    }

    const skip = gate
      ? await gate({
          accounts: [
            ...checking.map((account): LeumiFoundAccount => ({
              accountNumber: account.number,
              branchNumber: account.branchNumber,
              kind: 'ils',
              currency: 'ILS',
            })),
            ...foreign.map((account): LeumiFoundAccount => ({
              accountNumber: account.number,
              branchNumber: account.branchNumber,
              kind: 'foreign',
              currency: leumiAccountCurrency(account.currencyCode),
            })),
          ],
          cards: cards.map(({ cardLast4, relatedAccountNumber }) => ({
            cardLast4,
            relatedAccountNumber,
          })),
        })
      : new Set<string>();
    for (const account of [...checking, ...foreign]) {
      if (!skip.has(account.number)) continue;
      emit({
        type: 'task-account-vault-checked',
        sourceId: creds.id,
        accountId: leumiProgressId(account.branchNumber, account.number),
        status: 'ignored',
      });
    }
    for (const card of cards) {
      if (!skip.has(card.cardLast4)) continue;
      emit({
        type: 'task-account-vault-checked',
        sourceId: creds.id,
        accountId: card.cardLast4,
        status: 'ignored',
      });
    }

    const ilsData: LeumiIlsData[] = [];
    for (const account of checking) {
      if (skip.has(account.number)) continue;
      emit({
        type: 'task-account-txns-fetching',
        sourceId: creds.id,
        accountId: leumiProgressId(account.branchNumber, account.number),
        txnType: 'ils',
      });
      // A month at a time: asked for a longer range at once, the bank serves only its last months.
      const windows: LeumiIlsTransaction[][] = [];
      for (const window of leumiIlsWindows(dateFrom, dateTo)) {
        const ils = unwrap(
          'shekel transactions',
          await scraper.getIlsTransactions(account.accountIndex, window),
        );
        // Booked transactions only: today's are not final and have no stable identity yet.
        windows.push(ils.HistoryTransactionsItems ?? []);
      }
      ilsData.push({
        accountNumber: account.number,
        branchNumber: account.branchNumber,
        transactions: mergeLeumiIlsWindows(windows),
      });
    }

    const creditCardData: LeumiCreditCardData[] = [];
    for (const card of cards) {
      if (skip.has(card.cardLast4)) continue;
      const data: LeumiCreditCardData = {
        cardLast4: card.cardLast4,
        relatedAccountNumber: card.relatedAccountNumber,
        transactions: [],
      };
      for (const cycleDate of leumiCycleDates(dateFrom, dateTo)) {
        const cycle = unwrap(
          `card cycle ${cycleDate.slice(0, 7)}`,
          await scraper.getCreditCardTransactions(
            { accountIndex: card.accountIndex, cardIndex: card.cardIndex },
            cycleDate,
          ),
        );
        // A cycle with nothing in it comes back without activity.
        if (!cycle.Activity) continue;
        for (const table of cycle.Activity.TabNisTransactionItems) {
          for (const transaction of table.NisTransactionItems) {
            data.transactions.push({
              chargeCurrency: 'ILS',
              tableId: table.TableID,
              transaction,
            });
          }
        }
        for (const table of cycle.Activity.TabForeignTransactionItems) {
          const chargeCurrency = leumiChargeCurrency(table.Currency);
          for (const transaction of table.ForeignTransactionItems) {
            data.transactions.push({ chargeCurrency, tableId: table.TableID, transaction });
          }
        }
      }
      creditCardData.push(data);
    }

    // Last: reading foreign-currency accounts navigates the page away from the account home.
    const foreignData: LeumiForeignData[] = [];
    for (const option of await scraper.getForeignAccounts()) {
      const account = foreign.find(item => String(item.accountIndex) === option.value);
      if (!account) {
        throw new Error(
          'Leumi lists a foreign-currency account on its activity page that is not among the accounts it reported',
        );
      }
      if (skip.has(account.number)) continue;
      emit({
        type: 'task-account-txns-fetching',
        sourceId: creds.id,
        accountId: leumiProgressId(account.branchNumber, account.number),
        txnType: 'foreign',
      });
      const activity = unwrap(
        'foreign-currency transactions',
        await scraper.getForeignTransactions(option, { fromDate: dateFrom, toDate: dateTo }),
      );
      // The page serves about two years back and starts later when asked for more; `fromDate` is
      // the date it actually used.
      const servedFrom = parseLeumiShortDate(activity.fromDate);
      if (servedFrom > new Date(dateFrom.getFullYear(), dateFrom.getMonth(), dateFrom.getDate())) {
        emit({
          type: 'task-account-warning',
          sourceId: creds.id,
          accountId: leumiProgressId(account.branchNumber, account.number),
          txnType: 'foreign',
          message: `Leumi serves foreign-currency activity from ${activity.fromDate} only: earlier transactions were not read.`,
        });
      }
      foreignData.push({
        accountNumber: account.number,
        branchNumber: account.branchNumber,
        activity,
      });
    }

    return { ilsData, foreignData, creditCardData };
  } finally {
    await close();
  }
}
