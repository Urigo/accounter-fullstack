import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import { FinancialEntitiesProvider } from '../../../financial-entities/providers/financial-entities.provider.js';
import { ChargesProvider } from '../../providers/charges.provider.js';
import { chargesResolvers } from '../charges.resolver.js';

/**
 * `Query.node` and `Query.nodes`: fetching an object again by its id alone. An id is looked up as a
 * charge first, then as a business or tax category (`node.helper.test.ts`), and anything that is
 * none of them comes back as null instead of failing the request.
 */

const CHARGE_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';

function contextWithCharges(charges: Record<string, { id: string }>) {
  const load = vi.fn(async (id: string) => charges[id]);
  const injector = {
    get: (token: unknown) => {
      if (token === ChargesProvider) {
        return { getChargeByIdLoader: { load } };
      }
      if (token === FinancialEntitiesProvider) {
        return { getFinancialEntityByIdLoader: { load: async () => undefined } };
      }
      throw new Error('unexpected provider requested');
    },
  } as unknown as Injector;
  return { context: { injector } as never, load };
}

// The resolver map is typed against the generated module types; calling the fields directly is
// enough to observe what they look up and return.
const node = chargesResolvers.Query!.node as unknown as (
  parent: unknown,
  args: { id: string },
  context: unknown,
) => Promise<unknown>;
const nodes = chargesResolvers.Query!.nodes as unknown as (
  parent: unknown,
  args: { ids: string[] },
  context: unknown,
) => Promise<unknown[]>;

describe('Query.node', () => {
  it('returns the charge with that id', async () => {
    const charge = { id: CHARGE_ID };
    const { context } = contextWithCharges({ [CHARGE_ID]: charge });

    expect(await node(null, { id: CHARGE_ID }, context)).toBe(charge);
  });

  it('returns null for an id no visible charge has', async () => {
    const { context } = contextWithCharges({});

    expect(await node(null, { id: OTHER_ID }, context)).toBeNull();
  });

  it('returns null for an id that is not a UUID, without querying', async () => {
    const { context, load } = contextWithCharges({});

    expect(await node(null, { id: 'charge-1' }, context)).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });
});

describe('Query.nodes', () => {
  it('keeps the order asked and leaves null where there is no charge', async () => {
    const charge = { id: CHARGE_ID };
    const { context, load } = contextWithCharges({ [CHARGE_ID]: charge });

    expect(await nodes(null, { ids: [OTHER_ID, 'nope', CHARGE_ID] }, context)).toEqual([
      null,
      null,
      charge,
    ]);
    expect(load).toHaveBeenCalledTimes(2);
  });
});
