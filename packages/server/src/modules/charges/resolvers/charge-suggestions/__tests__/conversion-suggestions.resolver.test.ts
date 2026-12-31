import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import type { ResolversParentTypes } from '../../../../../__generated__/types.js';
import { TagsProvider } from '../../../../tags/providers/tags.provider.js';
import { TransactionsProvider } from '../../../../transactions/providers/transactions.provider.js';
import { missingConversionInfoSuggestions } from '../conversion-suggeestions.resolver.js';

const conversionTag = { id: 'tag-conversion', name: 'conversion' };

function injectorWith(
  transactions: { amount: string; currency: string; is_fee?: boolean }[],
  tag: typeof conversionTag | null = conversionTag,
): Injector {
  const providers = new Map<unknown, unknown>([
    [
      TransactionsProvider,
      {
        transactionsByChargeIDLoader: {
          load: async () => transactions.map(t => ({ is_fee: false, ...t })),
        },
      },
    ],
    [TagsProvider, { getTagByNameLoader: { load: async () => tag } }],
  ]);
  return { get: (token: unknown) => providers.get(token) } as unknown as Injector;
}

async function suggest(injector: Injector) {
  return missingConversionInfoSuggestions(
    { id: 'charge-1' } as unknown as ResolversParentTypes['Charge'],
    {},
    { injector } as never,
    {} as never,
  );
}

describe('missingConversionInfoSuggestions', () => {
  it('suggests the conversion description and the conversion tag', async () => {
    const result = await suggest(
      injectorWith([
        { amount: '-1000', currency: 'ILS' },
        { amount: '270', currency: 'USD' },
      ]),
    );
    expect(result).toEqual({ description: 'ILS to USD conversion', tags: [conversionTag] });
  });

  it('still suggests the tag when the currencies cannot be told', async () => {
    const result = await suggest(injectorWith([{ amount: '-1000', currency: 'ILS' }]));
    expect(result).toEqual({ tags: [conversionTag] });
  });

  it('suggests nothing more when the business has no conversion tag', async () => {
    const result = await suggest(injectorWith([{ amount: '-1000', currency: 'ILS' }], null));
    expect(result).toBeNull();
  });
});
