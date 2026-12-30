import { GraphQLError } from 'graphql';
import { Injector } from 'graphql-modules';
import type { UpdateBusinessInput } from '../../../__generated__/types.js';
import { getActingUserId } from '../../auth/helpers/acting-user.helper.js';
import { updateGreenInvoiceClient } from '../../green-invoice/helpers/green-invoice-clients.helper.js';
import { BusinessesProvider } from '../providers/businesses.provider.js';
import { FinancialEntitiesProvider } from '../providers/financial-entities.provider.js';
import { TaxCategoriesProvider } from '../providers/tax-categories.provider.js';
import type {
  IGetBusinessesByIdsResult,
  IInsertBusinessTaxCategoryParams,
  IUpdateBusinessParams,
} from '../types.js';
import type { SuggestionData } from './business-suggestion-data-schema.helper.js';
import { updateSuggestions } from './businesses.helper.js';
import {
  hasFinancialEntitiesCoreProperties,
  irsCodeUpdateParams,
} from './financial-entities.helper.js';

/**
 * The Part D columns of an update. The enums name "no value" (`UNRELATED`, `DEFAULT`), which the
 * column stores as null, so each carries a flag that says the column is being set: the update
 * keeps a column its flag does not set. The flags are `true` or null, never `false`, because
 * `updateSingleBusiness` skips the update when every param is null.
 */
/** The `related_party_relation` column for a GraphQL relation: `UNRELATED`, null and omitted are NULL. */
export function relationColumn(
  value: UpdateBusinessInput['relatedPartyRelation'],
): IUpdateBusinessParams['relatedPartyRelation'] {
  return value == null || value === 'UNRELATED' ? null : value;
}

/** The `rnd_role` column for a GraphQL role: `DEFAULT`, null and omitted are NULL. */
export function roleColumn(
  value: UpdateBusinessInput['rndRole'],
): IUpdateBusinessParams['rndRole'] {
  return value == null || value === 'DEFAULT' ? null : value;
}

export function relatedPartyParams(
  fields: Pick<UpdateBusinessInput, 'relatedPartyRelation' | 'rndRole'>,
): Pick<
  IUpdateBusinessParams,
  'relatedPartyRelation' | 'rndRole' | 'setRelatedPartyRelation' | 'setRndRole'
> {
  const { relatedPartyRelation, rndRole } = fields;
  return {
    setRelatedPartyRelation: relatedPartyRelation == null ? null : true,
    relatedPartyRelation: relationColumn(relatedPartyRelation),
    setRndRole: rndRole == null ? null : true,
    rndRole: roleColumn(rndRole),
  };
}

/**
 * Update a single business' core financial-entity fields, business fields, suggestions and
 * tax-category match, then sync the green-invoice client. Throws on failure; returns the
 * refreshed business on success. Shared by the `updateBusiness` and `batchUpdateBusinesses`
 * mutations.
 *
 * The entity fields are written first: a change of classification that the locked period does
 * not allow (`LockedPeriodClassificationError`) is refused before anything else is written.
 */
export async function updateSingleBusiness(
  injector: Injector,
  businessId: string,
  ownerId: string,
  fields: UpdateBusinessInput,
): Promise<IGetBusinessesByIdsResult> {
  if (hasFinancialEntitiesCoreProperties(fields)) {
    await injector.get(FinancialEntitiesProvider).updateFinancialEntity(
      {
        ...fields,
        financialEntityId: businessId,
        ...irsCodeUpdateParams(fields),
        fromYear: fields.classificationFromYear,
        isActive: fields.isActive ?? null,
      },
      { userId: await getActingUserId(injector) },
    );
  }

  let suggestionData: SuggestionData | null = null;
  if (fields.suggestions) {
    const currentBusiness = await injector
      .get(BusinessesProvider)
      .getBusinessByIdLoader.load(businessId);
    if (!currentBusiness) {
      throw new GraphQLError(`Business ID="${businessId}" not found`);
    }
    suggestionData = updateSuggestions(fields.suggestions, currentBusiness.suggestion_data);
  }

  const adjustedFields: IUpdateBusinessParams = {
    address: fields.address,
    city: fields.city,
    zipCode: fields.zipCode,
    email: fields.email,
    exemptDealer: fields.exemptDealer,
    vatNumber: fields.governmentId,
    hebrewName: fields.hebrewName,
    phoneNumber: fields.phoneNumber,
    website: fields.website,
    optionalVat: fields.optionalVAT,
    isReceiptEnough: fields.isReceiptEnough ?? null,
    isDocumentsOptional: fields.isDocumentsOptional ?? null,
    country: fields.country,
    suggestionData,
    pcn874RecordTypeOverride: fields.pcn874RecordType,
    ...relatedPartyParams(fields),
  };

  if (Object.values(adjustedFields).some(field => field != null)) {
    await injector
      .get(BusinessesProvider)
      .updateBusiness({ ...adjustedFields, businessId })
      .catch((e: Error) => {
        const message = `Error updating business ID="${businessId}"`;
        console.error(`${message}: ${e}`);
        if (e instanceof GraphQLError) {
          throw e;
        }
        throw new Error(message);
      });
  }

  if (fields.taxCategory) {
    const taxCategoryParams: IInsertBusinessTaxCategoryParams = {
      businessId,
      ownerId,
      taxCategoryId: fields.taxCategory,
    };
    const taxCategoriesProvider = injector.get(TaxCategoriesProvider);
    const taxCategoryMatchLoader = taxCategoriesProvider.taxCategoryByBusinessIDsLoader;
    // check whether a match already exists rather than insert-then-catch-update, which
    // would log false-positive errors and (inside a transaction) abort it on conflict
    const existingTaxCategory = await taxCategoryMatchLoader.load(businessId);
    if (existingTaxCategory) {
      await taxCategoriesProvider.updateBusinessTaxCategory(taxCategoryParams).catch((e: Error) => {
        const message = `Error updating tax category for business ID="${businessId}"`;
        console.error(`${message}: ${e}`);
        throw new Error(message);
      });
    } else {
      await taxCategoriesProvider.insertBusinessTaxCategory(taxCategoryParams).catch((e: Error) => {
        const message = `Error inserting tax category for business ID="${businessId}"`;
        console.error(`${message}: ${e}`);
        throw new Error(message);
      });
    }
    taxCategoryMatchLoader.clear(businessId);
  }

  const updatedBusiness = await injector
    .get(BusinessesProvider)
    .getBusinessByIdLoader.load(businessId);
  if (!updatedBusiness) {
    throw new Error(`Updated business not found`);
  }

  // update green invoice client if needed
  await updateGreenInvoiceClient(businessId, injector, fields);

  return updatedBusiness;
}
