import type { Injector } from 'graphql-modules';
import type { ChargeTypeEnum } from '../../../shared/enums.js';
import { isUUID } from '../../../shared/helpers/misc.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { TaxCategoriesProvider } from '../../financial-entities/providers/tax-categories.provider.js';
import type {
  IGetAllTaxCategoriesResult,
  IGetBusinessesByIdsResult,
} from '../../financial-entities/types.js';
import { ChargesProvider } from '../providers/charges.provider.js';
import type { IGetChargesByIdsResult } from '../types.js';
import { getChargeType } from './charge-type.js';

/**
 * `Query.node`: an object by its id alone. Charges, businesses and tax categories are nodes; their
 * ids are UUIDs, unique across the three tables.
 */
type NodeObject = IGetChargesByIdsResult | IGetBusinessesByIdsResult | IGetAllTaxCategoriesResult;

/** The GraphQL type of each financial entity `loadNode` returned; anything else is a charge. */
const entityTypes = new WeakMap<object, 'LtdFinancialEntity' | 'TaxCategory'>();

/**
 * The object with this id, or null (no such object, one outside the read scope, or not a UUID).
 * A charge is looked up first: charges are by far the most fetched nodes (the rows of All Charges),
 * so a financial entity costs the extra lookup, not a charge.
 */
export async function loadNode(id: string, injector: Injector): Promise<NodeObject | null> {
  // Anything but a UUID is a query error in the loaders, and no object either way.
  if (!isUUID(id)) {
    return null;
  }
  const charge = await injector.get(ChargesProvider).getChargeByIdLoader.load(id);
  if (charge) {
    return charge;
  }
  const entity = await injector
    .get(FinancialEntitiesProvider)
    .getFinancialEntityByIdLoader.load(id);
  if (entity?.type === 'business') {
    const business = await injector.get(BusinessesProvider).getBusinessByIdLoader.load(id);
    if (business) {
      entityTypes.set(business, 'LtdFinancialEntity');
    }
    return business ?? null;
  }
  if (entity?.type === 'tax_category') {
    const taxCategory = await injector.get(TaxCategoriesProvider).taxCategoryByIdLoader.load(id);
    if (taxCategory) {
      entityTypes.set(taxCategory, 'TaxCategory');
    }
    return taxCategory ?? null;
  }
  return null;
}

type NodeTypeName = `${ChargeTypeEnum}` | 'LtdFinancialEntity' | 'TaxCategory';

/** The GraphQL type of an object `loadNode` returned. */
export async function nodeTypeName(object: NodeObject, injector: Injector): Promise<NodeTypeName> {
  return (
    entityTypes.get(object) ??
    (String(await getChargeType(object as IGetChargesByIdsResult, injector)) as `${ChargeTypeEnum}`)
  );
}
