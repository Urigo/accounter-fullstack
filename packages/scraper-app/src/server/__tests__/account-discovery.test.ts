import { afterEach, describe, expect, it } from 'vitest';
import { registerDiscoveredAccounts } from '../account-discovery.js';
import type { ValidatedPayload } from '../check-accounts.js';
import { closeVault, createVault, getVault, updateVault } from '../vault-store.js';

const poalimAccount = (branchNumber: number, accountNumber: number) =>
  ({ bankNumber: 12, branchNumber, accountNumber }) as unknown as ValidatedPayload;

afterEach(() => {
  closeVault();
});

describe('registerDiscoveredAccounts', () => {
  it('registers a new account as pending', async () => {
    createVault('pw', '', '');
    await registerDiscoveredAccounts('poalim', 'poalim-1', [poalimAccount(600, 111)]);

    expect(getVault().accountRecords.map(r => [r.accountNumber, r.status])).toEqual([
      ['600-111', 'pending'],
    ]);
  });

  it("ignores a Poalim account an older vault's ignored list named, and clears that entry", async () => {
    createVault('pw', '', '');
    await updateVault(v => ({
      ...v,
      poalimAccounts: [
        {
          id: 'poalim-1',
          userCode: 'u',
          password: 'p',
          options: { isBusinessAccount: true, ignoredAccountNumbers: ['222', '999'] },
        },
      ],
    }));

    await registerDiscoveredAccounts('poalim', 'poalim-1', [
      poalimAccount(600, 111),
      poalimAccount(600, 222),
    ]);

    const vault = getVault();
    expect(vault.accountRecords.map(r => [r.accountNumber, r.status])).toEqual([
      ['600-111', 'pending'],
      ['600-222', 'ignored'],
    ]);
    expect(vault.poalimAccounts[0]!.options).toEqual({
      isBusinessAccount: true,
      ignoredAccountNumbers: ['999'],
    });
  });
});
