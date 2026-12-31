import '@fastify/websocket'; // type augmentation for app.injectWS
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SourceType } from '../../shared/source-types.js';
import type { ScraperUploadResult } from '../graphql/client.js';
import { UploadError } from '../graphql/upload-error.js';
import type { LeumiGate } from '../scrapers/leumi.js';
import type { scrapePoalimSession } from '../scrapers/poalim.js';
import type { AccountRecord, Business } from '../vault.js';
import { registerWebSocketRoute } from '../websocket.js';
import { makeIsracardPayload } from './fixtures/isracard.js';
import { makeMaxAccount } from './fixtures/max.js';
import { startRun } from './helpers/ws-run.js';

/**
 * Runs whose accounts belong to different businesses in Accounter. A key uploads into one
 * business's books, so what these check is which key each account's data goes up with.
 */

type Upload = { key: string; method: string; data: unknown };

const mocks = vi.hoisted(() => ({
  uploads: [] as Upload[],
  answer: vi.fn<(upload: Upload) => unknown>(),
  scrapePoalim: vi.fn(),
  scrapeIsracard: vi.fn(),
  scrapeMax: vi.fn(),
  scrapeLeumi: vi.fn(),
  scrapeOtsar: vi.fn(),
}));
const { uploads, answer } = mocks;

const EXAMPLE: Business = { id: 'biz-1', name: 'Example Ltd', apiKey: 'key-1' };
const SECOND: Business = { id: 'biz-2', name: 'Second Ltd', apiKey: 'key-2' };

const account = (
  sourceType: SourceType,
  accountNumber: string,
  business?: Business,
): AccountRecord => ({
  id: `rec-${accountNumber}`,
  sourceId: 'src-1',
  sourceType,
  accountNumber,
  status: 'accepted',
  ...(business && { businessId: business.id }),
});

const login = { id: 'src-1', userCode: 'u', idNumber: '1', username: 'u', password: 'p' };
const vault = {
  poalimAccounts: [] as object[],
  discountAccounts: [],
  isracardAccounts: [] as object[],
  amexAccounts: [],
  calAccounts: [],
  maxAccounts: [] as object[],
  otsarHahayalAccounts: [] as object[],
  leumiAccounts: [] as object[],
  payoneerAccounts: [],
  accountRecords: [] as AccountRecord[],
  businesses: [EXAMPLE, SECOND],
  settings: {
    showBrowser: false,
    concurrentScraping: false,
    persistHistory: false,
    historyFilePath: './runs.json',
    serverUrl: 'http://accounter.test/graphql',
  },
};
type Login =
  | 'poalimAccounts'
  | 'isracardAccounts'
  | 'maxAccounts'
  | 'otsarHahayalAccounts'
  | 'leumiAccounts';

vi.mock('../history.js', () => ({
  appendRun: vi.fn(async () => undefined),
  recordSessionRun: vi.fn(),
}));
vi.mock('../vault-store.js', () => ({ isLocked: () => false, getVault: () => vault }));
vi.mock('../account-discovery.js', () => ({ registerDiscoveredAccounts: vi.fn(async () => {}) }));
vi.mock('../graphql/client.js', () => ({
  // A client for one key: whatever it is asked to upload is noted with that key.
  createUploadClient: (_serverUrl: string, key: string) =>
    new Proxy(
      {},
      {
        get: (_target, method: string) => async (data: unknown) => {
          const upload = { key, method, data };
          mocks.uploads.push(upload);
          return mocks.answer(upload);
        },
      },
    ),
}));
vi.mock('../scrapers/poalim.js', () => ({ scrapePoalimSession: mocks.scrapePoalim }));
vi.mock('../scrapers/isracard.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../scrapers/isracard.js')>()),
  scrapeIsracard: mocks.scrapeIsracard,
}));
vi.mock('../scrapers/max.js', () => ({ scrapeMax: mocks.scrapeMax }));
vi.mock('../scrapers/otsar-hahayal.js', () => ({ scrapeOtsarHahayal: mocks.scrapeOtsar }));
vi.mock('../scrapers/leumi.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../scrapers/leumi.js')>()),
  scrapeLeumi: mocks.scrapeLeumi,
}));

/** An upload that stored one row, named after the key that uploaded it. */
const stored = ({ key }: Upload): ScraperUploadResult => ({
  inserted: 1,
  skipped: 0,
  insertedIds: [`new-${key}`],
  insertedTransactions: [
    { id: `new-${key}`, date: null, description: null, amount: null, account: null, chargeId: null },
  ],
  changedTransactions: [],
});

/** The uploads as "key method", in the order they were made. */
const uploaded = () => uploads.map(u => `${u.key} ${u.method}`);

let app: FastifyInstance;

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  uploads.length = 0;
  answer.mockReset();
  answer.mockImplementation(stored);
  vault.businesses = [EXAMPLE, SECOND];
  for (const key of Object.keys(vault)) {
    if (key.endsWith('Accounts')) vault[key as Login] = [];
  }
  app = Fastify({ logger: false });
  await registerWebSocketRoute(app);
  await app.ready();
});

afterEach(async () => {
  await app.close();
  vi.restoreAllMocks();
});

const start = (logins: Login, ...accountRecords: AccountRecord[]) => {
  vault[logins] = [login];
  vault.accountRecords = accountRecords;
  return startRun(app, ['src-1']);
};

describe('two bank accounts under one login', () => {
  const ref = (accountNumber: number) => ({ bankNumber: 12, branchNumber: 600, accountNumber });
  const statement = (accountNumber: number) => ({
    bankAccount: ref(accountNumber),
    ils: { transactions: [], retrievalTransactionData: ref(accountNumber) },
    foreign: null,
    swift: null,
  });

  beforeEach(() => {
    mocks.scrapePoalim.mockReset();
    mocks.scrapePoalim.mockImplementation(
      async (...args: Parameters<typeof scrapePoalimSession>) => {
        const accounts = [statement(111), statement(222)];
        const ignored = await args[6]!(
          accounts.map(a => ({
            sourceType: 'poalim',
            payload: a.bankAccount as unknown as Parameters<
              NonNullable<(typeof args)[6]>
            >[0][number]['payload'],
          })),
        );
        return {
          accounts: accounts.filter(a => !ignored.has(`600-${a.bankAccount.accountNumber}`)),
          getSecurityPrices: vi.fn(),
          close: vi.fn(),
        };
      },
    );
    answer.mockImplementation(upload =>
      upload.method === 'poalimSecurityPriceTargets' ? [] : stored(upload),
    );
  });

  it('go up with the key of the business each belongs to', async () => {
    const run = await start(
      'poalimAccounts',
      account('poalim', '600-111', EXAMPLE),
      account('poalim', '600-222', SECOND),
    );
    const done = await run.next('task-done');
    run.close();

    expect(uploads.filter(u => u.method === 'uploadPoalimIls')).toMatchObject([
      { key: 'key-1', data: { retrievalTransactionData: { accountNumber: 111 } } },
      { key: 'key-2', data: { retrievalTransactionData: { accountNumber: 222 } } },
    ]);
    expect(done).toMatchObject({
      inserted: 2,
      businesses: [
        { id: 'biz-1', name: 'Example Ltd', inserted: 1, skipped: 0 },
        { id: 'biz-2', name: 'Second Ltd', inserted: 1, skipped: 0 },
      ],
    });
    // Each row tells where it went, and which account and kind of data it came from.
    expect(done.insertedTransactions).toMatchObject([
      { id: 'new-key-1', businessId: 'biz-1', accountId: '600-111', txnType: 'ils' },
      { id: 'new-key-2', businessId: 'biz-2', accountId: '600-222', txnType: 'ils' },
    ]);
    expect(
      run.messages.flatMap(m =>
        m.type === 'task-account-txns-uploading' ? [[m.accountId, m.businessId]] : [],
      ),
    ).toEqual([
      ['600-111', 'biz-1'],
      ['600-222', 'biz-2'],
    ]);
    // Prices are the business's: each one is asked about its own securities.
    expect(uploaded().filter(u => u.endsWith('Targets'))).toEqual([
      'key-1 poalimSecurityPriceTargets',
      'key-2 poalimSecurityPriceTargets',
    ]);
  });

  it('wait for the user when one has no business, then go where the user says', async () => {
    const mine = account('poalim', '600-111', EXAMPLE);
    const run = await start('poalimAccounts', mine, account('poalim', '600-222'));
    const pending = await run.next('task-accounts-pending');
    expect(pending.unknownAccounts).toEqual(['600-222']);
    expect(uploads).toEqual([]);

    vault.accountRecords = [mine, account('poalim', '600-222', SECOND)];
    run.send({ type: 'accounts-recheck', sourceId: 'src-1' });
    await run.next('task-done');
    run.close();
    expect(uploaded().filter(u => u.endsWith('Ils'))).toEqual([
      'key-1 uploadPoalimIls',
      'key-2 uploadPoalimIls',
    ]);
  });

  it('wait for the user when the business one went to was removed from the vault', async () => {
    vault.businesses = [EXAMPLE];
    const run = await start(
      'poalimAccounts',
      account('poalim', '600-111', EXAMPLE),
      account('poalim', '600-222', SECOND),
    );
    const pending = await run.next('task-accounts-pending');
    run.send({ type: 'accounts-cancel', sourceId: 'src-1' });
    await run.next('run-complete');
    run.close();

    // Not sent to the only business left, which has nothing to do with it.
    expect(pending.unknownAccounts).toEqual(['600-222']);
    expect(uploads).toEqual([]);
  });

  it('keep what the first business stored when the second one refuses', async () => {
    answer.mockImplementation(upload => {
      if (upload.key === 'key-2') throw new UploadError('the key was revoked');
      return stored(upload);
    });
    const run = await start(
      'poalimAccounts',
      account('poalim', '600-111', EXAMPLE),
      account('poalim', '600-222', SECOND),
    );
    const error = await run.next('task-error');
    const partial = await run.next('task-partial');
    const complete = await run.next('run-complete');
    run.close();
    expect(error.message).toBe('the key was revoked');
    expect(partial).toMatchObject({
      inserted: 1,
      insertedTransactions: [{ id: 'new-key-1', businessId: 'biz-1', accountId: '600-111' }],
    });
    expect(complete).toMatchObject({ totalInserted: 1, errors: 1 });
  });
});

describe('two cards read in one go', () => {
  const month = () =>
    makeIsracardPayload({
      cardNumberList: ['CARD 1111', 'CARD 2222', 'CARD 3333'],
      Index0: { CurrentCardTransactions: [] },
      Index1: { CurrentCardTransactions: [] },
      Index2: { CurrentCardTransactions: [] },
    });
  /** Hands over each month as the real scraper does. */
  const readMonths = (months: string[], after?: (month: string) => void) =>
    mocks.scrapeIsracard.mockImplementation(
      async (...args: Parameters<typeof import('../scrapers/isracard.js').scrapeIsracard>) => {
        for (const name of months) {
          await args[5]?.(month(), name);
          after?.(name);
        }
        return months.map(name => ({ month: name, data: month() }));
      },
    );
  /** The cards of each upload, by their place in the month. */
  const cardsUploaded = () =>
    uploads.map(({ key, data }) => {
      const [payload] = data as [ReturnType<typeof makeIsracardPayload>];
      return `${key} ${Object.keys(payload.CardsTransactionsListBean)
        .filter(k => k.startsWith('Index'))
        .join('+')}`;
    });

  it('are one step a month, with each card uploaded to its own business', async () => {
    readMonths(['2026-01', '2026-02']);
    const run = await start(
      'isracardAccounts',
      account('isracard', '1111', EXAMPLE),
      account('isracard', '2222', SECOND),
      { ...account('isracard', '3333'), status: 'ignored' },
    );
    const done = await run.next('task-done');
    run.close();

    expect(cardsUploaded()).toEqual([
      'key-1 Index0',
      'key-2 Index1',
      'key-1 Index0',
      'key-2 Index1',
    ]);
    expect(run.messages.filter(m => m.type === 'task-month-uploaded')).toMatchObject([
      { month: '2026-01', inserted: 2 },
      { month: '2026-02', inserted: 2 },
    ]);
    expect(done.businesses).toMatchObject([
      { id: 'biz-1', inserted: 2 },
      { id: 'biz-2', inserted: 2 },
    ]);
  });

  it('keep going to the same business when the user moves one during the run', async () => {
    readMonths(['2026-01', '2026-02'], () => {
      vault.accountRecords = [
        account('isracard', '1111', SECOND),
        account('isracard', '2222', SECOND),
        { ...account('isracard', '3333'), status: 'ignored' },
      ];
    });
    const run = await start(
      'isracardAccounts',
      account('isracard', '1111', EXAMPLE),
      account('isracard', '2222', SECOND),
      { ...account('isracard', '3333'), status: 'ignored' },
    );
    await run.next('task-done');
    run.close();
    expect(cardsUploaded()).toEqual([
      'key-1 Index0',
      'key-2 Index1',
      'key-1 Index0',
      'key-2 Index1',
    ]);
  });

  it('go to their own business at Max too', async () => {
    mocks.scrapeMax.mockResolvedValue([makeMaxAccount('7'), makeMaxAccount('8')]);
    const run = await start('maxAccounts', account('max', '7', SECOND), account('max', '8', EXAMPLE));
    await run.next('task-done');
    run.close();
    expect(uploads).toMatchObject([
      { key: 'key-2', method: 'uploadMax', data: [{ accountNumber: '7' }] },
      { key: 'key-1', method: 'uploadMax', data: [{ accountNumber: '8' }] },
    ]);
  });
});

describe('cards a bank reports together', () => {
  it('are asked about and applied per business when the bank restated some', async () => {
    const deal = (maskedPan: string) => ({
      card: { maskedPan },
      dealGroup: 'localDeals',
      transactions: [{}],
    });
    mocks.scrapeOtsar.mockResolvedValue({
      ilsData: [],
      foreignData: [],
      creditCardData: [deal('1111'), deal('2222')],
    });
    answer.mockImplementation(upload =>
      upload.method === 'uploadOtsarCreditCard'
        ? {
            ...stored(upload),
            pendingRestatements: [
              {
                id: `deal-${upload.key}`,
                changedFields: [{ field: 'name', oldValue: 'A', newValue: 'B' }],
                restatement: { storedId: `deal-${upload.key}` },
              },
            ],
          }
        : stored(upload),
    );
    const run = await start(
      'otsarHahayalAccounts',
      account('otsar-hahayal-credit-card', '1111', EXAMPLE),
      account('otsar-hahayal-credit-card', '2222', SECOND),
    );

    const first = await run.next('task-restatements-pending');
    expect(first).toMatchObject({ businessName: 'Example Ltd', restatements: [{ id: 'deal-key-1' }] });
    run.send({ type: 'restatements-submit', sourceId: 'src-1', updateIds: [] });
    const second = await run.next('task-restatements-pending');
    expect(second).toMatchObject({ businessName: 'Second Ltd', restatements: [{ id: 'deal-key-2' }] });
    run.send({ type: 'restatements-submit', sourceId: 'src-1', updateIds: ['deal-key-2'] });
    await run.next('task-done');
    run.close();

    expect(uploads).toMatchObject([
      { key: 'key-1', method: 'uploadOtsarCreditCard', data: [{ card: { maskedPan: '1111' } }] },
      { key: 'key-2', method: 'uploadOtsarCreditCard', data: [{ card: { maskedPan: '2222' } }] },
      {
        key: 'key-2',
        method: 'applyOtsarCreditCardRestatements',
        data: [{ storedId: 'deal-key-2' }],
      },
    ]);
  });
});

describe('accounts that are not set up in their business', () => {
  const card = (cardLast4: string) => ({ cardLast4, relatedAccountNumber: '111' });
  const missingFor = (businessId: string, numbers: string[]) => ({
    businessId,
    missing: numbers.map(accountNumber => ({
      accountNumber,
      accountType: 'CREDIT_CARD' as const,
      reason: 'NOT_SET_UP' as const,
    })),
  });

  beforeEach(() => {
    mocks.scrapeLeumi.mockReset();
    mocks.scrapeLeumi.mockImplementation(async (...args: unknown[]) => {
      await (args[5] as LeumiGate)({ accounts: [], cards: [card('1111'), card('2222')] });
      return {
        ilsData: [],
        foreignData: [],
        creditCardData: ['1111', '2222'].map(last4 => ({ ...card(last4), transactions: [{}] })),
      };
    });
  });

  it('are looked up in the business each goes to, and listed under its name', async () => {
    answer.mockImplementation(upload =>
      upload.method === 'accountsSetUp'
        ? missingFor(`accounter-${upload.key}`, upload.key === 'key-2' ? ['2222'] : [])
        : stored(upload),
    );
    const run = await start(
      'leumiAccounts',
      account('leumi-credit-card', '1111', EXAMPLE),
      account('leumi-credit-card', '2222', SECOND),
    );
    const pending = await run.next('task-accounts-pending');
    run.send({ type: 'accounts-cancel', sourceId: 'src-1' });
    const error = await run.next('task-error');
    run.close();

    expect(uploaded()).toEqual(['key-1 accountsSetUp', 'key-2 accountsSetUp']);
    expect(pending.unknownAccounts).toEqual([]);
    expect(pending.missingAccounts).toMatchObject([
      {
        businessId: 'accounter-key-2',
        businessName: 'Second Ltd',
        accounts: [{ type: 'CREDIT_CARD', number: '2222' }],
      },
    ]);
    expect(error.message).toContain('1 account is not set up in Accounter for Second Ltd.');
  });

  it("do not stop the other business's cards from being stored", async () => {
    answer.mockImplementation(upload => {
      if (upload.method === 'accountsSetUp') return missingFor(`accounter-${upload.key}`, []);
      if (upload.key === 'key-1') return stored(upload);
      throw new UploadError('not set up', 'Code: ACCOUNT_NOT_SET_UP', {
        missingAccounts: [
          {
            businessId: 'accounter-key-2',
            businessName: 'Second Ltd',
            accounts: [
              {
                type: 'CREDIT_CARD',
                number: '2222',
                bankNumber: null,
                branchNumber: null,
                currencies: [],
                suggestedName: 'Card 2222',
                reason: 'NOT_SET_UP',
              },
            ],
          },
        ],
      });
    });
    const run = await start(
      'leumiAccounts',
      account('leumi-credit-card', '1111', EXAMPLE),
      account('leumi-credit-card', '2222', SECOND),
    );
    const step = await run.next('task-month-error');
    const error = await run.next('task-error');
    const complete = await run.next('run-complete');
    run.close();

    expect(step.error).toBe('Not uploaded to Second Ltd: a card is not set up there');
    expect(error.missingAccounts).toHaveLength(1);
    expect(complete).toMatchObject({ totalInserted: 1, errors: 1 });
  });
});
