import type { FastifyInstance } from 'fastify';
import type { RawData, WebSocket } from 'ws';
import websocketPlugin from '@fastify/websocket';
import {
  HapoalimForeignTransactions,
  type IsracardCardsTransactionsList,
} from '@accounter/modern-poalim-scraper';
import { clampToSourceHistory } from '../shared/source-history.js';
import type { SourceType } from '../shared/source-types.js';
import {
  AuthMessageSchema,
  ClientMessageSchema,
  type ServerMessage,
  type TxnType,
} from '../shared/ws-protocol.js';
import {
  checkHostAndOrigin,
  createAccessPolicy,
  tokensMatch,
  WS_UNAUTHORIZED_CLOSE_CODE,
  type AccessPolicy,
} from './access-control.js';
import { AccountsGate } from './accounts-gate.js';
import type { ValidatedPayload } from './check-accounts.js';
import { dropIgnored } from './filter-payload.js';
import {
  createUploadClient,
  type ChangedTransaction,
  type InsertedTransactionSummary,
  type ScraperUploadResult,
  type UploadClient,
} from './graphql/client.js';
import { isAccountNotSetUp, UploadError } from './graphql/upload-error.js';
import { appendRun, recordSessionRun } from './history.js';
import {
  accountsNotSetUpError,
  combineMissingAccounts,
  leumiAccounterCandidates,
  refusedUploadWarning,
  withLeumiDetails,
} from './missing-accounts.js';
import { OtpManager } from './otp-manager.js';
import type { CalPayload } from './payload-schemas/cal.schema.js';
import type { DiscountPayload } from './payload-schemas/discount.schema.js';
import type { MaxPayload } from './payload-schemas/max.schema.js';
import { runPoalimSecurityPrices } from './poalim-security-prices.js';
import { RestatementsGate } from './restatements-gate.js';
import { ERR_RUN_IN_PROGRESS, startRun, type ScrapeTask } from './scrape-runner.js';
import { scrapeAmex, type MonthlyIsracardPayload as MonthlyAmexPayload } from './scrapers/amex.js';
import { scrapeCal } from './scrapers/cal.js';
import { scrapeDiscount } from './scrapers/discount.js';
import {
  countIsracardTransactions,
  scrapeIsracard,
  type MonthlyIsracardPayload,
} from './scrapers/isracard.js';
import { leumiProgressId, scrapeLeumi, type LeumiFound } from './scrapers/leumi.js';
import { scrapeMax } from './scrapers/max.js';
import { scrapeOtsarHahayal } from './scrapers/otsar-hahayal.js';
import { PAYONEER_PROGRESS_KEY, scrapePayoneer } from './scrapers/payoneer.js';
import { scrapePoalimSession } from './scrapers/poalim.js';
import { createSourceGate, type FoundAccounts } from './source-gate.js';
import { createUploadStream, withPartialResult } from './upload-stream.js';
import { validatePayload } from './validate-payload.js';
import { getVault, isLocked } from './vault-store.js';
import type { Vault } from './vault.js';

function send(socket: WebSocket, msg: ServerMessage): void {
  socket.send(JSON.stringify(msg));
}

type SourceRef = { id: string; type: SourceType };

function collectSourceRefs(vault: Vault): SourceRef[] {
  return [
    ...vault.poalimAccounts.map(a => ({ id: a.id, type: 'poalim' as const })),
    ...vault.discountAccounts.map(a => ({ id: a.id, type: 'discount' as const })),
    ...vault.isracardAccounts.map(a => ({ id: a.id, type: 'isracard' as const })),
    ...vault.amexAccounts.map(a => ({ id: a.id, type: 'amex' as const })),
    ...vault.calAccounts.map(a => ({ id: a.id, type: 'cal' as const })),
    ...vault.maxAccounts.map(a => ({ id: a.id, type: 'max' as const })),
    ...vault.otsarHahayalAccounts.map(a => ({ id: a.id, type: 'otsar-hahayal' as const })),
    ...vault.leumiAccounts.map(a => ({ id: a.id, type: 'leumi' as const })),
    ...vault.payoneerAccounts.map(a => ({ id: a.id, type: 'payoneer' as const })),
  ];
}

/** A Leumi scrape's accounts and cards, as the Accounts tab lists them. */
function leumiFoundAccounts(found: LeumiFound): FoundAccounts {
  return [
    {
      sourceType: 'leumi',
      payload: found.accounts.map(a => ({ accountNumber: a.accountNumber })),
    },
    ...(found.cards.length > 0
      ? [
          {
            sourceType: 'leumi-credit-card' as const,
            payload: found.cards.map(c => ({ cardLast4: c.cardLast4 })),
          },
        ]
      : []),
  ];
}

function buildTask(
  src: SourceRef,
  vault: Vault,
  emit: (msg: ServerMessage) => void,
  otpManager: OtpManager,
  accountsGate: AccountsGate,
  restatementsGate: RestatementsGate,
  uploadClient: UploadClient | null,
  requestedDateFrom: Date,
  dateTo: Date,
): ScrapeTask {
  return {
    sourceId: src.id,
    nickname: src.id,
    type: src.type,
    run: async () => {
      // Each source is read as far back as its bank allows; the run's range is not capped for
      // all of them by the one with the shortest history.
      const { dateFrom, notice: historyNotice } = clampToSourceHistory(src.type, requestedDateFrom);
      if (historyNotice) {
        emit({ type: 'task-notice', sourceId: src.id, message: historyNotice });
      }
      const headless = !vault.settings.showBrowser;
      // Checks the accounts a scrape found and holds the task while any need the user, instead
      // of failing it. A scraper that checks before reading keeps its browser session open
      // meanwhile, so it carries on where it stopped once they are dealt with.
      const gate = createSourceGate({
        gate: accountsGate,
        sourceId: src.id,
        sourceType: src.type,
        emit,
        uploadClient,
      });
      if (src.type === 'otsar-hahayal') {
        try {
          const creds = vault.otsarHahayalAccounts.find(a => a.id === src.id);
          if (!creds) throw new Error(`Otsar HaHayal account ${src.id} not found in vault`);

          const { ilsData, foreignData, creditCardData } = await scrapeOtsarHahayal(
            creds,
            dateFrom,
            dateTo,
            headless,
            emit,
            gate,
          );

          // The scraper already held for these as it found them; this only catches an account
          // that shows up in the data but was not listed. ILS and foreign accounts are both
          // identified by account-branch.
          const foreignAccountEntries = foreignData.map(d => ({
            account: `${String(d.metadata.account)}-${d.metadata.subAccount}`,
            branch: String(d.metadata.branch),
          }));
          const accountPayload = [
            ...ilsData.map(d => ({ account: d.account.account, branch: d.account.branch })),
            ...foreignAccountEntries,
          ];
          const creditCardPayload = creditCardData.map(d => ({ card: d.card }));
          const ignored = await gate([
            { sourceType: 'otsar-hahayal', payload: accountPayload },
            ...(creditCardPayload.length > 0
              ? [{ sourceType: 'otsar-hahayal-credit-card' as const, payload: creditCardPayload }]
              : []),
          ]);
          const acceptedIlsData = ilsData.filter(
            d => !ignored.has(`${d.account.branch}-${d.account.account}`),
          );
          const acceptedForeignData = foreignData.filter(
            d =>
              !ignored.has(`${d.metadata.branch}-${d.metadata.account}-${d.metadata.subAccount}`),
          );
          const acceptedCreditCardData = creditCardData.filter(d => !ignored.has(d.card.maskedPan));

          if (!uploadClient)
            return {
              inserted: 0,
              skipped: 0,
              insertedIds: [],
              insertedTransactions: [],
              changedTransactions: [],
            };

          let totalInserted = 0;
          let totalSkipped = 0;
          const allIds: string[] = [];
          const insertedTransactions: InsertedTransactionSummary[] = [];
          const changedTransactions: ChangedTransaction[] = [];

          for (const d of acceptedIlsData) {
            const accountId = `${d.account.branch}-${d.account.account}`;
            emit({
              type: 'task-account-txns-uploading',
              sourceId: src.id,
              accountId,
              txnType: 'ils',
              count: d.transactions.length,
            });
            const r = await uploadClient.uploadOtsarIls([d]);
            emit({
              type: 'task-account-txns-done',
              sourceId: src.id,
              accountId,
              txnType: 'ils',
              inserted: r.inserted,
              skipped: r.skipped,
            });
            totalInserted += r.inserted;
            totalSkipped += r.skipped;
            allIds.push(...r.insertedIds);
            insertedTransactions.push(...(r.insertedTransactions ?? []));
            changedTransactions.push(...(r.changedTransactions ?? []));
          }

          for (const d of acceptedForeignData) {
            const accountId = `${d.metadata.branch}-${d.metadata.account}-${d.metadata.subAccount}`;
            emit({
              type: 'task-account-txns-uploading',
              sourceId: src.id,
              accountId,
              txnType: 'foreign',
              count: d.transactions.length,
            });
            const rf = await uploadClient.uploadOtsarForeign([d]);
            emit({
              type: 'task-account-txns-done',
              sourceId: src.id,
              accountId,
              txnType: 'foreign',
              inserted: rf.inserted,
              skipped: rf.skipped,
            });
            totalInserted += rf.inserted;
            totalSkipped += rf.skipped;
            allIds.push(...rf.insertedIds);
            insertedTransactions.push(...(rf.insertedTransactions ?? []));
            changedTransactions.push(...(rf.changedTransactions ?? []));
          }

          if (acceptedCreditCardData.length > 0) {
            const ccCount = acceptedCreditCardData.reduce((s, d) => s + d.transactions.length, 0);
            emit({
              type: 'task-month-uploading',
              sourceId: src.id,
              month: 'credit-cards',
              transactionCount: ccCount,
            });
            const rc = await uploadClient.uploadOtsarCreditCard(acceptedCreditCardData);
            emit({
              type: 'task-month-uploaded',
              sourceId: src.id,
              month: 'credit-cards',
              inserted: rc.inserted,
              skipped: rc.skipped,
            });
            totalInserted += rc.inserted;
            totalSkipped += rc.skipped;
            allIds.push(...rc.insertedIds);
            insertedTransactions.push(...(rc.insertedTransactions ?? []));
            changedTransactions.push(...(rc.changedTransactions ?? []));

            // Deals the bank restated were held back (and counted as skipped): the user decides
            // which stored transactions to rewrite. The rest stay as they are, and come back on
            // the next scrape.
            if (rc.pendingRestatements.length > 0) {
              const updateIds = new Set(
                await restatementsGate.ask({
                  sourceId: src.id,
                  emit,
                  restatements: rc.pendingRestatements.map(({ id, changedFields }) => ({
                    id,
                    changedFields,
                  })),
                }),
              );
              const approved = rc.pendingRestatements
                .filter(p => updateIds.has(p.id))
                .map(p => p.restatement);
              if (approved.length > 0) {
                const ra = await uploadClient.applyOtsarCreditCardRestatements(approved);
                changedTransactions.push(...(ra.changedTransactions ?? []));
              }
            }
          }

          return {
            inserted: totalInserted,
            skipped: totalSkipped,
            insertedIds: allIds,
            insertedTransactions,
            changedTransactions,
          };
        } catch (err) {
          console.error({ err }, '[task] Otsar HaHayal scrape error');
          throw err;
        }
      }

      if (src.type === 'payoneer') {
        try {
          const creds = vault.payoneerAccounts.find(a => a.id === src.id);
          if (!creds) throw new Error(`Payoneer account ${src.id} not found in vault`);

          // Opens a visible browser whatever `headless` says: the person signing in enters the
          // verification code Payoneer asks for there.
          // The account is checked right after signing in, before any activity is read.
          const data = await scrapePayoneer(creds, dateFrom, dateTo, emit, gate);
          const ignored = await gate([
            { sourceType: 'payoneer', payload: [{ accountId: data.accountId }] },
          ]);

          const emptyResult = {
            inserted: 0,
            skipped: 0,
            insertedIds: [],
            insertedTransactions: [],
            changedTransactions: [],
          };
          if (ignored.has(data.accountId) || !uploadClient) return emptyResult;

          emit({
            type: 'task-month-uploading',
            sourceId: src.id,
            month: PAYONEER_PROGRESS_KEY,
            transactionCount: data.items.length,
          });
          const result =
            data.items.length > 0 ? await uploadClient.uploadPayoneer(data) : emptyResult;
          emit({
            type: 'task-month-uploaded',
            sourceId: src.id,
            month: PAYONEER_PROGRESS_KEY,
            inserted: result.inserted,
            skipped: result.skipped,
          });
          return result;
        } catch (err) {
          console.error({ err }, '[task] Payoneer scrape error');
          throw err;
        }
      }

      if (src.type === 'leumi') {
        try {
          const creds = vault.leumiAccounts.find(a => a.id === src.id);
          if (!creds) throw new Error(`Leumi account ${src.id} not found in vault`);

          // Leumi lists the accounts and cards first: they are checked, here and in Accounter,
          // before any transactions are read.
          const { ilsData, foreignData, creditCardData } = await scrapeLeumi(
            creds,
            dateFrom,
            dateTo,
            headless,
            emit,
            found => gate(leumiFoundAccounts(found), leumiAccounterCandidates(found)),
          );

          // The scraper skipped what the user ignores; this catches only what it could not
          // check before reading. The shekel account and every foreign-currency account are
          // separate accounts at Leumi.
          const ignored = await gate(
            leumiFoundAccounts({
              accounts: [
                ...ilsData.map(d => ({
                  accountNumber: d.accountNumber,
                  branchNumber: d.branchNumber,
                  kind: 'ils' as const,
                  currency: 'ILS',
                })),
                ...foreignData.map(d => ({
                  accountNumber: d.accountNumber,
                  branchNumber: d.branchNumber,
                  kind: 'foreign' as const,
                  currency: null,
                })),
              ],
              cards: creditCardData.map(d => ({
                cardLast4: d.cardLast4,
                relatedAccountNumber: d.relatedAccountNumber,
              })),
            }),
          );
          const acceptedIlsData = ilsData.filter(d => !ignored.has(d.accountNumber));
          const acceptedForeignData = foreignData.filter(d => !ignored.has(d.accountNumber));
          const acceptedCreditCardData = creditCardData.filter(d => !ignored.has(d.cardLast4));

          if (!uploadClient)
            return {
              inserted: 0,
              skipped: 0,
              insertedIds: [],
              insertedTransactions: [],
              changedTransactions: [],
            };

          let totalInserted = 0;
          let totalSkipped = 0;
          const allIds: string[] = [];
          const insertedTransactions: InsertedTransactionSummary[] = [];
          const changedTransactions: ChangedTransaction[] = [];
          const add = (r: Awaited<ReturnType<UploadClient['uploadLeumiIls']>>) => {
            totalInserted += r.inserted;
            totalSkipped += r.skipped;
            allIds.push(...r.insertedIds);
            insertedTransactions.push(...(r.insertedTransactions ?? []));
            changedTransactions.push(...(r.changedTransactions ?? []));
          };

          // An account that isn't set up in Accounter doesn't stop the others: they are still
          // uploaded, and the task then fails once, listing every account to fix.
          const notSetUp: UploadError[] = [];
          const uploadOrRefused = async <T>(upload: () => Promise<T>): Promise<T | UploadError> => {
            try {
              return await upload();
            } catch (error) {
              if (!isAccountNotSetUp(error)) throw error;
              notSetUp.push(error);
              return error;
            }
          };

          for (const d of acceptedIlsData) {
            const accountId = leumiProgressId(d.branchNumber, d.accountNumber);
            emit({
              type: 'task-account-txns-uploading',
              sourceId: src.id,
              accountId,
              txnType: 'ils',
              count: d.transactions.length,
            });
            const r = await uploadOrRefused(() => uploadClient.uploadLeumiIls([d]));
            const refused = r instanceof UploadError;
            emit({
              type: 'task-account-txns-done',
              sourceId: src.id,
              accountId,
              txnType: 'ils',
              inserted: refused ? 0 : r.inserted,
              skipped: refused ? 0 : r.skipped,
            });
            if (refused) {
              emit({
                type: 'task-account-warning',
                sourceId: src.id,
                accountId,
                txnType: 'ils',
                message: refusedUploadWarning(r),
              });
            } else {
              add(r);
            }
          }

          for (const d of acceptedForeignData) {
            const accountId = leumiProgressId(d.branchNumber, d.accountNumber);
            emit({
              type: 'task-account-txns-uploading',
              sourceId: src.id,
              accountId,
              txnType: 'foreign',
              count: d.activity.transactions.length,
            });
            const r = await uploadOrRefused(() => uploadClient.uploadLeumiForeign([d]));
            const refused = r instanceof UploadError;
            emit({
              type: 'task-account-txns-done',
              sourceId: src.id,
              accountId,
              txnType: 'foreign',
              inserted: refused ? 0 : r.inserted,
              skipped: refused ? 0 : r.skipped,
            });
            if (refused) {
              emit({
                type: 'task-account-warning',
                sourceId: src.id,
                accountId,
                txnType: 'foreign',
                message: refusedUploadWarning(r),
              });
            } else {
              add(r);
            }
          }

          if (acceptedCreditCardData.length > 0) {
            const count = acceptedCreditCardData.reduce((sum, d) => sum + d.transactions.length, 0);
            emit({
              type: 'task-month-uploading',
              sourceId: src.id,
              month: 'credit-cards',
              transactionCount: count,
            });
            // One call for every card: the server refuses all of them if one isn't set up.
            const r = await uploadOrRefused(() =>
              uploadClient.uploadLeumiCreditCard(acceptedCreditCardData),
            );
            if (r instanceof UploadError) {
              emit({
                type: 'task-month-error',
                sourceId: src.id,
                month: 'credit-cards',
                error: 'Not uploaded: a card is not set up in Accounter',
              });
            } else {
              emit({
                type: 'task-month-uploaded',
                sourceId: src.id,
                month: 'credit-cards',
                inserted: r.inserted,
                skipped: r.skipped,
              });
              add(r);
            }
          }

          const result = {
            inserted: totalInserted,
            skipped: totalSkipped,
            insertedIds: allIds,
            insertedTransactions,
            changedTransactions,
          };
          const missing = combineMissingAccounts(notSetUp);
          if (missing) {
            const error = accountsNotSetUpError(
              withLeumiDetails(missing, { ilsData, foreignData, creditCardData }),
            );
            // The accounts that are set up were stored before the refused ones failed the task.
            error.partialResult = result;
            throw error;
          }

          return result;
        } catch (err) {
          console.error({ err }, '[task] Leumi scrape error');
          throw err;
        }
      }

      if (src.type === 'poalim') {
        try {
          const creds = vault.poalimAccounts.find(a => a.id === src.id);
          if (!creds) throw new Error(`Poalim account ${src.id} not found in vault`);
          // The bank session stays open until the price step at the end has run: it fetches on
          // the same login. Closed on every path, a thrown error included.
          const session = await scrapePoalimSession(
            creds,
            dateFrom,
            dateTo,
            headless,
            otpManager,
            emit,
            gate,
          );
          try {
            const accountsData = session.accounts;

            if (!uploadClient)
              return {
                inserted: 0,
                skipped: 0,
                insertedIds: [],
                insertedTransactions: [],
                changedTransactions: [],
              };

            let totalInserted = 0;
            let totalSkipped = 0;
            const allIds: string[] = [];
            const insertedTransactions: InsertedTransactionSummary[] = [];
            const changedTransactions: ChangedTransaction[] = [];

            /**
             * Ends a step that has nothing to upload, so its cell does not keep showing it as in
             * progress. Its warning (emitted before) says whether that is because the response
             * could not be read.
             */
            const endSkippedStep = (accountId: string, txnType: TxnType) =>
              emit({
                type: 'task-account-txns-done',
                sourceId: src.id,
                accountId,
                txnType,
                inserted: 0,
                skipped: 0,
              });

            for (const accountData of accountsData) {
              const accountId = `${accountData.bankAccount.branchNumber}-${accountData.bankAccount.accountNumber}`;

              // Before the upload, and whether or not anything uploads: a statement that could not
              // be read leaves no payload but still has to be reported.
              if (accountData.ilsWarning) {
                emit({
                  type: 'task-account-warning',
                  sourceId: src.id,
                  accountId,
                  txnType: 'ils',
                  message: accountData.ilsWarning,
                });
              }
              const ilsPayload = accountData.ils;
              if (ilsPayload) {
                const pendingIlsTxns =
                  ilsPayload.transactions?.filter(
                    t => t.transactionType === 'TODAY' || t.transactionType === 'FUTURE',
                  ) ?? [];
                for (const t of pendingIlsTxns) {
                  console.info(
                    `[poalim] Skipping ${t.transactionType} ILS transaction: ${t.activityDescription}, ILS ${t.eventAmount}, account ${ilsPayload.retrievalTransactionData.accountNumber}`,
                  );
                }
                const filteredIlsPayload = {
                  ...ilsPayload,
                  transactions:
                    ilsPayload.transactions?.filter(
                      t => t.transactionType !== 'TODAY' && t.transactionType !== 'FUTURE',
                    ) ?? [],
                };
                const ilsCount = filteredIlsPayload.transactions.length;
                emit({
                  type: 'task-account-txns-uploading',
                  sourceId: src.id,
                  accountId,
                  txnType: 'ils',
                  count: ilsCount,
                });
                const r = await uploadClient.uploadPoalimIls(filteredIlsPayload);
                emit({
                  type: 'task-account-txns-done',
                  sourceId: src.id,
                  accountId,
                  txnType: 'ils',
                  inserted: r.inserted,
                  skipped: r.skipped + pendingIlsTxns.length,
                });
                totalInserted += r.inserted;
                totalSkipped += r.skipped + pendingIlsTxns.length;
                allIds.push(...r.insertedIds);
                insertedTransactions.push(...(r.insertedTransactions ?? []));
                changedTransactions.push(...(r.changedTransactions ?? []));
              } else {
                // Nothing to upload (a statement that could not be read, with the warning saying
                // why, or no statement at all): the step still has to end.
                endSkippedStep(accountId, 'ils');
              }

              if (accountData.foreignWarning) {
                emit({
                  type: 'task-account-warning',
                  sourceId: src.id,
                  accountId,
                  txnType: 'foreign',
                  message: accountData.foreignWarning,
                });
              }
              const foreignPayload = accountData.foreign;
              if (foreignPayload) {
                let foreignPendingCount = 0;
                const filteredForeignPayload = {
                  ...foreignPayload,
                  balancesAndLimitsDataList: foreignPayload.balancesAndLimitsDataList.map(entry => {
                    const pending = entry.transactions.filter(
                      t => t.transactionType === 'TODAY' || t.transactionType === 'FUTURE',
                    );
                    for (const t of pending) {
                      console.info(
                        `[poalim] Skipping ${t.transactionType} foreign transaction: ${t.activityDescription}, account ${accountData.bankAccount.accountNumber}`,
                      );
                    }
                    foreignPendingCount += pending.length;
                    return {
                      ...entry,
                      transactions: entry.transactions.filter(
                        t => t.transactionType !== 'TODAY' && t.transactionType !== 'FUTURE',
                      ),
                    };
                  }),
                } as HapoalimForeignTransactions;
                const foreignCount = filteredForeignPayload.balancesAndLimitsDataList.reduce(
                  (sum, e) => sum + e.transactions.length,
                  0,
                );
                emit({
                  type: 'task-account-txns-uploading',
                  sourceId: src.id,
                  accountId,
                  txnType: 'foreign',
                  count: foreignCount,
                });
                const rf = await uploadClient.uploadPoalimForeign(
                  filteredForeignPayload,
                  accountData.bankAccount,
                );
                emit({
                  type: 'task-account-txns-done',
                  sourceId: src.id,
                  accountId,
                  txnType: 'foreign',
                  inserted: rf.inserted,
                  skipped: rf.skipped + foreignPendingCount,
                });
                totalInserted += rf.inserted;
                totalSkipped += rf.skipped + foreignPendingCount;
                allIds.push(...rf.insertedIds);
                insertedTransactions.push(...(rf.insertedTransactions ?? []));
                changedTransactions.push(...(rf.changedTransactions ?? []));
              } else {
                endSkippedStep(accountId, 'foreign');
              }

              if (accountData.swiftWarning) {
                emit({
                  type: 'task-account-warning',
                  sourceId: src.id,
                  accountId,
                  txnType: 'swift',
                  message: accountData.swiftWarning,
                });
              }
              const swiftPayload = accountData.swift;
              if (swiftPayload) {
                const swiftCount =
                  (swiftPayload as { swiftsList?: unknown[] }).swiftsList?.length ?? 0;
                emit({
                  type: 'task-account-txns-uploading',
                  sourceId: src.id,
                  accountId,
                  txnType: 'swift',
                  count: swiftCount,
                });
                const rs = await uploadClient.uploadPoalimSwift(
                  swiftPayload,
                  accountData.bankAccount,
                );
                emit({
                  type: 'task-account-txns-done',
                  sourceId: src.id,
                  accountId,
                  txnType: 'swift',
                  inserted: rs.inserted,
                  skipped: rs.skipped,
                });
                totalInserted += rs.inserted;
                totalSkipped += rs.skipped;
                allIds.push(...rs.insertedIds);
                insertedTransactions.push(...(rs.insertedTransactions ?? []));
                changedTransactions.push(...(rs.changedTransactions ?? []));
              } else {
                endSkippedStep(accountId, 'swift');
              }

              // After the foreign statement upload, so each order finds its statement row and links
              // to its transaction in the same scrape. Orders only describe those transactions: they
              // are counted on their own and not added to the transaction totals.
              if (accountData.transferOrdersWarning) {
                emit({
                  type: 'task-account-warning',
                  sourceId: src.id,
                  accountId,
                  txnType: 'transferOrders',
                  message: accountData.transferOrdersWarning,
                });
              }
              // The saved beneficiaries go first and on their own: they change no transaction, and
              // a failure to store them must not hold back the orders
              const beneficiariesPayload = accountData.transferBeneficiaries;
              if (beneficiariesPayload && beneficiariesPayload.beneficiariesData.length > 0) {
                try {
                  await uploadClient.uploadPoalimTransferBeneficiaries(
                    beneficiariesPayload,
                    accountData.bankAccount,
                  );
                } catch (error) {
                  emit({
                    type: 'task-account-warning',
                    sourceId: src.id,
                    accountId,
                    txnType: 'transferOrders',
                    message: `Saved beneficiaries could not be uploaded: ${error instanceof Error ? error.message : String(error)}`,
                  });
                }
              }
              const transferOrdersPayload = accountData.transferOrders;
              if (transferOrdersPayload && transferOrdersPayload.orders.length > 0) {
                emit({
                  type: 'task-account-txns-uploading',
                  sourceId: src.id,
                  accountId,
                  txnType: 'transferOrders',
                  count: transferOrdersPayload.orders.length,
                });
                const rto = await uploadClient.uploadPoalimTransferOrders(
                  transferOrdersPayload,
                  accountData.bankAccount,
                );
                emit({
                  type: 'task-account-txns-done',
                  sourceId: src.id,
                  accountId,
                  txnType: 'transferOrders',
                  inserted: rto.inserted,
                  skipped: rto.skipped,
                });
                changedTransactions.push(...(rto.changedTransactions ?? []));
              } else {
                // An account that sent no transfer abroad has nothing to upload, but its step still
                // has to end: without a done event the cell keeps showing it as in progress
                emit({
                  type: 'task-account-txns-done',
                  sourceId: src.id,
                  accountId,
                  txnType: 'transferOrders',
                  inserted: 0,
                  skipped: 0,
                });
              }

              const securitiesInfoPayload = accountData.securitiesInfo;
              if (accountData.securitiesInfoWarning) {
                emit({
                  type: 'task-account-warning',
                  sourceId: src.id,
                  accountId,
                  txnType: 'securitiesInfo',
                  message: accountData.securitiesInfoWarning,
                });
              }
              if (securitiesInfoPayload) {
                // Static reference rows — no TODAY/FUTURE pending filter applies.
                const securitiesCount = securitiesInfoPayload.View.Meta.Security.length;
                emit({
                  type: 'task-account-txns-uploading',
                  sourceId: src.id,
                  accountId,
                  txnType: 'securitiesInfo',
                  count: securitiesCount,
                });
                const rsec = await uploadClient.uploadPoalimSecuritiesInfo(
                  securitiesInfoPayload,
                  accountData.bankAccount,
                );
                emit({
                  type: 'task-account-txns-done',
                  sourceId: src.id,
                  accountId,
                  txnType: 'securitiesInfo',
                  inserted: rsec.inserted,
                  skipped: rsec.skipped,
                });
                totalInserted += rsec.inserted;
                totalSkipped += rsec.skipped;
                allIds.push(...rsec.insertedIds);
                insertedTransactions.push(...(rsec.insertedTransactions ?? []));
                changedTransactions.push(...(rsec.changedTransactions ?? []));
              } else if (creds.options?.fetchSecurities) {
                // Fetched, but nothing to upload (an empty response, or one skipped because it could
                // not be read or fetched): the step still has to end, or its cell keeps showing it as
                // in progress. An account that does not fetch securities has no such step.
                emit({
                  type: 'task-account-txns-done',
                  sourceId: src.id,
                  accountId,
                  txnType: 'securitiesInfo',
                  inserted: 0,
                  skipped: 0,
                });
              }

              // The bank's own holdings: the account's full list, or nothing at all when it could
              // not be read (an empty list would zero every holding). Like the prices, a failure is
              // reported and the scrape goes on.
              const securityBalances = accountData.securityBalances;
              if (securityBalances) {
                if (securityBalances.warning) {
                  emit({
                    type: 'task-account-warning',
                    sourceId: src.id,
                    accountId,
                    txnType: 'securityBalances',
                    message: securityBalances.warning,
                  });
                }
                let balancesInserted = 0;
                let balancesSkipped = 0;
                if (securityBalances.snapshot) {
                  emit({
                    type: 'task-account-txns-uploading',
                    sourceId: src.id,
                    accountId,
                    txnType: 'securityBalances',
                    count: securityBalances.snapshot.balances.length,
                  });
                  try {
                    const rbal = await uploadClient.uploadPoalimSecurityBalances([
                      securityBalances.snapshot,
                    ]);
                    // Written: holdings stored or replaced, and those of the day this scrape no
                    // longer lists, now stored with zero units. Skipped: unchanged, or the day
                    // already had this scrape or a newer one.
                    balancesInserted = rbal.inserted + rbal.updated + rbal.zeroed;
                    balancesSkipped = rbal.unchanged;
                  } catch (error) {
                    emit({
                      type: 'task-account-warning',
                      sourceId: src.id,
                      accountId,
                      txnType: 'securityBalances',
                      message: `Holdings snapshot NOT uploaded: ${error instanceof Error ? error.message : String(error)}`,
                    });
                  }
                }
                emit({
                  type: 'task-account-txns-done',
                  sourceId: src.id,
                  accountId,
                  txnType: 'securityBalances',
                  inserted: balancesInserted,
                  skipped: balancesSkipped,
                });
              }

              const securitiesTransactionsPayload = accountData.securitiesTransactions;
              // Emitted whether or not anything uploads: a skipped fetch leaves no payload but still
              // has to be reported.
              if (accountData.securitiesTransactionsWarning) {
                emit({
                  type: 'task-account-warning',
                  sourceId: src.id,
                  accountId,
                  txnType: 'securitiesTransactions',
                  message: accountData.securitiesTransactionsWarning,
                });
              }
              if (securitiesTransactionsPayload) {
                // Executions are settled by definition — nothing pending to filter out.
                const executionsCount = securitiesTransactionsPayload.Account.Execution.length;
                emit({
                  type: 'task-account-txns-uploading',
                  sourceId: src.id,
                  accountId,
                  txnType: 'securitiesTransactions',
                  count: executionsCount,
                });
                const rsectxn = await uploadClient.uploadPoalimSecuritiesTransactions(
                  securitiesTransactionsPayload,
                  accountData.bankAccount,
                );
                emit({
                  type: 'task-account-txns-done',
                  sourceId: src.id,
                  accountId,
                  txnType: 'securitiesTransactions',
                  inserted: rsectxn.inserted,
                  skipped: rsectxn.skipped,
                });
                totalInserted += rsectxn.inserted;
                totalSkipped += rsectxn.skipped;
                allIds.push(...rsectxn.insertedIds);
                insertedTransactions.push(...(rsectxn.insertedTransactions ?? []));
                changedTransactions.push(...(rsectxn.changedTransactions ?? []));
              } else if (creds.options?.fetchSecurities) {
                // Fetched, but nothing to upload (no executions in the range, or skipped with a
                // warning): the step still has to end, as the securities info's does.
                emit({
                  type: 'task-account-txns-done',
                  sourceId: src.id,
                  accountId,
                  txnType: 'securitiesTransactions',
                  inserted: 0,
                  skipped: 0,
                });
              }

              // Emitted whether or not anything uploads: a failed fetch leaves no payload
              // but still has to be reported.
              if (accountData.depositTaxEventsWarning) {
                emit({
                  type: 'task-account-warning',
                  sourceId: src.id,
                  accountId,
                  txnType: 'depositTaxEvents',
                  message: accountData.depositTaxEventsWarning,
                });
              }
              const depositTaxEventsPayload = accountData.depositTaxEvents;
              if (depositTaxEventsPayload) {
                emit({
                  type: 'task-account-txns-uploading',
                  sourceId: src.id,
                  accountId,
                  txnType: 'depositTaxEvents',
                  count: depositTaxEventsPayload.savingsAndCurrentProductsTaxEvents.length,
                });
                const rdep = await uploadClient.uploadPoalimDepositTaxEvents(
                  depositTaxEventsPayload,
                  accountData.bankAccount,
                );
                emit({
                  type: 'task-account-txns-done',
                  sourceId: src.id,
                  accountId,
                  txnType: 'depositTaxEvents',
                  inserted: rdep.inserted,
                  skipped: rdep.skipped,
                });
                totalInserted += rdep.inserted;
                totalSkipped += rdep.skipped;
                allIds.push(...rdep.insertedIds);
                insertedTransactions.push(...(rdep.insertedTransactions ?? []));
                changedTransactions.push(...(rdep.changedTransactions ?? []));
              } else if (creds.options?.fetchDepositsTaxEvents) {
                // Fetched, but nothing to upload (no events in the range, or skipped with a
                // warning): the step still has to end.
                endSkippedStep(accountId, 'depositTaxEvents');
              }
            }

            // Prices are the business's, not an account's: one step for the source, after every
            // account uploaded, so the targets include this scrape's executions. Null unless the
            // source fetches securities.
            if (session.getSecurityPrices && accountsData.length > 0) {
              try {
                await runPoalimSecurityPrices({
                  sourceId: src.id,
                  emit,
                  uploadClient,
                  restatementsGate,
                  getSecurityPrices: session.getSecurityPrices,
                });
              } catch (error) {
                // Only a browser that is gone gets here: it fails the task, but what the accounts
                // uploaded is in Accounter, and still counts towards the run.
                throw withPartialResult(error, {
                  inserted: totalInserted,
                  skipped: totalSkipped,
                  insertedIds: allIds,
                  insertedTransactions,
                  changedTransactions,
                });
              }
            }

            return {
              inserted: totalInserted,
              skipped: totalSkipped,
              insertedIds: allIds,
              insertedTransactions,
              changedTransactions,
            };
          } finally {
            await session.close();
          }
        } catch (err) {
          console.error({ err }, '[task] Poalim scrape error');
          throw err;
        }
      }

      // Checks what each month read as soon as it is read, so an account that needs the user
      // holds the scrape after the first month rather than failing it after the last.
      const monthGate = (payload: ValidatedPayload) => gate([{ sourceType: src.type, payload }]);

      // Isracard, Amex, Cal and Discount upload each month as soon as it is read and checked,
      // while the next one is read (see upload-stream.ts). Max reads all its months in one call,
      // so it uploads after, as before.
      const stream = uploadClient ? createUploadStream(src.id, emit) : null;
      const streamMonth = async (payload: ValidatedPayload, month: string) => {
        const ignored = await monthGate(payload);
        if (!stream || !uploadClient) return ignored;
        const kept = dropIgnored(src.type, payload, ignored);
        switch (src.type) {
          case 'isracard':
          case 'amex': {
            const data = kept as IsracardCardsTransactionsList;
            stream.push(month, countIsracardTransactions(data), () =>
              src.type === 'isracard'
                ? uploadClient.uploadIsracard([data])
                : uploadClient.uploadAmex([data]),
            );
            break;
          }
          case 'discount': {
            const entries = validatePayload('discount', kept as DiscountPayload);
            const count = entries.reduce((sum, e) => sum + e.transactions.length, 0);
            stream.push(month, count, () => uploadClient.uploadDiscount(entries));
            break;
          }
          default:
            throw new Error(`Months of ${src.type} are not uploaded as they are read`);
        }
        return ignored;
      };
      // A Cal source with card digits was checked before signing in; one without is checked
      // month by month, as its card shows up.
      const calCheckedUpFront = !!vault.calAccounts.find(a => a.id === src.id)?.last4Digits;
      const uploadCalMonth = async (entry: CalPayload[number]) => {
        if (!stream || !uploadClient) return;
        let kept: CalPayload = [entry];
        if (!calCheckedUpFront) {
          kept = dropIgnored(src.type, kept, await monthGate(kept)) as CalPayload;
        }
        for (const month of kept) {
          stream.push(month.month, month.transactions.length, () =>
            uploadClient.uploadCal([month]),
          );
        }
      };
      // The months the scraper handed over as it read them; any it didn't are uploaded after.
      const streamedMonths = new Set<string>();
      const onIsracardMonth = async (payload: IsracardCardsTransactionsList, month: string) => {
        streamedMonths.add(month);
        return streamMonth(payload, month);
      };
      const onDiscountMonth = async (payload: DiscountPayload, month: string) => {
        streamedMonths.add(month);
        return streamMonth(payload, month);
      };
      const onCalMonth = async (entry: CalPayload[number]) => {
        streamedMonths.add(entry.month);
        return uploadCalMonth(entry);
      };
      const streamed = stream !== null && STREAMED_SOURCES.has(src.type);

      // isracard/amex return one payload per month; other scrapers return a single payload
      let isracardPayloads: (MonthlyIsracardPayload | MonthlyAmexPayload)[] | null = null;
      let payloads: ValidatedPayload[];

      try {
        switch (src.type) {
          case 'isracard': {
            const creds = vault.isracardAccounts.find(a => a.id === src.id);
            if (!creds) throw new Error(`Isracard account ${src.id} not found in vault`);
            isracardPayloads = await scrapeIsracard(
              creds,
              dateFrom,
              dateTo,
              emit,
              headless,
              onIsracardMonth,
            );
            payloads = isracardPayloads.map(p => p.data);
            break;
          }
          case 'amex': {
            const creds = vault.amexAccounts.find(a => a.id === src.id);
            if (!creds) throw new Error(`Amex account ${src.id} not found in vault`);
            isracardPayloads = await scrapeAmex(
              creds,
              dateFrom,
              dateTo,
              emit,
              headless,
              onIsracardMonth,
            );
            payloads = isracardPayloads.map(p => p.data);
            break;
          }
          case 'cal': {
            const creds = vault.calAccounts.find(a => a.id === src.id);
            if (!creds) throw new Error(`Cal account ${src.id} not found in vault`);
            // A Cal source reads the one card its settings name, so it is checked before signing in,
            // and an ignored card isn't read at all.
            const calIgnored = creds.last4Digits
              ? await monthGate([
                  { card: creds.last4Digits, month: '', transactions: [] },
                ] satisfies CalPayload)
              : new Set<string>();
            if (calIgnored.has(creds.last4Digits)) {
              emit({
                type: 'task-account-vault-checked',
                sourceId: src.id,
                accountId: creds.last4Digits,
                status: 'ignored',
              });
              payloads = [];
              break;
            }
            payloads = [await scrapeCal(creds, dateFrom, dateTo, emit, headless, onCalMonth)];
            break;
          }
          case 'discount': {
            const creds = vault.discountAccounts.find(a => a.id === src.id);
            if (!creds) throw new Error(`Discount account ${src.id} not found in vault`);
            payloads = [
              await scrapeDiscount(creds, dateFrom, dateTo, emit, headless, onDiscountMonth),
            ];
            break;
          }
          case 'max': {
            const creds = vault.maxAccounts.find(a => a.id === src.id);
            if (!creds) throw new Error(`Max account ${src.id} not found in vault`);
            payloads = [await scrapeMax(creds, dateFrom, dateTo, emit, headless)];
            break;
          }
          default:
            throw new Error(`Unhandled source type: ${src.type}`);
        }
      } catch (error) {
        // The months already queued finish uploading before the task reports the failure, and
        // the failure carries what they stored. That includes a failed upload, which reaches here
        // when the next month's push rethrows it.
        throw stream ? await stream.fail(error) : error;
      }

      if (streamed) {
        // Months the scraper returned without handing them over are checked and queued now.
        if (isracardPayloads) {
          for (const { month, data } of isracardPayloads) {
            if (!streamedMonths.has(month)) await streamMonth(data, month);
          }
        } else if (src.type === 'cal' || src.type === 'discount') {
          for (const payload of payloads) {
            for (const entry of payload as CalPayload | DiscountPayload) {
              if (streamedMonths.has(entry.month)) continue;
              if (src.type === 'cal') await uploadCalMonth(entry as CalPayload[number]);
              else await streamMonth([entry as DiscountPayload[number]], entry.month);
            }
          }
        }
        return await stream.finish();
      }

      // Use the first non-empty payload to check for unknown accounts (card identifiers
      // are stable across months for isracard/amex, so any month suffices)
      const representativePayload = payloads[0];
      if (!representativePayload)
        return {
          inserted: 0,
          skipped: 0,
          insertedIds: [],
          insertedTransactions: [],
          changedTransactions: [],
        };

      // Every month's accounts, not only the first's. Most were checked as they were read; Max
      // reads everything in one call, so this is where it holds.
      const ignored = await gate(payloads.map(payload => ({ sourceType: src.type, payload })));
      // Also run with nothing ignored: Isracard and Amex drop card indexes with no card number.
      payloads = payloads.map(p => dropIgnored(src.type, p, ignored));
      isracardPayloads &&= isracardPayloads.map((p, i) => ({
        ...p,
        data: payloads[i] as (typeof p)['data'],
      }));

      if (!uploadClient)
        return {
          inserted: 0,
          skipped: 0,
          insertedIds: [],
          insertedTransactions: [],
          changedTransactions: [],
        };

      // Upload all accepted payloads
      let totalInserted = 0;
      let totalSkipped = 0;
      const allIds: string[] = [];
      const changedTransactions: ChangedTransaction[] = [];
      const insertedTransactions: InsertedTransactionSummary[] = [];

      if ((src.type === 'isracard' || src.type === 'amex') && isracardPayloads) {
        for (const { month, data: monthData } of isracardPayloads) {
          const txnCount = countIsracardTransactions(monthData);
          emit({
            type: 'task-month-uploading',
            sourceId: src.id,
            month,
            transactionCount: txnCount,
          });
          let result: ScraperUploadResult;
          if (src.type === 'isracard') {
            result = await uploadClient.uploadIsracard([monthData]);
          } else {
            result = await uploadClient.uploadAmex([monthData]);
          }
          emit({
            type: 'task-month-uploaded',
            sourceId: src.id,
            month,
            inserted: result.inserted,
            skipped: result.skipped,
          });
          totalInserted += result.inserted;
          totalSkipped += result.skipped;
          allIds.push(...result.insertedIds);
          changedTransactions.push(...(result.changedTransactions ?? []));
          insertedTransactions.push(...(result.insertedTransactions ?? []));
        }
      } else {
        for (const payload of payloads) {
          let result: ScraperUploadResult;
          switch (src.type) {
            case 'cal': {
              for (const entry of payload as CalPayload) {
                emit({
                  type: 'task-month-uploading',
                  sourceId: src.id,
                  month: entry.month,
                  transactionCount: entry.transactions.length,
                });
                result = await uploadClient.uploadCal([entry]);
                emit({
                  type: 'task-month-uploaded',
                  sourceId: src.id,
                  month: entry.month,
                  inserted: result.inserted,
                  skipped: result.skipped,
                });
                totalInserted += result.inserted;
                totalSkipped += result.skipped;
                allIds.push(...result.insertedIds);
                changedTransactions.push(...(result.changedTransactions ?? []));
                insertedTransactions.push(...(result.insertedTransactions ?? []));
              }
              result = {
                inserted: 0,
                skipped: 0,
                insertedIds: [],
                changedTransactions: [],
                insertedTransactions: [],
              };
              break;
            }
            case 'discount': {
              for (const entry of payload as DiscountPayload) {
                emit({
                  type: 'task-month-uploading',
                  sourceId: src.id,
                  month: entry.month,
                  transactionCount: entry.transactions.length,
                });
                result = await uploadClient.uploadDiscount([entry]);
                emit({
                  type: 'task-month-uploaded',
                  sourceId: src.id,
                  month: entry.month,
                  inserted: result.inserted,
                  skipped: result.skipped,
                });
                totalInserted += result.inserted;
                totalSkipped += result.skipped;
                allIds.push(...result.insertedIds);
                changedTransactions.push(...(result.changedTransactions ?? []));
                insertedTransactions.push(...(result.insertedTransactions ?? []));
              }
              result = {
                inserted: 0,
                skipped: 0,
                insertedIds: [],
                changedTransactions: [],
                insertedTransactions: [],
              };
              break;
            }
            case 'max': {
              for (const account of payload as MaxPayload) {
                emit({
                  type: 'task-month-uploading',
                  sourceId: src.id,
                  month: account.accountNumber,
                  transactionCount: account.txns.length,
                });
                result = await uploadClient.uploadMax([account]);
                emit({
                  type: 'task-month-uploaded',
                  sourceId: src.id,
                  month: account.accountNumber,
                  inserted: result.inserted,
                  skipped: result.skipped,
                });
                totalInserted += result.inserted;
                totalSkipped += result.skipped;
                allIds.push(...result.insertedIds);
                changedTransactions.push(...(result.changedTransactions ?? []));
                insertedTransactions.push(...(result.insertedTransactions ?? []));
              }
              result = {
                inserted: 0,
                skipped: 0,
                insertedIds: [],
                changedTransactions: [],
                insertedTransactions: [],
              };
              break;
            }
            default:
              result = {
                inserted: 0,
                skipped: 0,
                insertedIds: [],
                changedTransactions: [],
                insertedTransactions: [],
              };
          }
          totalInserted += result.inserted;
          totalSkipped += result.skipped;
          allIds.push(...result.insertedIds);
        }
      }

      return {
        inserted: totalInserted,
        skipped: totalSkipped,
        insertedIds: allIds,
        changedTransactions,
        insertedTransactions,
      };
    },
  };
}

/** The sources whose months are uploaded as they are read. */
const STREAMED_SOURCES: ReadonlySet<SourceType> = new Set(['isracard', 'amex', 'cal', 'discount']);

/** Time an unauthenticated socket may stay open before it is closed. */
const WS_AUTH_TIMEOUT_MS = 10_000;

export async function registerWebSocketRoute(
  app: FastifyInstance,
  policy: AccessPolicy = createAccessPolicy(),
): Promise<void> {
  await app.register(websocketPlugin);

  app.get(
    '/ws',
    {
      websocket: true,
      preValidation: async (req, reply) => {
        // StartRun is only one reason to reject a cross-site upgrade; check the headers here too,
        // so the route is safe even when mounted without the global request guard.
        const perimeter = checkHostAndOrigin(req.headers, policy);
        if (!perimeter.ok) {
          await reply.status(403).send({ error: perimeter.error });
          return;
        }
        if (isLocked()) {
          await reply.status(401).send({ error: 'vault-locked' });
        }
      },
    },
    (socket: WebSocket, _req) => {
      socket.on('error', err => app.log.error({ err }, '[ws] socket error'));

      // Nothing is accepted and no `connected` ack is sent until the client proves it holds the
      // server token. This is what stops another page (or another local dev server) from driving
      // a scrape through the browser's WebSocket connection.
      let authenticated = false;
      const authTimeout = setTimeout(() => {
        if (!authenticated) socket.close(WS_UNAUTHORIZED_CLOSE_CODE, 'unauthorized');
      }, WS_AUTH_TIMEOUT_MS);
      authTimeout.unref?.();

      const emit = (msg: ServerMessage) => send(socket, msg);
      let activeOtpManager: OtpManager | null = null;
      let activeAccountsGate: AccountsGate | null = null;
      let activeRestatementsGate: RestatementsGate | null = null;

      socket.on('message', (raw: RawData) => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw.toString());
        } catch {
          if (!authenticated) {
            socket.close(WS_UNAUTHORIZED_CLOSE_CODE, 'unauthorized');
            return;
          }
          app.log.warn('[ws] non-JSON message received');
          return;
        }

        if (!authenticated) {
          const auth = AuthMessageSchema.safeParse(parsed);
          if (!auth.success || !tokensMatch(auth.data.token, policy.token)) {
            app.log.warn('[ws] rejected unauthenticated connection');
            send(socket, { type: 'error', message: 'Unauthorized' });
            socket.close(WS_UNAUTHORIZED_CLOSE_CODE, 'unauthorized');
            return;
          }
          authenticated = true;
          clearTimeout(authTimeout);
          send(socket, { type: 'connected' });
          return;
        }

        const result = ClientMessageSchema.safeParse(parsed);
        if (!result.success) {
          app.log.warn({ received: parsed }, '[ws] unknown message type');
          send(socket, { type: 'error', message: 'Unknown message type' });
          return;
        }

        const msg = result.data;
        switch (msg.type) {
          case 'ping':
            send(socket, { type: 'pong' });
            break;
          case 'run-start': {
            let vault: Vault;
            try {
              vault = getVault();
            } catch (e) {
              send(socket, { type: 'error', message: String(e) });
              break;
            }

            const allRefs = collectSourceRefs(vault);
            const sourceIds = msg.sourceIds;
            const sources = sourceIds ? allRefs.filter(s => sourceIds.includes(s.id)) : allRefs;

            if (sources.length === 0) {
              send(socket, { type: 'run-error', message: 'No matching sources found' });
              break;
            }

            if (activeOtpManager) {
              send(socket, { type: 'run-error', message: ERR_RUN_IN_PROGRESS });
              break;
            }

            // Resolve date range: message overrides settings default
            const runDateTo = msg.dateTo ? new Date(msg.dateTo) : new Date();
            const months = vault.settings.defaultDateRangeMonths ?? 3;
            const runDateFrom = msg.dateFrom
              ? new Date(msg.dateFrom)
              : new Date(
                  runDateTo.getFullYear(),
                  runDateTo.getMonth() - months,
                  runDateTo.getDate(),
                );

            activeOtpManager = new OtpManager();
            activeAccountsGate = new AccountsGate();
            activeRestatementsGate = new RestatementsGate();
            const uploadClient =
              vault.settings.serverUrl && vault.settings.apiKey
                ? createUploadClient(vault.settings.serverUrl, vault.settings.apiKey)
                : null;
            const tasks: ScrapeTask[] = sources.map(src =>
              buildTask(
                src,
                vault,
                emit,
                activeOtpManager!,
                activeAccountsGate!,
                activeRestatementsGate!,
                uploadClient,
                runDateFrom,
                runDateTo,
              ),
            );

            void startRun(tasks, vault.settings.concurrentScraping, emit)
              .then(async runRecord => {
                const record = {
                  ...runRecord,
                  startedAt: runRecord.startedAt.toISOString(),
                  completedAt: runRecord.completedAt.toISOString(),
                };
                recordSessionRun(record);
                // Read the preference now, not at run start: Settings stay editable during a run.
                // (The vault can't be closed while a run is active.)
                const settings = isLocked() ? null : getVault().settings;
                if (settings?.persistHistory) {
                  try {
                    await appendRun(record, settings.historyFilePath);
                  } catch (err) {
                    app.log.error(err, '[ws] failed to append run history');
                  }
                }
              })
              .catch((err: unknown) => {
                const message = err instanceof Error ? err.message : String(err);
                if (message === ERR_RUN_IN_PROGRESS) {
                  send(socket, { type: 'run-error', message });
                } else {
                  app.log.error(err, '[ws] startRun error');
                  send(socket, { type: 'error', message });
                }
              })
              .finally(() => {
                activeOtpManager = null;
                activeAccountsGate = null;
                activeRestatementsGate = null;
              });
            break;
          }
          case 'cancel-scrape':
            // TODO: cancel in-progress scrape
            break;
          case 'otp-submit':
            activeOtpManager?.submitOtp(msg.sourceId, msg.otp);
            app.log.info({ sourceId: msg.sourceId }, '[ws] otp-submit received');
            break;
          case 'accounts-recheck':
            activeAccountsGate?.recheck(msg.sourceId);
            break;
          case 'accounts-cancel':
            activeAccountsGate?.cancel(msg.sourceId);
            break;
          case 'restatements-submit':
            activeRestatementsGate?.submit(msg.sourceId, msg.updateIds);
            break;
        }
      });

      socket.on('close', () => {
        clearTimeout(authTimeout);
        // Nobody is left to answer a paused task: end it rather than hold the bank session.
        activeAccountsGate?.cancelAll();
        // Restatements wait on the user too; with nobody to ask, skip them (they come back).
        activeRestatementsGate?.cancelAll();
        app.log.info('[ws] client disconnected');
      });
    },
  );
}
