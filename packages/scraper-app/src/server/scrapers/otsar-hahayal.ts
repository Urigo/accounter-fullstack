import { addMonths } from 'date-fns';
import { z } from 'zod';
import { init } from '@accounter/modern-poalim-scraper';
import type { ServerMessage } from '../../shared/ws-protocol.js';
import type { SourceGate } from '../source-gate.js';
import type { OtsarHahayalAccountSchema } from '../vault.js';

export type OtsarHahayalCreds = z.infer<typeof OtsarHahayalAccountSchema>;

type InitResult = Awaited<ReturnType<typeof init>>;
type Scraper = Awaited<ReturnType<InitResult['otsarHahayal']>>;
type AccountsData = Awaited<ReturnType<Scraper['getAccounts']>>['data'];
type Account = Exclude<AccountsData, null>[number];
type IlsResponse = Awaited<ReturnType<Scraper['ilsTransactions']>>['data'];
type IlsTransaction = Exclude<IlsResponse, null>['transactions'][number];
export type ForeignAccountData = Awaited<ReturnType<Scraper['foreignTransactions']>>[number];
export type ForeignTransaction = ForeignAccountData['transactions'][number];
type CreditCardsData = Awaited<ReturnType<Scraper['getCreditCards']>>['data'];
type CreditCard = Exclude<CreditCardsData, null>['cards'][number];
type BillingPeriod = Awaited<ReturnType<Scraper['getCreditCardTransactions']>>['data'];
type CreditCardTransaction = Exclude<
  Exclude<BillingPeriod, null>['localDeals']['deals'],
  null
>[number];

export type OtsarHahayalIlsData = {
  account: Account;
  accountType: number;
  transactions: IlsTransaction[];
};

export type OtsarHahayalCreditCardData = {
  card: CreditCard;
  dealGroup: string;
  transactions: CreditCardTransaction[];
};

export type OtsarHahayalScraperResult = {
  ilsData: OtsarHahayalIlsData[];
  foreignData: ForeignAccountData[];
  creditCardData: OtsarHahayalCreditCardData[];
};

type TimelessDateString = Parameters<Scraper['getCreditCardTransactions']>[1];

const DEAL_GROUPS = [
  'localDeals',
  'euroDeals',
  'dollarDeals',
  'shekelMatahDeals',
  'localCurrentDebitDeals',
  'euroCurrentDebitDeals',
  'dollarCurrentDebitDeals',
  'shekelMatahCurrentDebitDeals',
] as const satisfies (keyof Exclude<BillingPeriod, null>)[];

function monthsBetween(from: Date, to: Date): TimelessDateString[] {
  const months: TimelessDateString[] = [];
  const cursor = new Date(from.getFullYear(), from.getMonth(), 1);
  const end = new Date(to.getFullYear(), to.getMonth(), 1);
  while (cursor <= end) {
    const yyyy = cursor.getFullYear();
    const mm = String(cursor.getMonth() + 1).padStart(2, '0');
    months.push(`${yyyy}-${mm}-01` as TimelessDateString);
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return months;
}

export async function scrapeOtsarHahayal(
  creds: OtsarHahayalCreds,
  dateFrom: Date,
  dateTo: Date,
  headless: boolean,
  emit: (msg: ServerMessage) => void,
  /**
   * Called as soon as each kind of account is listed, before its transactions are read: it may
   * hold the scrape while the user approves them, and the ones the user ignores are not read.
   */
  gate?: SourceGate,
): Promise<OtsarHahayalScraperResult> {
  const { otsarHahayal, close } = await init({ headless });
  let scraper: Scraper | undefined;

  try {
    scraper = await otsarHahayal(
      { userCode: creds.userCode, password: creds.password },
      {
        fromDate: dateFrom.toISOString(),
        toDate: dateTo.toISOString(),
        // the card's last 4 digits on the bank's card-debit rows (`originReference`), so the server
        // can tie each debit to its card statement
        fetchCardDebitDetails: true,
      },
    );

    const { data: accounts } = await scraper.getAccounts();
    if (!accounts || accounts.length === 0) {
      return { ilsData: [], foreignData: [], creditCardData: [] };
    }

    emit({
      type: 'task-accounts-found',
      sourceId: creds.id,
      accounts: accounts.map((a: Account) => ({
        accountNumber: a.account,
        branchNumber: Number(a.branch),
        bankNumber: Number(a.bank),
      })),
    });

    const ignoredAccounts = gate
      ? await gate([
          {
            sourceType: 'otsar-hahayal',
            payload: accounts.map((a: Account) => ({ account: a.account, branch: a.branch })),
          },
        ])
      : new Set<string>();

    // ILS transactions per account
    const ilsData: OtsarHahayalIlsData[] = [];
    for (const account of accounts) {
      const accountId = `${account.branch}-${account.account}`;
      if (ignoredAccounts.has(accountId)) {
        emit({
          type: 'task-account-vault-checked',
          sourceId: creds.id,
          accountId,
          status: 'ignored',
        });
        continue;
      }
      emit({
        type: 'task-account-txns-fetching',
        sourceId: creds.id,
        accountId,
        txnType: 'ils',
      });
      const { data: ilsResponse } = await scraper.ilsTransactions({
        accountNumber: Number(account.account),
        branch: account.branch,
      });
      if (ilsResponse?.transactions?.length) {
        ilsData.push({
          account,
          accountType: ilsResponse.accountType,
          transactions: ilsResponse.transactions.filter(
            (t: IlsTransaction) => t.bfbSource !== '23' && t.bfbSource !== 23,
          ),
        });
      }
    }

    // Foreign transactions: one call reads every foreign account, so ignored ones are dropped
    // after it.
    const allForeignData: ForeignAccountData[] = await scraper.foreignTransactions();
    const foreignIds = allForeignData.map(d => ({
      account: `${String(d.metadata.account)}-${d.metadata.subAccount}`,
      branch: String(d.metadata.branch),
    }));
    const ignoredForeign =
      gate && foreignIds.length > 0
        ? await gate([{ sourceType: 'otsar-hahayal', payload: foreignIds }])
        : new Set<string>();
    const foreignData = allForeignData.filter((foreignAccount, i) => {
      if (!ignoredForeign.has(`${foreignIds[i]!.branch}-${foreignIds[i]!.account}`)) return true;
      emit({
        type: 'task-account-vault-checked',
        sourceId: creds.id,
        accountId: `${foreignAccount.metadata.branch}-${foreignAccount.metadata.account}-${foreignAccount.metadata.subAccount}`,
        status: 'ignored',
      });
      return false;
    });
    for (const foreignAccount of foreignData) {
      const accountId = `${foreignAccount.metadata.branch}-${foreignAccount.metadata.account}-${foreignAccount.metadata.subAccount}`;
      emit({
        type: 'task-account-txns-fetching',
        sourceId: creds.id,
        accountId,
        txnType: 'foreign',
      });
    }

    // Credit card transactions
    const creditCardData: OtsarHahayalCreditCardData[] = [];
    const { data: creditCardsResponse } = await scraper.getCreditCards();
    if (creditCardsResponse?.cards?.length) {
      const ignoredCards = gate
        ? await gate([
            {
              sourceType: 'otsar-hahayal-credit-card',
              payload: creditCardsResponse.cards.map(card => ({ card })),
            },
          ])
        : new Set<string>();
      // The bank's month is the billing (debit) month, not the month of the deal: a deal made
      // after the last debit is in the next month's billing period (one made on 1 Dec and debited
      // on 2 Jan is in January's). Reading one month past `dateTo` brings in the deals that are
      // not debited yet.
      const billingMonths = monthsBetween(dateFrom, addMonths(dateTo, 1));
      for (const card of creditCardsResponse.cards) {
        if (ignoredCards.has(card.maskedPan)) {
          emit({
            type: 'task-account-vault-checked',
            sourceId: creds.id,
            accountId: card.maskedPan,
            status: 'ignored',
          });
          continue;
        }
        for (const month of billingMonths) {
          const { data: billingPeriod } = await scraper.getCreditCardTransactions(
            { resourceId: card.resourceId, cardType: card.cardType, debitDay: card.debitDay },
            month,
          );
          if (!billingPeriod) continue;
          for (const group of DEAL_GROUPS) {
            const dealGroup = billingPeriod[group];
            if (dealGroup?.deals?.length) {
              creditCardData.push({
                card,
                dealGroup: group,
                transactions: dealGroup.deals,
              });
            }
          }
        }
      }
    }

    return { ilsData, foreignData, creditCardData };
  } finally {
    try {
      await scraper?.close();
    } finally {
      await close();
    }
  }
}
