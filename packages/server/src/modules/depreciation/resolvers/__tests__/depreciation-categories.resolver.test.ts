import { describe, expect, it, vi } from 'vitest';
import { depreciationCategoryRow } from '../../../../test-utils/depreciation-category-row.js';
import { DepreciationProvider } from '../../providers/depreciation.provider.js';
import { depreciationResolvers } from '../depreciation.resolver.js';

/* All ids and values are made up. */

const CATEGORY_ID = 'category-computers';

type MutationResolver = (parent: unknown, args: unknown, context: unknown) => unknown;

const mutations = depreciationResolvers.Mutation as unknown as Record<string, MutationResolver>;

// A context whose injector fails the test when a blocked mutation reaches for a provider.
const context = {
  injector: {
    get: (token: unknown) => {
      throw new Error(`Unexpected provider token: ${String(token)}`);
    },
  },
};

describe('the depreciation category mutations are blocked', () => {
  it('updateDepreciationCategory returns an error and reaches no provider', async () => {
    const result = await mutations.updateDepreciationCategory!(
      {},
      { input: { id: CATEGORY_ID, percentage: 25 } },
      context,
    );

    expect(result).toMatchObject({
      __typename: 'CommonError',
      message: expect.stringContaining('cannot be added, changed or deleted'),
    });
  });

  it('insertDepreciationCategory returns an error and reaches no provider', async () => {
    const result = await mutations.insertDepreciationCategory!(
      {},
      { input: { name: 'Vehicles', percentage: 15 } },
      context,
    );

    expect(result).toMatchObject({
      __typename: 'CommonError',
      message: expect.stringContaining('cannot be added, changed or deleted'),
    });
  });

  it('deleteDepreciationCategory fails and reaches no provider', () => {
    expect(() =>
      mutations.deleteDepreciationCategory!({}, { depreciationCategoryId: CATEGORY_ID }, context),
    ).toThrow('cannot be added, changed or deleted');
  });
});

describe('DepreciationCategory fields', () => {
  type FieldResolver = (
    parent: unknown,
    args: unknown,
    context: { injector: { get: (token: unknown) => unknown } },
  ) => unknown;
  const fields = depreciationResolvers.DepreciationCategory as unknown as Record<
    string,
    FieldResolver
  >;
  const noContext = { injector: { get: () => undefined } };
  const field = (name: string, row: unknown) => fields[name]!(row, {}, noContext);

  it('reads a rate the same whether the column holds two decimals or four', () => {
    for (const [stored, rate] of [
      ['33.00', 33],
      ['33.0000', 33],
      ['12.50', 12.5],
      ['12.5000', 12.5],
      ['0.0000', 0],
      ['100.0000', 100],
      ['6.6667', 6.6667],
    ] as const) {
      const row = depreciationCategoryRow({ id: CATEGORY_ID, name: 'Any', percentage: stored });
      expect(field('percentage', row)).toBe(rate);
    }
  });

  it('derives the Form 6111 lines from the asset class', () => {
    const computers = depreciationCategoryRow({
      id: CATEGORY_ID,
      name: 'Computers',
      percentage: '33.0000',
      asset_class: 'COMPUTERS',
      is_system: true,
    });
    expect(field('assetClass', computers)).toBe('COMPUTERS');
    expect(field('isSystem', computers)).toBe(true);
    expect(field('form6111CostCode', computers)).toBe(8050);
    expect(field('form6111AccumulatedDepreciationCode', computers)).toBe(8150);

    const userAdded = depreciationCategoryRow({ id: 'other', name: 'Other', percentage: '10' });
    expect(field('isSystem', userAdded)).toBe(false);
    expect(field('form6111CostCode', userAdded)).toBeNull();
    expect(field('form6111AccumulatedDepreciationCode', userAdded)).toBeNull();
  });

  it('marks the categories the business has assets in, asking once', async () => {
    const getUsedCategoryIds = vi.fn(async () => new Set([CATEGORY_ID]));
    const context = {
      injector: {
        get: (token: unknown) => {
          if (token === DepreciationProvider) return { getUsedCategoryIds };
          throw new Error(`Unexpected provider token: ${String(token)}`);
        },
      },
    };
    const used = depreciationCategoryRow({ id: CATEGORY_ID, name: 'Used', percentage: '33' });
    const unused = depreciationCategoryRow({ id: 'unused', name: 'Unused', percentage: '7' });

    expect(await fields['inUse']!(used, {}, context)).toBe(true);
    expect(await fields['inUse']!(unused, {}, context)).toBe(false);
  });
});
