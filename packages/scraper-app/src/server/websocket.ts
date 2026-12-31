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
  ClientMessageSchema,
  type RowOrigin,
  type ServerMessage,
  type TxnType,
} from '../shared/ws-protocol.js';
import { AccountsGate } from './accounts-gate.js';
import type { ValidatedPayload } from './check-accounts.js';
import {
  Destinations,
  forBusiness,
  groupByDestination,
  splitPayload,
  uploadsOf,
  type Destination,
} from './destinations.js';
import type { ChangedTransaction, ScraperUploadResult } from './graphql/client.js';
import { poalimIlsBatches } from './graphql/mutations.js';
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
import { addTaskResult, emptyTaskResult, withPartialResult } from './task-result.js';
import { createUploadStream } from './upload-stream.js';
import { validatePayload } from './validate-payload.js';
import { getVault, isLocked } from './vault-store.js';
import type { Vault } from './vault.js';

function send(socket: WebSocket, msg: ServerMessage): void {
  socket.send(JSON.stringify(msg));
}

/** Why a run can't start in a vault with no server address or no business. */
const NOWHERE_TO_UPLOAD =
  'There is nowhere to upload to yet. Set the Accounter server address and add a business first.';

type SourceRef = { id: string; type: SourceType; nickname?: string };

function collectSourceRefs(vault: Vault): SourceRef[] {
  const refs = (type: SourceType, sources: readonly { id: string; nickname?: string }[]) =>
    sources.map(({ id, nickname }) => ({ id, type, nickname }));
  return [
    ...refs('poalim', vault.poalimAccounts),
    ...refs('discount', vault.discountAccounts),
    ...refs('isracard', vault.isracardAccounts),
    ...refs('amex', vault.amexAccounts),
    ...refs('cal', vault.calAccounts),
    ...refs('max', vault.maxAccounts),
    ...refs('otsar-hahayal', vault.otsarHahayalAccounts),
    ...refs('leumi', vault.leumiAccounts),
    ...refs('payoneer', vault.payoneerAccounts),
  ];
}

/** A Leumi scrape's accounts and cards, as the vault lists them. */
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
  destinations: Destinations,
  requestedDateFrom: Date,
  dateTo: Date,
): ScrapeTask {
  /** What the task uploaded so far. A task that fails halfway still reports it. */
  const stored = emptyTaskResult();
  const add = (to: Destination, result: ScraperUploadResult, origin?: RowOrigin) =>
    addTaskResult(stored, forBusiness(to, result, origin));
  /** For an upload of anything but transactions, which only changes stored ones. */
  const addChanges = (
    to: Destination,
    changedTransactions: ChangedTransaction[],
    origin?: RowOrigin,
  ) =>
    add(
      to,
      {
        inserted: 0,
        skipped: 0,
        insertedIds: [],
        insertedTransactions: [],
        changedTransactions,
      },
      origin,
    );

  return {
    sourceId: src.id,
    nickname: src.nickname || src.id,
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
        destinations,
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

          for (const d of acceptedIlsData) {
            const accountId = `${d.account.branch}-${d.account.account}`;
            const to = destinations.of('otsar-hahayal', accountId);
            emit({
              type: 'task-account-txns-uploading',
              sourceId: src.id,
              accountId,
              txnType: 'ils',
              count: d.transactions.length,
              businessId: to.business.id,
            });
            const r = await to.client.uploadOtsarIls([d]);
            emit({
              type: 'task-account-txns-done',
              sourceId: src.id,
              accountId,
              txnType: 'ils',
              inserted: r.inserted,
              skipped: r.skipped,
            });
            add(to, r, { accountId, txnType: 'ils' });
          }

          for (const d of acceptedForeignData) {
            const accountId = `${d.metadata.branch}-${d.metadata.account}-${d.metadata.subAccount}`;
            const to = destinations.of('otsar-hahayal', accountId);
            emit({
              type: 'task-account-txns-uploading',
              sourceId: src.id,
              accountId,
              txnType: 'foreign',
              count: d.transactions.length,
              businessId: to.business.id,
            });
            const rf = await to.client.uploadOtsarForeign([d]);
            emit({
              type: 'task-account-txns-done',
              sourceId: src.id,
              accountId,
              txnType: 'foreign',
              inserted: rf.inserted,
              skipped: rf.skipped,
            });
            add(to, rf, { accountId, txnType: 'foreign' });
          }

          if (acceptedCreditCardData.length > 0) {
            const ccCount = acceptedCreditCardData.reduce((s, d) => s + d.transactions.length, 0);
            emit({
              type: 'task-month-uploading',
              sourceId: src.id,
              month: 'credit-cards',
              transactionCount: ccCount,
            });
            const parts = groupByDestination(acceptedCreditCardData, d =>
              destinations.of('otsar-hahayal-credit-card', d.card.maskedPan),
            );
            const step = { inserted: 0, skipped: 0 };
            const held = [];
            for (const { destination: to, payload } of parts) {
              const rc = await to.client.uploadOtsarCreditCard(payload);
              add(to, rc);
              step.inserted += rc.inserted;
              step.skipped += rc.skipped;
              held.push({ to, pending: rc.pendingRestatements });
            }
            emit({
              type: 'task-month-uploaded',
              sourceId: src.id,
              month: 'credit-cards',
              ...step,
            });

            // Deals the bank restated were held back (and counted as skipped): the user decides
            // which stored transactions to rewrite. The rest stay as they are, and come back on
            // the next scrape.
            for (const { to, pending } of held) {
              if (pending.length === 0) continue;
              const updateIds = new Set(
                await restatementsGate.ask({
                  sourceId: src.id,
                  emit,
                  ...(parts.length > 1 && { businessName: to.business.name }),
                  restatements: pending.map(({ id, changedFields }) => ({ id, changedFields })),
                }),
              );
              const approved = pending.filter(p => updateIds.has(p.id)).map(p => p.restatement);
              if (approved.length > 0) {
                const ra = await to.client.applyOtsarCreditCardRestatements(approved);
                addChanges(to, ra.changedTransactions ?? []);
              }
            }
          }

          return stored;
        } catch (err) {
          console.error({ err }, '[task] Otsar HaHayal scrape error');
          throw withPartialResult(err, stored);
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

          if (ignored.has(data.accountId)) return stored;
          const to = destinations.of('payoneer', data.accountId);

          emit({
            type: 'task-month-uploading',
            sourceId: src.id,
            month: PAYONEER_PROGRESS_KEY,
            transactionCount: data.items.length,
          });
          if (data.items.length > 0) add(to, await to.client.uploadPayoneer(data));
          emit({
            type: 'task-month-uploaded',
            sourceId: src.id,
            month: PAYONEER_PROGRESS_KEY,
            inserted: stored.inserted,
            skipped: stored.skipped,
          });
          return stored;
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
            const to = destinations.of('leumi', d.accountNumber);
            emit({
              type: 'task-account-txns-uploading',
              sourceId: src.id,
              accountId,
              txnType: 'ils',
              count: d.transactions.length,
              businessId: to.business.id,
            });
            const r = await uploadOrRefused(() => to.client.uploadLeumiIls([d]));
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
              add(to, r, { accountId, txnType: 'ils' });
            }
          }

          for (const d of acceptedForeignData) {
            const accountId = leumiProgressId(d.branchNumber, d.accountNumber);
            const to = destinations.of('leumi', d.accountNumber);
            emit({
              type: 'task-account-txns-uploading',
              sourceId: src.id,
              accountId,
              txnType: 'foreign',
              count: d.activity.transactions.length,
              businessId: to.business.id,
            });
            const r = await uploadOrRefused(() => to.client.uploadLeumiForeign([d]));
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
              add(to, r, { accountId, txnType: 'foreign' });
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
            const step = { inserted: 0, skipped: 0 };
            const refusedBy: string[] = [];
            const parts = groupByDestination(acceptedCreditCardData, d =>
              destinations.of('leumi-credit-card', d.cardLast4),
            );
            for (const { destination: to, payload } of parts) {
              // One call for every card of a business: the server refuses all of them if one
              // isn't set up.
              const r = await uploadOrRefused(() => to.client.uploadLeumiCreditCard(payload));
              if (r instanceof UploadError) {
                refusedBy.push(to.business.name);
                continue;
              }
              step.inserted += r.inserted;
              step.skipped += r.skipped;
              add(to, r);
            }
            emit(
              refusedBy.length > 0
                ? {
                    type: 'task-month-error',
                    sourceId: src.id,
                    month: 'credit-cards',
                    error: `Not uploaded to ${refusedBy.join(' and ')}: a card is not set up there`,
                  }
                : { type: 'task-month-uploaded', sourceId: src.id, month: 'credit-cards', ...step },
            );
          }

          const missing = combineMissingAccounts(notSetUp);
          if (missing.length > 0) {
            // The accounts that are set up were stored before the refused ones fail the task.
            throw accountsNotSetUpError(
              missing.map(m => withLeumiDetails(m, { ilsData, foreignData, creditCardData })),
            );
          }

          return stored;
        } catch (err) {
          console.error({ err }, '[task] Leumi scrape error');
          throw withPartialResult(err, stored);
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

            const destinationOf = ({ bankAccount }: (typeof accountsData)[number]) =>
              destinations.of('poalim', `${bankAccount.branchNumber}-${bankAccount.accountNumber}`);

            for (const accountData of accountsData) {
              const accountId = `${accountData.bankAccount.branchNumber}-${accountData.bankAccount.accountNumber}`;
              const to = destinationOf(accountData);
              const businessId = to.business.id;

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
                  businessId,
                });
                // The rows left out as pending count as skipped, with the first batch
                const uploaded = { inserted: 0, skipped: pendingIlsTxns.length };
                for (const [index, batch] of poalimIlsBatches(filteredIlsPayload).entries()) {
                  const r = await to.client.uploadPoalimIls(batch);
                  const skipped = r.skipped + (index === 0 ? pendingIlsTxns.length : 0);
                  // Batch by batch, so that one that fails does not hide the ones that are stored
                  add(to, { ...r, skipped }, { accountId, txnType: 'ils' });
                  uploaded.inserted += r.inserted;
                  uploaded.skipped += r.skipped;
                }
                emit({
                  type: 'task-account-txns-done',
                  sourceId: src.id,
                  accountId,
                  txnType: 'ils',
                  ...uploaded,
                });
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
                  businessId,
                });
                const rf = await to.client.uploadPoalimForeign(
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
                add(
                  to,
                  { ...rf, skipped: rf.skipped + foreignPendingCount },
                  { accountId, txnType: 'foreign' },
                );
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
                  businessId,
                });
                const rs = await to.client.uploadPoalimSwift(swiftPayload, accountData.bankAccount);
                emit({
                  type: 'task-account-txns-done',
                  sourceId: src.id,
                  accountId,
                  txnType: 'swift',
                  inserted: rs.inserted,
                  skipped: rs.skipped,
                });
                add(to, rs, { accountId, txnType: 'swift' });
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
                  await to.client.uploadPoalimTransferBeneficiaries(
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
                  businessId,
                });
                const rto = await to.client.uploadPoalimTransferOrders(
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
                addChanges(to, rto.changedTransactions ?? [], {
                  accountId,
                  txnType: 'transferOrders',
                });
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
                  businessId,
                });
                const rsec = await to.client.uploadPoalimSecuritiesInfo(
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
                add(to, rsec, { accountId, txnType: 'securitiesInfo' });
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
                    businessId,
                  });
                  try {
                    const rbal = await to.client.uploadPoalimSecurityBalances([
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
                  businessId,
                });
                const rsectxn = await to.client.uploadPoalimSecuritiesTransactions(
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
                add(to, rsectxn, { accountId, txnType: 'securitiesTransactions' });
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
                  businessId,
                });
                const rdep = await to.client.uploadPoalimDepositTaxEvents(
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
                add(to, rdep, { accountId, txnType: 'depositTaxEvents' });
              } else if (creds.options?.fetchDepositsTaxEvents) {
                // Fetched, but nothing to upload (no events in the range, or skipped with a
                // warning): the step still has to end.
                endSkippedStep(accountId, 'depositTaxEvents');
              }
            }

            // Prices are the business's, not an account's: one step for each business the source
            // uploads to, after every account uploaded, so the targets include this scrape's
            // executions. Null unless the source fetches securities.
            if (session.getSecurityPrices) {
              const businesses = groupByDestination(accountsData, destinationOf);
              for (const { destination: to } of businesses) {
                // Throws only when the browser is gone, which fails the task.
                await runPoalimSecurityPrices({
                  sourceId: src.id,
                  ...(businesses.length > 1 && { businessName: to.business.name }),
                  emit,
                  uploadClient: to.client,
                  restatementsGate,
                  getSecurityPrices: session.getSecurityPrices,
                });
              }
            }

            return stored;
          } finally {
            await session.close();
          }
        } catch (err) {
          console.error({ err }, '[task] Poalim scrape error');
          throw withPartialResult(err, stored);
        }
      }

      // Checks what each month read as soon as it is read, so an account that needs the user
      // holds the scrape after the first month rather than failing it after the last.
      const monthGate = (payload: ValidatedPayload) => gate([{ sourceType: src.type, payload }]);

      // Isracard, Amex, Cal and Discount upload each month as soon as it is read and checked,
      // while the next one is read (see upload-stream.ts). Max reads all its months in one call,
      // so it uploads after.
      const stream = createUploadStream(src.id, emit);
      const streamMonth = async (payload: ValidatedPayload, month: string) => {
        const ignored = await monthGate(payload);
        switch (src.type) {
          case 'isracard':
          case 'amex': {
            const { type } = src;
            const parts = splitPayload(
              type,
              payload as IsracardCardsTransactionsList,
              ignored,
              destinations,
            );
            const count = parts.reduce((sum, p) => sum + countIsracardTransactions(p.payload), 0);
            stream.push(
              month,
              count,
              uploadsOf(parts, (client, data) =>
                type === 'isracard' ? client.uploadIsracard([data]) : client.uploadAmex([data]),
              ),
            );
            break;
          }
          case 'discount': {
            const parts = splitPayload(
              'discount',
              payload as DiscountPayload,
              ignored,
              destinations,
            ).map(part => ({ ...part, payload: validatePayload('discount', part.payload) }));
            const count = parts
              .flatMap(p => p.payload)
              .reduce((sum, e) => sum + e.transactions.length, 0);
            stream.push(
              month,
              count,
              uploadsOf(parts, (client, data) => client.uploadDiscount(data)),
            );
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
        const ignored = calCheckedUpFront ? new Set<string>() : await monthGate([entry]);
        const parts = splitPayload('cal', [entry], ignored, destinations);
        if (parts.length === 0) return;
        stream.push(
          entry.month,
          entry.transactions.length,
          uploadsOf(parts, (client, data) => client.uploadCal(data)),
        );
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

      // isracard/amex return one payload per month; other scrapers return a single payload
      let isracardPayloads: (MonthlyIsracardPayload | MonthlyAmexPayload)[] = [];
      let payload: CalPayload | DiscountPayload | MaxPayload = [];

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
              break;
            }
            payload = await scrapeCal(creds, dateFrom, dateTo, emit, headless, onCalMonth);
            break;
          }
          case 'discount': {
            const creds = vault.discountAccounts.find(a => a.id === src.id);
            if (!creds) throw new Error(`Discount account ${src.id} not found in vault`);
            payload = await scrapeDiscount(
              creds,
              dateFrom,
              dateTo,
              emit,
              headless,
              onDiscountMonth,
            );
            break;
          }
          case 'max': {
            const creds = vault.maxAccounts.find(a => a.id === src.id);
            if (!creds) throw new Error(`Max account ${src.id} not found in vault`);
            payload = await scrapeMax(creds, dateFrom, dateTo, emit, headless);
            break;
          }
          default:
            throw new Error(`Unhandled source type: ${src.type}`);
        }

        // Months the scraper returned without handing them over are checked and queued now.
        for (const { month, data } of isracardPayloads) {
          if (!streamedMonths.has(month)) await streamMonth(data, month);
        }
        if (src.type === 'max') {
          // Max reads everything in one call, so this is where it holds for its accounts.
          const accounts = payload as MaxPayload;
          const ignored = await monthGate(accounts);
          for (const account of accounts) {
            if (ignored.has(account.accountNumber)) continue;
            const parts = splitPayload('max', [account], ignored, destinations);
            stream.push(
              account.accountNumber,
              account.txns.length,
              uploadsOf(parts, (client, data) => client.uploadMax(data)),
            );
          }
        } else {
          for (const entry of payload as CalPayload | DiscountPayload) {
            if (streamedMonths.has(entry.month)) continue;
            if (src.type === 'cal') await uploadCalMonth(entry as CalPayload[number]);
            else await streamMonth([entry as DiscountPayload[number]], entry.month);
          }
        }
      } catch (error) {
        // The months already queued finish uploading before the task reports the failure, and
        // the failure carries what they stored. That includes a failed upload, which reaches here
        // when the next month's push rethrows it.
        throw await stream.fail(error);
      }
      return await stream.finish();
    },
  };
}

export async function registerWebSocketRoute(app: FastifyInstance): Promise<void> {
  await app.register(websocketPlugin);

  app.get(
    '/ws',
    {
      websocket: true,
      preValidation: async (_req, reply) => {
        if (isLocked()) {
          await reply.status(401).send({ error: 'vault-locked' });
        }
      },
    },
    (socket: WebSocket, _req) => {
      socket.on('error', err => app.log.error({ err }, '[ws] socket error'));
      send(socket, { type: 'connected' });

      const emit = (msg: ServerMessage) => send(socket, msg);
      let activeOtpManager: OtpManager | null = null;
      let activeAccountsGate: AccountsGate | null = null;
      let activeRestatementsGate: RestatementsGate | null = null;

      socket.on('message', (raw: RawData) => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw.toString());
        } catch {
          app.log.warn('[ws] non-JSON message received');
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

            const { serverUrl } = vault.settings;
            if (!serverUrl || vault.businesses.length === 0) {
              send(socket, { type: 'run-error', message: NOWHERE_TO_UPLOAD });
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
            const destinations = new Destinations(serverUrl);
            const tasks: ScrapeTask[] = sources.map(src =>
              buildTask(
                src,
                vault,
                emit,
                activeOtpManager!,
                activeAccountsGate!,
                activeRestatementsGate!,
                destinations,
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
        // Nobody is left to answer a paused task: end it rather than hold the bank session.
        activeAccountsGate?.cancelAll();
        // Restatements wait on the user too; with nobody to ask, skip them (they come back).
        activeRestatementsGate?.cancelAll();
        app.log.info('[ws] client disconnected');
      });
    },
  );
}
