import type { Injector } from 'graphql-modules';
import { changeAdminContextSettings } from '../../admin-context/helpers/locked-year-settings.helper.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { TaxCategoriesProvider } from '../../financial-entities/providers/tax-categories.provider.js';

/**
 * Creates the tax category business trips are booked to and makes it the business's, when it has
 * none: without it no expense of a trip can be approved. Call it inside the scope of the set-up.
 * It gets no sort code, since which one fits is for the bookkeeper to say.
 */
export async function createTripTaxCategory(
  context: { injector: Injector; request?: Request },
  { ownerId, name }: { ownerId: string; name: string },
): Promise<void> {
  const { injector } = context;
  const [entity] = await injector.get(FinancialEntitiesProvider).insertFinancialEntity({
    ownerId,
    name,
    type: 'tax_category',
    sortCode: null,
    irsCode: null,
    isActive: true,
  });
  if (!entity) {
    throw new Error('The tax category of business trips was not created');
  }
  await injector.get(TaxCategoriesProvider).insertTaxCategory({
    id: entity.id,
    ownerId,
    hashavshevetName: null,
    taxExcluded: false,
    revalueAtYearEnd: false,
  });
  const roles = { ownerId, businessTripTaxCategoryId: entity.id };
  await changeAdminContextSettings(
    context,
    { mutation: 'setUpEmployeeExpenses', context: roles },
    () => injector.get(AdminContextProvider).updateAdminContext(roles),
  );
}
