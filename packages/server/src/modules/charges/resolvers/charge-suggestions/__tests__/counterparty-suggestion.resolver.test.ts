import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import { AdminContextProvider } from '../../../../admin-context/providers/admin-context.provider.js';
import { FinancialEntitiesProvider } from '../../../../financial-entities/providers/financial-entities.provider.js';
import { TransactionsProvider } from '../../../../transactions/providers/transactions.provider.js';
import { chargeSuggestionsResolvers } from '../charge-suggestions.resolver.js';

/**
 * `counterpartySuggestion` on fee transactions: left out of a charge that has main transactions,
 * and what the suggestion is for in a charge of fees alone.
 */

const SWIFT_ID = '00000000-0000-4000-8000-00000000005f';
const POALIM_ID = '00000000-0000-4000-8000-0000000000b0';

type Transaction = {
  id: string;
  is_fee: boolean;
  business_id: string | null;
  source_description: string;
  source_origin: string;
};

const fee = (id: string, overrides: Partial<Transaction> = {}): Transaction => ({
  id,
  is_fee: true,
  business_id: null,
  source_description: 'Swift Fee: ACME INC. Outbound Payment',
  source_origin: 'POALIM',
  ...overrides,
});

function makeInjector(
  transactions: Transaction[],
  financialAccounts: Record<string, string | null> = {
    swiftBusinessId: SWIFT_ID,
    poalimBusinessId: POALIM_ID,
  },
): Injector {
  const providers = new Map<unknown, unknown>([
    [AdminContextProvider, { getVerifiedAdminContext: async () => ({ financialAccounts }) }],
    [
      TransactionsProvider,
      {
        transactionsByChargeIDLoader: { load: async () => transactions },
        transactionByIdLoader: {
          load: async (id: string) => transactions.find(transaction => transaction.id === id),
        },
      },
    ],
    [
      FinancialEntitiesProvider,
      { getFinancialEntityByIdLoader: { load: async (id: string) => ({ id }) } },
    ],
  ]);
  return {
    get: (token: unknown) => {
      if (!providers.has(token)) {
        throw new Error('unexpected provider requested');
      }
      return providers.get(token);
    },
  } as unknown as Injector;
}

type Resolver = (
  charge: unknown,
  args: unknown,
  context: unknown,
  info: unknown,
) => Promise<{ counterparty: { id: string }; transactionIds: string[] } | null>;
const counterpartySuggestion = (
  chargeSuggestionsResolvers.CommonCharge as { counterpartySuggestion: Resolver }
).counterpartySuggestion;

const suggest = (injector: Injector) =>
  counterpartySuggestion({ id: 'charge-1' }, {}, { injector }, {});

describe('counterpartySuggestion on fees', () => {
  it('suggests the fee business for the fees of a charge of fees alone', async () => {
    const result = await suggest(makeInjector([fee('fee-1'), fee('fee-2')]));

    expect(result?.counterparty.id).toBe(SWIFT_ID);
    expect(result?.transactionIds).toEqual(['fee-1', 'fee-2']);
  });

  it('covers only the fees that have no counterparty yet', async () => {
    const result = await suggest(
      makeInjector([fee('fee-1', { business_id: SWIFT_ID }), fee('fee-2')]),
    );

    expect(result?.transactionIds).toEqual(['fee-2']);
  });

  it('suggests nothing once every fee has a counterparty', async () => {
    expect(await suggest(makeInjector([fee('fee-1', { business_id: SWIFT_ID })]))).toBeNull();
  });

  it('suggests nothing when the fees point at different businesses', async () => {
    const bankFee = fee('fee-2', { source_description: 'F.C.COM' });

    expect(await suggest(makeInjector([fee('fee-1'), bankFee]))).toBeNull();
  });

  it('suggests nothing, without failing, where the fee business is not set', async () => {
    const injector = makeInjector([fee('fee-1')], { swiftBusinessId: null, poalimBusinessId: null });

    expect(await suggest(injector)).toBeNull();
  });

  it('leaves the fees out of a charge that has a main transaction', async () => {
    const main = fee('main-1', { is_fee: false, business_id: POALIM_ID });

    expect(await suggest(makeInjector([main, fee('fee-1')]))).toBeNull();
  });
});
