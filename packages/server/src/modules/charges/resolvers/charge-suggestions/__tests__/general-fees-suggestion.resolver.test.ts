import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import { AdminContextProvider } from '../../../../admin-context/providers/admin-context.provider.js';
import { TaxCategoriesProvider } from '../../../../financial-entities/providers/tax-categories.provider.js';
import { TransactionsProvider } from '../../../../transactions/providers/transactions.provider.js';
import { chargeSuggestionsResolvers } from '../charge-suggestions.resolver.js';

/**
 * `generalFeesSuggestion`: a charge with no stored type whose transactions are all fees is offered
 * the general fees tax category.
 */

const GENERAL_FEES_ID = '00000000-0000-4000-8000-0000000000fe';
const GENERAL_FEES = { id: GENERAL_FEES_ID, name: 'General Fees' };

function makeInjector(transactions: Array<{ is_fee: boolean }>): Injector {
  const providers = new Map<unknown, unknown>([
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => ({
          general: { taxCategories: { generalFeeTaxCategoryId: GENERAL_FEES_ID } },
        }),
      },
    ],
    [TransactionsProvider, { transactionsByChargeIDLoader: { load: async () => transactions } }],
    [
      TaxCategoriesProvider,
      {
        taxCategoryByIdLoader: {
          load: async (id: string) => (id === GENERAL_FEES_ID ? GENERAL_FEES : undefined),
        },
      },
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
) => Promise<{ taxCategory: { id: string } } | null>;
const generalFeesSuggestion = (
  chargeSuggestionsResolvers.CommonCharge as { generalFeesSuggestion: Resolver }
).generalFeesSuggestion;

function suggest(
  transactions: Array<{ is_fee: boolean }>,
  charge: { type?: string | null; tax_category_id?: string | null } = {},
) {
  return generalFeesSuggestion(
    { id: 'charge-1', type: null, tax_category_id: null, ...charge },
    {},
    { injector: makeInjector(transactions) },
    {},
  );
}

describe('generalFeesSuggestion', () => {
  it('suggests the general fees tax category for a fee charged and refunded', async () => {
    const result = await suggest([{ is_fee: true }, { is_fee: true }]);

    expect(result?.taxCategory).toEqual(GENERAL_FEES);
  });

  it('suggests it for a single fee transaction', async () => {
    const result = await suggest([{ is_fee: true }]);

    expect(result?.taxCategory.id).toBe(GENERAL_FEES_ID);
  });

  it('suggests nothing when a transaction is not a fee', async () => {
    expect(await suggest([{ is_fee: true }, { is_fee: false }])).toBeNull();
  });

  it('suggests nothing for a charge with no transactions', async () => {
    expect(await suggest([])).toBeNull();
  });

  it('suggests nothing for a charge whose type is stored', async () => {
    expect(await suggest([{ is_fee: true }], { type: 'COMMON' })).toBeNull();
  });

  it('suggests it for a fees-only charge stored as FINANCIAL, a type for charges with no transactions', async () => {
    const result = await suggest([{ is_fee: true }, { is_fee: true }], { type: 'FINANCIAL' });

    expect(result?.taxCategory).toEqual(GENERAL_FEES);
  });

  it('still suggests it for a FINANCIAL fees-only charge on the general fees tax category: the type is wrong', async () => {
    const result = await suggest([{ is_fee: true }], {
      type: 'FINANCIAL',
      tax_category_id: GENERAL_FEES_ID,
    });

    expect(result?.taxCategory.id).toBe(GENERAL_FEES_ID);
  });

  it('suggests nothing for a FINANCIAL charge with no transactions', async () => {
    expect(await suggest([], { type: 'FINANCIAL' })).toBeNull();
  });

  it('suggests nothing for a charge that already carries the general fees tax category', async () => {
    expect(await suggest([{ is_fee: true }], { tax_category_id: GENERAL_FEES_ID })).toBeNull();
  });
});
