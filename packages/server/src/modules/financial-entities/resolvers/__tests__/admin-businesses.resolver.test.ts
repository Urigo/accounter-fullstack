import { describe, expect, it, vi } from 'vitest';
import type { Injector } from 'graphql-modules';
import { AdminBusinessesProvider } from '../../providers/admin-businesses.provider.js';
import { adminBusinessesResolvers } from '../admin-businesses.resolver.js';

const BUSINESS_ID = '00000000-0000-4000-8000-0000000000ab';

type Resolver = (
  parent: unknown,
  args: { businessId: string; fields: Record<string, unknown> },
  context: { injector: Injector },
) => Promise<unknown>;

const updateAdminBusiness = adminBusinessesResolvers.Mutation!
  .updateAdminBusiness as unknown as Resolver;

function setup() {
  const update = vi.fn(async () => ({}));
  const provider = {
    updateAdminBusiness: update,
    getAdminBusinessByIdLoader: { load: vi.fn(async (id: string) => ({ id })) },
  };
  const injector = {
    get: (token: unknown) => (token === AdminBusinessesProvider ? provider : undefined),
  } as unknown as Injector;
  return { injector, update };
}

describe('Mutation.updateAdminBusiness clearable input mapping', () => {
  it('maps null/empty values to clear values for the provider', async () => {
    const { injector, update } = setup();

    await updateAdminBusiness(
      null,
      {
        businessId: BUSINESS_ID,
        fields: {
          withholdingTaxCompanyId: null,
          taxAdvancesAnnualIds: null,
          taxAdvancesRates: [],
          withholdingTaxAnnualIds: null,
          socialSecurityEmployerIds: null,
          taxAssessingOffice: null,
        },
      },
      { injector },
    );

    expect(update).toHaveBeenCalledWith({
      id: BUSINESS_ID,
      registrationDate: undefined,
      companyTaxId: '',
      taxAdvancesIds: [],
      advanceTaxRates: [],
      withholdingTaxAnnualIds: [],
      socialSecurityEmployerIds: [],
      taxAssessingOffice: '',
      taxRepresentativeName: undefined,
      taxRepresentativeLicense: undefined,
      vcInvestmentYear: undefined,
      fax: undefined,
      occupationDescription: undefined,
      mailingAddress: undefined,
      booksAddress: undefined,
    });
  });

  it('keeps omitted fields undefined and passes the registration date through', async () => {
    const { injector, update } = setup();

    await updateAdminBusiness(
      null,
      { businessId: BUSINESS_ID, fields: { registrationDate: '2024-02-03' } },
      { injector },
    );

    expect(update).toHaveBeenCalledWith({
      id: BUSINESS_ID,
      registrationDate: '2024-02-03',
      companyTaxId: undefined,
      taxAdvancesIds: undefined,
      advanceTaxRates: undefined,
      withholdingTaxAnnualIds: undefined,
      socialSecurityEmployerIds: undefined,
      taxAssessingOffice: undefined,
      taxRepresentativeName: undefined,
      taxRepresentativeLicense: undefined,
      vcInvestmentYear: undefined,
      fax: undefined,
      occupationDescription: undefined,
      mailingAddress: undefined,
      booksAddress: undefined,
    });
  });
});
