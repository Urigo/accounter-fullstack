import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import { BusinessesProvider } from '../../../financial-entities/providers/businesses.provider.js';
import { FinancialEntitiesProvider } from '../../../financial-entities/providers/financial-entities.provider.js';
import { TaxCategoriesProvider } from '../../../financial-entities/providers/tax-categories.provider.js';
import { ChargesProvider } from '../../providers/charges.provider.js';
import { loadNode, nodeTypeName } from '../node.helper.js';

// Synthetic ids only.
const CHARGE = '00000000-0000-4000-8000-000000000001';
const BUSINESS = '00000000-0000-4000-8000-000000000002';
const TAX_CATEGORY = '00000000-0000-4000-8000-000000000003';
const MISSING = '00000000-0000-4000-8000-000000000004';

const loader = (rows: Record<string, object>) => ({
  load: vi.fn(async (id: string) => rows[id]),
});

function injectorWith() {
  const charges = loader({ [CHARGE]: { id: CHARGE, type: 'COMMON' } });
  const entities = loader({
    [BUSINESS]: { id: BUSINESS, type: 'business' },
    [TAX_CATEGORY]: { id: TAX_CATEGORY, type: 'tax_category' },
  });
  const businesses = loader({ [BUSINESS]: { id: BUSINESS, name: 'Acme' } });
  const taxCategories = loader({ [TAX_CATEGORY]: { id: TAX_CATEGORY, name: 'Revenue' } });
  const providers = new Map<unknown, unknown>([
    [ChargesProvider, { getChargeByIdLoader: charges }],
    [FinancialEntitiesProvider, { getFinancialEntityByIdLoader: entities }],
    [BusinessesProvider, { getBusinessByIdLoader: businesses }],
    [TaxCategoriesProvider, { taxCategoryByIdLoader: taxCategories }],
  ]);
  const injector = { get: (token: unknown) => providers.get(token) } as unknown as Injector;
  return { injector, charges, entities };
}

describe('node lookup', () => {
  it('finds a charge, typed by its charge type', async () => {
    const { injector, entities } = injectorWith();
    const node = await loadNode(CHARGE, injector);
    expect(node).toMatchObject({ id: CHARGE });
    expect(await nodeTypeName(node!, injector)).toBe('CommonCharge');
    expect(entities.load).not.toHaveBeenCalled();
  });

  it('finds a business and a tax category, typed as such', async () => {
    const { injector } = injectorWith();
    const business = await loadNode(BUSINESS, injector);
    const taxCategory = await loadNode(TAX_CATEGORY, injector);
    expect(business).toMatchObject({ name: 'Acme' });
    expect(taxCategory).toMatchObject({ name: 'Revenue' });
    expect(await nodeTypeName(business!, injector)).toBe('LtdFinancialEntity');
    expect(await nodeTypeName(taxCategory!, injector)).toBe('TaxCategory');
  });

  it('gives null for an unknown id, and for anything but a UUID without a lookup', async () => {
    const { injector, charges } = injectorWith();
    expect(await loadNode(MISSING, injector)).toBeNull();
    expect(await loadNode('not-a-uuid', injector)).toBeNull();
    expect(charges.load).toHaveBeenCalledTimes(1);
  });
});
