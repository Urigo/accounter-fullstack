import type { z } from 'zod';
import {
  HapoalimAccountData,
  HapoalimForeignTransactionsBusiness,
  HapoalimForeignTransactionsPersonal,
  HapoalimForeignTransferBeneficiaries,
  HapoalimForeignTransferOrder,
  HapoalimForeignTransferOrderSummary,
  HapoalimILSTransactions,
  init,
  SwiftTransaction,
  SwiftTransactions,
  type HapoalimOptions,
} from '@accounter/modern-poalim-scraper';
import type { ServerMessage } from '../../shared/ws-protocol.js';
import { registerDiscoveredAccounts } from '../account-discovery.js';
import { checkAccounts } from '../check-accounts.js';
import type { OtpManager } from '../otp-manager.js';
import type { PoalimDepositsTaxEventsPayload } from '../payload-schemas/poalim-deposits-tax-events.schema.js';
import type { PoalimSecuritiesInfoPayload } from '../payload-schemas/poalim-securities-info.schema.js';
import type { PoalimSecuritiesTransactionsPayload } from '../payload-schemas/poalim-securities-transactions.schema.js';
import { BlockedError } from '../scrape-runner.js';
import type { SourceGate } from '../source-gate.js';
import { validatePayload } from '../validate-payload.js';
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
 * Whether an error means the browser, its context or the Poalim page is gone, so that every later
 * step of the scrape would fail the same way: Playwright's `TargetClosedError` (and its message,
 * for errors rethrown as plain ones), and the scraper's own "browser was closed by close()". Any
 * other error is one fetch's failure.
 */
function isBrowserGone(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.name === 'TargetClosedError' ||
    /Target page, context or browser has been closed|browser was closed by close\(\)/.test(
      error.message,
    )
  );
}

/** How many failed detail fetches a warning spells out before summarizing */
const MAX_REPORTED_DETAIL_FAILURES = 3;

/**
 * Fetches each settled deposits tax event's detail (the product it belongs to, its principal,
 * currency and tax treatment) and attaches it to the row: one request per event the bank flags as
 * having one (`additionalInformationExistenceSwitch === 1`), one at a time.
 *
 * A detail that cannot be fetched or fails validation costs only that detail: the row still
 * uploads without it (the server keeps a detail stored earlier), a warning says so, and a later
 * scrape covering its day fills it in.
 */
async function attachDepositTaxEventDetails(
  events: PoalimDepositsTaxEventsPayload['savingsAndCurrentProductsTaxEvents'],
  fetchDetail: (event: {
    executingDate: number;
    eventSerialNumber: number;
  }) => Promise<{ data: unknown; isValid: boolean | null; errors?: unknown }>,
): Promise<{ events: typeof events; warnings: string[] }> {
  const detailed: typeof events = [];
  const failures: string[] = [];
  let multiAction = 0;
  for (const event of events) {
    if (event.additionalInformationExistenceSwitch !== 1) {
      detailed.push(event);
      continue;
    }
    try {
      const result = await fetchDetail({
        executingDate: event.executingDate,
        eventSerialNumber: event.eventSerialNumber,
      });
      if (result.isValid === false) {
        throw new Error(`failed schema validation: ${describeValidationError(result.errors)}`);
      }
      if (!result.data) {
        detailed.push(event);
        continue;
      }
      const detail = validatePayload('poalim-deposits-tax-event-detail', result.data);
      if (detail.eventActions.length > 1) multiAction++;
      detailed.push({ ...event, detail });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failures.push(`${event.executingDate} #${event.eventSerialNumber}: ${message}`);
      detailed.push(event);
    }
  }

  const warnings: string[] = [];
  if (failures.length > 0) {
    const shown = failures.slice(0, MAX_REPORTED_DETAIL_FAILURES).join('; ');
    const more = failures.length > MAX_REPORTED_DETAIL_FAILURES ? '; …' : '';
    warnings.push(
      `${failures.length} deposit tax event detail(s) could not be fetched; those events were uploaded without one, and a later scrape fills it in (${shown}${more})`,
    );
  }
  if (multiAction > 0) {
    warnings.push(
      `${multiAction} deposit tax event detail(s) had several actions; their amounts were summed`,
    );
  }
  return { events: detailed, warnings };
}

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
): Promise<
  {
    ils: HapoalimILSTransactions | null;
    foreign: HapoalimForeignTransactionsPersonal | HapoalimForeignTransactionsBusiness | null;
    foreignWarning?: string;
    swift: DecoratedSwiftTransactions | null;
    transferOrders: DecoratedTransferOrders | null;
    transferOrdersWarning?: string;
    transferBeneficiaries: HapoalimForeignTransferBeneficiaries | null;
    securitiesInfo: PoalimSecuritiesInfoPayload | null;
    securitiesInfoWarning?: string;
    securitiesTransactions: PoalimSecuritiesTransactionsPayload | null;
    securitiesTransactionsWarning?: string;
    depositTaxEvents: PoalimDepositsTaxEventsPayload | null;
    depositTaxEventsWarning?: string;
    bankAccount: { bankNumber: number; branchNumber: number; accountNumber: number };
  }[]
> {
  const otpCallback = () => otpManager.waitForOtp(creds.id, emit, OTP_TIMEOUT_MS);

  const { hapoalim: hapoalimFn, close } = await init({ headless });

  // calculate duration based on dateFrom and today. return number of months between the two dates, with a minimum of 1 month
  const months = Math.max(
    1,
    (dateTo.getFullYear() - dateFrom.getFullYear()) * 12 +
      (dateTo.getMonth() - dateFrom.getMonth()) +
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
    } = await scraper.getAccountsData();
    if (accountsValid === false) {
      throw new Error(
        `Poalim accounts data failed schema validation: ${describeValidationError(accountsErrors)}`,
      );
    }
    if (!accounts || accounts.length === 0) {
      return [];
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
      const currentAccountRecords = getVault().accountRecords;

      // Check for unknown accounts across all ILS payloads (ILS carries account identifiers)
      const allUnknown: string[] = [];
      const allIgnored: string[] = [];
      for (const account of accounts) {
        const check = checkAccounts('poalim', account, currentAccountRecords);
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
    // An account ignored in the Accounts tab is not read at all.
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

    const accountsData: {
      ils: HapoalimILSTransactions | null;
      foreign: HapoalimForeignTransactionsPersonal | HapoalimForeignTransactionsBusiness | null;
      foreignWarning?: string;
      swift: DecoratedSwiftTransactions | null;
      transferOrders: DecoratedTransferOrders | null;
      transferOrdersWarning?: string;
      transferBeneficiaries: HapoalimForeignTransferBeneficiaries | null;
      securitiesInfo: PoalimSecuritiesInfoPayload | null;
      securitiesInfoWarning?: string;
      securitiesTransactions: PoalimSecuritiesTransactionsPayload | null;
      securitiesTransactionsWarning?: string;
      depositTaxEvents: PoalimDepositsTaxEventsPayload | null;
      depositTaxEventsWarning?: string;
      bankAccount: { bankNumber: number; branchNumber: number; accountNumber: number };
    }[] = [];
    const isBusiness = creds.options?.isBusinessAccount ?? false;
    const fetchSecurities = creds.options?.fetchSecurities ?? false;
    const fetchDepositsTaxEvents = creds.options?.fetchDepositsTaxEvents ?? false;

    for (const account of acceptedAccounts) {
      let ils: HapoalimILSTransactions | null = null;
      let foreign:
        HapoalimForeignTransactionsPersonal | HapoalimForeignTransactionsBusiness | null = null;
      let swift: DecoratedSwiftTransactions | null = null;
      let transferOrders: DecoratedTransferOrders | null = null;
      let transferOrdersWarning: string | undefined;
      let transferBeneficiaries: HapoalimForeignTransferBeneficiaries | null = null;
      let securitiesInfo: PoalimSecuritiesInfoPayload | null = null;
      let securitiesInfoWarning: string | undefined;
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

      let foreignWarning: string | undefined;
      // The sections below read different endpoints of the logged-in page and fill different
      // variables, so they run at the same time; mytrade calls are serialized by the scraper.
      const fetchIls = async () => {
        emit({ type: 'task-account-txns-fetching', sourceId: creds.id, accountId, txnType: 'ils' });
        const {
          data: ilsData,
          isValid: ilsValid,
          errors: ilsErrors,
        } = await scraper.getILSTransactions(accountRef);
        if (ilsValid === false) {
          throw new Error(
            `Poalim ILS transactions failed schema validation for account ${accountId}: ${describeValidationError(ilsErrors)}`,
          );
        }
        if (ilsData) {
          ils = validatePayload('poalim-ils', ilsData);
        }
      };
      const fetchForeign = async () => {
        emit({
          type: 'task-account-txns-fetching',
          sourceId: creds.id,
          accountId,
          txnType: 'foreign',
        });
        const {
          data: foreignData,
          isValid: foreignValid,
          errors: foreignErrors,
          historyNote: foreignHistoryNote,
        } = await scraper.getForeignTransactions(accountRef, isBusiness);
        if (foreignValid === false) {
          throw new Error(
            `Poalim foreign transactions failed schema validation for account ${accountId}: ${describeValidationError(foreignErrors)}`,
          );
        }
        if (foreignData) {
          foreign = validatePayload('poalim-foreign', foreignData);
        }
        const foreignSummary = summarizeForeignStatement(foreign, {
          accountId,
          range: `last ${months} months`,
        });
        console.info(
          `[poalim] foreign statement for account ${accountId} (${isBusiness ? 'business' : 'personal'}, last ${months} months): ${foreignSummary.description}${foreignHistoryNote ? ` (${foreignHistoryNote})` : ''}`,
        );
        // A "last 12 months" run asks for 13 calendar months, so the bank's limit cuts a few weeks
        // off every routine run: only a longer run is told what it missed
        foreignWarning =
          [
            foreignSummary.warning,
            months > FOREIGN_STATEMENT_ROUTINE_MONTHS ? foreignHistoryNote : undefined,
          ]
            .filter(Boolean)
            .join('; ') || undefined;
      };
      const fetchSwift = async () => {
        emit({
          type: 'task-account-txns-fetching',
          sourceId: creds.id,
          accountId,
          txnType: 'swift',
        });
        const {
          data: swiftData,
          isValid: swiftValid,
          errors: swiftErrors,
        } = await scraper.getForeignSwiftTransactions(accountRef);
        if (swiftValid === false) {
          throw new Error(
            `Poalim SWIFT transactions failed schema validation for account ${accountId}: ${describeValidationError(swiftErrors)}`,
          );
        }
        if (swiftData) {
          const validated = validatePayload('poalim-swift', swiftData);
          const decoratedSwiftsList: DecoratedSwiftTransactions['swiftsList'] = await mapWithLimit(
            validated.swiftsList,
            DETAIL_FETCH_CONCURRENCY,
            async transaction => {
              const extendedTransaction = await scraper.getForeignSwiftTransaction(
                accountRef,
                transaction.transferCatenatedId,
                transaction.dataOriginCode,
              );
              if (!extendedTransaction.isValid || !extendedTransaction.data) {
                throw new Error(
                  `Failed to fetch details for SWIFT transaction ${transaction.transferCatenatedId}`,
                );
              }
              return { ...transaction, details: extendedTransaction.data };
            },
          );
          swift = { ...validated, swiftsList: decoratedSwiftsList };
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
          if (ordersValid === false) {
            transferOrdersWarning = `Transfer orders could not be read for account ${accountId}: ${describeValidationError(ordersErrors)}`;
          } else if (ordersData) {
            const validated = validatePayload('poalim-transfer-orders', ordersData);
            const failedDetails: number[] = [];
            const orders: DecoratedTransferOrders['orders'] = await mapWithLimit(
              validated.transfersStatus,
              DETAIL_FETCH_CONCURRENCY,
              async summary => {
                let details: HapoalimForeignTransferOrder | null = null;
                if (summary.foreignTradeEventStatusCode === EXECUTED_TRANSFER_ORDER_STATUS) {
                  const order = await scraper.getForeignTransferOrder(
                    accountRef,
                    summary.orderNumber,
                  );
                  if (order.isValid === false || !order.data) {
                    failedDetails.push(summary.orderNumber);
                  } else {
                    details = order.data;
                  }
                }
                return { summary, details };
              },
            );
            failedDetails.sort((x, y) => x - y);
            transferOrders = { orders };
            const warnings = [
              ordersTruncated,
              failedDetails.length > 0
                ? `the details of ${failedDetails.length} transfer order(s) could not be read (${failedDetails.join(', ')}); they upload without beneficiary address and account`
                : undefined,
            ].filter(Boolean);
            if (warnings.length > 0) {
              transferOrdersWarning = warnings.join('; ');
            }
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          transferOrdersWarning = `Transfer orders could not be fetched for account ${accountId}: ${message}`;
        }

        // The saved beneficiaries say which payee each transfer went to: best effort, like the orders
        try {
          const {
            data: beneficiariesData,
            isValid: beneficiariesValid,
            errors: beneficiariesErrors,
          } = await scraper.getForeignTransferBeneficiaries(accountRef);
          if (beneficiariesValid === false) {
            transferOrdersWarning = [
              transferOrdersWarning,
              `saved beneficiaries could not be read for account ${accountId}: ${describeValidationError(beneficiariesErrors)}`,
            ]
              .filter(Boolean)
              .join('; ');
          } else if (beneficiariesData) {
            transferBeneficiaries = validatePayload(
              'poalim-transfer-beneficiaries',
              beneficiariesData,
            );
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          transferOrdersWarning = [
            transferOrdersWarning,
            `saved beneficiaries could not be fetched for account ${accountId}: ${message}`,
          ]
            .filter(Boolean)
            .join('; ');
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
          try {
            securitiesInfoResult = await scraper.getSecuritiesInfo(accountRef);
          } catch (error) {
            if (isBrowserGone(error)) throw error;
            const message = error instanceof Error ? error.message : String(error);
            securitiesInfoWarning = `Poalim securities info could not be fetched for account ${accountId} and was not uploaded: ${message}`;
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
              securitiesInfoWarning = `Poalim securities info could not be read for account ${accountId} and was skipped: ${error instanceof Error ? error.message : String(error)}`;
            }
          } else if (securitiesInfoValid === false) {
            securitiesInfoWarning = `Poalim securities info could not be read for account ${accountId} and was skipped: ${describeValidationError(securitiesInfoErrors)}`;
          }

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
            securitiesTransactionsWarning = `Poalim securities transactions could not be fetched for account ${accountId} and were not uploaded: ${message}`;
          }
          if (securitiesTransactionsResult?.isValid === false) {
            // Unlike the securities info, this response has no core tier: an invalid one carries no
            // data that can be trusted (an error body comes back as the data), so nothing uploads.
            securitiesTransactionsWarning = `Poalim securities transactions could not be read for account ${accountId} and were not uploaded: ${describeValidationError(securitiesTransactionsResult.errors)}`;
          } else if (securitiesTransactionsResult) {
            if (securitiesTransactionsResult.data) {
              try {
                securitiesTransactions = validatePayload(
                  'poalim-securities-transactions',
                  securitiesTransactionsResult.data,
                );
              } catch (error) {
                securitiesTransactionsWarning = `Poalim securities transactions could not be read for account ${accountId} and were not uploaded: ${error instanceof Error ? error.message : String(error)}`;
              }
            }
            // Paging stopped with the bank's cursor still open: what came back is real and
            // still worth uploading, but it is not the whole window, so say so.
            if (securitiesTransactions) {
              securitiesTransactionsWarning = securitiesTransactionsResult.truncated;
            }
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
          const depositTaxEventsWarnings: string[] = [];
          let depositTaxEventsResult:
            Awaited<ReturnType<typeof scraper.getDepositsTaxCollection>> | undefined;
          try {
            depositTaxEventsResult = await scraper.getDepositsTaxCollection(accountRef, {
              fromDate: dateFrom,
              toDate: dateTo,
            });
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            depositTaxEventsWarnings.push(
              `Deposits tax events could not be fetched for account ${accountId}: ${message}`,
            );
          }
          const depositTaxEventsData = depositTaxEventsResult?.data;
          const depositTaxEventsValid = depositTaxEventsResult?.isValid;
          const depositTaxEventsErrors = depositTaxEventsResult?.errors;
          if (depositTaxEventsValid === false) {
            throw new Error(
              `Poalim deposits tax events failed schema validation for account ${accountId}: ${describeValidationError(depositTaxEventsErrors)}`,
            );
          }
          if (depositTaxEventsData) {
            const validated = validatePayload('poalim-deposits-tax-events', depositTaxEventsData);
            // Today's events are still open: the bank may add more and renumber the daily
            // serial (part of the dedup key), so only settled days are uploaded.
            const today = toYyyymmdd(new Date());
            const settled = validated.savingsAndCurrentProductsTaxEvents.filter(
              e => e.executingDate < today,
            );
            const pending = validated.savingsAndCurrentProductsTaxEvents.length - settled.length;
            if (pending > 0) {
              depositTaxEventsWarnings.push(
                `${pending} deposit tax event(s) dated today or later were skipped; they upload on the next scrape`,
              );
            }
            const detailed = await attachDepositTaxEventDetails(settled, event =>
              scraper.getDepositsTaxEventDetail(accountRef, event),
            );
            depositTaxEventsWarnings.push(...detailed.warnings);
            depositTaxEvents = {
              ...validated,
              savingsAndCurrentProductsTaxEvents: detailed.events,
            };
          }
          if (depositTaxEventsWarnings.length > 0) {
            depositTaxEventsWarning = depositTaxEventsWarnings.join('; ');
          }
        }
      };
      await Promise.all([
        fetchIls(),
        fetchForeign(),
        fetchSwift(),
        fetchTransfers(),
        fetchSecuritiesData(),
        fetchDepositTaxEvents(),
      ]);

      accountsData.push({
        ils,
        foreign,
        ...(foreignWarning ? { foreignWarning } : {}),
        swift,
        transferOrders,
        ...(transferOrdersWarning ? { transferOrdersWarning } : {}),
        transferBeneficiaries,
        securitiesInfo,
        ...(securitiesInfoWarning ? { securitiesInfoWarning } : {}),
        securitiesTransactions,
        ...(securitiesTransactionsWarning ? { securitiesTransactionsWarning } : {}),
        depositTaxEvents,
        ...(depositTaxEventsWarning ? { depositTaxEventsWarning } : {}),
        bankAccount: accountRef,
      });
    }

    return accountsData;
  } catch (error) {
    console.error('Error in scrapePoalim:', error instanceof Error ? error.stack : error);
    throw error;
  } finally {
    await close();
  }
}
