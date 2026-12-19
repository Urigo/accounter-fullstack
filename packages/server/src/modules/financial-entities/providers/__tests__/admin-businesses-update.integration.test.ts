import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { AdminBusinessesProvider } from '../admin-businesses.provider.js';

let pool: Pool;

// Version and variant digits set: the update schema validates the id with `z.uuid()`.
const OWNER_ID = '00000000-0000-4000-8000-00000000ab00';

type TaxRepresentationRow = {
  tax_assessing_office: string | null;
  tax_representative_name: string | null;
  tax_representative_license: string | null;
};

function createMockAuthContextProvider(businessId: string): AuthContextProvider {
  return {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'apiKey' as const,
        token: 'test-token',
        tenant: { businessId },
        user: {
          userId: 'api-key:test',
          auth0UserId: null,
          email: '',
          roleId: 'admin',
          permissions: [],
          emailVerified: true,
          permissionsVersion: 0,
        },
      }),
  } as unknown as AuthContextProvider;
}

function createProvider(): AdminBusinessesProvider {
  return new AdminBusinessesProvider(
    new TenantAwareDBClient(new DBProvider(pool), createMockAuthContextProvider(OWNER_ID)),
  );
}

async function readRow(): Promise<TaxRepresentationRow> {
  const { rows } = await pool.query<TaxRepresentationRow>(
    `SELECT tax_assessing_office, tax_representative_name, tax_representative_license
     FROM accounter_schema.businesses_admin WHERE id = $1`,
    [OWNER_ID],
  );
  return rows[0];
}

async function cleanUp() {
  await pool.query('DELETE FROM accounter_schema.businesses_admin WHERE id = $1', [OWNER_ID]);
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [OWNER_ID]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [OWNER_ID]);
}

const ALL_SET = {
  tax_assessing_office: 'פקיד שומה תל אביב 3',
  tax_representative_name: 'רו"ח ישראל ישראלי',
  tax_representative_license: '123349',
};

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await cleanUp();

  // The tenant's own row is self-owned: entity first with a null owner, then the business and the
  // admin record pointing at itself.
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, 'admin-businesses-update-test-owner', 'business', NULL)`,
    [OWNER_ID],
  );
  await pool.query(
    `INSERT INTO accounter_schema.businesses (id, owner_id, country) VALUES ($1, $1, 'ISR')`,
    [OWNER_ID],
  );
  await pool.query(
    'INSERT INTO accounter_schema.businesses_admin (id, owner_id) VALUES ($1, $1)',
    [OWNER_ID],
  );
});

beforeEach(async () => {
  await pool.query(
    `UPDATE accounter_schema.businesses_admin
     SET tax_assessing_office = $2, tax_representative_name = $3, tax_representative_license = $4
     WHERE id = $1`,
    [
      OWNER_ID,
      ALL_SET.tax_assessing_office,
      ALL_SET.tax_representative_name,
      ALL_SET.tax_representative_license,
    ],
  );
});

afterAll(async () => {
  await cleanUp();
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

describe('AdminBusinessesProvider.updateAdminBusiness: tax representation fields', () => {
  it('sets all three fields, trimmed', async () => {
    await pool.query(
      `UPDATE accounter_schema.businesses_admin
       SET tax_assessing_office = NULL, tax_representative_name = NULL,
           tax_representative_license = NULL
       WHERE id = $1`,
      [OWNER_ID],
    );

    const result = await createProvider().updateAdminBusiness({
      id: OWNER_ID,
      taxAssessingOffice: ' פקיד שומה חיפה ',
      taxRepresentativeName: 'רו"ח דניאל ויצמן',
      taxRepresentativeLicense: ' 654321 ',
    });

    const expected = {
      tax_assessing_office: 'פקיד שומה חיפה',
      tax_representative_name: 'רו"ח דניאל ויצמן',
      tax_representative_license: '654321',
    };
    expect(result).toMatchObject(expected);
    expect(await readRow()).toEqual(expected);
  });

  it('updates one field and leaves the other two intact', async () => {
    await createProvider().updateAdminBusiness({
      id: OWNER_ID,
      taxRepresentativeLicense: '999999',
    });

    expect(await readRow()).toEqual({ ...ALL_SET, tax_representative_license: '999999' });
  });

  it("stores '' as NULL", async () => {
    await createProvider().updateAdminBusiness({
      id: OWNER_ID,
      taxAssessingOffice: '',
      taxRepresentativeName: '   ',
    });

    expect(await readRow()).toEqual({
      ...ALL_SET,
      tax_assessing_office: null,
      tax_representative_name: null,
    });
  });

  it('keeps every field when none is given', async () => {
    await createProvider().updateAdminBusiness({ id: OWNER_ID });

    expect(await readRow()).toEqual(ALL_SET);
  });
});

describe('AdminBusinessesProvider.updateAdminBusiness: venture capital investment year (Form 973 field 4)', () => {
  async function readVcYear(): Promise<number | null> {
    const { rows } = await pool.query<{ vc_investment_year: number | null }>(
      'SELECT vc_investment_year FROM accounter_schema.businesses_admin WHERE id = $1',
      [OWNER_ID],
    );
    return rows[0].vc_investment_year;
  }

  async function setVcYear(year: number | null) {
    await pool.query(
      'UPDATE accounter_schema.businesses_admin SET vc_investment_year = $2 WHERE id = $1',
      [OWNER_ID, year],
    );
  }

  it('writes a number', async () => {
    await setVcYear(null);

    const result = await createProvider().updateAdminBusiness({
      id: OWNER_ID,
      vcInvestmentYear: 2021,
    });

    expect(result).toMatchObject({ vc_investment_year: 2021 });
    expect(await readVcYear()).toBe(2021);
  });

  it('replaces a stored year with another', async () => {
    await setVcYear(2020);

    await createProvider().updateAdminBusiness({ id: OWNER_ID, vcInvestmentYear: 2022 });

    expect(await readVcYear()).toBe(2022);
  });

  it('keeps the stored year when the field is omitted', async () => {
    await setVcYear(2021);

    await createProvider().updateAdminBusiness({ id: OWNER_ID, taxRepresentativeLicense: '111' });

    expect(await readVcYear()).toBe(2021);
  });

  it('clears the stored year when the field is null', async () => {
    await setVcYear(2021);

    const result = await createProvider().updateAdminBusiness({
      id: OWNER_ID,
      vcInvestmentYear: null,
    });

    expect(result).toMatchObject({ vc_investment_year: null });
    expect(await readVcYear()).toBeNull();
  });

  it('keeps a stored year when the onboarding update sets only the registration date', async () => {
    // the call admin-onboarding.provider.ts makes for the new tenant's admin business
    await setVcYear(2021);

    await createProvider().updateAdminBusiness({ id: OWNER_ID, registrationDate: '2019-04-01' });

    expect(await readVcYear()).toBe(2021);
  });
});

type CompanyDetailsRow = {
  fax: string | null;
  occupation_description: string | null;
  mailing_address: string | null;
  books_address: string | null;
};

const COMPANY_DETAILS_SET: CompanyDetailsRow = {
  fax: '03-7654321',
  occupation_description: 'פיתוח תוכנה',
  mailing_address: 'ת.ד. 1, חיפה',
  books_address: 'משרד רואה החשבון',
};

async function readCompanyDetails(): Promise<CompanyDetailsRow> {
  const { rows } = await pool.query<CompanyDetailsRow>(
    `SELECT fax, occupation_description, mailing_address, books_address
     FROM accounter_schema.businesses_admin WHERE id = $1`,
    [OWNER_ID],
  );
  return rows[0];
}

describe('AdminBusinessesProvider.updateAdminBusiness: form 1214 company fields', () => {
  beforeEach(async () => {
    await pool.query(
      `UPDATE accounter_schema.businesses_admin
       SET fax = $2, occupation_description = $3, mailing_address = $4, books_address = $5
       WHERE id = $1`,
      [
        OWNER_ID,
        COMPANY_DETAILS_SET.fax,
        COMPANY_DETAILS_SET.occupation_description,
        COMPANY_DETAILS_SET.mailing_address,
        COMPANY_DETAILS_SET.books_address,
      ],
    );
  });

  it('sets the fields, trimmed', async () => {
    const result = await createProvider().updateAdminBusiness({
      id: OWNER_ID,
      fax: ' 04-1111111 ',
      occupationDescription: ' ייעוץ ',
      mailingAddress: 'ת.ד. 2, ירושלים',
      booksAddress: ' משרדי החברה ',
    });

    const expected = {
      fax: '04-1111111',
      occupation_description: 'ייעוץ',
      mailing_address: 'ת.ד. 2, ירושלים',
      books_address: 'משרדי החברה',
    };
    expect(result).toMatchObject(expected);
    expect(await readCompanyDetails()).toEqual(expected);
  });

  it('keeps omitted fields and stores blank ones as NULL', async () => {
    await createProvider().updateAdminBusiness({
      id: OWNER_ID,
      fax: '',
      booksAddress: '   ',
    });

    expect(await readCompanyDetails()).toEqual({
      ...COMPANY_DETAILS_SET,
      fax: null,
      books_address: null,
    });
  });

  it('keeps every field when none is given', async () => {
    await createProvider().updateAdminBusiness({ id: OWNER_ID });

    expect(await readCompanyDetails()).toEqual(COMPANY_DETAILS_SET);
  });
});

type ClearableFieldsRow = {
  company_tax_id: string | null;
  registration_date: string | null;
  advance_tax_rates: unknown[];
  tax_advances_ids: unknown[];
  social_security_employer_ids: unknown[];
  withholding_tax_annual_ids: unknown[];
};

const RATE_1 = { date: '2025-01-01', rate: 0.5 };
const RATE_2 = { date: '2025-06-01', rate: 0.4 };
const ANNUAL_1 = { year: 2025, id: '111' };
const ANNUAL_2 = { year: 2024, id: '112' };

const CLEARABLE_SET: ClearableFieldsRow = {
  company_tax_id: '123456789',
  registration_date: '2020-01-01',
  advance_tax_rates: [RATE_1, RATE_2],
  tax_advances_ids: [ANNUAL_1, ANNUAL_2],
  social_security_employer_ids: [ANNUAL_1, ANNUAL_2],
  withholding_tax_annual_ids: [ANNUAL_1, ANNUAL_2],
};

async function readClearableFields(): Promise<ClearableFieldsRow> {
  const { rows } = await pool.query<ClearableFieldsRow>(
    `SELECT company_tax_id, registration_date, advance_tax_rates, tax_advances_ids,
            social_security_employer_ids, withholding_tax_annual_ids
     FROM accounter_schema.businesses_admin WHERE id = $1`,
    [OWNER_ID],
  );
  return rows[0];
}

async function setClearableFields() {
  await pool.query(
    `UPDATE accounter_schema.businesses_admin
     SET company_tax_id = $2,
         registration_date = $3,
         advance_tax_rates = ARRAY[$4::jsonb, $5::jsonb],
         tax_advances_ids = ARRAY[$6::jsonb, $7::jsonb],
         social_security_employer_ids = ARRAY[$8::jsonb, $9::jsonb],
         withholding_tax_annual_ids = ARRAY[$10::jsonb, $11::jsonb]
     WHERE id = $1`,
    [
      OWNER_ID,
      CLEARABLE_SET.company_tax_id,
      CLEARABLE_SET.registration_date,
      JSON.stringify(RATE_1),
      JSON.stringify(RATE_2),
      JSON.stringify(ANNUAL_1),
      JSON.stringify(ANNUAL_2),
      JSON.stringify(ANNUAL_1),
      JSON.stringify(ANNUAL_2),
      JSON.stringify(ANNUAL_1),
      JSON.stringify(ANNUAL_2),
    ],
  );
}

describe('AdminBusinessesProvider.updateAdminBusiness: clearable fields', () => {
  beforeEach(async () => {
    await setClearableFields();
  });

  it('sets company_tax_id, trims it, and clears it with a blank value', async () => {
    await createProvider().updateAdminBusiness({
      id: OWNER_ID,
      companyTaxId: ' 987654321 ',
    });
    expect((await readClearableFields()).company_tax_id).toBe('987654321');

    await createProvider().updateAdminBusiness({ id: OWNER_ID, companyTaxId: '' });
    expect((await readClearableFields()).company_tax_id).toBeNull();

    await setClearableFields();
    await createProvider().updateAdminBusiness({ id: OWNER_ID, companyTaxId: '   ' });
    expect((await readClearableFields()).company_tax_id).toBeNull();
  });

  it('replaces each list when given new values and keeps it when omitted', async () => {
    const nextRate = { date: '2026-01-01', rate: 0.3 };
    const nextAnnual = { year: 2026, id: '999' };

    await createProvider().updateAdminBusiness({
      id: OWNER_ID,
      advanceTaxRates: [nextRate],
      taxAdvancesIds: [nextAnnual],
      socialSecurityEmployerIds: [nextAnnual],
      withholdingTaxAnnualIds: [nextAnnual],
    });

    expect(await readClearableFields()).toEqual({
      ...CLEARABLE_SET,
      advance_tax_rates: [nextRate],
      tax_advances_ids: [nextAnnual],
      social_security_employer_ids: [nextAnnual],
      withholding_tax_annual_ids: [nextAnnual],
    });

    await createProvider().updateAdminBusiness({ id: OWNER_ID, companyTaxId: '123456789' });

    expect(await readClearableFields()).toEqual({
      ...CLEARABLE_SET,
      company_tax_id: '123456789',
      advance_tax_rates: [nextRate],
      tax_advances_ids: [nextAnnual],
      social_security_employer_ids: [nextAnnual],
      withholding_tax_annual_ids: [nextAnnual],
    });
  });

  it('clears every list with an empty list', async () => {
    await createProvider().updateAdminBusiness({
      id: OWNER_ID,
      advanceTaxRates: [],
      taxAdvancesIds: [],
      socialSecurityEmployerIds: [],
      withholdingTaxAnnualIds: [],
    });

    expect(await readClearableFields()).toEqual({
      ...CLEARABLE_SET,
      advance_tax_rates: [],
      tax_advances_ids: [],
      social_security_employer_ids: [],
      withholding_tax_annual_ids: [],
    });
  });

  it('keeps registration_date when omitted', async () => {
    await createProvider().updateAdminBusiness({ id: OWNER_ID, companyTaxId: '123456789' });

    expect((await readClearableFields()).registration_date).toBe('2020-01-01');
  });
});
