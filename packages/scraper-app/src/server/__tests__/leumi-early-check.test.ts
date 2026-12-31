import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LeumiFound, LeumiGate } from '../scrapers/leumi.js';
import { registerWebSocketRoute } from '../websocket.js';
import { BUSINESS } from './helpers/business.js';
import { startRun } from './helpers/ws-run.js';

/**
 * A Leumi run checks the accounts and cards as soon as Leumi lists them: approval in the Accounts
 * tab and set-up in Accounter. When something needs the user it pauses there, before reading any
 * transactions, and carries on in the same session once "Check again" finds it resolved.
 */

const BUSINESS_ID = '00000000-0000-4000-8000-000000000001';

const { uploadClient, scrapeLeumiMock, fetched } = vi.hoisted(() => ({
  uploadClient: {
    accountsSetUp: vi.fn(),
    uploadLeumiIls: vi.fn(),
    uploadLeumiForeign: vi.fn(),
    uploadLeumiCreditCard: vi.fn(),
  },
  scrapeLeumiMock: vi.fn(),
  /** What the stub scraper read, in order: only ever after the gate let it through. */
  fetched: [] as string[],
}));

type Status = 'accepted' | 'ignored' | 'pending';
const record = (accountNumber: string, sourceType: 'leumi' | 'leumi-credit-card', status: Status) => ({
  id: `rec-${accountNumber}`,
  sourceId: 'leumi-1',
  sourceType,
  accountNumber,
  status,
  ...(status === 'accepted' && { businessId: BUSINESS.id }),
});

const vault = {
  poalimAccounts: [],
  discountAccounts: [],
  isracardAccounts: [],
  amexAccounts: [],
  calAccounts: [],
  maxAccounts: [],
  otsarHahayalAccounts: [],
  payoneerAccounts: [],
  leumiAccounts: [{ id: 'leumi-1', username: 'u', password: 'p' }],
  accountRecords: [] as ReturnType<typeof record>[],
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
vi.mock('../vault-store.js', () => ({ isLocked: () => false, getVault: () => vault }));
vi.mock('../account-discovery.js', () => ({ registerDiscoveredAccounts: vi.fn(async () => {}) }));
vi.mock('../graphql/client.js', () => ({ createUploadClient: () => uploadClient }));
vi.mock('../scrapers/leumi.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../scrapers/leumi.js')>()),
  scrapeLeumi: scrapeLeumiMock,
}));

const FOUND: LeumiFound = {
  accounts: [
    { accountNumber: '111', branchNumber: 800, kind: 'ils', currency: 'ILS' },
    { accountNumber: '222', branchNumber: 801, kind: 'ils', currency: 'ILS' },
    { accountNumber: '333', branchNumber: null, kind: 'foreign', currency: 'USD' },
  ],
  cards: [{ cardLast4: '1111', relatedAccountNumber: '111' }],
};

const ok = {
  inserted: 1,
  skipped: 0,
  insertedIds: [],
  insertedTransactions: [],
  changedTransactions: [],
};

let app: FastifyInstance;

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  fetched.length = 0;
  vault.accountRecords = [
    record('111', 'leumi', 'accepted'),
    record('222', 'leumi', 'accepted'),
    record('333', 'leumi', 'accepted'),
    record('1111', 'leumi-credit-card', 'accepted'),
  ];
  // Stands in for the real scraper: lists, asks the gate, then reads only what it may.
  scrapeLeumiMock.mockImplementation(
    async (
      _creds: unknown,
      _from: Date,
      _to: Date,
      _headless: boolean,
      _emit: unknown,
      gate: LeumiGate,
    ) => {
      const skip = await gate(FOUND);
      const read = (id: string) => !skip.has(id) && fetched.push(id) > 0;
      return {
        ilsData: ['111', '222']
          .filter(read)
          .map(n => ({ accountNumber: n, branchNumber: 800, transactions: [{}] })),
        foreignData: ['333']
          .filter(read)
          .map(n => ({
            accountNumber: n,
            branchNumber: null,
            activity: { currency: 'USD', transactions: [{}] },
          })),
        creditCardData: ['1111']
          .filter(read)
          .map(n => ({
            cardLast4: n,
            relatedAccountNumber: '111',
            transactions: [{ chargeCurrency: 'ILS' }],
          })),
      };
    },
  );
  for (const upload of [
    uploadClient.uploadLeumiIls,
    uploadClient.uploadLeumiForeign,
    uploadClient.uploadLeumiCreditCard,
  ]) {
    upload.mockReset();
    upload.mockResolvedValue(ok);
  }
  uploadClient.accountsSetUp.mockReset();
  uploadClient.accountsSetUp.mockResolvedValue({ businessId: BUSINESS_ID, missing: [] });

  app = Fastify({ logger: false });
  await registerWebSocketRoute(app);
  await app.ready();
});

afterEach(async () => {
  await app.close();
  vi.restoreAllMocks();
});

const startLeumi = () => startRun(app, ['leumi-1']);

describe('Leumi run that checks its accounts early', () => {
  it('runs straight through when every account is approved and set up', async () => {
    const run = await startLeumi();
    await run.next('run-complete');
    run.close();

    expect(run.messages.some(m => m.type === 'task-accounts-pending')).toBe(false);
    expect(fetched).toEqual(['111', '222', '333', '1111']);
    expect(uploadClient.accountsSetUp).toHaveBeenCalledWith('LEUMI', [
      { accountNumber: '111', accountType: 'BANK_ACCOUNT' },
      { accountNumber: '222', accountType: 'BANK_ACCOUNT' },
      { accountNumber: '333', accountType: 'BANK_ACCOUNT' },
      { accountNumber: '1111', accountType: 'CREDIT_CARD' },
    ]);
  });

  it('pauses before reading anything when an account is not set up, then carries on', async () => {
    uploadClient.accountsSetUp.mockResolvedValue({
      businessId: BUSINESS_ID,
      missing: [{ accountNumber: '333', accountType: 'BANK_ACCOUNT', reason: 'NOT_SET_UP' }],
    });
    const run = await startLeumi();

    const pending = await run.next('task-accounts-pending');
    expect(fetched).toEqual([]);
    expect(pending).toEqual({
      type: 'task-accounts-pending',
      sourceId: 'leumi-1',
      unknownAccounts: [],
      missingAccounts: [
        {
          businessId: BUSINESS_ID,
          businessName: BUSINESS.name,
          accounts: [
            {
              type: 'BANK_ACCOUNT',
              number: '333',
              bankNumber: 10,
              branchNumber: null,
              currencies: ['USD'],
              suggestedName: 'Leumi 333',
              reason: 'NOT_SET_UP',
            },
          ],
        },
      ],
    });

    // The user creates it in Accounter, then checks again.
    uploadClient.accountsSetUp.mockResolvedValue({ businessId: BUSINESS_ID, missing: [] });
    run.send({ type: 'accounts-recheck', sourceId: 'leumi-1' });
    await run.next('task-accounts-resolved');
    const done = await run.next('task-done');
    run.close();

    expect(done.inserted).toBe(4);
    expect(fetched).toEqual(['111', '222', '333', '1111']);
    expect(scrapeLeumiMock).toHaveBeenCalledTimes(1);
  });

  it('asks again with what is left when a check finds it unresolved', async () => {
    uploadClient.accountsSetUp.mockResolvedValue({
      businessId: BUSINESS_ID,
      missing: [
        { accountNumber: '222', accountType: 'BANK_ACCOUNT', reason: 'NOT_SET_UP' },
        { accountNumber: '1111', accountType: 'CREDIT_CARD', reason: 'NOT_SET_UP' },
      ],
    });
    const run = await startLeumi();
    await run.next('task-accounts-pending');

    uploadClient.accountsSetUp.mockResolvedValue({
      businessId: BUSINESS_ID,
      missing: [{ accountNumber: '1111', accountType: 'CREDIT_CARD', reason: 'NOT_SET_UP' }],
    });
    run.send({ type: 'accounts-recheck', sourceId: 'leumi-1' });
    const again = await run.next('task-accounts-pending');
    run.send({ type: 'accounts-cancel', sourceId: 'leumi-1' });
    await run.next('run-complete');
    run.close();

    expect(again.missingAccounts?.[0]?.accounts).toEqual([
      {
        type: 'CREDIT_CARD',
        number: '1111',
        bankNumber: null,
        branchNumber: null,
        currencies: ['ILS'],
        suggestedName: 'Leumi card 1111',
        reason: 'NOT_SET_UP',
      },
    ]);
    expect(fetched).toEqual([]);
  });

  it('waits for approval, and never reads or looks up an ignored account', async () => {
    vault.accountRecords = [
      record('111', 'leumi', 'pending'),
      record('222', 'leumi', 'ignored'),
      record('333', 'leumi', 'accepted'),
      // The card is new: not in the Accounts tab at all.
    ];
    const run = await startLeumi();

    const pending = await run.next('task-accounts-pending');
    expect(pending.unknownAccounts).toEqual(['111', '1111']);
    expect(uploadClient.accountsSetUp).toHaveBeenLastCalledWith('LEUMI', [
      { accountNumber: '111', accountType: 'BANK_ACCOUNT' },
      { accountNumber: '333', accountType: 'BANK_ACCOUNT' },
      { accountNumber: '1111', accountType: 'CREDIT_CARD' },
    ]);

    // The user approves both in the Accounts tab.
    vault.accountRecords = [
      record('111', 'leumi', 'accepted'),
      record('222', 'leumi', 'ignored'),
      record('333', 'leumi', 'accepted'),
      record('1111', 'leumi-credit-card', 'accepted'),
    ];
    run.send({ type: 'accounts-recheck', sourceId: 'leumi-1' });
    await run.next('task-done');
    run.close();

    expect(fetched).toEqual(['111', '333', '1111']);
    expect(uploadClient.uploadLeumiIls).toHaveBeenCalledTimes(1);
  });

  it('ends blocked, as before, when the user cancels with accounts still unapproved', async () => {
    vault.accountRecords = [];
    const run = await startLeumi();
    await run.next('task-accounts-pending');

    run.send({ type: 'accounts-cancel', sourceId: 'leumi-1' });
    const blocked = await run.next('task-blocked');
    await run.next('run-complete');
    run.close();

    expect(blocked).toEqual({
      type: 'task-blocked',
      sourceId: 'leumi-1',
      sourceType: 'leumi',
      unknownAccounts: ['111', '222', '333', '1111'],
    });
    expect(fetched).toEqual([]);
    expect(run.messages.some(m => m.type === 'task-error')).toBe(false);
  });

  it('fails with the missing accounts when the user cancels with only those left', async () => {
    uploadClient.accountsSetUp.mockResolvedValue({
      businessId: BUSINESS_ID,
      missing: [{ accountNumber: '111', accountType: 'BANK_ACCOUNT', reason: 'NOT_SET_UP' }],
    });
    const run = await startLeumi();
    await run.next('task-accounts-pending');

    run.send({ type: 'accounts-cancel', sourceId: 'leumi-1' });
    const error = await run.next('task-error');
    await run.next('run-complete');
    run.close();

    expect(error.missingAccounts?.[0]?.accounts.map(a => a.number)).toEqual(['111']);
    expect(fetched).toEqual([]);
  });

  it('carries the reason Accounter gives, so the panel asks to correct rather than create', async () => {
    uploadClient.accountsSetUp.mockResolvedValue({
      businessId: BUSINESS_ID,
      missing: [
        {
          accountNumber: '222',
          accountType: 'BANK_ACCOUNT',
          reason: 'BANK_BRANCH_MISMATCH',
          setUpAs: [{ bankNumber: 12, branchNumber: 532 }],
        },
      ],
    });
    const run = await startLeumi();

    const pending = await run.next('task-accounts-pending');
    run.send({ type: 'accounts-cancel', sourceId: 'leumi-1' });
    await run.next('run-complete');
    run.close();

    expect(pending.missingAccounts?.[0]?.accounts).toEqual([
      {
        type: 'BANK_ACCOUNT',
        number: '222',
        bankNumber: 10,
        branchNumber: 801,
        currencies: ['ILS'],
        suggestedName: 'Leumi 222',
        reason: 'BANK_BRANCH_MISMATCH',
        setUpAs: [{ bankNumber: 12, branchNumber: 532 }],
      },
    ]);
  });

  it('goes on without the early Accounter check when the server cannot answer it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    uploadClient.accountsSetUp.mockRejectedValue(new Error('Cannot query field'));
    const run = await startLeumi();
    await run.next('task-done');
    run.close();

    expect(fetched).toEqual(['111', '222', '333', '1111']);
  });
});
