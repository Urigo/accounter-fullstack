import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import { AdminBusinessesProvider } from '../../../financial-entities/providers/admin-businesses.provider.js';
import { BusinessesProvider } from '../../../financial-entities/providers/businesses.provider.js';
import { buildForm1342ForReport } from '../depreciation-form-1342-business.helper.js';
import type { RoundedDepreciationReportData } from '../depreciation-report-data.helper.js';

/**
 * Characterisation of the form 1342 header and representative, as `buildForm1342ForReport` maps
 * them from the report owner's business and admin business (invented company and numbers).
 */

const OWNER_ID = '00000000-0000-0000-0000-0000000000aa';
const YEAR = 2024;
const GENERATED_AT = new Date('2025-03-01T10:00:00Z');

const zeroSummary = {
  id: 'summary',
  originalCost: 0,
  reportYearDelta: 0,
  reportYearDisposedCost: 0,
  reportYearRefundedCost: 0,
  totalDepreciableCosts: 0,
  reportYearClaimedDepreciation: 0,
  pastYearsAccumulatedDepreciation: 0,
  reportYearDisposedDepreciation: 0,
  reportYearDepreciationCorrection: 0,
  totalDepreciation: 0,
  netValue: 0,
  reportYearDisposalProceeds: 0,
  reportYearDisposalGainLoss: 0,
};

/** A report with no assets: the header only depends on the owner and the year. */
const report = {
  id: `entity-${YEAR}`,
  ownerId: OWNER_ID,
  year: YEAR,
  categories: [],
  summary: zeroSummary,
} as unknown as RoundedDepreciationReportData;

type BusinessRow = Record<string, string | null>;

const BUSINESS: BusinessRow = {
  name: 'Acme Ltd',
  hebrew_name: 'אקמי בע"מ',
  vat_number: '514000009',
};

const ADMIN: BusinessRow = {
  name: 'Acme Admin',
  vat_number: '514000017',
  tax_assessing_office: 'תל אביב 3',
  tax_representative_name: 'רואה חשבון לדוגמה',
  tax_representative_license: '12345',
};

/**
 * An injector that serves the two business providers only: any other provider (e.g. the 1214
 * profile) fails the test, because 1342 must not read it.
 */
function injectorOf(business: BusinessRow | undefined, admin: BusinessRow | undefined) {
  return {
    get: (token: unknown) => {
      if (token === BusinessesProvider) {
        return { getBusinessByIdLoader: { load: async () => business } };
      }
      if (token === AdminBusinessesProvider) {
        return { getAdminBusinessByIdLoader: { load: async () => admin } };
      }
      throw new Error('1342 must read nothing but the business and the admin business');
    },
  } as unknown as Injector;
}

const build = (business: BusinessRow | undefined, admin: BusinessRow | undefined) =>
  buildForm1342ForReport(injectorOf(business, admin), report, GENERATED_AT);

describe('buildForm1342ForReport (characterisation of the header)', () => {
  it('names the Hebrew name, with the admin business file number and settings', async () => {
    const form = await build(BUSINESS, ADMIN);
    expect(form.header).toEqual({
      taxFileNumber: '514000017', // the admin business's number wins over the business's
      name: 'אקמי בע"מ',
      taxYear: YEAR,
      assessingOffice: 'תל אביב 3',
    });
    expect(form.footer.representative).toMatchObject({
      name: 'רואה חשבון לדוגמה',
      license: '12345',
    });
  });

  it('falls back to the admin business name, not the business name, without a Hebrew name', async () => {
    const form = await build({ ...BUSINESS, hebrew_name: ' ' }, ADMIN);
    expect(form.header.name).toBe('Acme Admin');
  });

  it('keeps the name as stored (no trimming) when it is the fallback', async () => {
    const form = await build({ ...BUSINESS, hebrew_name: null }, { ...ADMIN, name: ' Acme Admin ' });
    expect(form.header.name).toBe(' Acme Admin ');
  });

  it('uses the business for a business that is not an admin business', async () => {
    const form = await build({ ...BUSINESS, hebrew_name: null }, undefined);
    expect(form.header).toEqual({
      taxFileNumber: '514000009',
      name: 'Acme Ltd',
      taxYear: YEAR,
      assessingOffice: null,
    });
    expect(form.footer.representative).toMatchObject({ name: null, license: null });
  });

  it('takes the business file number when the admin business has none stored', async () => {
    const form = await build(BUSINESS, { ...ADMIN, vat_number: null });
    expect(form.header.taxFileNumber).toBe('514000009');
  });

  it('leaves a blank assessing office and file number empty', async () => {
    const form = await build(
      { ...BUSINESS, vat_number: null },
      { ...ADMIN, vat_number: null, tax_assessing_office: '  ' },
    );
    expect(form.header).toMatchObject({ taxFileNumber: null, assessingOffice: null });
  });

  it('fails for an owner that is not a business', async () => {
    await expect(build(undefined, ADMIN)).rejects.toThrow(`Business ID="${OWNER_ID}" not found`);
  });
});
