import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CalPayload } from '../payload-schemas/cal.schema.js';
import { UploadError } from '../graphql/upload-error.js';
import { registerWebSocketRoute } from '../websocket.js';
import { BUSINESS } from './helpers/business.js';
import { startRun } from './helpers/ws-run.js';

/**
 * Card sources pause for accounts that need approving instead of failing after the whole scrape:
 * Cal before it even signs in (its one card is in its settings), Max once its single read is done.
 */

const { uploadClient, scrapeCalMock, scrapeMaxMock } = vi.hoisted(() => ({
  uploadClient: { uploadCal: vi.fn(), uploadMax: vi.fn() },
  scrapeCalMock: vi.fn(),
  scrapeMaxMock: vi.fn(),
}));

type Record = {
  id: string;
  sourceId: string;
  sourceType: 'cal' | 'max';
  accountNumber: string;
  status: 'accepted' | 'ignored' | 'pending';
  businessId?: string;
};

const vault = {
  poalimAccounts: [],
  discountAccounts: [],
  isracardAccounts: [],
  amexAccounts: [],
  calAccounts: [{ id: 'cal-1', username: 'u', password: 'p', last4Digits: '4321' }],
  maxAccounts: [{ id: 'max-1', username: 'u', password: 'p' }],
  otsarHahayalAccounts: [],
  payoneerAccounts: [],
  leumiAccounts: [],
  accountRecords: [] as Record[],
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
vi.mock('../scrapers/cal.js', () => ({ scrapeCal: scrapeCalMock }));
vi.mock('../scrapers/max.js', () => ({ scrapeMax: scrapeMaxMock }));

const ok = {
  inserted: 1,
  skipped: 0,
  insertedIds: [],
  insertedTransactions: [],
  changedTransactions: [],
};

const record = (
  sourceType: 'cal' | 'max',
  accountNumber: string,
  status: Record['status'] = 'accepted',
): Record => ({
  id: `rec-${accountNumber}`,
  sourceId: `${sourceType}-1`,
  sourceType,
  accountNumber,
  status,
  ...(status === 'accepted' && { businessId: BUSINESS.id }),
});

let app: FastifyInstance;

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vault.accountRecords = [];
  scrapeCalMock.mockReset();
  scrapeCalMock.mockResolvedValue([{ card: '4321', month: '2026-01', transactions: [] }]);
  scrapeMaxMock.mockReset();
  scrapeMaxMock.mockResolvedValue([{ accountNumber: '5555', txns: [] }]);
  uploadClient.uploadCal.mockReset();
  uploadClient.uploadCal.mockResolvedValue(ok);
  uploadClient.uploadMax.mockReset();
  uploadClient.uploadMax.mockResolvedValue(ok);

  app = Fastify({ logger: false });
  await registerWebSocketRoute(app);
  await app.ready();
});

afterEach(async () => {
  await app.close();
  vi.restoreAllMocks();
});

describe('Cal', () => {
  it('pauses for an unapproved card before signing in, and never signs in on cancel', async () => {
    const run = await startRun(app, ['cal-1']);

    const pending = await run.next('task-accounts-pending');
    expect(pending.unknownAccounts).toEqual(['4321']);
    expect(scrapeCalMock).not.toHaveBeenCalled();

    run.send({ type: 'accounts-cancel', sourceId: 'cal-1' });
    await run.next('task-blocked');
    await run.next('run-complete');
    run.close();

    expect(scrapeCalMock).not.toHaveBeenCalled();
  });

  it('signs in and uploads once the card is approved', async () => {
    const run = await startRun(app, ['cal-1']);
    await run.next('task-accounts-pending');

    vault.accountRecords = [record('cal', '4321')];
    run.send({ type: 'accounts-recheck', sourceId: 'cal-1' });
    await run.next('task-done');
    run.close();

    expect(scrapeCalMock).toHaveBeenCalledTimes(1);
    expect(uploadClient.uploadCal).toHaveBeenCalledTimes(1);
  });

  it('never signs in for a card ignored in the Accounts tab', async () => {
    vault.accountRecords = [record('cal', '4321', 'ignored')];
    const run = await startRun(app, ['cal-1']);
    const checked = await run.next('task-account-vault-checked');
    await run.next('task-done');
    run.close();

    expect(checked).toMatchObject({ accountId: '4321', status: 'ignored' });
    expect(scrapeCalMock).not.toHaveBeenCalled();
    expect(uploadClient.uploadCal).not.toHaveBeenCalled();
  });

  it('uploads none of a card ignored in the Accounts tab', async () => {
    vault.calAccounts[0]!.last4Digits = '';
    scrapeCalMock.mockResolvedValue([
      { card: '4321', month: '2026-01', transactions: [] },
      { card: '9999', month: '2026-01', transactions: [] },
    ]);
    vault.accountRecords = [record('cal', '4321'), record('cal', '9999', 'ignored')];
    try {
      const run = await startRun(app, ['cal-1']);
      await run.next('task-done');
      run.close();

      expect(uploadClient.uploadCal).toHaveBeenCalledTimes(1);
      expect(uploadClient.uploadCal.mock.calls[0]![0]).toEqual([
        expect.objectContaining({ card: '4321' }),
      ]);
    } finally {
      vault.calAccounts[0]!.last4Digits = '4321';
    }
  });

  it('checks after the read when the source has no card digits set', async () => {
    vault.calAccounts[0]!.last4Digits = '';
    try {
      const run = await startRun(app, ['cal-1']);
      const pending = await run.next('task-accounts-pending');
      run.send({ type: 'accounts-cancel', sourceId: 'cal-1' });
      await run.next('run-complete');
      run.close();

      expect(scrapeCalMock).toHaveBeenCalledTimes(1);
      expect(pending.unknownAccounts).toEqual(['4321']);
    } finally {
      vault.calAccounts[0]!.last4Digits = '4321';
    }
  });
});

describe('Cal months uploaded as they are read', () => {
  const months: CalPayload = ['2026-01', '2026-02', '2026-03'].map(month => ({
    card: '4321',
    month,
    transactions: [],
  }));
  /** Hands each month over as the real scraper does, with a pause for reading the next one. */
  const readMonths = (after?: (index: number) => void) =>
    scrapeCalMock.mockImplementation(
      async (
        _creds: unknown,
        _from: Date,
        _to: Date,
        _emit: unknown,
        _headless: boolean,
        onMonth: (entry: CalPayload[number]) => Promise<unknown>,
      ) => {
        for (const [index, entry] of months.entries()) {
          await new Promise(resolve => setTimeout(resolve, 5));
          await onMonth(entry);
          after?.(index);
        }
        return months;
      },
    );

  it('counts the months stored before a failed upload stopped the scrape', async () => {
    vault.accountRecords = [record('cal', '4321')];
    readMonths();
    uploadClient.uploadCal
      .mockResolvedValueOnce(ok)
      .mockRejectedValueOnce(new UploadError('server said no'));

    const run = await startRun(app, ['cal-1']);
    const error = await run.next('task-error');
    const complete = await run.next('run-complete');
    run.close();

    expect(error.message).toBe('server said no');
    expect(uploadClient.uploadCal).toHaveBeenCalledTimes(2);
    expect(complete).toMatchObject({ totalInserted: 1, errors: 1 });
  });

  it('counts the months stored before the scrape itself failed', async () => {
    vault.accountRecords = [record('cal', '4321')];
    readMonths(index => {
      if (index === 0) throw new Error('browser closed');
    });

    const run = await startRun(app, ['cal-1']);
    await run.next('task-error');
    const complete = await run.next('run-complete');
    run.close();

    expect(uploadClient.uploadCal).toHaveBeenCalledTimes(1);
    expect(complete).toMatchObject({ totalInserted: 1, errors: 1 });
  });
});

describe('Max', () => {
  it('pauses after its one read, then uploads without reading again', async () => {
    const run = await startRun(app, ['max-1']);

    const pending = await run.next('task-accounts-pending');
    expect(pending.unknownAccounts).toEqual(['5555']);
    expect(uploadClient.uploadMax).not.toHaveBeenCalled();

    vault.accountRecords = [record('max', '5555')];
    run.send({ type: 'accounts-recheck', sourceId: 'max-1' });
    await run.next('task-done');
    run.close();

    expect(scrapeMaxMock).toHaveBeenCalledTimes(1);
    expect(uploadClient.uploadMax).toHaveBeenCalledTimes(1);
  });

  it('uploads none of an account ignored in the Accounts tab', async () => {
    scrapeMaxMock.mockResolvedValue([
      { accountNumber: '5555', txns: [] },
      { accountNumber: '6666', txns: [] },
    ]);
    vault.accountRecords = [record('max', '5555'), record('max', '6666', 'ignored')];
    const run = await startRun(app, ['max-1']);
    await run.next('task-done');
    run.close();

    expect(uploadClient.uploadMax).toHaveBeenCalledTimes(1);
    expect(uploadClient.uploadMax.mock.calls[0]![0]).toEqual([
      expect.objectContaining({ accountNumber: '5555' }),
    ]);
  });
});
