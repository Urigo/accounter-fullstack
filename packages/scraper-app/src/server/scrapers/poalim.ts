import type { z } from 'zod';
import {
  HapoalimAccountData,
  HapoalimForeignTransactions,
  HapoalimForeignTransferBeneficiaries,
  HapoalimForeignTransferOrder,
  HapoalimForeignTransferOrderSummary,
  HapoalimILSTransactions,
  init,
  SwiftTransaction,
  SwiftTransactions,
  type HapoalimOptions,
  type HapoalimSecurityPricesResult,
  type SecurityPriceTarget,
} from '@accounter/modern-poalim-scraper';
import type { ServerMessage } from '../../shared/ws-protocol.js';
import { registerDiscoveredAccounts } from '../account-discovery.js';
import { isBrowserGone } from '../browser-gone.js';
import { checkAccounts } from '../check-accounts.js';
import type { OtpManager } from '../otp-manager.js';
import type { PoalimDepositsTaxEventsPayload } from '../payload-schemas/poalim-deposits-tax-events.schema.js';
import type { PoalimSecuritiesInfoPayload } from '../payload-schemas/poalim-securities-info.schema.js';
import type { PoalimSecuritiesTransactionsPayload } from '../payload-schemas/poalim-securities-transactions.schema.js';
import {
  poalimSecurityBalancesSnapshot,
  type SecurityBalancesSnapshot,
} from '../poalim-security-balances.js';
import { BlockedError } from '../scrape-runner.js';
import type { SourceGate } from '../source-gate.js';
import { PayloadValidationError, validatePayload, type PayloadType } from '../validate-payload.js';
import { getVault } from '../vault-store.js';
import type { PoalimAccountSchema } from '../vault.js';
import { mapWithLimit } from './map-limit.js';
import { summarizeForeignStatement } from './poalim-foreign-summary.js';

/** The detail requests (one per SWIFT transfer, one per executed order) in flight at once. */
const DETAIL_FETCH_CONCURRENCY = 4;

/** The months a "last 12 months" run asks for: the bank's whole foreign statement history */
const FOREIGN_STATEMENT_ROUTINE_MONTHS = 13;

export type PoalimCreds = z.infer<typeof PoalimAccountSchema>;

export type DecoratedSwiftTransactions = Omit<SwiftTransactions, 'swiftsList'> & {
  swiftsList: (SwiftTransactions['swiftsList'][number] & { details: SwiftTransaction })[];
};

/** An outgoing transfer order: the list row, and the order in full when it was fetched. */
export type DecoratedTransferOrders = {
  orders: {
    summary: HapoalimForeignTransferOrderSummary;
    details: HapoalimForeignTransferOrder | null;
  }[];
};

/** The bank's status code of an executed transfer order: only those have a statement row. */
const EXECUTED_TRANSFER_ORDER_STATUS = '06';

const OTP_TIMEOUT_MS = 5 * 60 * 1000;

/**
 * The modern-poalim-scraper runs Zod schema validation internally (validateSchema: true) and
 * returns `{ data, isValid, errors }`. On a validation failure `data` is `null` and `isValid` is
 * `false`. If we only read `data` we silently treat a failed validation as "no data", which makes a
 * broken run look successful. This turns the validation error into a readable message so the caller
 * can surface it to the user.
 */
function describeValidationError(errors: unknown): string {
  if (errors == null) return 'unknown validation error';
  if (typeof errors === 'string') return errors;
  if (errors instanceof Error) {
    // ZodError carries the individual issues on `.issues`; prefer those over the noisy message.
    if ('issues' in errors && Array.isArray(errors.issues)) {
      return describeValidationError(errors.issues);
    }
    return errors.message;
  }
  if (Array.isArray(errors)) {
    return errors
      .map(err => {
        if (err && typeof err === 'object' && 'message' in err) {
          const pathStr =
            'path' in err && Array.isArray(err.path) && err.path.length > 0
              ? ` at ${err.path.join('.')}`
              : '';
          return `${(err as { message: unknown }).message}${pathStr}`;
        }
        return String(err);
      })
      .join(', ');
  }
  try {
    return JSON.stringify(errors);
  } catch {
    return String(errors);
  }
}

/**
 * A warning for a response the bank changed but whose data is still usable: the data uploads, and
 * the user is told what changed. Worded like the securities info warning.
 */
function shapeChangedWarning(what: string, accountId: string, errors: unknown): string {
  return `Poalim ${what} changed shape for account ${accountId}; the data still uploads: ${describeValidationError(errors)}`;
}

/**
 * The distinct changes found in the details of several items. One change in the bank's details
 * shows up on every item, so each kind is listed once: indices (`[3]`, `[0,7]`, `[*]`) and repeat
 * counts (`(×2)`) are left out of the comparison.
 */
function distinctDetailChanges(errorLists: readonly unknown[]): string {
  const lines = errorLists.flatMap(errors =>
    Array.isArray(errors) ? errors.map(String) : [describeValidationError(errors)],
  );
  const kinds = lines.map(line => line.replaceAll(/\[[\d,*]+\]/g, '[*]').replace(/ \(×\d+\)$/, ''));
  return [...new Set(kinds)].join(', ');
}

/**
 * A warning for a response that could not be read at all: none of it uploads. It says so plainly,
 * so an empty step is not read as "no transactions", and that the next scrape asks for the same
 * range again (nothing records how far a scrape got).
 */
function notUploadedWarning(what: string, accountId: string, errors: unknown): string {
  return `Poalim ${what} for account ${accountId} were NOT uploaded: the bank's response could not be read (${describeValidationError(errors)}). The next scrape fetches them again.`;
}

/**
 * The warning for a two-tier result that failed the strict schema: the data uploads when there is
 * any, and nothing does when there is none. Undefined for a valid result, or for none (a fetch
 * that failed has a warning of its own).
 */
function validationWarning(
  what: string,
  accountId: string,
  result: { data: unknown; isValid: boolean | null; errors?: unknown } | undefined,
): string | undefined {
  if (result?.isValid !== false) return undefined;
  return result.data
    ? shapeChangedWarning(what, accountId, result.errors)
    : notUploadedWarning(what, accountId, result.errors);
}

/** What `validatePayload` returns for a payload type. */
type Payload<T extends PayloadType> = ReturnType<typeof validatePayload<T>>;

/**
 * Checks data the scraper vouched for against the upload's payload schema, a copy of the scraper's
 * core schema. The two are kept in step, so this should always pass; if they ever disagree, the
 * step is skipped with a NOT-uploaded warning and the scrape goes on, as for a response the
 * scraper could not read. Any other error is not a payload check and is thrown.
 */
function checkPayload<T extends PayloadType>(
  type: T,
  data: unknown,
  what: string,
  accountId: string,
): { payload: Payload<T>; warning?: undefined } | { payload: null; warning: string } {
  try {
    return { payload: validatePayload(type, data) };
  } catch (error) {
    if (!(error instanceof PayloadValidationError)) throw error;
    return { payload: null, warning: notUploadedWarning(what, accountId, [error.message]) };
  }
}

/**
 * Runs one of the bank's fetches. A fetch that fails (an error page that is not JSON, a moved
 * endpoint, the network) costs only its own step: it gives a NOT-uploaded warning and the scrape
 * goes on. Only a browser that is gone is thrown, as it would stop every later step anyway.
 */
async function fetchOrWarn<T>(
  what: string,
  accountId: string,
  fetch: () => Promise<T>,
): Promise<{ result: T; warning?: undefined } | { result: undefined; warning: string }> {
  try {
    return { result: await fetch() };
  } catch (error) {
    if (isBrowserGone(error)) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return {
      result: undefined,
      warning: `Poalim ${what} could not be fetched for account ${accountId} and were NOT uploaded: ${message}`,
    };
  }
}

/** An error's message, for a warning. */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Runs `fn` on every item, `DETAIL_FETCH_CONCURRENCY` at a time, and waits for every call to
 * settle, whichever way: a call that fails never leaves the others running unobserved. The
 * outcomes keep the order of `items`, so the caller reports them in the bank's order.
 */
function settleWithLimit<T, R>(
  items: readonly T[],
  fn: (item: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  return mapWithLimit(items, DETAIL_FETCH_CONCURRENCY, async item => {
    try {
      return { status: 'fulfilled', value: await fn(item) } as const;
    } catch (reason) {
      return { status: 'rejected', reason } as const;
    }
  });
}

/** Joins the warnings that are set, or undefined when none is. */
function joinWarnings(...warnings: (string | undefined)[]): string | undefined {
  return warnings.filter(Boolean).join('; ') || undefined;
}

/** What one Poalim account brings back: a payload per statement, null when there is nothing to upload. */
export type PoalimAccountScrape = {
  ils: HapoalimILSTransactions | null;
  /** About the ILS statement, and about the account list (which has no step of its own). */
  ilsWarning?: string;
  foreign: HapoalimForeignTransactions | null;
  foreignWarning?: string;
  swift: DecoratedSwiftTransactions | null;
  swiftWarning?: string;
  transferOrders: DecoratedTransferOrders | null;
  transferOrdersWarning?: string;
  transferBeneficiaries: HapoalimForeignTransferBeneficiaries | null;
  securitiesInfo: PoalimSecuritiesInfoPayload | null;
  securitiesInfoWarning?: string;
  /**
   * The account's holdings as the bank lists them, when securities are fetched: a snapshot to
   * upload, or why there is none (never an empty list for holdings that could not be read).
   */
  securityBalances?: SecurityBalancesSnapshot;
  securitiesTransactions: PoalimSecuritiesTransactionsPayload | null;
  securitiesTransactionsWarning?: string;
  depositTaxEvents: PoalimDepositsTaxEventsPayload | null;
  depositTaxEventsWarning?: string;
  bankAccount: { bankNumber: number; branchNumber: number; accountNumber: number };
};

/** Local-calendar YYYYMMDD as a number, comparable with the bank's `executingDate`. */
function toYyyymmdd(date: Date): number {
  return date.getFullYear() * 10_000 + (date.getMonth() + 1) * 100 + date.getDate();
}

export async function scrapePoalim(
  creds: PoalimCreds,
  dateFrom: Date,
  dateTo: Date,
  headless: boolean,
  otpManager: OtpManager,
  emit: (msg: ServerMessage) => void,
  /** Holds the scrape while accounts need approving; without one, unknown accounts block it. */
  gate?: SourceGate,
): Promise<PoalimAccountScrape[]> {
  const session = await scrapePoalimSession(
    creds,
    dateFrom,
    dateTo,
    headless,
    otpManager,
    emit,
    gate,
  );
  await session.close();
  return session.accounts;
}

/**
 * A Poalim scrape whose bank session stays open: what `scrapePoalim` reads, and what still needs
 * the session afterwards. The caller must call `close`, on every path (it is safe to call twice).
 * On a thrown error the session is closed here.
 */
export type PoalimScrapeSession = {
  accounts: PoalimAccountScrape[];
  /**
   * Market prices of securities, on this session's login: null when the source does not fetch
   * securities, so a price step can never hold the session for a source without them.
   */
  getSecurityPrices:
    | ((
        targets: ReadonlyArray<SecurityPriceTarget>,
        options: { toDate: Date },
      ) => Promise<HapoalimSecurityPricesResult>)
    | null;
  close: () => Promise<void>;
};

export async function scrapePoalimSession(
  creds: PoalimCreds,
  dateFrom: Date,
  dateTo: Date,
  headless: boolean,
  otpManager: OtpManager,
  emit: (msg: ServerMessage) => void,
  /** Holds the scrape while accounts need approving; without one, unknown accounts block it. */
  gate?: SourceGate,
): Promise<PoalimScrapeSession> {
  const otpCallback = () => otpManager.waitForOtp(creds.id, emit, OTP_TIMEOUT_MS);

  const { hapoalim: hapoalimFn, close } = await init({ headless });
  let closing: Promise<void> | undefined;
  const closeOnce = () => (closing ??= close());

  // For the foreign statement, which is always read up to today: the months from today back to
  // `dateFrom`, also when the range ends earlier. The other statements get the range itself.
  const today = new Date();
  const months = Math.max(
    1,
    (today.getFullYear() - dateFrom.getFullYear()) * 12 +
      (today.getMonth() - dateFrom.getMonth()) +
      1,
  );

  const options: HapoalimOptions = {
    isBusiness: creds.options?.isBusinessAccount ?? false,
    otpCallback,
    duration: months,
    validateSchema: true,
  };

  try {
    const scraper = await hapoalimFn(
      { userCode: creds.userCode, password: creds.password },
      options,
    );

    if (scraper === 'Unknown Error') {
      throw new Error('Hapoalim login failed: Unknown Error');
    }

    const {
      data: accounts,
      isValid: accountsValid,
      errors: accountsErrors,
      unreadableRows,
    } = await scraper.getAccountsData();
    // A list whose shape changed is still read, one account at a time: an account that cannot be
    // read is left out and said so (by its index only), and the others are scraped. Only a list
    // with no usable account fails the scrape.
    let accountsWarning: string | undefined;
    if (accountsValid === false) {
      if (!accounts) {
        throw new Error(
          `Poalim accounts data failed schema validation: ${describeValidationError(accountsErrors)}`,
        );
      }
      accountsWarning = joinWarnings(
        unreadableRows?.length
          ? `Poalim account list: the account(s) at index ${unreadableRows.join(', ')} of the bank's list could not be read and were NOT scraped`
          : undefined,
        `Poalim account list changed shape; the accounts that could be read were scraped: ${describeValidationError(accountsErrors)}`,
      );
    }
    if (!accounts || accounts.length === 0) {
      return { accounts: [], getSecurityPrices: null, close: closeOnce };
    }

    emit({
      type: 'task-accounts-found',
      sourceId: creds.id,
      accounts: accounts.map(a => ({
        accountNumber: String(a.accountNumber),
        branchNumber: a.branchNumber,
        bankNumber: a.bankNumber,
      })),
    });

    const accountId = (account: HapoalimAccountData[number]) =>
      `${account.branchNumber}-${account.accountNumber}`;
    let ignored: ReadonlySet<string>;
    if (gate) {
      // Waits, with the bank session open, until the user has approved every account.
      ignored = await gate(
        accounts.map(account => ({ sourceType: 'poalim' as const, payload: account })),
      );
    } else {
      // Register any newly discovered accounts as pending, then re-read to avoid stale closure
      await registerDiscoveredAccounts('poalim', creds.id, accounts);
      const vault = getVault();

      // Check for unknown accounts across all ILS payloads (ILS carries account identifiers)
      const allUnknown: string[] = [];
      const allIgnored: string[] = [];
      for (const account of accounts) {
        const check = checkAccounts('poalim', account, vault);
        allUnknown.push(...check.unknown);
        allIgnored.push(...check.ignored);
      }
      if (allUnknown.length > 0) {
        emit({
          type: 'task-blocked',
          sourceId: creds.id,
          sourceType: 'poalim',
          unknownAccounts: [...new Set(allUnknown)],
        });
        throw new BlockedError([...new Set(allUnknown)]);
      }
      ignored = new Set(allIgnored);
    }
    // An account the user ignored is not read at all.
    const acceptedAccounts: HapoalimAccountData = [];
    for (const account of accounts) {
      const isIgnored = ignored.has(accountId(account));
      emit({
        type: 'task-account-vault-checked',
        sourceId: creds.id,
        accountId: accountId(account),
        status: isIgnored ? 'ignored' : 'accepted',
      });
      if (!isIgnored) acceptedAccounts.push(account);
    }

    const accountsData: PoalimAccountScrape[] = [];
    const isBusiness = creds.options?.isBusinessAccount ?? false;
    const fetchSecurities = creds.options?.fetchSecurities ?? false;
    const fetchDepositsTaxEvents = creds.options?.fetchDepositsTaxEvents ?? false;

    for (const account of acceptedAccounts) {
      let ils: HapoalimILSTransactions | null = null;
      let foreign: HapoalimForeignTransactions | null = null;
      let swift: DecoratedSwiftTransactions | null = null;
      let transferOrders: DecoratedTransferOrders | null = null;
      let transferOrdersWarning: string | undefined;
      let transferBeneficiaries: HapoalimForeignTransferBeneficiaries | null = null;
      let securitiesInfo: PoalimSecuritiesInfoPayload | null = null;
      let securitiesInfoWarning: string | undefined;
      let securityBalances: SecurityBalancesSnapshot | undefined;
      let securitiesTransactions: PoalimSecuritiesTransactionsPayload | null = null;
      let securitiesTransactionsWarning: string | undefined;
      let depositTaxEvents: PoalimDepositsTaxEventsPayload | null = null;
      let depositTaxEventsWarning: string | undefined;
      const accountId = `${account.branchNumber}-${account.accountNumber}`;
      const accountRef = {
        bankNumber: account.bankNumber,
        branchNumber: account.branchNumber,
        accountNumber: account.accountNumber,
      };

      let ilsWarning: string | undefined;
      let foreignWarning: string | undefined;
      let swiftWarning: string | undefined;
      // The endpoints below are read at the same time: they fill different variables, and the
      // scraper runs the mytrade calls one at a time. Each one turns its own failure into a
      // warning, so one endpoint never costs the account the others.
      const fetchIls = async () => {
        emit({ type: 'task-account-txns-fetching', sourceId: creds.id, accountId, txnType: 'ils' });
        // A statement whose shape changed still uploads; one that could not be read is skipped,
        // and the scrape goes on with the rest. Either way the step says so.
        const { result: ilsResult, warning: ilsFetchWarning } = await fetchOrWarn(
          'ILS transactions',
          accountId,
          () => scraper.getILSTransactions(accountRef, { fromDate: dateFrom, toDate: dateTo }),
        );
        let ilsPayloadWarning: string | undefined;
        if (ilsResult?.data) {
          ({ payload: ils, warning: ilsPayloadWarning } = checkPayload(
            'poalim-ils',
            ilsResult.data,
            'ILS transactions',
            accountId,
          ));
        }
        // The account list has no step of its own: its warning goes with every account's first one.
        ilsWarning = joinWarnings(
          accountsWarning,
          ilsFetchWarning ??
            ilsPayloadWarning ??
            validationWarning('ILS transactions', accountId, ilsResult),
          ilsResult?.truncated &&
            `Poalim ILS transactions for account ${accountId} are incomplete, and what is missing was NOT uploaded: ${ilsResult.truncated}`,
        );
      };

      const fetchForeign = async () => {
        emit({
          type: 'task-account-txns-fetching',
          sourceId: creds.id,
          accountId,
          txnType: 'foreign',
        });
        const { result: foreignResult, warning: foreignFetchWarning } = await fetchOrWarn(
          'foreign transactions',
          accountId,
          () => scraper.getForeignTransactions(accountRef, isBusiness),
        );
        const foreignHistoryNote = foreignResult?.historyNote;
        let foreignPayloadWarning: string | undefined;
        if (foreignResult?.data) {
          ({ payload: foreign, warning: foreignPayloadWarning } = checkPayload(
            'poalim-foreign',
            foreignResult.data,
            'foreign transactions',
            accountId,
          ));
        }
        // Set when the statement changed shape (it still uploads), or could not be fetched or
        // read (it does not)
        const foreignValidationWarning =
          foreignFetchWarning ??
          foreignPayloadWarning ??
          validationWarning('foreign transactions', accountId, foreignResult);
        const foreignSummary = summarizeForeignStatement(foreign, {
          accountId,
          range: `last ${months} months`,
        });
        console.info(
          `[poalim] foreign statement for account ${accountId} (${isBusiness ? 'business' : 'personal'}, last ${months} months): ${foreignSummary.description}${foreignHistoryNote ? ` (${foreignHistoryNote})` : ''}`,
        );
        // A "last 12 months" run asks for 13 calendar months, so the bank's limit cuts a few
        // weeks off every routine run: only a longer run is told what it missed
        foreignWarning = joinWarnings(
          foreignValidationWarning,
          // A statement that could not be read is not "a statement with no transactions": its
          // own warning says it was not uploaded
          foreign ||
            (!foreignFetchWarning && !foreignPayloadWarning && foreignResult?.isValid !== false)
            ? foreignSummary.warning
            : undefined,
          months > FOREIGN_STATEMENT_ROUTINE_MONTHS ? foreignHistoryNote : undefined,
        );
      };

      const fetchSwift = async () => {
        emit({
          type: 'task-account-txns-fetching',
          sourceId: creds.id,
          accountId,
          txnType: 'swift',
        });
        // A list whose shape changed uploads. The details of every transfer are part of its
        // upload, so a transfer whose details could not be read costs the account's whole SWIFT
        // list (never a list with that transfer left out); details whose shape changed still
        // upload.
        const { result: swiftResult, warning: swiftFetchWarning } = await fetchOrWarn(
          'SWIFT transactions',
          accountId,
          () => scraper.getForeignSwiftTransactions(accountRef),
        );
        swiftWarning =
          swiftFetchWarning ?? validationWarning('SWIFT transactions', accountId, swiftResult);
        const swiftChecked = swiftResult?.data
          ? checkPayload('poalim-swift', swiftResult.data, 'SWIFT transactions', accountId)
          : undefined;
        if (swiftChecked?.warning) swiftWarning = swiftChecked.warning;
        if (!swiftChecked?.payload) return;
        const validated = swiftChecked.payload;
        const fetched = await settleWithLimit(validated.swiftsList, transaction =>
          scraper.getForeignSwiftTransaction(
            accountRef,
            transaction.transferCatenatedId,
            transaction.dataOriginCode,
          ),
        );
        // Every detail request has settled; a browser that is gone fails the scrape
        const gone = fetched.find(
          outcome => outcome.status === 'rejected' && isBrowserGone(outcome.reason),
        );
        if (gone?.status === 'rejected') throw gone.reason;
        const decoratedSwiftsList: DecoratedSwiftTransactions['swiftsList'] = [];
        const changedDetails: unknown[] = [];
        // The first transfer, in list order, whose details could not be fetched or read
        let unreadable: { id: string; errors: unknown } | undefined;
        for (const [index, transaction] of validated.swiftsList.entries()) {
          const outcome = fetched[index]!;
          if (outcome.status === 'rejected') {
            unreadable = {
              id: transaction.transferCatenatedId,
              errors: errorMessage(outcome.reason),
            };
            break;
          }
          const extendedTransaction = outcome.value;
          if (!extendedTransaction.data) {
            unreadable = {
              id: transaction.transferCatenatedId,
              errors: extendedTransaction.errors,
            };
            break;
          }
          if (extendedTransaction.isValid === false) {
            changedDetails.push(extendedTransaction.errors);
          }
          decoratedSwiftsList.push({ ...transaction, details: extendedTransaction.data });
        }
        if (unreadable) {
          swiftWarning = joinWarnings(
            notUploadedWarning('SWIFT transactions', accountId, [
              `the details of transfer ${unreadable.id} could not be read: ${describeValidationError(unreadable.errors)}`,
            ]),
            swiftResult?.isValid === false
              ? `the SWIFT list also changed shape: ${describeValidationError(swiftResult.errors)}`
              : undefined,
          );
          return;
        }
        swift = { ...validated, swiftsList: decoratedSwiftsList };
        if (changedDetails.length > 0) {
          swiftWarning = joinWarnings(
            swiftWarning,
            shapeChangedWarning(
              `SWIFT transfer details (${changedDetails.length} of ${validated.swiftsList.length} transfers)`,
              accountId,
              distinctDetailChanges(changedDetails),
            ),
          );
        }
      };

      const fetchTransfers = async () => {
        // Outgoing transfer orders name who each foreign transfer paid. They only enrich
        // transactions the statement already brings in, so a failure here is reported and the
        // rest of the scrape goes on.
        emit({
          type: 'task-account-txns-fetching',
          sourceId: creds.id,
          accountId,
          txnType: 'transferOrders',
        });
        try {
          const {
            data: ordersData,
            isValid: ordersValid,
            errors: ordersErrors,
            truncated: ordersTruncated,
          } = await scraper.getForeignTransferOrders(accountRef, {
            fromDate: dateFrom,
            toDate: dateTo,
          });
          const ordersResult = { data: ordersData, isValid: ordersValid, errors: ordersErrors };
          const ordersValidationWarning = validationWarning(
            'transfer orders',
            accountId,
            ordersResult,
          );
          const ordersChecked = ordersData
            ? checkPayload('poalim-transfer-orders', ordersData, 'transfer orders', accountId)
            : undefined;
          if (ordersChecked?.payload) {
            const validated = ordersChecked.payload;
            const fetched = await settleWithLimit(validated.transfersStatus, summary =>
              summary.foreignTradeEventStatusCode === EXECUTED_TRANSFER_ORDER_STATUS
                ? scraper.getForeignTransferOrder(accountRef, summary.orderNumber)
                : Promise.resolve(null),
            );
            // A detail fetch that failed fails the orders' fetch, as it did when they were read
            // one after another; every other detail request has settled by now. A browser that
            // is gone comes first, wherever it is in the list, so it is never taken for a plain
            // failure and turned into a warning.
            const rejected = fetched.filter(
              (outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected',
            );
            const failedFetch =
              rejected.find(outcome => isBrowserGone(outcome.reason)) ?? rejected[0];
            if (failedFetch) throw failedFetch.reason;
            const orders: DecoratedTransferOrders['orders'] = [];
            const failedDetails: number[] = [];
            // the errors of details that were read but changed shape: they are still used
            const changedDetails: unknown[] = [];
            for (const [index, summary] of validated.transfersStatus.entries()) {
              const outcome = fetched[index]!;
              const order = outcome.status === 'fulfilled' ? outcome.value : null;
              let details: HapoalimForeignTransferOrder | null = null;
              if (order?.data) {
                details = order.data;
                if (order.isValid === false) {
                  changedDetails.push(order.errors);
                }
              } else if (order) {
                failedDetails.push(summary.orderNumber);
              }
              orders.push({ summary, details });
            }
            transferOrders = { orders };
            transferOrdersWarning = joinWarnings(
              ordersValidationWarning,
              ordersTruncated,
              failedDetails.length > 0
                ? `the details of ${failedDetails.length} transfer order(s) could not be read (${failedDetails.join(', ')}); they upload without beneficiary address and account`
                : undefined,
              changedDetails.length > 0
                ? shapeChangedWarning(
                    `transfer order details (${changedDetails.length} of ${orders.length} orders)`,
                    accountId,
                    distinctDetailChanges(changedDetails),
                  )
                : undefined,
            );
          } else {
            transferOrdersWarning = ordersChecked?.warning ?? ordersValidationWarning;
          }
        } catch (error) {
          if (isBrowserGone(error)) throw error;
          transferOrdersWarning = `Poalim transfer orders could not be fetched for account ${accountId} and were NOT uploaded: ${errorMessage(error)}`;
        }

        // The saved beneficiaries say which payee each transfer went to: best effort, like the
        // orders
        try {
          const beneficiariesResult = await scraper.getForeignTransferBeneficiaries(accountRef);
          let beneficiariesPayloadWarning: string | undefined;
          if (beneficiariesResult.data) {
            ({ payload: transferBeneficiaries, warning: beneficiariesPayloadWarning } =
              checkPayload(
                'poalim-transfer-beneficiaries',
                beneficiariesResult.data,
                'saved beneficiaries',
                accountId,
              ));
          }
          transferOrdersWarning = joinWarnings(
            transferOrdersWarning,
            beneficiariesPayloadWarning ??
              validationWarning('saved beneficiaries', accountId, beneficiariesResult),
          );
        } catch (error) {
          if (isBrowserGone(error)) throw error;
          transferOrdersWarning = joinWarnings(
            transferOrdersWarning,
            `Poalim saved beneficiaries could not be fetched for account ${accountId} and were NOT uploaded: ${errorMessage(error)}`,
          );
        }
      };

      const fetchSecuritiesData = async () => {
        if (fetchSecurities) {
          emit({
            type: 'task-account-txns-fetching',
            sourceId: creds.id,
            accountId,
            txnType: 'securitiesInfo',
          });
          // Securities are opt-in, so they must never cost the account its bank transactions: a
          // failed fetch (the network, a mytrade session that would not start) is reported and
          // skipped, and the scrape goes on. Only a browser that is gone stops it, as it would stop
          // every later step anyway.
          let securitiesInfoResult:
            Awaited<ReturnType<typeof scraper.getSecuritiesInfo>> | undefined;
          // When the bank answered: the holdings are its figures as of this moment. Each account
          // gets its own time, since the server keeps the latest scrape of the day.
          let securitiesInfoAt = new Date();
          try {
            securitiesInfoResult = await scraper.getSecuritiesInfo(accountRef);
            securitiesInfoAt = new Date();
          } catch (error) {
            if (isBrowserGone(error)) throw error;
            const message = error instanceof Error ? error.message : String(error);
            securitiesInfoWarning = `Poalim securities info could not be fetched for account ${accountId} and was NOT uploaded: ${message}`;
          }
          const securitiesInfoData = securitiesInfoResult?.data;
          const securitiesInfoValid = securitiesInfoResult?.isValid;
          const securitiesInfoErrors = securitiesInfoResult?.errors;
          // The scraper returns the data whenever the fields we use are intact, even when the bank
          // changed something else in the response: that change is reported and the data still
          // uploads. A response with no usable data is reported and skipped, like a failed fetch.
          if (securitiesInfoData) {
            try {
              securitiesInfo = validatePayload('poalim-securities-info', securitiesInfoData);
              if (securitiesInfoValid === false) {
                securitiesInfoWarning = `Poalim securities info changed shape for account ${accountId}; the data still uploads: ${describeValidationError(securitiesInfoErrors)}`;
              }
            } catch (error) {
              securitiesInfoWarning = `Poalim securities info could not be read for account ${accountId} and was NOT uploaded: ${error instanceof Error ? error.message : String(error)}`;
            }
          } else if (securitiesInfoValid === false) {
            securitiesInfoWarning = `Poalim securities info could not be read for account ${accountId} and was NOT uploaded: ${describeValidationError(securitiesInfoErrors)}`;
          }
          // Read from the scraper's own result, which types `View.Account`; the upload payload
          // above checks `View.Meta` only.
          securityBalances = poalimSecurityBalancesSnapshot(
            securitiesInfoData,
            accountRef,
            securitiesInfoAt,
          );

          emit({
            type: 'task-account-txns-fetching',
            sourceId: creds.id,
            accountId,
            txnType: 'securitiesTransactions',
          });
          // Opt-in like the securities info, and on the same mytrade session bootstrap, so it is
          // reported and skipped the same way: a failed fetch (the network, a mytrade session that
          // would not start) or a response that cannot be read. Only a browser that is gone stops
          // the scrape.
          let securitiesTransactionsResult:
            Awaited<ReturnType<typeof scraper.getSecuritiesTransactions>> | undefined;
          try {
            securitiesTransactionsResult = await scraper.getSecuritiesTransactions(accountRef, {
              fromDate: dateFrom,
              toDate: dateTo,
            });
          } catch (error) {
            if (isBrowserGone(error)) throw error;
            const message = error instanceof Error ? error.message : String(error);
            securitiesTransactionsWarning = `Poalim securities transactions could not be fetched for account ${accountId} and were NOT uploaded: ${message}`;
          }
          if (securitiesTransactionsResult) {
            // Two tiers, like the other statements: when the fields we use are intact the data
            // uploads and the change is reported; a response with no usable data (an error page,
            // an unreadable execution) comes back with no data, and nothing uploads.
            let payloadWarning: string | undefined;
            if (securitiesTransactionsResult.data) {
              ({ payload: securitiesTransactions, warning: payloadWarning } = checkPayload(
                'poalim-securities-transactions',
                securitiesTransactionsResult.data,
                'securities transactions',
                accountId,
              ));
            }
            securitiesTransactionsWarning = joinWarnings(
              payloadWarning ??
                validationWarning(
                  'securities transactions',
                  accountId,
                  securitiesTransactionsResult,
                ),
              // Paging stopped with the bank's cursor still open: what came back is real and
              // still worth uploading, but it is not the whole window, so say so.
              securitiesTransactions ? securitiesTransactionsResult.truncated : undefined,
            );
          }
        }
      };

      const fetchDepositTaxEvents = async () => {
        if (fetchDepositsTaxEvents) {
          emit({
            type: 'task-account-txns-fetching',
            sourceId: creds.id,
            accountId,
            txnType: 'depositTaxEvents',
          });
          // A failed fetch (e.g. a non-OK status for an account with no deposits product)
          // must not cost the rest of the scrape its uploads: report it and move on.
          let depositTaxEventsResult:
            Awaited<ReturnType<typeof scraper.getDepositsTaxCollection>> | undefined;
          try {
            depositTaxEventsResult = await scraper.getDepositsTaxCollection(accountRef, {
              fromDate: dateFrom,
              toDate: dateTo,
            });
          } catch (error) {
            if (isBrowserGone(error)) throw error;
            const message = error instanceof Error ? error.message : String(error);
            depositTaxEventsWarning = `Poalim deposits tax events could not be fetched for account ${accountId} and were NOT uploaded: ${message}`;
          }
          const depositTaxEventsChecked = depositTaxEventsResult?.data
            ? checkPayload(
                'poalim-deposits-tax-events',
                depositTaxEventsResult.data,
                'deposits tax events',
                accountId,
              )
            : undefined;
          if (depositTaxEventsResult) {
            depositTaxEventsWarning =
              depositTaxEventsChecked?.warning ??
              validationWarning('deposits tax events', accountId, depositTaxEventsResult);
          }
          if (depositTaxEventsChecked?.payload) {
            const validated = depositTaxEventsChecked.payload;
            // Today's events are still open: the bank may add more and renumber the daily
            // serial (part of the dedup key), so only settled days are uploaded.
            const today = toYyyymmdd(new Date());
            const settled = validated.savingsAndCurrentProductsTaxEvents.filter(
              e => e.executingDate < today,
            );
            const pending = validated.savingsAndCurrentProductsTaxEvents.length - settled.length;
            if (pending > 0) {
              depositTaxEventsWarning = joinWarnings(
                depositTaxEventsWarning,
                `${pending} deposit tax event(s) dated today or later were skipped; they upload on the next scrape`,
              );
            }
            depositTaxEvents = { ...validated, savingsAndCurrentProductsTaxEvents: settled };
          }
        }
      };

      // Settled, not raced: every endpoint finishes before the account is done, so none is left
      // running unobserved. An error no endpoint turned into a warning (a browser that is gone)
      // still fails the scrape, once its siblings have settled.
      const outcomes = await Promise.allSettled([
        fetchIls(),
        fetchForeign(),
        fetchSwift(),
        fetchTransfers(),
        fetchSecuritiesData(),
        fetchDepositTaxEvents(),
      ]);
      const failure = outcomes.find(outcome => outcome.status === 'rejected');
      if (failure) throw failure.reason;

      accountsData.push({
        ils,
        ...(ilsWarning ? { ilsWarning } : {}),
        foreign,
        ...(foreignWarning ? { foreignWarning } : {}),
        swift,
        ...(swiftWarning ? { swiftWarning } : {}),
        transferOrders,
        ...(transferOrdersWarning ? { transferOrdersWarning } : {}),
        transferBeneficiaries,
        securitiesInfo,
        ...(securitiesInfoWarning ? { securitiesInfoWarning } : {}),
        ...(securityBalances ? { securityBalances } : {}),
        securitiesTransactions,
        ...(securitiesTransactionsWarning ? { securitiesTransactionsWarning } : {}),
        depositTaxEvents,
        ...(depositTaxEventsWarning ? { depositTaxEventsWarning } : {}),
        bankAccount: accountRef,
      });
    }

    return {
      accounts: accountsData,
      getSecurityPrices: fetchSecurities
        ? (targets, priceOptions) => scraper.getSecurityPrices(targets, priceOptions)
        : null,
      close: closeOnce,
    };
  } catch (error) {
    console.error('Error in scrapePoalim:', error instanceof Error ? error.stack : error);
    await closeOnce();
    throw error;
  }
}
