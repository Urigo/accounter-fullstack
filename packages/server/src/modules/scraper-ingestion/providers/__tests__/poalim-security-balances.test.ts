import { describe, expect, it } from 'vitest';
import type {
  PoalimSecurityBalanceInput,
  PoalimSecurityBalancesAccountInput,
} from '../../../../__generated__/types.js';
import {
  MAX_SCRAPED_AT_LEAD_MS,
  preparePoalimSecurityBalancesAccount,
} from '../poalim-security-balances.provider.js';

// Made-up values only, never taken from a real bank response.
const OWNER_ID = '00000000-0000-0000-0000-00000000b5b7';
const NOW = new Date('2026-03-10T08:00:00Z');

const balance = (
  overrides: Partial<PoalimSecurityBalanceInput> = {},
): PoalimSecurityBalanceInput => ({
  securityKey: '99000001',
  units: 10,
  ...overrides,
});

const account = (
  balances: PoalimSecurityBalanceInput[],
  scrapedAt: Date = NOW,
): PoalimSecurityBalancesAccountInput => ({
  bankNumber: 12,
  branchNumber: 999,
  accountNumber: 900001,
  scrapedAt,
  balances,
});

describe('preparePoalimSecurityBalancesAccount', () => {
  it('refuses a scrapedAt more than an hour ahead of now', () => {
    const tooLate = new Date(NOW.getTime() + MAX_SCRAPED_AT_LEAD_MS + 1000);
    expect(() =>
      preparePoalimSecurityBalancesAccount(account([balance()], tooLate), OWNER_ID, NOW),
    ).toThrow(/in the future/);
  });

  it('accepts a scrapedAt within the hour of leeway', () => {
    const ahead = new Date(NOW.getTime() + MAX_SCRAPED_AT_LEAD_MS - 1000);
    expect(
      preparePoalimSecurityBalancesAccount(account([balance()], ahead), OWNER_ID, NOW).rows,
    ).toHaveLength(1);
  });

  it('trims the key and the sub-account, and takes a blank sub-account for none', () => {
    const prepared = preparePoalimSecurityBalancesAccount(
      account([balance({ securityKey: ' 99000001 ', subAccount: '  ' })]),
      OWNER_ID,
      NOW,
    );

    expect(prepared.rows[0]).toMatchObject({ securityKey: '99000001', subAccount: null });
    expect(prepared.securityKeys).toEqual(['99000001']);
    expect(prepared.subAccounts).toEqual(['']);
  });

  it('refuses a blank security key', () => {
    expect(() =>
      preparePoalimSecurityBalancesAccount(account([balance({ securityKey: ' ' })]), OWNER_ID, NOW),
    ).toThrow(/blank security key/);
  });

  it('collapses holdings that differ only in padding', () => {
    const prepared = preparePoalimSecurityBalancesAccount(
      account([balance({ subAccount: ' 1' }), balance({ subAccount: '1 ' })]),
      OWNER_ID,
      NOW,
    );
    expect(prepared.rows).toHaveLength(1);
  });

  it('refuses one holding listed with different figures', () => {
    expect(() =>
      preparePoalimSecurityBalancesAccount(
        account([balance(), balance({ units: 11 })]),
        OWNER_ID,
        NOW,
      ),
    ).toThrow(/twice with different figures/);
  });

  it('keeps two sub-accounts of one security apart', () => {
    const prepared = preparePoalimSecurityBalancesAccount(
      account([balance({ subAccount: '1' }), balance({ subAccount: '2' })]),
      OWNER_ID,
      NOW,
    );
    expect(prepared.subAccounts).toEqual(['1', '2']);
  });
});
