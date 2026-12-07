import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ScopeProvider } from '../../../auth/providers/scope.provider.js';
import { CountriesProvider } from '../../../countries/providers/countries.provider.js';
import { AdminBusinessesProvider } from '../../../financial-entities/providers/admin-businesses.provider.js';
import { BusinessesProvider } from '../../../financial-entities/providers/businesses.provider.js';
import { Report1214ProfileProvider } from '../../../report-1214/providers/report-1214-profile.provider.js';
import { TaxIncentivesProvider } from '../../providers/tax-incentives.provider.js';
import { form901aResolvers } from '../form-901a.resolver.js';

/**
 * Characterisation of the form 901א header (company details), as the `report901a` resolver maps
 * them from the business, the admin business and the year's 1214 profile (invented company).
 * Everything the header does not depend on is stubbed.
 */

const OWNER_ID = '00000000-0000-0000-0000-0000000000aa';
const YEAR = 2024;

vi.mock('../../../auth/helpers/report-owner.helper.js', () => ({
  resolveReportOwner: async (_injector: unknown, ownerId: string) => ownerId,
  // never the active business: the 6111 cross-check is skipped
  isActiveReportOwner: async () => false,
}));
vi.mock('../../../reports/helpers/annual-revenue-data.helper.js', () => ({
  getAnnualRevenueRecords: async () => [],
}));

type Row = Record<string, string | null | undefined>;

const BUSINESS: Row = {
  name: 'Acme Ltd',
  hebrew_name: 'אקמי בע"מ',
  vat_number: '514000009',
  address: 'Herzl 1',
  address_hebrew: 'רחוב הרצל 1',
  city: 'תל אביב',
  zip_code: '6100000',
};
const ADMIN: Row = { name: 'Acme Admin', tax_assessing_office: 'תל אביב 3' };

let business: Row | undefined;
let admin: Row | undefined;
let profileCompany: Record<string, unknown> | undefined;

function injector() {
  return {
    get: (token: unknown) => {
      switch (token) {
        case TaxIncentivesProvider:
          return { getRegimesByOwnerIdLoader: { load: async () => [] } };
        case AdminBusinessesProvider:
          return { getAdminBusinessByIdLoader: { load: async () => admin } };
        case BusinessesProvider:
          return { getBusinessByIdLoader: { load: async () => business } };
        case ScopeProvider:
          return { getBusinessPreference: async () => 'ILS' };
        case Report1214ProfileProvider:
          return {
            getProfileByOwnerAndYearLoader: {
              load: async () => (profileCompany ? { company: profileCompany } : null),
            },
          };
        case CountriesProvider:
          return { getCountryByCodeLoader: { load: async () => ({ name: 'Israel' }) } };
        default:
          throw new Error(`unexpected provider ${String(token)}`);
      }
    },
  } as unknown as Injector;
}

async function header() {
  const resolve = form901aResolvers.Query!.report901a as unknown as (
    parent: unknown,
    args: { ownerId: string; year: number },
    context: { injector: Injector },
  ) => Promise<{ header: Record<string, unknown> }>;
  const result = await resolve(null, { ownerId: OWNER_ID, year: YEAR }, { injector: injector() });
  const { companyName, taxFileNumber, address, activityDomain, assessingOffice } = result.header;
  return { companyName, taxFileNumber, address, activityDomain, assessingOffice };
}

beforeEach(() => {
  business = { ...BUSINESS };
  admin = { ...ADMIN };
  profileCompany = undefined;
});

describe('report901a header (characterisation of the company details)', () => {
  it('takes the details from the books', async () => {
    expect(await header()).toEqual({
      companyName: 'אקמי בע"מ',
      taxFileNumber: '514000009',
      address: 'רחוב הרצל 1, תל אביב 6100000',
      activityDomain: null,
      assessingOffice: 'תל אביב 3',
    });
  });

  it('lets the 1214 profile of the year override the name, the address and the activity', async () => {
    profileCompany = {
      registeredName: 'שם רשום בע"מ',
      businessAddress: 'דרך בגין 2, תל אביב',
      occupationDescription: 'פיתוח תוכנה',
      // 1214 mailing details are not part of the 901א header
      mailingAddress: 'ת.ד. 5, תל אביב',
    };
    expect(await header()).toEqual({
      companyName: 'שם רשום בע"מ',
      taxFileNumber: '514000009',
      address: 'דרך בגין 2, תל אביב',
      activityDomain: 'פיתוח תוכנה',
      assessingOffice: 'תל אביב 3',
    });
  });

  it('names the business when it has no Hebrew name, then the admin business when it has no name', async () => {
    business = { ...BUSINESS, hebrew_name: ' ' };
    expect((await header()).companyName).toBe('Acme Ltd');
    business = { ...BUSINESS, hebrew_name: null, name: '  ' };
    expect((await header()).companyName).toBe('Acme Admin');
    business = undefined;
    expect((await header()).companyName).toBe('Acme Admin');
  });

  it('composes the address from the English address when the Hebrew one is blank', async () => {
    business = { ...BUSINESS, address_hebrew: '  ' };
    expect((await header()).address).toBe('Herzl 1, תל אביב 6100000');
  });

  it('leaves out the empty parts of the address, and reports no address when none is set', async () => {
    business = { ...BUSINESS, city: null, zip_code: ' ' };
    expect((await header()).address).toBe('רחוב הרצל 1');
    business = { ...BUSINESS, address: null, address_hebrew: null, city: null, zip_code: null };
    expect((await header()).address).toBeNull();
    business = undefined;
    expect((await header()).address).toBeNull();
  });

  it('reports blank details as unset', async () => {
    business = { ...BUSINESS, vat_number: ' ' };
    admin = { ...ADMIN, tax_assessing_office: ' ' };
    profileCompany = { occupationDescription: ' ', businessAddress: ' ' };
    const result = await header();
    expect(result).toMatchObject({
      taxFileNumber: null,
      assessingOffice: null,
      activityDomain: null,
    });
    // a blank override does not hide the address of the books
    expect(result.address).toBe('רחוב הרצל 1, תל אביב 6100000');
  });
});
