import { describe, expect, it } from 'vitest';
import { migrateLegacyAccountFilters, VaultSchema } from '../vault.js';

type Raw = Record<string, unknown>;

function rawVault(overrides: Raw): Raw {
  return { settings: {}, ...overrides };
}

function recordsOf(migrated: unknown): Array<{ sourceType: string; accountNumber: string; status: string }> {
  return (migrated as { accountRecords: Array<{ sourceType: string; accountNumber: string; status: string }> })
    .accountRecords;
}

describe('migrateLegacyAccountFilters — card sources', () => {
  it('turns legacy ignored and accepted card numbers into records', () => {
    const raw = rawVault({
      isracardAccounts: [
        {
          id: 'isr-1',
          options: { acceptedCardNumbers: ['1111'], ignoredCardNumbers: ['2222'] },
        },
      ],
    });

    const records = recordsOf(migrateLegacyAccountFilters(raw));

    expect(records).toEqual([
      expect.objectContaining({ sourceType: 'isracard', accountNumber: '2222', status: 'ignored' }),
      expect.objectContaining({ sourceType: 'isracard', accountNumber: '1111', status: 'accepted' }),
    ]);
  });

  it('marks an existing pending record, but never overrides a decided one', () => {
    const raw = rawVault({
      calAccounts: [{ id: 'cal-1', options: { ignoredCardNumbers: ['3333', '4444'] } }],
      accountRecords: [
        { id: 'r1', sourceId: 'cal-1', sourceType: 'cal', accountNumber: '3333', status: 'pending' },
        { id: 'r2', sourceId: 'cal-1', sourceType: 'cal', accountNumber: '4444', status: 'accepted' },
      ],
    });

    const records = recordsOf(migrateLegacyAccountFilters(raw));

    expect(records.find(r => r.accountNumber === '3333')?.status).toBe('ignored');
    expect(records.find(r => r.accountNumber === '4444')?.status).toBe('accepted');
  });

  it('keeps ignored over accepted when one number is in both lists', () => {
    const raw = rawVault({
      maxAccounts: [
        {
          id: 'max-1',
          options: { acceptedCardNumbers: ['5555'], ignoredCardNumbers: ['5555'] },
        },
      ],
    });

    const records = recordsOf(migrateLegacyAccountFilters(raw));

    expect(records).toEqual([
      expect.objectContaining({ sourceType: 'max', accountNumber: '5555', status: 'ignored' }),
    ]);
  });
});

describe('migrateLegacyAccountFilters — poalim', () => {
  it('updates only pending poalim records, matched by account and branch', () => {
    const raw = rawVault({
      poalimAccounts: [
        {
          id: 'pol-1',
          options: {
            ignoredAccountNumbers: ['100000'],
            acceptedBranchNumbers: ['600'],
          },
        },
      ],
      accountRecords: [
        { id: 'a', sourceId: 'pol-1', sourceType: 'poalim', accountNumber: '600-100000', status: 'pending' },
        { id: 'b', sourceId: 'pol-1', sourceType: 'poalim', accountNumber: '600-200000', status: 'pending' },
        { id: 'c', sourceId: 'pol-1', sourceType: 'poalim', accountNumber: '700-300000', status: 'pending' },
      ],
    });

    const records = recordsOf(migrateLegacyAccountFilters(raw));

    // ignored account number wins over the accepted branch
    expect(records.find(r => r.accountNumber === '600-100000')?.status).toBe('ignored');
    // accepted branch
    expect(records.find(r => r.accountNumber === '600-200000')?.status).toBe('accepted');
    // not on any list: stays pending
    expect(records.find(r => r.accountNumber === '700-300000')?.status).toBe('pending');
  });

  it('does not create poalim records (branch and account are not paired in the lists)', () => {
    const raw = rawVault({
      poalimAccounts: [{ id: 'pol-1', options: { ignoredAccountNumbers: ['100000'] } }],
    });

    expect(migrateLegacyAccountFilters(raw)).toBe(raw);
  });
});

describe('migrateLegacyAccountFilters — result', () => {
  it('returns the input unchanged when there is nothing to migrate', () => {
    const raw = rawVault({ isracardAccounts: [{ id: 'isr-1' }] });
    expect(migrateLegacyAccountFilters(raw)).toBe(raw);
  });

  it('parses cleanly and strips the legacy keys', () => {
    const raw = rawVault({
      calAccounts: [
        {
          id: 'cal-1',
          username: 'u',
          password: 'p',
          last4Digits: '1234',
          options: { ignoredCardNumbers: ['9999'] },
        },
      ],
    });

    const vault = VaultSchema.parse(migrateLegacyAccountFilters(raw));

    expect(vault.calAccounts[0]).not.toHaveProperty('options');
    expect(vault.accountRecords).toEqual([
      expect.objectContaining({ sourceType: 'cal', accountNumber: '9999', status: 'ignored' }),
    ]);
  });
});
