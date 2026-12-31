import '@fastify/websocket'; // type augmentation for app.injectWS
import Fastify, { type FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MissingAccountReason, ServerMessage } from '../../shared/ws-protocol.js';
import { UploadError } from '../graphql/upload-error.js';
import { registerWebSocketRoute } from '../websocket.js';
import { BUSINESS } from './helpers/business.js';

/**
 * A Leumi run in which the Accounter server refuses some accounts as not set up: the scraper
 * still uploads the accounts that are, then fails the task once, listing every missing account
 * with what the scrape knows about it.
 */

const BUSINESS_ID = '00000000-0000-4000-8000-000000000001';

const { uploadClient, scrapeLeumiMock } = vi.hoisted(() => ({
  uploadClient: {
    uploadLeumiIls: vi.fn(),
    uploadLeumiForeign: vi.fn(),
    uploadLeumiCreditCard: vi.fn(),
  },
  scrapeLeumiMock: vi.fn(),
}));

const record = (accountNumber: string, sourceType: 'leumi' | 'leumi-credit-card') => ({
  id: `rec-${accountNumber}`,
  sourceId: 'leumi-1',
  sourceType,
  accountNumber,
  status: 'accepted' as const,
  businessId: BUSINESS.id,
});

const STUB_VAULT = {
  poalimAccounts: [],
  discountAccounts: [],
  isracardAccounts: [],
  amexAccounts: [],
  calAccounts: [],
  maxAccounts: [],
  otsarHahayalAccounts: [],
  payoneerAccounts: [],
  leumiAccounts: [{ id: 'leumi-1', username: 'u', password: 'p' }],
  accountRecords: [
    record('111', 'leumi'),
    record('222', 'leumi'),
    record('333', 'leumi'),
    record('1111', 'leumi-credit-card'),
    record('3333', 'leumi-credit-card'),
  ],
  businesses: [BUSINESS],
  settings: {
    showBrowser: false,
    concurrentScraping: false,
    persistHistory: false,
    historyFilePath: './runs.json',
    serverUrl: 'http://accounter.test/graphql',
  },
};

vi.mock('../history.js', () => ({
  appendRun: vi.fn(async () => undefined),
  recordSessionRun: vi.fn(),
}));
vi.mock('../vault-store.js', () => ({ isLocked: () => false, getVault: () => STUB_VAULT }));
vi.mock('../account-discovery.js', () => ({ registerDiscoveredAccounts: vi.fn(async () => {}) }));
vi.mock('../graphql/client.js', () => ({ createUploadClient: () => uploadClient }));
vi.mock('../scrapers/leumi.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../scrapers/leumi.js')>()),
  scrapeLeumi: scrapeLeumiMock,
}));

const ok = (inserted: number) => ({
  inserted,
  skipped: 0,
  insertedIds: [],
  insertedTransactions: [],
  changedTransactions: [],
});

/** What the server answers for numbers that aren't set up, as the upload client turns it. */
const notSetUp = (
  accountType: 'BANK_ACCOUNT' | 'CREDIT_CARD',
  numbers: string[],
  reason: MissingAccountReason = 'NOT_SET_UP',
) =>
  new UploadError('not set up', 'Code: ACCOUNT_NOT_SET_UP', {
    missingAccounts: [
      {
        businessId: BUSINESS_ID,
        businessName: BUSINESS.name,
        accounts: numbers.map(number => ({
          type: accountType,
          number,
          bankNumber: accountType === 'BANK_ACCOUNT' ? 10 : null,
          branchNumber: null,
          currencies: [],
          suggestedName: `Account ${number}`,
          reason,
        })),
      },
    ],
  });

let app: FastifyInstance;

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  scrapeLeumiMock.mockResolvedValue({
    ilsData: [
      { accountNumber: '111', branchNumber: 800, transactions: [{}] },
      { accountNumber: '222', branchNumber: 801, transactions: [{}, {}] },
    ],
    foreignData: [
      {
        accountNumber: '333',
        branchNumber: null,
        activity: { currency: 'USD', transactions: [{}] },
      },
    ],
    creditCardData: [
      {
        cardLast4: '1111',
        relatedAccountNumber: '111',
        transactions: [{ chargeCurrency: 'ILS' }],
      },
      {
        cardLast4: '3333',
        relatedAccountNumber: '111',
        transactions: [{ chargeCurrency: 'USD' }, { chargeCurrency: 'ILS' }],
      },
    ],
  });
  uploadClient.uploadLeumiIls.mockReset();
  uploadClient.uploadLeumiForeign.mockReset();
  uploadClient.uploadLeumiCreditCard.mockReset();
  uploadClient.uploadLeumiIls.mockImplementation(async ([d]: [{ accountNumber: string }]) => {
    if (d.accountNumber === '222') throw notSetUp('BANK_ACCOUNT', ['222']);
    return ok(1);
  });
  uploadClient.uploadLeumiForeign.mockRejectedValue(notSetUp('BANK_ACCOUNT', ['333']));
  uploadClient.uploadLeumiCreditCard.mockRejectedValue(notSetUp('CREDIT_CARD', ['3333']));

  app = Fastify({ logger: false });
  await registerWebSocketRoute(app);
  await app.ready();
});

afterEach(async () => {
  await app.close();
  vi.restoreAllMocks();
});

/** Runs the Leumi source and returns every message the run sent, up to `run-complete`. */
async function runLeumi(): Promise<ServerMessage[]> {
  const messages: ServerMessage[] = [];
  let ws: WebSocket | undefined;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('run did not complete')), 5000);
    void app
      .injectWS('/ws', undefined, {
        onInit: (socket: WebSocket) =>
          socket.on('message', data => {
            const msg = JSON.parse(data.toString()) as ServerMessage;
            messages.push(msg);
            if (msg.type === 'run-complete' || msg.type === 'run-error') {
              clearTimeout(timer);
              resolve();
            }
          }),
      })
      .then(socket => {
        ws = socket;
        socket.send(JSON.stringify({ type: 'run-start', sourceIds: ['leumi-1'] }));
      }, reject);
  });
  ws?.close();
  return messages;
}

describe('Leumi run with accounts that are not set up in Accounter', () => {
  it('still uploads the accounts that are set up', async () => {
    await runLeumi();

    expect(uploadClient.uploadLeumiIls).toHaveBeenCalledTimes(2);
    expect(uploadClient.uploadLeumiForeign).toHaveBeenCalledTimes(1);
    expect(uploadClient.uploadLeumiCreditCard).toHaveBeenCalledTimes(1);
  });

  it('counts the rows the set-up accounts stored towards the run', async () => {
    const messages = await runLeumi();

    expect(messages.find(m => m.type === 'task-error')).toBeDefined();
    // Account 111's ILS upload went through; 222, 333 and the cards were refused.
    expect(messages.find(m => m.type === 'run-complete')).toMatchObject({
      totalInserted: 1,
      errors: 1,
    });
  });

  it('fails the task once, listing every missing account with what the scrape knows', async () => {
    const messages = await runLeumi();

    const errors = messages.filter(m => m.type === 'task-error');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      sourceId: 'leumi-1',
      message: '3 accounts are not set up in Accounter for Example Ltd. Create them in Accounter, then run this source again.',
      missingAccounts: [
        {
          businessId: BUSINESS_ID,
          accounts: [
            {
              type: 'BANK_ACCOUNT',
              number: '222',
              bankNumber: 10,
              branchNumber: 801,
              currencies: ['ILS'],
              suggestedName: 'Leumi 222',
              reason: 'NOT_SET_UP',
            },
            {
              type: 'BANK_ACCOUNT',
              number: '333',
              bankNumber: 10,
              branchNumber: null,
              currencies: ['USD'],
              suggestedName: 'Leumi 333',
              reason: 'NOT_SET_UP',
            },
            {
              type: 'CREDIT_CARD',
              number: '3333',
              bankNumber: null,
              branchNumber: null,
              currencies: ['ILS', 'USD'],
              suggestedName: 'Leumi card 3333',
              reason: 'NOT_SET_UP',
            },
          ],
        },
      ],
    });
  });

  it('marks each refused account on its step', async () => {
    const messages = await runLeumi();

    expect(messages).toContainEqual({
      type: 'task-account-txns-done',
      sourceId: 'leumi-1',
      accountId: '800-111',
      txnType: 'ils',
      inserted: 1,
      skipped: 0,
    });
    expect(messages).toContainEqual({
      type: 'task-account-warning',
      sourceId: 'leumi-1',
      accountId: '801-222',
      txnType: 'ils',
      message: 'Not set up in Accounter: nothing uploaded',
    });
    expect(messages).toContainEqual({
      type: 'task-account-warning',
      sourceId: 'leumi-1',
      accountId: '333',
      txnType: 'foreign',
      message: 'Not set up in Accounter: nothing uploaded',
    });
    expect(messages).toContainEqual({
      type: 'task-month-error',
      sourceId: 'leumi-1',
      month: 'credit-cards',
      error: 'Not uploaded to Example Ltd: a card is not set up there',
    });
  });

  it('tells an account with the wrong bank details apart from one that is missing', async () => {
    uploadClient.uploadLeumiIls.mockImplementation(async ([d]: [{ accountNumber: string }]) => {
      if (d.accountNumber === '222') throw notSetUp('BANK_ACCOUNT', ['222'], 'NO_BANK_DETAILS');
      return ok(1);
    });
    uploadClient.uploadLeumiForeign.mockResolvedValue(ok(1));
    uploadClient.uploadLeumiCreditCard.mockResolvedValue(ok(2));

    const messages = await runLeumi();

    expect(messages).toContainEqual({
      type: 'task-account-warning',
      sourceId: 'leumi-1',
      accountId: '801-222',
      txnType: 'ils',
      message: "Bank details in Accounter don't match: nothing uploaded",
    });
    expect(messages.find(m => m.type === 'task-error')).toMatchObject({
      message:
        '1 account is set up in Accounter without matching bank details. Correct its bank details in Accounter, then run this source again.',
      missingAccounts: [{ accounts: [{ number: '222', reason: 'NO_BANK_DETAILS' }] }],
    });
  });

  it('still fails on any other upload error', async () => {
    uploadClient.uploadLeumiIls.mockRejectedValue(new UploadError('server down'));

    const messages = await runLeumi();

    expect(messages.filter(m => m.type === 'task-error')).toEqual([
      expect.objectContaining({ message: 'server down' }),
    ]);
    expect(messages.find(m => m.type === 'task-error')).not.toHaveProperty('missingAccounts');
    expect(uploadClient.uploadLeumiForeign).not.toHaveBeenCalled();
  });
});
