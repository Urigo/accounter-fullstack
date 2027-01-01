import '@fastify/websocket';
import Fastify, { type FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  HapoalimForeignTransactionsPersonal,
  HapoalimILSTransactions,
} from '@accounter/modern-poalim-scraper';
import type { ValidatedPayload } from '../check-accounts.js';
import type { scrapePoalimSession } from '../scrapers/poalim.js';

// ── Module mocks (must be at top level, before any imports of the modules) ─────

const ACCOUNT_REF = { bankNumber: 12, branchNumber: 600, accountNumber: 123456 };

let capturedIlsPayload: HapoalimILSTransactions | null = null;
let capturedForeignPayload: HapoalimForeignTransactionsPersonal | null = null;
let capturedSecuritiesInfoPayload: unknown = null;
let capturedBalances: unknown[] | null = null;
let balancesUploadError: Error | null = null;
let ilsUploadError: Error | null = null;
/** How many ILS uploads go through before `ilsUploadError`. */
let ilsUploadsBeforeError = 0;
/** The serial numbers in each ILS upload that went through. */
let ilsUploads: number[][] = [];
const priceTargets = vi.fn(async () => [] as unknown[]);

const UPLOAD_RESULT = {
  inserted: 0,
  skipped: 0,
  insertedIds: [],
  insertedTransactions: [],
  changedTransactions: [],
};

vi.mock('../graphql/client.js', () => ({
  createUploadClient: () => ({
    uploadPoalimIls: async (payload: HapoalimILSTransactions) => {
      if (ilsUploadError && ilsUploads.length >= ilsUploadsBeforeError) throw ilsUploadError;
      ilsUploads.push(payload.transactions.map(t => t.serialNumber));
      capturedIlsPayload = payload;
      return { ...UPLOAD_RESULT, inserted: payload.transactions?.length ?? 0 };
    },
    uploadPoalimForeign: async (payload: HapoalimForeignTransactionsPersonal) => {
      capturedForeignPayload = payload;
      const count = payload.balancesAndLimitsDataList.reduce(
        (s, e) => s + e.transactions.length,
        0,
      );
      return { ...UPLOAD_RESULT, inserted: count };
    },
    uploadPoalimSwift: async () => UPLOAD_RESULT,
    uploadPoalimSecuritiesInfo: async (payload: unknown) => {
      capturedSecuritiesInfoPayload = payload;
      return UPLOAD_RESULT;
    },
    uploadPoalimSecurityBalances: async (accounts: unknown[]) => {
      if (balancesUploadError) throw balancesUploadError;
      capturedBalances = accounts;
      return { inserted: 2, updated: 1, unchanged: 4, zeroed: 2 };
    },
    poalimSecurityPriceTargets: () => priceTargets(),
  }),
}));

// scrapePoalim mock: default returns an empty array; overridden per test via scrapePoalimImpl
let scrapePoalimImpl: () => Promise<unknown[]> = async () => [];

const closeSession = vi.fn(async () => undefined);
// What the session offers for prices: null, as for a source that does not fetch securities.
let sessionGetSecurityPrices: unknown = null;

vi.mock('../scrapers/poalim.js', () => ({
  scrapePoalimSession: async (...args: Parameters<typeof scrapePoalimSession>) => {
    // As the real one does: the accounts it lists go through the gate before they are read.
    await args[6]?.([{ sourceType: 'poalim', payload: ACCOUNT_REF as ValidatedPayload }]);
    return {
      accounts: await scrapePoalimImpl(),
      getSecurityPrices: sessionGetSecurityPrices,
      close: closeSession,
    };
  },
}));

vi.mock('../account-discovery.js', () => ({
  registerDiscoveredAccounts: async () => undefined,
}));

vi.mock('../history.js', () => ({
  appendRun: async () => undefined,
  recordSessionRun: () => undefined,
}));

vi.mock('../otp-manager.js', () => ({
  OtpManager: class {
    waitForOtp() {
      return Promise.resolve('');
    }
    submitOtp() {}
  },
  // Read by the task-error wording of any failed task that is not an upload error.
  OtpTimeoutError: class extends Error {},
  OtpCancelledError: class extends Error {},
}));

const STUB_VAULT = {
  poalimAccounts: [{ id: 'src-1', userCode: 'u', password: 'p', options: {} }],
  discountAccounts: [],
  isracardAccounts: [],
  amexAccounts: [],
  calAccounts: [],
  maxAccounts: [],
  otsarHahayalAccounts: [],
  leumiAccounts: [],
  payoneerAccounts: [],
  accountRecords: [
    {
      sourceType: 'poalim',
      sourceId: 'src-1',
      accountNumber: `${ACCOUNT_REF.branchNumber}-${ACCOUNT_REF.accountNumber}`,
      status: 'accepted',
      businessId: BUSINESS.id,
    },
  ],
  businesses: [BUSINESS],
  settings: {
    showBrowser: false,
    concurrentScraping: false,
    serverUrl: 'http://localhost:4000/graphql',
  },
};

vi.mock('../vault-store.js', () => ({
  isLocked: () => false,
  getVault: () => STUB_VAULT,
}));

// ── Import under test (after mocks are registered) ────────────────────────────

import { UploadError } from '../graphql/upload-error.js';
import { registerWebSocketRoute } from '../websocket.js';
import { BUSINESS } from './helpers/business.js';

// ── Payload factories ──────────────────────────────────────────────────────────

function makeIlsPayload(types: Array<'REGULAR' | 'TODAY' | 'FUTURE'>): HapoalimILSTransactions {
  return {
    retrievalTransactionData: ACCOUNT_REF as HapoalimILSTransactions['retrievalTransactionData'],
    transactions: types.map((transactionType, i) => ({
      transactionType,
      activityDescription: `txn-${i}`,
      activityTypeCode: 1,
      eventAmount: 100,
      eventDate: 20240101,
      serialNumber: i + 1,
      currentBalance: 5000,
      referenceNumber: 1000 + i,
    })) as HapoalimILSTransactions['transactions'],
  } as HapoalimILSTransactions;
}

function makeForeignPayload(
  currencyTypes: Array<{ currency: string; types: string[] }>,
): HapoalimForeignTransactionsPersonal {
  return {
    balancesAndLimitsDataList: currencyTypes.map(({ currency, types }) => ({
      currencySwiftCode: currency,
      currencyCode: 1,
      transactions: types.map((transactionType, i) => ({
        transactionType,
        activityDescription: `foreign-txn-${i}`,
        activityTypeCode: 1,
        eventAmount: 50,
        currencySwiftCode: currency,
        currencyRate: 3.7,
        currentBalance: 1000,
        referenceNumber: 2000 + i,
      })),
    })),
  } as unknown as HapoalimForeignTransactionsPersonal;
}

// ── Test infra ─────────────────────────────────────────────────────────────────

function makeClient() {
  const queue: unknown[] = [];
  const waiters: Array<(m: unknown) => void> = [];

  const onMessage = (data: { toString(): string }) => {
    const msg = JSON.parse(data.toString()) as unknown;
    const resolve = waiters.shift();
    if (resolve) resolve(msg);
    else queue.push(msg);
  };

  const next = (ms = 3000): Promise<unknown> => {
    if (queue.length > 0) return Promise.resolve(queue.shift());
    return new Promise((res, rej) => {
      const t = setTimeout(() => {
        const i = waiters.indexOf(res);
        if (i !== -1) waiters.splice(i, 1);
        rej(new Error('timeout waiting for WS message'));
      }, ms);
      waiters.push(m => {
        clearTimeout(t);
        res(m);
      });
    });
  };

  const drain = async (ms = 300): Promise<unknown[]> => {
    const msgs: unknown[] = [];
    while (true) {
      try {
        msgs.push(await next(ms));
      } catch {
        break;
      }
    }
    return msgs;
  };

  return { onMessage, next, drain };
}

async function openSocket(client: ReturnType<typeof makeClient>): Promise<WebSocket> {
  return app.injectWS('/ws', undefined, {
    onInit: (w: WebSocket) => w.on('message', client.onMessage),
  });
}

let app: FastifyInstance;

beforeEach(async () => {
  capturedIlsPayload = null;
  capturedForeignPayload = null;
  capturedSecuritiesInfoPayload = null;
  capturedBalances = null;
  balancesUploadError = null;
  ilsUploadError = null;
  ilsUploadsBeforeError = 0;
  ilsUploads = [];
  sessionGetSecurityPrices = null;
  priceTargets.mockClear();
  closeSession.mockClear();
  app = Fastify({ logger: false });
  await registerWebSocketRoute(app);
  await app.ready();
});

afterEach(async () => {
  await app.close();
});

async function runScrape(
  ilsPayload: HapoalimILSTransactions | null,
  foreignPayload: HapoalimForeignTransactionsPersonal | null,
  accountExtras: Record<string, unknown> = {},
): Promise<unknown[]> {
  scrapePoalimImpl = async () => [
    {
      ils: ilsPayload,
      foreign: foreignPayload,
      swift: null,
      bankAccount: ACCOUNT_REF,
      ...accountExtras,
    },
  ];

  const client = makeClient();
  const ws = await openSocket(client);
  await client.next(); // consume 'connected'
  ws.send(JSON.stringify({ type: 'run-start', sourceIds: ['src-1'] }));
  const msgs = await client.drain();
  ws.close();
  return msgs;
}

// ── Tests ──────────────────────────────────────────────────────────────────────

describe('Poalim pending transaction filter', () => {
  describe('ILS transactions', () => {
    it('does not pass TODAY transactions to the upload client', async () => {
      await runScrape(makeIlsPayload(['REGULAR', 'TODAY']), null);
      expect(capturedIlsPayload?.transactions).toHaveLength(1);
      expect(capturedIlsPayload?.transactions[0].transactionType).toBe('REGULAR');
    });

    it('does not pass FUTURE transactions to the upload client', async () => {
      await runScrape(makeIlsPayload(['REGULAR', 'FUTURE']), null);
      expect(capturedIlsPayload?.transactions).toHaveLength(1);
      expect(capturedIlsPayload?.transactions[0].transactionType).toBe('REGULAR');
    });

    it('counts TODAY and FUTURE as skipped in the task-account-txns-done message', async () => {
      const msgs = await runScrape(makeIlsPayload(['REGULAR', 'TODAY', 'FUTURE']), null);
      const done = msgs.find(
        (m: unknown) =>
          (m as Record<string, unknown>)['type'] === 'task-account-txns-done' &&
          (m as Record<string, unknown>)['txnType'] === 'ils',
      ) as Record<string, unknown> | undefined;
      expect(done).toBeDefined();
      expect(done!['skipped']).toBe(2);
    });

    it('passes all transactions when all are REGULAR', async () => {
      await runScrape(makeIlsPayload(['REGULAR', 'REGULAR']), null);
      expect(capturedIlsPayload?.transactions).toHaveLength(2);
    });

    it('uploads an empty list when all ILS transactions are pending', async () => {
      await runScrape(makeIlsPayload(['TODAY', 'FUTURE']), null);
      expect(capturedIlsPayload?.transactions).toHaveLength(0);
    });
  });

  // The server cannot store more than 1,337 rows of this statement in one upload
  describe('A long ILS statement', () => {
    const thousandAndPending = () =>
      makeIlsPayload(['TODAY', ...Array.from({ length: 1000 }, () => 'REGULAR' as const)]);

    it('is uploaded in batches, every row once, and counted as a whole', async () => {
      const msgs = await runScrape(thousandAndPending(), null);

      expect(ilsUploads.map(rows => rows.length)).toEqual([500, 500]);
      expect(new Set(ilsUploads.flat()).size).toBe(1000);
      expect(msgs).toContainEqual(
        expect.objectContaining({
          type: 'task-account-txns-done',
          txnType: 'ils',
          inserted: 1000,
          skipped: 1,
        }),
      );
      expect(msgs).toContainEqual(
        expect.objectContaining({ type: 'run-complete', totalInserted: 1000, totalSkipped: 1 }),
      );
    });

    it('counts the batches that are stored when a later one fails', async () => {
      ilsUploadError = new UploadError('server down');
      ilsUploadsBeforeError = 1;

      const msgs = await runScrape(thousandAndPending(), null);

      expect(msgs).toContainEqual(expect.objectContaining({ type: 'task-error' }));
      expect(msgs).toContainEqual(
        expect.objectContaining({ type: 'run-complete', totalInserted: 500, errors: 1 }),
      );
    });
  });

  describe('Foreign transactions', () => {
    it('does not pass TODAY foreign transactions to the upload client', async () => {
      await runScrape(null, makeForeignPayload([{ currency: 'USD', types: ['REGULAR', 'TODAY'] }]));
      const usdEntry = capturedForeignPayload?.balancesAndLimitsDataList[0];
      expect(usdEntry?.transactions).toHaveLength(1);
      expect(usdEntry?.transactions[0].transactionType).toBe('REGULAR');
    });

    it('does not pass FUTURE foreign transactions to the upload client', async () => {
      await runScrape(
        null,
        makeForeignPayload([{ currency: 'USD', types: ['REGULAR', 'FUTURE'] }]),
      );
      const usdEntry = capturedForeignPayload?.balancesAndLimitsDataList[0];
      expect(usdEntry?.transactions).toHaveLength(1);
      expect(usdEntry?.transactions[0].transactionType).toBe('REGULAR');
    });

    it('filters pending transactions across multiple currency entries', async () => {
      await runScrape(
        null,
        makeForeignPayload([
          { currency: 'USD', types: ['REGULAR', 'TODAY'] },
          { currency: 'EUR', types: ['FUTURE', 'REGULAR'] },
        ]),
      );
      const [usd, eur] = capturedForeignPayload!.balancesAndLimitsDataList;
      expect(usd.transactions).toHaveLength(1);
      expect(eur.transactions).toHaveLength(1);
    });

    it('counts foreign pending transactions as skipped in the task-account-txns-done message', async () => {
      const msgs = await runScrape(
        null,
        makeForeignPayload([{ currency: 'USD', types: ['REGULAR', 'TODAY', 'FUTURE'] }]),
      );
      const done = msgs.find(
        (m: unknown) =>
          (m as Record<string, unknown>)['type'] === 'task-account-txns-done' &&
          (m as Record<string, unknown>)['txnType'] === 'foreign',
      ) as Record<string, unknown> | undefined;
      expect(done).toBeDefined();
      expect(done!['skipped']).toBe(2);
    });
  });

  describe('Transfer orders', () => {
    // An account that sent nothing abroad has no orders to upload; its step must still end, or the
    // UI keeps the Transfers cell spinning after the run is over
    it('reports the step done for an account without transfer orders', async () => {
      const msgs = await runScrape(makeIlsPayload(['REGULAR']), null);
      const done = msgs.find(
        (m: unknown) =>
          (m as Record<string, unknown>)['type'] === 'task-account-txns-done' &&
          (m as Record<string, unknown>)['txnType'] === 'transferOrders',
      ) as Record<string, unknown> | undefined;
      expect(done).toMatchObject({ inserted: 0, skipped: 0 });
    });
  });

  describe('Securities info', () => {
    const options = STUB_VAULT.poalimAccounts[0]!.options as Record<string, unknown>;
    beforeEach(() => {
      options['fetchSecurities'] = true;
    });
    afterEach(() => {
      delete options['fetchSecurities'];
    });

    // Synthetic: a response whose holdings could not be read still uploads its Meta.
    const SECURITIES_INFO = {
      View: { Meta: { '-AsOfDate': '2026-01-08T18:00:00+02:00', Security: [] }, Account: null },
    };
    const WARNING =
      'Poalim securities info changed shape for account 600-123456; the data still uploads: View.Account: the holdings could not be read';
    const ofType = (msgs: unknown[], type: string) =>
      msgs.filter(
        (m: unknown) =>
          (m as Record<string, unknown>)['type'] === type &&
          (m as Record<string, unknown>)['txnType'] === 'securitiesInfo',
      ) as Array<Record<string, unknown>>;

    it('emits the securities info warning, then still uploads the data', async () => {
      const msgs = await runScrape(null, null, {
        securitiesInfo: SECURITIES_INFO,
        securitiesInfoWarning: WARNING,
      });

      const warnings = ofType(msgs, 'task-account-warning');
      expect(warnings).toEqual([
        expect.objectContaining({ sourceId: 'src-1', txnType: 'securitiesInfo', message: WARNING }),
      ]);
      const done = ofType(msgs, 'task-account-txns-done');
      expect(done).toHaveLength(1);
      expect(msgs.indexOf(warnings[0])).toBeLessThan(msgs.indexOf(done[0]));
      expect(capturedSecuritiesInfoPayload).toEqual(SECURITIES_INFO);
    });

    it('ends the step as done with nothing inserted when the securities info was NOT uploaded', async () => {
      const skipped =
        'Poalim securities info could not be read for account 600-123456 and was NOT uploaded: View.Meta: Invalid input';
      const msgs = await runScrape(makeIlsPayload(['REGULAR']), null, {
        securitiesInfo: null,
        securitiesInfoWarning: skipped,
      });

      expect(ofType(msgs, 'task-account-warning')).toEqual([
        expect.objectContaining({ txnType: 'securitiesInfo', message: skipped }),
      ]);
      expect(ofType(msgs, 'task-account-txns-done')).toEqual([
        expect.objectContaining({ inserted: 0, skipped: 0 }),
      ]);
      expect(capturedSecuritiesInfoPayload).toBeNull();
      // The bank transactions still upload.
      expect(capturedIlsPayload?.transactions).toHaveLength(1);
    });

    it('ends the step as done with nothing inserted for an empty response', async () => {
      const msgs = await runScrape(makeIlsPayload(['REGULAR']), null, { securitiesInfo: null });

      expect(ofType(msgs, 'task-account-warning')).toEqual([]);
      expect(ofType(msgs, 'task-account-txns-done')).toEqual([
        expect.objectContaining({ inserted: 0, skipped: 0 }),
      ]);
      expect(capturedSecuritiesInfoPayload).toBeNull();
    });

    it('has no securities info step for an account that does not fetch securities', async () => {
      delete options['fetchSecurities'];
      const msgs = await runScrape(makeIlsPayload(['REGULAR']), null, { securitiesInfo: null });

      expect(ofType(msgs, 'task-account-txns-done')).toEqual([]);
    });

    it('emits no warning for valid securities info', async () => {
      const msgs = await runScrape(null, null, { securitiesInfo: SECURITIES_INFO });

      expect(ofType(msgs, 'task-account-warning')).toEqual([]);
      expect(ofType(msgs, 'task-account-txns-done')).toHaveLength(1);
    });
  });

  describe('ILS warnings', () => {
    const ofType = (msgs: unknown[], type: string) =>
      msgs.filter(
        (m: unknown) =>
          (m as Record<string, unknown>)['type'] === type &&
          (m as Record<string, unknown>)['txnType'] === 'ils',
      ) as Array<Record<string, unknown>>;

    it('emits the ILS warning, then still uploads the statement', async () => {
      const warning = 'Poalim account list changed shape; the accounts that could be read were scraped: [0].newField: unrecognized key';
      const msgs = await runScrape(makeIlsPayload(['REGULAR']), null, { ilsWarning: warning });

      const warnings = ofType(msgs, 'task-account-warning');
      expect(warnings).toEqual([
        expect.objectContaining({ sourceId: 'src-1', txnType: 'ils', message: warning }),
      ]);
      const done = ofType(msgs, 'task-account-txns-done');
      expect(done).toEqual([expect.objectContaining({ inserted: 1 })]);
      expect(msgs.indexOf(warnings[0])).toBeLessThan(msgs.indexOf(done[0]));
      expect(capturedIlsPayload?.transactions).toHaveLength(1);
    });

    it('ends the ILS step, after its warning, when there is no statement to upload', async () => {
      const warning = 'The Poalim ILS transactions were NOT uploaded';
      const msgs = await runScrape(null, null, { ilsWarning: warning });

      const warnings = ofType(msgs, 'task-account-warning');
      const done = ofType(msgs, 'task-account-txns-done');
      expect(done).toEqual([expect.objectContaining({ inserted: 0, skipped: 0 })]);
      expect(msgs.indexOf(warnings[0])).toBeLessThan(msgs.indexOf(done[0]));
      expect(capturedIlsPayload).toBeNull();
    });

    it('ends the ILS step, with no warning, when there is neither a statement nor a warning', async () => {
      const msgs = await runScrape(null, null);

      expect(ofType(msgs, 'task-account-warning')).toEqual([]);
      expect(ofType(msgs, 'task-account-txns-done')).toEqual([
        expect.objectContaining({ inserted: 0, skipped: 0 }),
      ]);
    });
  });

  it.each(['foreign', 'swift'])(
    'ends the %s step, with no warning, when there is neither a payload nor a warning',
    async txnType => {
      const msgs = await runScrape(null, null);
      const ofTxnType = (type: string) =>
        msgs.filter(
          (m: unknown) =>
            (m as Record<string, unknown>)['type'] === type &&
            (m as Record<string, unknown>)['txnType'] === txnType,
        );

      expect(ofTxnType('task-account-warning')).toEqual([]);
      expect(ofTxnType('task-account-txns-done')).toEqual([
        expect.objectContaining({ inserted: 0, skipped: 0 }),
      ]);
    },
  );

  describe('Foreign warnings', () => {
    it('ends the foreign step, after its warning, when the statement was not uploaded', async () => {
      const warning = 'Poalim foreign transactions for account 600-123456 were NOT uploaded';
      const msgs = await runScrape(null, null, { foreignWarning: warning });
      const ofType = (type: string) =>
        msgs.filter(
          (m: unknown) =>
            (m as Record<string, unknown>)['type'] === type &&
            (m as Record<string, unknown>)['txnType'] === 'foreign',
        );

      const [warned] = ofType('task-account-warning');
      const done = ofType('task-account-txns-done');
      expect(warned).toMatchObject({ message: warning });
      expect(done).toEqual([expect.objectContaining({ inserted: 0, skipped: 0 })]);
      expect(msgs.indexOf(warned)).toBeLessThan(msgs.indexOf(done[0]));
      expect(capturedForeignPayload).toBeNull();
    });
  });

  describe('SWIFT warnings', () => {
    it('ends the SWIFT step, after its warning, when the list was not uploaded', async () => {
      const warning = 'Poalim SWIFT transactions for account 600-123456 were NOT uploaded';
      const msgs = await runScrape(null, null, { swiftWarning: warning });
      const ofType = (type: string) =>
        msgs.filter(
          (m: unknown) =>
            (m as Record<string, unknown>)['type'] === type &&
            (m as Record<string, unknown>)['txnType'] === 'swift',
        );

      const [warned] = ofType('task-account-warning');
      const done = ofType('task-account-txns-done');
      expect(warned).toMatchObject({ message: warning });
      expect(done).toEqual([expect.objectContaining({ inserted: 0, skipped: 0 })]);
      expect(msgs.indexOf(warned)).toBeLessThan(msgs.indexOf(done[0]));
    });
  });

  describe('Deposits tax events', () => {
    const options = STUB_VAULT.poalimAccounts[0]!.options as Record<string, unknown>;
    beforeEach(() => {
      options['fetchDepositsTaxEvents'] = true;
    });
    afterEach(() => {
      delete options['fetchDepositsTaxEvents'];
    });

    const ofType = (msgs: unknown[], type: string) =>
      msgs.filter(
        (m: unknown) =>
          (m as Record<string, unknown>)['type'] === type &&
          (m as Record<string, unknown>)['txnType'] === 'depositTaxEvents',
      );

    it('ends the step, after its warning, when nothing was uploaded', async () => {
      const warning = 'Poalim deposits tax events for account 600-123456 were NOT uploaded';
      const msgs = await runScrape(null, null, { depositTaxEventsWarning: warning });

      const [warned] = ofType(msgs, 'task-account-warning');
      const done = ofType(msgs, 'task-account-txns-done');
      expect(warned).toMatchObject({ message: warning });
      expect(done).toEqual([expect.objectContaining({ inserted: 0, skipped: 0 })]);
      expect(msgs.indexOf(warned)).toBeLessThan(msgs.indexOf(done[0]));
    });

    it('ends the step with no warning when there was nothing in the range', async () => {
      const msgs = await runScrape(null, null);

      expect(ofType(msgs, 'task-account-warning')).toEqual([]);
      expect(ofType(msgs, 'task-account-txns-done')).toEqual([
        expect.objectContaining({ inserted: 0, skipped: 0 }),
      ]);
    });

    it('has no step for an account that does not fetch deposits tax events', async () => {
      delete options['fetchDepositsTaxEvents'];
      const msgs = await runScrape(null, null);

      expect(ofType(msgs, 'task-account-txns-done')).toEqual([]);
    });
  });

  describe('Securities transactions', () => {
    const options = STUB_VAULT.poalimAccounts[0]!.options as Record<string, unknown>;
    beforeEach(() => {
      options['fetchSecurities'] = true;
    });
    afterEach(() => {
      delete options['fetchSecurities'];
    });

    const ofType = (msgs: unknown[], type: string) =>
      msgs.filter(
        (m: unknown) =>
          (m as Record<string, unknown>)['type'] === type &&
          (m as Record<string, unknown>)['txnType'] === 'securitiesTransactions',
      ) as Array<Record<string, unknown>>;

    it('ends the step, after its warning, when the executions were skipped', async () => {
      const skipped =
        'Poalim securities transactions could not be fetched for account 600-123456 and were NOT uploaded: mytrade did not start';
      const msgs = await runScrape(makeIlsPayload(['REGULAR']), null, {
        securitiesTransactions: null,
        securitiesTransactionsWarning: skipped,
      });

      const warnings = ofType(msgs, 'task-account-warning');
      const done = ofType(msgs, 'task-account-txns-done');
      expect(warnings).toEqual([expect.objectContaining({ message: skipped })]);
      expect(done).toEqual([expect.objectContaining({ inserted: 0, skipped: 0 })]);
      expect(msgs.indexOf(warnings[0])).toBeLessThan(msgs.indexOf(done[0]));
      // The bank transactions still upload.
      expect(capturedIlsPayload?.transactions).toHaveLength(1);
    });

    it('ends the step with no warning when there was nothing in the range', async () => {
      const msgs = await runScrape(null, null, { securitiesTransactions: null });

      expect(ofType(msgs, 'task-account-warning')).toEqual([]);
      expect(ofType(msgs, 'task-account-txns-done')).toEqual([
        expect.objectContaining({ inserted: 0, skipped: 0 }),
      ]);
    });

    it('has no step for an account that does not fetch securities', async () => {
      delete options['fetchSecurities'];
      const msgs = await runScrape(null, null, { securitiesTransactions: null });

      expect(ofType(msgs, 'task-account-txns-done')).toEqual([]);
    });
  });

  describe('Holdings snapshot', () => {
    // Invented account figures.
    const SNAPSHOT = {
      ...ACCOUNT_REF,
      scrapedAt: '2026-03-04T10:15:00.000Z',
      balances: [{ securityKey: '99000001', units: 10 }],
    };
    const ofType = (msgs: unknown[], type: string) =>
      msgs.filter(
        (m: unknown) =>
          (m as Record<string, unknown>)['type'] === type &&
          (m as Record<string, unknown>)['txnType'] === 'securityBalances',
      ) as Array<Record<string, unknown>>;

    it('uploads the snapshot and ends the step with its counts, zeroed holdings as written', async () => {
      const msgs = await runScrape(null, null, { securityBalances: { snapshot: SNAPSHOT } });
      expect(capturedBalances).toEqual([SNAPSHOT]);
      expect(ofType(msgs, 'task-account-txns-done')).toEqual([
        expect.objectContaining({ inserted: 5, skipped: 4 }),
      ]);
    });

    it('uploads nothing for unreadable holdings, warns, and still ends the step', async () => {
      const warning = 'Holdings snapshot NOT uploaded for account 600-123456: unreadable';
      const msgs = await runScrape(null, null, {
        securityBalances: { snapshot: null, warning },
      });
      expect(capturedBalances).toBeNull();
      expect(ofType(msgs, 'task-account-warning')).toEqual([
        expect.objectContaining({ message: warning }),
      ]);
      expect(ofType(msgs, 'task-account-txns-done')).toEqual([
        expect.objectContaining({ inserted: 0, skipped: 0 }),
      ]);
    });

    it('turns a refused upload into a warning and goes on', async () => {
      balancesUploadError = new Error('refused');
      const msgs = await runScrape(null, null, { securityBalances: { snapshot: SNAPSHOT } });
      expect(ofType(msgs, 'task-account-warning')).toEqual([
        expect.objectContaining({ message: 'Holdings snapshot NOT uploaded: refused' }),
      ]);
      expect(ofType(msgs, 'task-account-txns-done')).toHaveLength(1);
      expect(msgs).toContainEqual(expect.objectContaining({ type: 'task-done' }));
    });
  });

  describe('Bank session and price step', () => {
    it('closes the bank session once the uploads are done', async () => {
      await runScrape(makeIlsPayload(['REGULAR']), null);
      expect(closeSession).toHaveBeenCalledOnce();
    });

    it('closes the bank session when an upload throws', async () => {
      ilsUploadError = new UploadError('server down');
      const msgs = await runScrape(makeIlsPayload(['REGULAR']), null);
      expect(msgs).toContainEqual(expect.objectContaining({ type: 'task-error' }));
      expect(closeSession).toHaveBeenCalledOnce();
    });

    it('runs no price step for a source that does not fetch securities', async () => {
      await runScrape(makeIlsPayload(['REGULAR']), null);
      expect(priceTargets).not.toHaveBeenCalled();
    });

    it('runs the price step after the accounts, then closes the session', async () => {
      sessionGetSecurityPrices = vi.fn();
      const msgs = await runScrape(makeIlsPayload(['REGULAR']), null);
      expect(priceTargets).toHaveBeenCalledOnce();
      const priceDone = msgs.findIndex(
        m =>
          (m as Record<string, unknown>)['type'] === 'task-month-uploaded' &&
          (m as Record<string, unknown>)['month'] === 'security prices',
      );
      const ilsDone = msgs.findIndex(
        m =>
          (m as Record<string, unknown>)['type'] === 'task-account-txns-done' &&
          (m as Record<string, unknown>)['txnType'] === 'ils',
      );
      expect(ilsDone).toBeGreaterThan(-1);
      expect(priceDone).toBeGreaterThan(ilsDone);
      expect(closeSession).toHaveBeenCalledOnce();
    });

    it('fails the task on a closed browser in the price step, keeping the uploads already made', async () => {
      priceTargets.mockResolvedValueOnce([{ securityKey: '99000001', fetchFrom: '2026-01-01' }]);
      sessionGetSecurityPrices = vi.fn(async () => {
        throw Object.assign(new Error('Target page, context or browser has been closed'), {
          name: 'TargetClosedError',
        });
      });
      const msgs = await runScrape(makeIlsPayload(['REGULAR']), null);
      expect(msgs).toContainEqual(
        expect.objectContaining({
          type: 'task-error',
          sourceId: 'src-1',
          message: 'The browser closed before the scrape finished. Try again.',
        }),
      );
      expect(msgs).toContainEqual(
        expect.objectContaining({ type: 'run-complete', totalInserted: 1, errors: 1 }),
      );
      expect(closeSession).toHaveBeenCalledOnce();
    });
  });
});
