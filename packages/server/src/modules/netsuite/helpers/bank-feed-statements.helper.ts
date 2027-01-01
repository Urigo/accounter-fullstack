import type { Injector } from 'graphql-modules';
import { getLogger, serializeError } from '../../../observability/log.js';
import { addDaysToTimelessDate, todayTimelessDate } from '../../../shared/helpers/index.js';
import { NETSUITE_BANK_FEED_ROLE } from '../../../shared/helpers/limited-roles.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import { FinancialAccountsProvider } from '../../financial-accounts/providers/financial-accounts.provider.js';
import { NetSuitePayloadSchema } from '../../provider-credentials/helpers/payload-schemas.js';
import { NetSuiteBankFeedProvider } from '../providers/netsuite-bank-feed.provider.js';
import { NetSuiteSettingsProvider } from '../providers/netsuite-settings.provider.js';
import { NetSuiteProvider } from '../providers/netsuite.provider.js';
import {
  bankFileRangeProblem,
  lastUpdatedFor,
  MAX_BANK_FEED_REQUESTS,
  MAX_BANK_FEED_TRANSACTIONS,
  toBankFeedAccounts,
  toBankFeedTransaction,
  type BankFeedAccount,
  type BankFeedTransaction,
  type BankFeedTransactionRow,
} from './bank-feed.helper.js';
import {
  bankLineHints,
  type BankLineHint,
  type OpenDocument,
  type StatementLine,
} from './bank-line-hints.helper.js';
import { badInput } from './netsuite-context.helper.js';

const { log } = getLogger(import.meta.url);

export type BankFeedRequest = {
  accountMappingKey: string;
  fromDate: TimelessDateString;
  toDate: TimelessDateString;
  /** Where an earlier answer to the same request ended */
  continueFrom?: TimelessDateString | null;
};

export type BankFeedStatement = {
  id: string;
  accountMappingKey: string;
  currency: string | null;
  failureReason: string | null;
  closingBalance: number | null;
  dataAsOfDate: TimelessDateString | null;
  /** The day to go on from, when the answer was full before the account was read to the end */
  continueFrom: TimelessDateString | null;
  transactions: BankFeedTransaction[];
};

const UNKNOWN_ACCOUNT = 'Unknown account: it may have been renamed or removed in Accounter';

/**
 * The NetSuite account that is reading the feed, or null when a person tries the same query. What
 * each account read is remembered on its own: a customer starts with a sandbox, and production has
 * to begin where it is told to all the same.
 */
async function readingAccount(
  injector: Injector,
  netSuiteAccountId: string | null | undefined,
): Promise<string | null> {
  const auth = await injector.get(AuthContextProvider).getAuthContext();
  // the role of an API key is that of its user; only the tenant of a person has one
  const isPlugin = auth?.authType === 'apiKey' && auth.user?.roleId === NETSUITE_BANK_FEED_ROLE;
  if (!netSuiteAccountId || !isPlugin) {
    return null;
  }
  const accountId = NetSuitePayloadSchema.shape.accountId.safeParse(netSuiteAccountId);
  if (!accountId.success) {
    throw badInput('This is not the ID of a NetSuite account');
  }
  return accountId.data;
}

export async function getBankFeedAccounts(
  injector: Injector,
  netSuiteAccountId?: string | null,
): Promise<
  Array<BankFeedAccount & { reads: Array<{ netSuiteAccountId: string; lastReadAt: Date }> }>
> {
  const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  const reader = await readingAccount(injector, netSuiteAccountId);
  const feed = injector.get(NetSuiteBankFeedProvider);
  const [rows, reads] = await Promise.all([feed.getAccounts(ownerId), feed.getReads(ownerId)]);
  const readsByAccount = Map.groupBy(reads, read => read.account_mapping_key);
  const now = new Date();
  return toBankFeedAccounts(rows).map(account => {
    const ofAccount = readsByAccount.get(account.accountMappingKey) ?? [];
    return {
      ...account,
      // a person sees when its newest line came
      lastUpdated: reader
        ? lastUpdatedFor(
            account,
            ofAccount.find(read => read.netsuite_account_id === reader),
            now,
          )
        : account.lastUpdated,
      reads: ofAccount.map(read => ({
        netSuiteAccountId: read.netsuite_account_id,
        lastReadAt: read.last_read_at,
      })),
    };
  });
}

/**
 * What is still open in NetSuite, to tell what a line pays. Other subsidiaries of the same account
 * are other businesses, so theirs is left out. Each kind is read when an account first needs it,
 * once for all of them. The feed works without them, as before the business was connected or while
 * the integration role may not read one of the kinds.
 */
function openDocuments(injector: Injector, ownerId: string) {
  const netSuite = injector.get(NetSuiteProvider);
  const once = (
    documents: string,
    read: (subsidiaryId: string | null) => Promise<OpenDocument[]>,
  ) => {
    const readOrNone = async () => {
      try {
        if (!(await netSuite.findAccountId())) {
          return [];
        }
        const settings = await injector.get(NetSuiteSettingsProvider).getSettings(ownerId);
        return await read(settings?.subsidiary_id ?? null);
      } catch (error) {
        log('warn', 'netsuite-open-documents-not-read', {
          documents,
          error: serializeError(error),
        });
        return [];
      }
    };
    let reading: Promise<OpenDocument[]> | undefined;
    return () => (reading ??= readOrNone());
  };
  return {
    invoices: once('invoices', subsidiaryId => netSuite.getOpenInvoices(subsidiaryId)),
    orders: once('orders', subsidiaryId => netSuite.getOpenOrders(subsidiaryId)),
    bills: once('bills', async subsidiaryId =>
      (await netSuite.getOpenPayables(null))
        .filter(
          payable =>
            payable.type === 'BILL' && (!subsidiaryId || payable.subsidiaryId === subsidiaryId),
        )
        .map(({ transactionId, number, date, entityId, entityName, currency, open }) => ({
          id: transactionId,
          number: number ?? transactionId,
          date,
          entityId,
          entityName,
          currency,
          amount: open,
        })),
    ),
  };
}

const toLine = (row: BankFeedTransactionRow): StatementLine => ({
  id: row.id,
  date: row.event_date,
  amount: Math.abs(Number(row.amount)),
  texts: [row.source_description, row.source_reference, row.counterparty_name],
});

/** What the lines of an account seem to pay in NetSuite; money back on a card pays nothing */
async function hintsOf(
  account: BankFeedAccount,
  rows: readonly BankFeedTransactionRow[],
  open: ReturnType<typeof openDocuments>,
): Promise<Map<string, BankLineHint>> {
  const lines = rows.filter(row => !row.is_fee);
  const receipts =
    account.accountType === 'BANK' ? lines.filter(row => Number(row.amount) > 0).map(toLine) : [];
  const payments = lines.filter(row => Number(row.amount) < 0).map(toLine);
  const [invoices, orders, bills] = await Promise.all([
    receipts.length > 0 ? open.invoices() : [],
    receipts.length > 0 ? open.orders() : [],
    payments.length > 0 ? open.bills() : [],
  ]);
  return bankLineHints({ receipts, payments }, account.currency, { invoices, orders, bills });
}

/** Reads accounts of the business for NetSuite, each one the same way */
async function statementReader(injector: Injector, reader: string | null = null) {
  const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  const feed = injector.get(NetSuiteBankFeedProvider);
  const accounts = new Map(
    toBankFeedAccounts(await feed.getAccounts(ownerId)).map(account => [
      account.accountMappingKey,
      account,
    ]),
  );
  const open = openDocuments(injector, ownerId);

  /** The first transactions of the range, about as many as the limit, oldest first */
  const readTransactions = async (
    account: BankFeedAccount,
    { fromDate, toDate }: BankFeedRequest,
    { limit, withLateLines = false }: { limit: number; withLateLines?: boolean },
  ): Promise<BankFeedTransaction[]> => {
    const rows = await feed.getTransactions({
      ownerId,
      accountId: account.financialAccountId,
      currency: account.currency,
      fromDate,
      toDate,
      accountMappingKey: account.accountMappingKey,
      lateLinesFor: withLateLines ? reader : null,
      limit,
    });
    const hints = await hintsOf(account, rows, open);
    return rows
      .toSorted((a, b) => a.event_date.localeCompare(b.event_date))
      .map(row =>
        toBankFeedTransaction(row, {
          hint: hints.get(row.id),
          isCard: account.accountType === 'CREDIT_CARD',
        }),
      );
  };

  const readBalance = async (account: BankFeedAccount, asOfDate: TimelessDateString) => {
    if (account.accountType === 'CREDIT_CARD') {
      return null; // card companies report none
    }
    const balances = await injector.get(FinancialAccountsProvider).getLatestAccountBalances({
      accountIds: [account.financialAccountId],
      ownerIds: [ownerId],
      asOfDate,
    });
    return balances.find(({ currency }) => currency === account.currency)?.balance ?? null;
  };

  const recordRead = async ({ accountMappingKey, fromDate, toDate }: BankFeedRequest) => {
    if (reader) {
      await feed.recordRead({
        ownerId,
        netSuiteAccountId: reader,
        accountMappingKey,
        fromDate,
        toDate,
      });
    }
  };

  return { accounts, readTransactions, readBalance, recordRead };
}

/**
 * What the plug-in in NetSuite asks for. An answer that is full says for every account that was not
 * read to its end which day to go on from. NetSuite leaves out an account with a failure, so only
 * one that is gone has it: a range that ends before it starts, as for an account with nothing new
 * since the first day to import, is one with no transactions.
 *
 * NetSuite asks for the days since about a week before its last import. What reached Accounter later
 * than that comes with the first answer, whatever its date; NetSuite skips what it already has.
 */
export async function getBankFeedStatements(
  injector: Injector,
  requests: readonly BankFeedRequest[],
  netSuiteAccountId?: string | null,
): Promise<BankFeedStatement[]> {
  if (requests.length > MAX_BANK_FEED_REQUESTS) {
    throw badInput(`At most ${MAX_BANK_FEED_REQUESTS} accounts can be read at once`);
  }
  const { accounts, readTransactions, readBalance, recordRead } = await statementReader(
    injector,
    await readingAccount(injector, netSuiteAccountId),
  );
  const today = todayTimelessDate();
  let room = MAX_BANK_FEED_TRANSACTIONS;

  const read = async (request: BankFeedRequest): Promise<BankFeedStatement> => {
    const { accountMappingKey, toDate } = request;
    const fromDate = request.continueFrom ?? request.fromDate;
    const isFirstAnswer = fromDate <= request.fromDate;
    const account = accounts.get(accountMappingKey);
    const statement = {
      id: accountMappingKey,
      accountMappingKey,
      currency: account?.currency ?? null,
      failureReason: null,
      closingBalance: null,
      dataAsOfDate: null,
      continueFrom: null,
      transactions: [],
    };
    if (!account) {
      return { ...statement, failureReason: UNKNOWN_ACCOUNT };
    }
    if (room <= 0) {
      return { ...statement, continueFrom: fromDate };
    }
    if (isFirstAnswer) {
      // before its lines are read, so that one that comes in the meantime counts as a later one
      await recordRead(request);
    }
    const transactions = await readTransactions(
      account,
      { ...request, fromDate },
      { limit: room, withLateLines: isFirstAnswer },
    );
    const lastDate = transactions.at(-1)?.date ?? fromDate;
    // late lines are from before the range, and go with its first day
    const readUntil = lastDate < fromDate ? fromDate : lastDate;
    const isFull = transactions.length >= room;
    room -= transactions.length;
    // the range can end tomorrow, see lastUpdatedFor
    const asOfDate = toDate < today ? toDate : today;
    const balance = await readBalance(account, asOfDate);
    return {
      ...statement,
      transactions,
      continueFrom: isFull && readUntil < toDate ? addDaysToTimelessDate(readUntil, 1) : null,
      closingBalance: balance === null ? null : Number(balance),
      dataAsOfDate: balance === null ? null : asOfDate,
    };
  };

  // one after the other: each has the room that the ones before it left
  const statements: BankFeedStatement[] = [];
  for (const request of requests) {
    statements.push(await read(request));
  }
  return statements;
}

/** Every transaction of an account within a range, for a file that a person uploads */
export async function getBankFileTransactions(
  injector: Injector,
  request: BankFeedRequest,
): Promise<BankFeedTransaction[]> {
  const problem = bankFileRangeProblem(request.fromDate, request.toDate);
  if (problem) {
    throw badInput(problem);
  }
  const { accounts, readTransactions } = await statementReader(injector);
  const account = accounts.get(request.accountMappingKey);
  if (!account) {
    throw badInput(UNKNOWN_ACCOUNT);
  }
  return readTransactions(account, request, { limit: Number.MAX_SAFE_INTEGER });
}
