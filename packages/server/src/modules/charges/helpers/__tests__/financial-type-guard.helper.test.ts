import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import { TransactionsProvider } from '../../../transactions/providers/transactions.provider.js';
import { ChargesProvider } from '../../providers/charges.provider.js';
import { refuseFinancialTypeForChargesWithTransactions } from '../financial-type-guard.helper.js';

function makeInjector({
  storedTypes = {},
  withTransactions = [],
}: {
  storedTypes?: Record<string, string | null>;
  withTransactions?: string[];
} = {}): Injector {
  return {
    get: (token: unknown) => {
      if (token === ChargesProvider) {
        return {
          getChargeByIdLoader: {
            loadMany: async (ids: string[]) =>
              ids.map(id => ({ id, type: storedTypes[id] ?? null })),
          },
        };
      }
      if (token === TransactionsProvider) {
        return {
          transactionsByChargeIDLoader: {
            loadMany: async (ids: string[]) =>
              ids.map(id => (withTransactions.includes(id) ? [{ id: `tx-of-${id}` }] : [])),
          },
        };
      }
      throw new Error('unexpected provider requested');
    },
  } as unknown as Injector;
}

describe('refuseFinancialTypeForChargesWithTransactions', () => {
  it('refuses FINANCIAL for a charge that holds bank transactions, and names it', async () => {
    await expect(
      refuseFinancialTypeForChargesWithTransactions(
        makeInjector({ withTransactions: ['with-tx'] }),
        [
          { chargeId: 'empty', type: 'FINANCIAL' },
          { chargeId: 'with-tx', type: 'FINANCIAL' },
        ],
      ),
    ).rejects.toThrow('Charge "with-tx" holds bank transactions');
  });

  it('allows FINANCIAL for a charge with no transactions', async () => {
    await expect(
      refuseFinancialTypeForChargesWithTransactions(makeInjector(), [
        { chargeId: 'empty', type: 'FINANCIAL' },
      ]),
    ).resolves.toBeUndefined();
  });

  it('reads nothing for any other type, or for no type', async () => {
    const injector = {
      get: () => {
        throw new Error('unexpected provider requested');
      },
    } as unknown as Injector;

    await expect(
      refuseFinancialTypeForChargesWithTransactions(injector, [
        { chargeId: 'a', type: 'COMMON' },
        { chargeId: 'b', type: null },
        { chargeId: 'c', type: undefined },
      ]),
    ).resolves.toBeUndefined();
  });

  it('lets a charge that is already FINANCIAL keep its type, so its other fields can be edited', async () => {
    await expect(
      refuseFinancialTypeForChargesWithTransactions(
        makeInjector({ storedTypes: { old: 'FINANCIAL' }, withTransactions: ['old'] }),
        [{ chargeId: 'old', type: 'FINANCIAL' }],
      ),
    ).resolves.toBeUndefined();
  });

  it('counts the transactions of the charges being merged into it', async () => {
    await expect(
      refuseFinancialTypeForChargesWithTransactions(
        makeInjector({ withTransactions: ['merged'] }),
        [{ chargeId: 'base', type: 'FINANCIAL', mergedChargeIds: ['merged'] }],
      ),
    ).rejects.toThrow('Charge "base" holds bank transactions');
  });
});
