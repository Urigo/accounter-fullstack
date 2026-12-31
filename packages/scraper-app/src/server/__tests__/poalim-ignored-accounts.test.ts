import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerMessage } from '../../shared/ws-protocol.js';
import type { OtpManager } from '../otp-manager.js';
import { scrapePoalim } from '../scrapers/poalim.js';
import type { AccountRecord, Business } from '../vault.js';
import { vaultOf } from './helpers/business.js';

/**
 * An account ignored in the Accounts tab is not read at all: none of its transactions are
 * fetched, so a payload of its that fails validation can't fail the run either.
 */

const { scraper, vault } = vi.hoisted(() => {
  const empty = { data: null, isValid: true, errors: null };
  type AccountRef = { accountNumber: number };
  return {
    scraper: {
      getAccountsData: vi.fn(),
      getILSTransactions: vi.fn(async (_ref: AccountRef) => empty),
      getForeignTransactions: vi.fn(async () => empty),
      getForeignSwiftTransactions: vi.fn(async () => empty),
    },
    vault: { accountRecords: [] as AccountRecord[], businesses: [] as Business[] },
  };
});

vi.mock('@accounter/modern-poalim-scraper', () => ({
  init: async () => ({ hapoalim: async () => scraper, close: async () => {} }),
}));
vi.mock('../vault-store.js', () => ({ getVault: () => vault }));
vi.mock('../account-discovery.js', () => ({ registerDiscoveredAccounts: vi.fn(async () => {}) }));

// Synthetic accounts: only the fields the scraper reads.
const account = (accountNumber: number) => ({ bankNumber: 12, branchNumber: 600, accountNumber });

const creds = { id: 'poalim-1', userCode: 'u', password: 'p' };
const otpManager = {} as OtpManager;

let emitted: ServerMessage[];
const emit = (msg: ServerMessage) => emitted.push(msg);

function run(gate?: Parameters<typeof scrapePoalim>[6]) {
  return scrapePoalim(creds, new Date('2026-01-01'), new Date('2026-01-31'), true, otpManager, emit, gate);
}

function fetchedAccounts() {
  return scraper.getILSTransactions.mock.calls.map(([ref]) => ref.accountNumber);
}

function vaultChecks() {
  return emitted.flatMap(m =>
    m.type === 'task-account-vault-checked' ? [[m.accountId, m.status]] : [],
  );
}

beforeEach(() => {
  emitted = [];
  vi.clearAllMocks();
  scraper.getAccountsData.mockResolvedValue({
    data: [account(111), account(222)],
    isValid: true,
    errors: null,
  });
});

describe('Poalim and the Accounts tab', () => {
  it('reads only the accounts the gate does not report as ignored', async () => {
    const gate = vi.fn(async () => new Set(['600-222']));

    const result = await run(gate);

    expect(fetchedAccounts()).toEqual([111]);
    expect(scraper.getForeignTransactions).toHaveBeenCalledTimes(1);
    expect(result.map(r => r.bankAccount.accountNumber)).toEqual([111]);
    expect(vaultChecks()).toEqual([
      ['600-111', 'accepted'],
      ['600-222', 'ignored'],
    ]);
  });

  it('skips an ignored account without a gate too', async () => {
    const record = (accountNumber: string, status: AccountRecord['status']): AccountRecord => ({
      id: accountNumber,
      sourceId: creds.id,
      sourceType: 'poalim',
      accountNumber,
      status,
    });
    Object.assign(vault, vaultOf([record('600-111', 'ignored'), record('600-222', 'accepted')]));

    await run();

    expect(fetchedAccounts()).toEqual([222]);
    expect(vaultChecks()).toEqual([
      ['600-111', 'ignored'],
      ['600-222', 'accepted'],
    ]);
  });
});
