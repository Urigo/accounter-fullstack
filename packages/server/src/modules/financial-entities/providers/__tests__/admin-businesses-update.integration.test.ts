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

type Shaam6111HeaderRow = {
  industry_code: string | null;
  business_type: string | null;
  reporting_method: string | null;
  accounting_method: string | null;
  accounting_system: string | null;
};

const SHAAM_6111_HEADER_SET: Shaam6111HeaderRow = {
  industry_code: '6201',
  business_type: 'SERVICE',
  reporting_method: 'ACCRUAL',
  accounting_method: 'DOUBLE_ENTRY',
  accounting_system: 'COMPUTERIZED',
};

async function readShaam6111Header(): Promise<Shaam6111HeaderRow> {
  const { rows } = await pool.query<Shaam6111HeaderRow>(
    `SELECT industry_code, business_type, reporting_method, accounting_method, accounting_system
     FROM accounter_schema.businesses_admin WHERE id = $1`,
    [OWNER_ID],
  );
  return rows[0];
}

describe('AdminBusinessesProvider.updateAdminBusiness: SHAAM 6111 header fields', () => {
  beforeEach(async () => {
    await pool.query(
      `UPDATE accounter_schema.businesses_admin
       SET industry_code = NULL, business_type = NULL, reporting_method = NULL,
           accounting_method = NULL, accounting_system = NULL
       WHERE id = $1`,
      [OWNER_ID],
    );
  });

  it('sets the fields', async () => {
    const result = await createProvider().updateAdminBusiness({
      id: OWNER_ID,
      industryCode: ' 6201 ',
      businessType: 'SERVICE',
      reportingMethod: 'ACCRUAL',
      accountingMethod: 'DOUBLE_ENTRY',
      accountingSystem: 'COMPUTERIZED',
    });

    expect(result).toMatchObject(SHAAM_6111_HEADER_SET);
    expect(await readShaam6111Header()).toEqual(SHAAM_6111_HEADER_SET);
  });

  it('keeps omitted fields and clears blank ones', async () => {
    await createProvider().updateAdminBusiness({
      id: OWNER_ID,
      industryCode: '6201',
      businessType: 'SERVICE',
      reportingMethod: 'ACCRUAL',
      accountingMethod: 'DOUBLE_ENTRY',
      accountingSystem: 'COMPUTERIZED',
    });
    await createProvider().updateAdminBusiness({ id: OWNER_ID, businessType: '' });

    expect(await readShaam6111Header()).toEqual({ ...SHAAM_6111_HEADER_SET, business_type: null });
  });
});
