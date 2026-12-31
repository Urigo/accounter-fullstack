import type { Injector } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports -- type-only, for the transaction client
import type { PoolClient } from 'pg';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';

/**
 * Creates the business record of an employee, inside the transaction of `client`, and returns its
 * id. The books know a person who is owed money as a business, whether or not they are on the
 * payroll.
 */
export async function createEmployeeBusiness(
  injector: Injector,
  params: { ownerId: string; name: string; email: string | null; country: string },
  client: PoolClient,
): Promise<string> {
  const { ownerId, name, email, country } = params;
  const entity = await injector
    .get(FinancialEntitiesProvider)
    .insertFinancialEntity(
      { ownerId, name, type: 'business', sortCode: null, irsCode: null, isActive: true },
      client,
    );
  const id = entity[0]?.id;
  if (!id) {
    throw new Error('Failed to create the business of an employee');
  }
  await injector.get(BusinessesProvider).insertBusiness(
    {
      id,
      ownerId,
      country,
      email,
      phoneNumber: null,
      address: null,
      governmentId: null,
      hebrewName: null,
      city: null,
      zipCode: null,
      website: null,
      exemptDealer: false,
      optionalVat: false,
      isReceiptEnough: false,
      isDocumentsOptional: false,
      suggestions: null,
      // what an employee bought is reported to the VAT authority as petty cash
      pcn874RecordTypeOverride: 'K',
      relatedPartyRelation: null,
      rndRole: null,
    },
    client,
  );
  return id;
}
