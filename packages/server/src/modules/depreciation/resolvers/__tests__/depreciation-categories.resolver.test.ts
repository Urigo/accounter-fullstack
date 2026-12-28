import { describe, expect, it, vi } from 'vitest';
import { DepreciationCategoriesProvider } from '../../providers/depreciation-categories.provider.js';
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
