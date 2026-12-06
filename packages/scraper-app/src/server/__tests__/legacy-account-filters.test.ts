import { describe, expect, it } from 'vitest';
import { migrateLegacyAccountFilters } from '../legacy-account-filters.js';
import { defaultVault, type AccountRecord, type Vault } from '../vault.js';

const record = (
  sourceType: AccountRecord['sourceType'],
  sourceId: string,
  accountNumber: string,
  status: AccountRecord['status'],
): AccountRecord => ({ id: `${sourceType}-${accountNumber}`, sourceId, sourceType, accountNumber, status });

const statuses = (vault: Vault) =>
  vault.accountRecords.map(r => [r.sourceType, r.accountNumber, r.status]);

function withCal(options: Vault['calAccounts'][number]['options']): Vault {
  const vault = defaultVault();
  vault.calAccounts.push({ id: 'cal-1', username: 'u', password: 'p', last4Digits: '1111', options });
  return vault;
}

describe('migrateLegacyAccountFilters', () => {
  it('turns listed cards into Accounts-tab records and clears the lists', () => {
    const migrated = migrateLegacyAccountFilters(
      withCal({ acceptedCardNumbers: ['1111'], ignoredCardNumbers: ['2222'] }),
    );

    expect(statuses(migrated)).toEqual([
      ['cal', '2222', 'ignored'],
      ['cal', '1111', 'accepted'],
    ]);
    expect(migrated.accountRecords.every(r => r.sourceId === 'cal-1')).toBe(true);
    expect(migrated.calAccounts[0]!.options).toBeUndefined();
  });

  it('moves Isracard, Amex and Max lists too, and keeps their other options', () => {
    const vault = defaultVault();
    const card = { ownerId: 'o', password: 'p', last6Digits: '123456' };
    vault.isracardAccounts.push({
      id: 'isr-1',
      ...card,
      options: { ignoredCardNumbers: ['3333'], cardNumberMapping: { '3333': '4444' } },
    });
    vault.amexAccounts.push({ id: 'amex-1', ...card, options: { acceptedCardNumbers: ['5555'] } });
    vault.maxAccounts.push({
      id: 'max-1',
      username: 'u',
      password: 'p',
      options: { ignoredCardNumbers: ['ACC1'] },
    });

    const migrated = migrateLegacyAccountFilters(vault);

    expect(statuses(migrated)).toEqual([
      ['isracard', '3333', 'ignored'],
      ['amex', '5555', 'accepted'],
      ['max', 'ACC1', 'ignored'],
    ]);
    expect(migrated.isracardAccounts[0]!.options).toEqual({ cardNumberMapping: { '3333': '4444' } });
    expect(migrated.amexAccounts[0]!.options).toBeUndefined();
    expect(migrated.maxAccounts[0]!.options).toBeUndefined();
  });

  it('keeps what the user chose in the Accounts tab, and fills in a pending account', () => {
    const vault = withCal({ acceptedCardNumbers: ['1111'], ignoredCardNumbers: ['2222', '3333'] });
    vault.accountRecords = [
      record('cal', 'cal-1', '1111', 'ignored'),
      record('cal', 'cal-1', '2222', 'accepted'),
      record('cal', 'cal-1', '3333', 'pending'),
    ];

    expect(statuses(migrateLegacyAccountFilters(vault))).toEqual([
      ['cal', '1111', 'ignored'],
      ['cal', '2222', 'accepted'],
      ['cal', '3333', 'ignored'],
    ]);
  });

  it('leaves a card listed as both accepted and ignored ignored, as the old filter did', () => {
    const migrated = migrateLegacyAccountFilters(
      withCal({ acceptedCardNumbers: ['1111'], ignoredCardNumbers: ['1111'] }),
    );
    expect(statuses(migrated)).toEqual([['cal', '1111', 'ignored']]);
  });

  it("applies Poalim's lists only to accounts the Accounts tab already has", () => {
    const vault = defaultVault();
    vault.poalimAccounts.push({
      id: 'poalim-1',
      userCode: 'u',
      password: 'p',
      options: {
        isBusinessAccount: true,
        acceptedBranchNumbers: ['600'],
        ignoredAccountNumbers: ['222'],
      },
    });
    vault.accountRecords = [
      record('poalim', 'poalim-1', '600-111', 'pending'),
      record('poalim', 'poalim-1', '600-222', 'pending'),
      record('poalim', 'poalim-1', '700-333', 'pending'),
      record('poalim', 'other-source', '600-444', 'pending'),
    ];

    const migrated = migrateLegacyAccountFilters(vault);

    expect(statuses(migrated)).toEqual([
      ['poalim', '600-111', 'accepted'],
      ['poalim', '600-222', 'ignored'],
      // Not in the accepted branches: the old filter dropped it; now the user decides.
      ['poalim', '700-333', 'pending'],
      ['poalim', '600-444', 'pending'],
    ]);
    expect(migrated.poalimAccounts[0]!.options).toEqual({ isBusinessAccount: true });
  });

  it('returns the same vault when there is nothing to move, so it runs once', () => {
    const vault = defaultVault();
    expect(migrateLegacyAccountFilters(vault)).toBe(vault);

    const migrated = migrateLegacyAccountFilters(withCal({ ignoredCardNumbers: ['2222'] }));
    expect(migrateLegacyAccountFilters(migrated)).toBe(migrated);
  });
});
