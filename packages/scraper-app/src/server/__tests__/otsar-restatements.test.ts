import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerWebSocketRoute } from '../websocket.js';
import { BUSINESS } from './helpers/business.js';
import { startRun } from './helpers/ws-run.js';

/**
 * Otsar HaHayal Visa deals the bank restated come back from the upload held for the user: the
 * task pauses until they choose which stored transactions to update, and only those are applied.
 */

const { uploadClient, scrapeOtsarMock } = vi.hoisted(() => ({
  uploadClient: {
    uploadOtsarIls: vi.fn(),
    uploadOtsarForeign: vi.fn(),
    uploadOtsarCreditCard: vi.fn(),
    applyOtsarCreditCardRestatements: vi.fn(),
  },
  scrapeOtsarMock: vi.fn(),
}));

const vault = {
  poalimAccounts: [],
  discountAccounts: [],
  isracardAccounts: [],
  amexAccounts: [],
  calAccounts: [],
  maxAccounts: [],
  otsarHahayalAccounts: [{ id: 'otsar-1', username: 'u', password: 'p' }],
  payoneerAccounts: [],
  leumiAccounts: [],
  accountRecords: [
    {
      id: 'rec-1234',
      sourceId: 'otsar-1',
      sourceType: 'otsar-hahayal-credit-card',
      accountNumber: '1234',
      status: 'accepted',
      businessId: BUSINESS.id,
    },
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
vi.mock('../vault-store.js', () => ({ isLocked: () => false, getVault: () => vault }));
vi.mock('../account-discovery.js', () => ({ registerDiscoveredAccounts: vi.fn(async () => {}) }));
vi.mock('../graphql/client.js', () => ({ createUploadClient: () => uploadClient }));
vi.mock('../scrapers/otsar-hahayal.js', () => ({ scrapeOtsarHahayal: scrapeOtsarMock }));

const result = {
  inserted: 1,
  skipped: 2,
  insertedIds: ['new-1'],
  insertedTransactions: [],
  changedTransactions: [],
};

const pending = (id: string, name: string) => ({
  id,
  changedFields: [{ field: 'name', oldValue: name, newValue: `${name} LTD` }],
  restatement: { storedId: id, transaction: { name: `${name} LTD` } },
});

let app: FastifyInstance;

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  scrapeOtsarMock.mockReset();
  scrapeOtsarMock.mockResolvedValue({
    ilsData: [],
    foreignData: [],
    creditCardData: [{ card: { maskedPan: '1234' }, dealGroup: 'localDeals', transactions: [] }],
  });
  uploadClient.uploadOtsarCreditCard.mockReset();
  uploadClient.uploadOtsarCreditCard.mockResolvedValue({
    ...result,
    pendingRestatements: [pending('r1', 'SHOP A'), pending('r2', 'SHOP B')],
  });
  uploadClient.applyOtsarCreditCardRestatements.mockReset();
  uploadClient.applyOtsarCreditCardRestatements.mockResolvedValue({
    ...result,
    inserted: 0,
    skipped: 0,
    insertedIds: [],
    changedTransactions: [{ id: 'r2', changedFields: pending('r2', 'SHOP B').changedFields }],
  });

  app = Fastify({ logger: false });
  await registerWebSocketRoute(app);
  await app.ready();
});

afterEach(async () => {
  await app.close();
  vi.restoreAllMocks();
});

describe('Otsar HaHayal restatements', () => {
  it('pauses with the restatements and applies only the ones the user chose', async () => {
    const run = await startRun(app, ['otsar-1']);

    const asked = await run.next('task-restatements-pending');
    expect(asked.restatements.map(r => r.id)).toEqual(['r1', 'r2']);
    expect(uploadClient.applyOtsarCreditCardRestatements).not.toHaveBeenCalled();

    run.send({ type: 'restatements-submit', sourceId: 'otsar-1', updateIds: ['r2'] });
    await run.next('task-restatements-resolved');
    const done = await run.next('task-done');
    run.close();

    expect(uploadClient.applyOtsarCreditCardRestatements).toHaveBeenCalledWith([
      pending('r2', 'SHOP B').restatement,
    ]);
    expect(done.inserted).toBe(1);
    expect(done.changedTransactions?.map(c => c.id)).toEqual(['r2']);
  });

  it('applies nothing when the user skips them all', async () => {
    const run = await startRun(app, ['otsar-1']);
    await run.next('task-restatements-pending');

    run.send({ type: 'restatements-submit', sourceId: 'otsar-1', updateIds: [] });
    const done = await run.next('task-done');
    run.close();

    expect(uploadClient.applyOtsarCreditCardRestatements).not.toHaveBeenCalled();
    expect(done.changedTransactions).toEqual([]);
  });

  it('does not pause when nothing was restated', async () => {
    uploadClient.uploadOtsarCreditCard.mockResolvedValue({ ...result, pendingRestatements: [] });

    const run = await startRun(app, ['otsar-1']);
    await run.next('task-done');
    run.close();

    expect(run.messages.some(m => m.type === 'task-restatements-pending')).toBe(false);
    expect(uploadClient.applyOtsarCreditCardRestatements).not.toHaveBeenCalled();
  });
});
