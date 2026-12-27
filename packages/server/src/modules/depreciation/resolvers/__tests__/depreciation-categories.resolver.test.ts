import { describe, expect, it, vi } from 'vitest';
import { depreciationCategoryRow } from '../../../../test-utils/depreciation-category-row.js';
import { DepreciationCategoriesProvider } from '../../providers/depreciation-categories.provider.js';
import { DepreciationProvider } from '../../providers/depreciation.provider.js';
import { depreciationResolvers } from '../depreciation.resolver.js';

/* All ids and values are made up. */

const CATEGORY_ID = 'category-computers';

type UpdateResolver = (
  parent: unknown,
  args: { input: { id: string; name?: string | null; percentage?: number | null } },
  context: { injector: { get: (token: unknown) => unknown } },
) => Promise<unknown>;

const update = depreciationResolvers.Mutation!.updateDepreciationCategory as unknown as UpdateResolver;

function makeContext(rows: unknown[]) {
  const updateDepreciationCategory = vi.fn(async () => rows);
  const injector = {
    get: (token: unknown) => {
      if (token === DepreciationCategoriesProvider) {
        return { updateDepreciationCategory };
      }
      throw new Error(`Unexpected provider token: ${String(token)}`);
    },
  };
  return { context: { injector }, updateDepreciationCategory };
}

describe('updateDepreciationCategory', () => {
  it('updates the category the input names by its id', async () => {
    const updated = { id: CATEGORY_ID, name: 'Computers', percentage: '25' };
    const { context, updateDepreciationCategory } = makeContext([updated]);

    const result = await update({}, { input: { id: CATEGORY_ID, percentage: 25 } }, context);

    expect(updateDepreciationCategory).toHaveBeenCalledWith({
      depreciationCategoryId: CATEGORY_ID,
      name: undefined,
      percentage: 25,
    });
    expect(result).toBe(updated);
  });

  it('returns an error when no category has that id', async () => {
    const { context } = makeContext([]);

    const result = await update({}, { input: { id: 'missing', name: 'Vehicles' } }, context);

    expect(result).toEqual({
      __typename: 'CommonError',
      message: 'Error updating depreciation category',
    });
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
