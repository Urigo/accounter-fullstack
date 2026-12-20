import type { Page } from 'playwright';
import { getAccounts } from './accounts.js';
import { getCreditCardTransactions } from './credit-card-transactions.js';
import { getCreditCards } from './credit-cards.js';
import { getForeignTransactions } from './foreign-transactions.js';
import { getIlsTransactions } from './ils-transactions.js';
import { loginAndGetUserData } from './login-fetch-user-data.js';
import { TimelessDateString } from './types.js';

export interface OtsarHahayalCredentials {
  userCode: string;
  password: string;
}

export interface OtsarHahayalOptions {
  fetchIlsTransactions?: boolean;
  fetchForeignTransactions?: boolean;
  fetchCreditCards?: boolean;
  fetchInvestments?: boolean;
  validateSchema?: boolean;
  /**
   * Fetch the card-breakdown drill-down of the bank's credit card debit rows, and set those rows'
   * `originReference` to the debited card's last 4 digits. Other rows' drill-downs are not
   * fetched (with `validateSchema`, every drill-down is fetched and validated anyway). A failed
   * drill-down keeps its row without the card hint.
   */
  fetchCardDebitDetails?: boolean;
  fromDate?: string;
  toDate?: string;
  /**
   * @deprecated Ignored: the scraper runs on `init()`'s shared browser, so pass `headless` to
   * `init()` instead.
   */
  headless?: boolean;
}

const DEFAULT_OPTIONS: OtsarHahayalOptions = {
  fetchIlsTransactions: true,
  fetchForeignTransactions: true,
  fetchCreditCards: true,
  fetchInvestments: true,
  validateSchema: false,
  fetchCardDebitDetails: true,
};

/** How long a scrape may take before its context is closed, in case something hangs. */
const SAFETY_TIMEOUT_MS = 5 * 60 * 1000;

/**
 * Scrapes Otsar Hahayal through `page`, a page of a context on `init()`'s shared browser (opened
 * with `acceptDownloads`, which the foreign-transactions export needs). The returned `close` closes
 * that context, not the browser.
 */
export async function otsarHahayal(
  page: Page,
  credentials: OtsarHahayalCredentials,
  userOptions?: OtsarHahayalOptions,
) {
  const now = new Date();
  const fromDate = new Date(
    now.getFullYear(),
    now.getMonth() - 24,
    now.getDate() + 1,
  ).toISOString();
  const options = { ...DEFAULT_OPTIONS, fromDate, toDate: now.toISOString(), ...userOptions };
  if (userOptions?.headless !== undefined) {
    console.warn('The Otsar Hahayal `headless` option is ignored: pass `headless` to init().');
  }

  const context = page.context();
  // after 5 min close the context to prevent hanging in case of unforeseen issues
  const timeoutId = setTimeout(() => {
    console.warn('Otsar Hahayal scraper timed out after 5 minutes. Closing its browser context.');
    void context.close().catch(() => {});
  }, SAFETY_TIMEOUT_MS);
  // A pending safety timer must not keep a finished process alive.
  timeoutId.unref?.();

  try {
    const headers = await loginAndGetUserData(credentials, page);

    return {
      // accounts
      getAccounts: async () => getAccounts(page, options),

      // local transactions
      ilsTransactions: async (account: {
        accountNumber: number;
        accountType?: number;
        branch: string;
      }) => getIlsTransactions(page, headers, options, account),

      // foreign transactions
      foreignTransactions: async () => getForeignTransactions(page, options),

      // credit cards
      getCreditCards: async () => getCreditCards(page, options, headers),

      // credit card transactions
      getCreditCardTransactions: async (
        card: {
          resourceId: string;
          cardType: number;
          debitDay: number;
        },
        month: TimelessDateString,
      ) => getCreditCardTransactions(page, headers, options, card, month),

      // investments

      /** Ends the scrape: closes this scraper's context (the shared browser stays open). */
      close: async () => {
        clearTimeout(timeoutId);
        await context.close();
      },
    };
  } catch (error) {
    // `init()` closes the context of a scraper that throws; only the timer is ours to clear.
    clearTimeout(timeoutId);
    throw error;
  }
}
