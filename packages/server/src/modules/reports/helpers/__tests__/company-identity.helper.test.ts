import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import { AdminBusinessesProvider } from '../../../financial-entities/providers/admin-businesses.provider.js';
import { BusinessesProvider } from '../../../financial-entities/providers/businesses.provider.js';
import { Report1214ProfileProvider } from '../../../report-1214/providers/report-1214-profile.provider.js';
import {
  composeAddress,
  loadCompanyIdentity,
  resolveCompanyIdentity,
  type CompanyIdentityAdminBusiness,
  type CompanyIdentityBusiness,
} from '../company-identity.helper.js';

/** An invented company. */
const BUSINESS: CompanyIdentityBusiness = {
  name: 'Acme Ltd',
  hebrew_name: 'אקמי בע"מ',
  vat_number: '514000009',
  address: 'Herzl 1',
  address_hebrew: 'רחוב הרצל 1',
  city: 'תל אביב',
  zip_code: '6100000',
  email: 'office@example.com',
  phone_number: '03-1234567',
};

const ADMIN: CompanyIdentityAdminBusiness = {
  registration_date: '2015-04-01',
  tax_assessing_office: 'תל אביב 3',
  tax_representative_name: 'רואה חשבון לדוגמה',
  tax_representative_license: '12345',
};

describe('composeAddress', () => {
  it('joins street, city and zip, skipping empty parts', () => {
    expect(composeAddress('רחוב הרצל 1', 'תל אביב', '6100000')).toBe(
      'רחוב הרצל 1, תל אביב 6100000',
    );
    expect(composeAddress(' רחוב הרצל 1 ', ' ', null)).toBe('רחוב הרצל 1');
    expect(composeAddress(null, 'תל אביב', '6100000')).toBe('תל אביב 6100000');
    expect(composeAddress(null, '', undefined)).toBeUndefined();
  });
});

describe('resolveCompanyIdentity', () => {
  it('maps the books and the admin business', () => {
    expect(
      resolveCompanyIdentity({ business: BUSINESS, adminBusiness: ADMIN, profile1214: null }),
    ).toEqual({
      companyName: 'אקמי בע"מ',
      name: 'Acme Ltd',
      hebrewName: 'אקמי בע"מ',
      fileNumber: '514000009',
      street: 'רחוב הרצל 1',
      city: 'תל אביב',
      zipCode: '6100000',
      booksAddress: 'רחוב הרצל 1, תל אביב 6100000',
      businessAddressOverride: undefined,
      address: 'רחוב הרצל 1, תל אביב 6100000',
      phone: '03-1234567',
      email: 'office@example.com',
      occupationDescription: undefined,
      assessingOffice: 'תל אביב 3',
      incorporationDate: '2015-04-01', // businesses_admin.registration_date
      taxRepresentativeName: 'רואה חשבון לדוגמה',
      taxRepresentativeLicense: '12345',
    });
  });

  it('lets the 1214 profile override the name, the business address, the email and the activity', () => {
    const identity = resolveCompanyIdentity({
      business: BUSINESS,
      adminBusiness: ADMIN,
      profile1214: {
        registeredName: ' שם רשום בע"מ ',
        businessAddress: ' דרך בגין 2, תל אביב ',
        email: 'books@example.com',
        occupationDescription: ' פיתוח תוכנה ',
      },
    });
    expect(identity).toMatchObject({
      companyName: 'שם רשום בע"מ',
      businessAddressOverride: 'דרך בגין 2, תל אביב',
      address: 'דרך בגין 2, תל אביב',
      email: 'books@example.com',
      occupationDescription: 'פיתוח תוכנה',
      // the books stay available next to the override
      booksAddress: 'רחוב הרצל 1, תל אביב 6100000',
      hebrewName: 'אקמי בע"מ',
    });
  });

  it('picks the company name as registered name, then Hebrew name, then name', () => {
    const name = (
      business: Partial<CompanyIdentityBusiness>,
      registeredName?: string,
    ) =>
      resolveCompanyIdentity({
        business: { ...BUSINESS, ...business },
        adminBusiness: null,
        profile1214: { registeredName },
      }).companyName;
    expect(name({}, 'Registered')).toBe('Registered');
    expect(name({}, ' ')).toBe('אקמי בע"מ');
    expect(name({ hebrew_name: ' ' })).toBe('Acme Ltd');
    expect(name({ hebrew_name: null, name: '  ' })).toBeUndefined();
  });

  it('prefers the Hebrew address, then the address, and leaves out empty parts', () => {
    const address = (business: Partial<CompanyIdentityBusiness>) =>
      resolveCompanyIdentity({
        business: { ...BUSINESS, ...business },
        adminBusiness: null,
      }).booksAddress;
    expect(address({ address_hebrew: ' ' })).toBe('Herzl 1, תל אביב 6100000');
    expect(address({ city: null, zip_code: ' ' })).toBe('רחוב הרצל 1');
    expect(
      address({ address: null, address_hebrew: null, city: null, zip_code: null }),
    ).toBeUndefined();
  });

  it('gives the parts of the books address, never those of the 1214 profile', () => {
    const parts = (business: Partial<CompanyIdentityBusiness>) => {
      const { street, city, zipCode } = resolveCompanyIdentity({
        business: { ...BUSINESS, ...business },
        adminBusiness: null,
        profile1214: { businessAddress: 'דרך בגין 2, חיפה' },
      });
      return { street, city, zipCode };
    };
    expect(parts({ city: ' תל אביב ' })).toEqual({
      street: 'רחוב הרצל 1',
      city: 'תל אביב',
      zipCode: '6100000',
    });
    expect(parts({ address_hebrew: ' ', city: ' ', zip_code: null })).toEqual({
      street: 'Herzl 1',
      city: undefined,
      zipCode: undefined,
    });
  });

  it('trims the text facts and leaves the unset ones undefined', () => {
    const identity = resolveCompanyIdentity({
      business: { ...BUSINESS, vat_number: ' 514000009 ', phone_number: ' ', email: null },
      adminBusiness: { tax_assessing_office: ' ', registration_date: null },
    });
    expect(identity).toMatchObject({
      fileNumber: '514000009',
      phone: undefined,
      email: undefined,
      assessingOffice: undefined,
      incorporationDate: undefined,
    });
  });

  it('keeps the name as stored (form 1342 prints it untrimmed)', () => {
    const identity = resolveCompanyIdentity({
      business: { ...BUSINESS, name: ' Acme Ltd ' },
      adminBusiness: ADMIN,
    });
    expect(identity).toMatchObject({ name: ' Acme Ltd ', companyName: 'אקמי בע"מ' });
  });

  it('resolves the business address: the profile override, else the books address', () => {
    const address = (businessAddress?: string) =>
      resolveCompanyIdentity({
        business: BUSINESS,
        adminBusiness: null,
        profile1214: { businessAddress },
      });
    expect(address().address).toBe('רחוב הרצל 1, תל אביב 6100000');
    expect(address(' ').address).toBe('רחוב הרצל 1, תל אביב 6100000');
    expect(address('דרך בגין 2, תל אביב')).toMatchObject({
      address: 'דרך בגין 2, תל אביב',
      booksAddress: 'רחוב הרצל 1, תל אביב 6100000',
    });
    expect(
      resolveCompanyIdentity({
        business: { ...BUSINESS, address: null, address_hebrew: null, city: null, zip_code: null },
        adminBusiness: null,
      }).address,
    ).toBeUndefined();
  });

  it('has no facts for a missing business and admin business', () => {
    const identity = resolveCompanyIdentity({ business: null, adminBusiness: undefined });
    expect(Object.values(identity).every(value => value === undefined)).toBe(true);
  });
});

describe('loadCompanyIdentity', () => {
  const OWNER_ID = '00000000-0000-0000-0000-0000000000aa';
  const loads: string[] = [];

  function injectorOf(
    business: CompanyIdentityBusiness | undefined,
    profileRow: { company: Record<string, unknown> } | null,
  ) {
    loads.length = 0;
    return {
      get: (token: unknown) => {
        if (token === BusinessesProvider) {
          return { getBusinessByIdLoader: { load: async () => business } };
        }
        if (token === AdminBusinessesProvider) {
          return { getAdminBusinessByIdLoader: { load: async () => ADMIN } };
        }
        if (token === Report1214ProfileProvider) {
          return {
            getProfileByOwnerAndYearLoader: {
              load: async (key: { ownerId: string; year: number }) => {
                loads.push(`${key.ownerId}:${key.year}`);
                return profileRow;
              },
            },
          };
        }
        throw new Error('unexpected provider');
      },
    } as unknown as Injector;
  }

  it("applies the year's 1214 profile", async () => {
    const injector = injectorOf(BUSINESS, { company: { registeredName: 'שם רשום בע"מ' } });
    const identity = await loadCompanyIdentity(injector, OWNER_ID, 2024);
    expect(identity.companyName).toBe('שם רשום בע"מ');
    expect(identity.assessingOffice).toBe('תל אביב 3');
    expect(loads).toEqual([`${OWNER_ID}:2024`]);
  });

  it('works without a stored profile', async () => {
    const identity = await loadCompanyIdentity(injectorOf(BUSINESS, null), OWNER_ID, 2024);
    expect(identity.companyName).toBe('אקמי בע"מ');
  });

  it('reads no profile with apply1214Profile: false: the books alone', async () => {
    const injector = injectorOf(BUSINESS, { company: { registeredName: 'שם רשום בע"מ' } });
    const identity = await loadCompanyIdentity(injector, OWNER_ID, 2024, {
      apply1214Profile: false,
    });
    expect(identity.companyName).toBe('אקמי בע"מ');
    expect(loads).toEqual([]);
  });

  it('returns an identity without facts for a missing business, unless one is required', async () => {
    const injector = injectorOf(undefined, null);
    expect(await loadCompanyIdentity(injector, OWNER_ID, 2024)).toMatchObject({
      companyName: undefined,
      assessingOffice: 'תל אביב 3',
    });
    await expect(
      loadCompanyIdentity(injector, OWNER_ID, 2024, { requireBusiness: true }),
    ).rejects.toThrow(`Business ID="${OWNER_ID}" not found`);
  });
});
