import { beforeEach, describe, expect, it, vi } from 'vitest';
import { scrapePayoneer } from '../payoneer.js';

vi.mock('@accounter/modern-poalim-scraper', () => ({
  payoneer: vi.fn(),
  toPayoneerDay: (d: Date) => d.toISOString().slice(0, 10),
}));

const CREDS = { id: 'payoneer-1', username: 'u', password: 'p' };
const FROM = new Date(2026, 0, 1);
const TO = new Date(2026, 0, 20);

let calls: string[];

beforeEach(async () => {
  calls = [];
  const { payoneer } = await import('@accounter/modern-poalim-scraper');
  vi.mocked(payoneer).mockResolvedValue({
    accountId: '777',
    getActivity: vi.fn(async () => {
      calls.push('activity');
      return { isValid: true, data: [] };
    }),
    getTexts: vi.fn(async () => ({ isValid: true, data: {} })),
    getItemDetails: vi.fn(),
    describeActivity: vi.fn(),
    close: vi.fn(async () => {
      calls.push('close');
    }),
  } as unknown as Awaited<ReturnType<typeof payoneer>>);
});

describe('scrapePayoneer with an account gate', () => {
  it('checks the account right after signing in, before reading activity', async () => {
    await scrapePayoneer(CREDS, FROM, TO, () => {}, async found => {
      calls.push(`gate ${JSON.stringify(found)}`);
      return new Set();
    });

    expect(calls).toEqual([
      'gate [{"sourceType":"payoneer","payload":[{"accountId":"777"}]}]',
      'activity',
      'close',
    ]);
  });

  it('reads nothing for an ignored account, and shows it as ignored', async () => {
    const emitted: unknown[] = [];
    const data = await scrapePayoneer(
      CREDS,
      FROM,
      TO,
      msg => emitted.push(msg),
      async () => new Set(['777']),
    );

    expect(data).toEqual({ accountId: '777', items: [] });
    expect(calls).toEqual(['close']);
    expect(emitted).toEqual([
      {
        type: 'task-account-vault-checked',
        sourceId: 'payoneer-1',
        accountId: '777',
        status: 'ignored',
      },
    ]);
  });

  it('signs out when the gate gives up', async () => {
    await expect(
      scrapePayoneer(CREDS, FROM, TO, () => {}, async () => {
        throw new Error('blocked');
      }),
    ).rejects.toThrow('blocked');
    expect(calls).toEqual(['close']);
  });
});
