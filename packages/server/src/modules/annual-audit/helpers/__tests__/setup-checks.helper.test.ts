import { describe, expect, it } from 'vitest';
import type { Report1214IssueProto } from '../../../report-1214/types.js';
import { taxIncentivesForYear } from '../../../tax-incentives/helpers/tax-incentives.helper.js';
import type { TaxIncentiveRegimeProto } from '../../../tax-incentives/types.js';
import {
  buildAnnualAuditSetupChecks,
  corporateTaxRateOfYear,
  type AnnualAuditSetupFacts,
  type SetupCheckItem,
  type SetupForm973Facts,
} from '../setup-checks.helper.js';

// Made-up data throughout: no real company, person or number.
const YEAR = 2025;
/** A valid withholding file number: 9, office 21, serial 34567, check digit 4. */
const WITHHOLDING_FILE = '921345674';
/** The same digits with a wrong check digit. */
const WITHHOLDING_FILE_BAD_CHECK = '921345675';
const COMPANY_NUMBER = '514000009';

function regimes(...rows: Array<Partial<TaxIncentiveRegimeProto>>) {
  return taxIncentivesForYear(
    rows.map(row => ({
      id: 'regime-1',
      ownerId: 'owner-1',
      regime: 'PREFERRED_ENTERPRISE' as const,
      isIndustrial: false,
      developmentArea: null,
      areaAShare: null,
      fromYear: 2020,
      toYear: null,
      electionYear: null,
      form908FiledOn: null,
      noticeDate: null,
      taxRulingReference: null,
      approvalStatus: null,
      approvalAuthority: null,
      approvalDate: null,
      ...row,
    })),
    YEAR,
  );
}

function form973(overrides: Partial<SetupForm973Facts> = {}): SetupForm973Facts {
  return {
    profileExists: true,
    declaration: { signerName: 'Dana Example', signerRole: 'CEO' },
    assets: [
      {
        id: 'asset-1',
        kind: 'SOFTWARE',
        description: 'Example product',
        developmentStartDate: '2019-01-01',
        fromYear: 2020,
        toYear: null,
        productGroup: null,
        openingQualifyingRd: 0,
        openingTotalRd: 0,
        openingAsOfYear: null,
      },
    ],
    salaryRows: [{ employee_id: 'worker-1', rnd_employee: true }],
    issues: [],
    ...overrides,
  };
}

/** A company with every fact in place and no regime: no item but the notes. */
function completeFacts(overrides: Partial<AnnualAuditSetupFacts> = {}): AnnualAuditSetupFacts {
  return {
    year: YEAR,
    business: {
      name: 'Example Ltd',
      hebrew_name: 'דוגמה בע"מ',
      vat_number: COMPANY_NUMBER,
      address: '1 Example St',
      address_hebrew: 'רחוב הדוגמה 1',
      city: 'Exampleville',
      zip_code: '1234567',
      email: 'office@example.com',
      phone_number: '03-5555555',
    },
    adminBusiness: {
      registration_date: '2015-03-01' as never,
      tax_assessing_office: 'Example office',
      tax_representative_name: 'Example CPA',
      tax_representative_license: '12345',
      company_tax_id: WITHHOLDING_FILE,
      tax_nikuim_pinkas_number: null,
      tax_advances_ids: [{ year: YEAR, id: '111' }],
      withholding_tax_annual_ids: [{ year: YEAR, id: '222' }],
    },
    profile1214: { exists: true, company: {} },
    report1214Issues: [],
    shareholders: [
      {
        fullName: 'Shareholder A',
        dividendRightsPercent: 60,
        votingRightsPercent: 60,
        otherRightsPercent: null,
      },
      {
        fullName: 'Shareholder B',
        dividendRightsPercent: 40,
        votingRightsPercent: 40,
        otherRightsPercent: null,
      },
    ],
    corporateTaxRates: [{ date: '2018-01-01', taxRatePercent: 23, regularTaxRatePercent: 23 }],
    incentives: regimes(),
    form973: null,
    ...overrides,
  };
}

const ids = (items: SetupCheckItem[]) => items.map(item => item.checkId);
const find = (items: SetupCheckItem[], checkId: string) =>
  items.find(item => item.checkId === checkId);
const notes = ['regimes.active', 'form973.notRequired', 'form901a.notRequired'];

describe('buildAnnualAuditSetupChecks', () => {
  it('is COMPLETED with only notes for a complete company', () => {
    const result = buildAnnualAuditSetupChecks(completeFacts());
    expect(result.status).toBe('COMPLETED');
    expect(ids(result.items)).toEqual(notes);
    expect(result.items.every(item => item.severity === 'INFO')).toBe(true);
  });

  it('sorts errors first, then warnings, then notes, and is PENDING with an error', () => {
    const result = buildAnnualAuditSetupChecks(
      completeFacts({
        shareholders: [],
        adminBusiness: { ...completeFacts().adminBusiness!, tax_representative_name: null },
      }),
    );
    expect(result.status).toBe('PENDING');
    expect(result.items.map(item => item.severity)).toEqual([
      'ERROR',
      'WARNING',
      'INFO',
      'INFO',
      'INFO',
    ]);
  });

  it('is COMPLETED with warnings only', () => {
    const result = buildAnnualAuditSetupChecks(
      completeFacts({ profile1214: { exists: false, company: {} } }),
    );
    expect(result.status).toBe('COMPLETED');
    expect(find(result.items, 'profile1214.missing')).toMatchObject({
      severity: 'WARNING',
      target: 'REPORT_1214_COMPANY',
    });
  });

  describe('identity', () => {
    it('reports every missing fact of the business and the admin business as an error', () => {
      const result = buildAnnualAuditSetupChecks(
        completeFacts({
          business: {
            ...completeFacts().business!,
            name: '',
            hebrew_name: null,
            vat_number: null,
            address: null,
            address_hebrew: null,
            city: null,
            zip_code: null,
          },
          adminBusiness: {
            ...completeFacts().adminBusiness!,
            tax_assessing_office: ' ',
            registration_date: null,
          },
        }),
      );
      expect(result.items.filter(item => item.area === 'IDENTITY')).toEqual([
        expect.objectContaining({ checkId: 'identity.name.missing', target: 'BUSINESS_CONTACT' }),
        expect.objectContaining({ checkId: 'identity.fileNumber.missing' }),
        expect.objectContaining({ checkId: 'identity.address.missing' }),
        expect.objectContaining({
          checkId: 'identity.assessingOffice.missing',
          target: 'BUSINESS_ADMIN',
        }),
        expect.objectContaining({ checkId: 'identity.incorporationDate.missing' }),
      ]);
      expect(result.status).toBe('PENDING');
    });

    it('says when only the 1214 profile has an address', () => {
      const result = buildAnnualAuditSetupChecks(
        completeFacts({
          business: {
            ...completeFacts().business!,
            address: null,
            address_hebrew: null,
            city: null,
            zip_code: null,
          },
          profile1214: { exists: true, company: { businessAddress: '2 Other St' } },
        }),
      );
      expect(find(result.items, 'identity.address.missing')?.message).toContain(
        'only the 2025 form 1214 profile has one',
      );
      expect(find(result.items, 'identity.address.drift')).toBeUndefined();
    });

    it('reports a missing business record alone', () => {
      const result = buildAnnualAuditSetupChecks(completeFacts({ business: null }));
      expect(ids(result.items.filter(item => item.area === 'IDENTITY'))).toEqual([
        'identity.business.missing',
      ]);
    });

    it('reports a missing admin business, and skips what lives on it', () => {
      const result = buildAnnualAuditSetupChecks(completeFacts({ adminBusiness: null }));
      expect(ids(result.items)).toEqual([
        'identity.adminBusiness.missing',
        'yearlyIds.withholdingFile.missing',
        ...notes,
      ]);
    });

    it('flags a 1214 override of the name or the address that differs from the business', () => {
      const result = buildAnnualAuditSetupChecks(
        completeFacts({
          profile1214: {
            exists: true,
            company: { registeredName: 'Other Name Ltd', businessAddress: '9 Elsewhere Rd' },
          },
        }),
      );
      expect(find(result.items, 'identity.name.drift')).toMatchObject({
        severity: 'WARNING',
        target: 'REPORT_1214_COMPANY',
      });
      expect(find(result.items, 'identity.name.drift')?.message).toContain('Other Name Ltd');
      expect(find(result.items, 'identity.address.drift')?.message).toContain('9 Elsewhere Rd');
      expect(result.status).toBe('COMPLETED');
    });

    it('accepts an override that agrees with the business, spacing and punctuation aside', () => {
      const result = buildAnnualAuditSetupChecks(
        completeFacts({
          profile1214: {
            exists: true,
            company: {
              registeredName: ' דוגמה  בע"מ ',
              businessAddress: 'רחוב הדוגמה 1 Exampleville 1234567',
            },
          },
        }),
      );
      expect(ids(result.items)).toEqual(notes);
    });
  });

  describe('representative', () => {
    it('warns about a missing name and licence', () => {
      const result = buildAnnualAuditSetupChecks(
        completeFacts({
          adminBusiness: {
            ...completeFacts().adminBusiness!,
            tax_representative_name: null,
            tax_representative_license: '',
          },
        }),
      );
      expect(ids(result.items.filter(item => item.area === 'REPRESENTATIVE'))).toEqual([
        'representative.name.missing',
        'representative.license.missing',
      ]);
      expect(result.status).toBe('COMPLETED');
    });
  });

  describe('yearly IDs', () => {
    const withAdmin = (admin: Partial<NonNullable<AnnualAuditSetupFacts['adminBusiness']>>) =>
      completeFacts({ adminBusiness: { ...completeFacts().adminBusiness!, ...admin } });

    it('warns when no withholding file number is set', () => {
      const result = buildAnnualAuditSetupChecks(withAdmin({ company_tax_id: null }));
      expect(find(result.items, 'yearlyIds.withholdingFile.missing')).toMatchObject({
        severity: 'WARNING',
        target: 'BUSINESS_ADMIN',
      });
    });

    it('warns as missing when the field holds the company number, which the forms skip', () => {
      const result = buildAnnualAuditSetupChecks(withAdmin({ company_tax_id: COMPANY_NUMBER }));
      expect(find(result.items, 'yearlyIds.withholdingFile.invalid')).toBeUndefined();
      expect(find(result.items, 'yearlyIds.withholdingFile.missing')).toMatchObject({
        severity: 'WARNING',
        target: 'BUSINESS_ADMIN',
      });
      expect(find(result.items, 'yearlyIds.withholdingFile.missing')?.message).toContain(
        `holds the company number (${COMPANY_NUMBER})`,
      );
      expect(result.status).toBe('COMPLETED');
    });

    it('rejects another number not 9 digits starting with 9', () => {
      const result = buildAnnualAuditSetupChecks(withAdmin({ company_tax_id: '12345' }));
      expect(find(result.items, 'yearlyIds.withholdingFile.invalid')).toMatchObject({
        severity: 'ERROR',
        target: 'BUSINESS_ADMIN',
      });
      expect(find(result.items, 'yearlyIds.withholdingFile.invalid')?.message).toContain(
        'not 9 digits starting with 9',
      );
      expect(find(result.items, 'yearlyIds.withholdingFile.missing')).toBeUndefined();
      expect(result.status).toBe('PENDING');
    });

    it('reports a malformed number next to the company number, as the forms would print it', () => {
      const result = buildAnnualAuditSetupChecks(
        withAdmin({ company_tax_id: COMPANY_NUMBER, tax_nikuim_pinkas_number: '12345' }),
      );
      expect(find(result.items, 'yearlyIds.withholdingFile.invalid')?.message).toContain('(12345)');
      expect(find(result.items, 'yearlyIds.withholdingFile.missing')).toBeUndefined();
    });

    it('rejects a wrong check digit', () => {
      const result = buildAnnualAuditSetupChecks(
        withAdmin({ company_tax_id: WITHHOLDING_FILE_BAD_CHECK }),
      );
      expect(find(result.items, 'yearlyIds.withholdingFile.invalid')?.message).toContain(
        'check digit',
      );
    });

    it('reads the second admin column when the first is the company number', () => {
      const result = buildAnnualAuditSetupChecks(
        withAdmin({ company_tax_id: COMPANY_NUMBER, tax_nikuim_pinkas_number: WITHHOLDING_FILE }),
      );
      expect(ids(result.items)).toEqual(notes);
    });

    it('judges the 1214 override and flags it when it differs from the admin business', () => {
      const result = buildAnnualAuditSetupChecks(
        completeFacts({
          profile1214: {
            exists: true,
            company: { withholdingFileNumber: WITHHOLDING_FILE_BAD_CHECK },
          },
        }),
      );
      expect(find(result.items, 'yearlyIds.withholdingFile.invalid')).toMatchObject({
        target: 'REPORT_1214_COMPANY',
      });
      expect(find(result.items, 'yearlyIds.withholdingFile.drift')).toMatchObject({
        severity: 'WARNING',
      });
    });

    it('accepts a valid override that equals the admin business', () => {
      const result = buildAnnualAuditSetupChecks(
        completeFacts({
          profile1214: { exists: true, company: { withholdingFileNumber: WITHHOLDING_FILE } },
        }),
      );
      expect(ids(result.items)).toEqual(notes);
    });

    it("notes the year's missing tax advances and withholding annual IDs", () => {
      const result = buildAnnualAuditSetupChecks(
        withAdmin({
          tax_advances_ids: [{ year: YEAR - 1, id: '111' }],
          withholding_tax_annual_ids: 'not a list',
        }),
      );
      expect(ids(result.items.filter(item => item.area === 'YEARLY_IDS'))).toEqual([
        'yearlyIds.taxAdvancesId.missing',
        'yearlyIds.withholdingAnnualId.missing',
      ]);
      expect(
        result.items.filter(item => item.area === 'YEARLY_IDS').map(item => item.severity),
      ).toEqual(['INFO', 'INFO']);
    });

    it('notes several IDs recorded for the same year', () => {
      const result = buildAnnualAuditSetupChecks(
        withAdmin({
          tax_advances_ids: [
            { year: YEAR, id: '111' },
            { year: YEAR, id: '222' },
          ],
          withholding_tax_annual_ids: [{ year: YEAR, id: '333' }],
        }),
      );
      expect(result.items.filter(item => item.area === 'YEARLY_IDS')).toEqual([
        expect.objectContaining({
          checkId: 'yearlyIds.taxAdvancesId.several',
          severity: 'INFO',
        }),
      ]);
    });
  });

  describe('1214 profile', () => {
    const issue = (overrides: Partial<Report1214IssueProto>): Report1214IssueProto => ({
      ruleId: 'some.rule',
      severity: 'error',
      message: 'Something to fix',
      path: 'company.phone',
      ...overrides,
    });

    it('groups the form issues by the section they are fixed in', () => {
      const result = buildAnnualAuditSetupChecks(
        completeFacts({
          report1214Issues: [
            issue({ message: 'No phone', path: 'company.phone' }),
            issue({ message: 'No preparer', path: 'preparer.name' }),
            issue({ message: 'Answer 878', path: 'declarations.hasTaxPlanningAction' }),
            issue({ message: 'Answer 879', path: 'declarations.hadRelatedPartyTransactions' }),
            issue({ message: 'Answer 879', path: 'declarations.hadRelatedPartyTransactions' }),
            issue({ message: 'Bank account incomplete', path: 'bankAccount', severity: 'warning' }),
            issue({ message: 'No purchase amount', path: 'qualifyingCompany.israeliPurchaseAmount' }),
            issue({
              message: 'No receipts count',
              path: 'attachments.donationReceiptsCount',
              severity: 'warning',
            }),
          ],
        }),
      );
      expect(result.items.filter(item => item.area === 'PROFILE_1214')).toEqual([
        expect.objectContaining({
          checkId: 'profile1214.company.issues',
          severity: 'ERROR',
          target: 'REPORT_1214_COMPANY',
          details: ['No phone', 'Bank account incomplete'],
        }),
        // the preparer is in part ה of the page, not with the company details
        expect.objectContaining({
          checkId: 'profile1214.preparer.issues',
          severity: 'ERROR',
          target: 'REPORT_1214_PREPARER',
          message: 'The 2025 form 1214 preparer details have 1 issue to fix.',
          details: ['No preparer'],
        }),
        expect.objectContaining({
          checkId: 'profile1214.declarations.issues',
          severity: 'ERROR',
          target: 'REPORT_1214_DECLARATIONS',
          details: ['Answer 878', 'Answer 879', 'No purchase amount'],
        }),
        expect.objectContaining({
          checkId: 'profile1214.otherDetails.issues',
          severity: 'WARNING',
          target: 'REPORT_1214_OTHER_DETAILS',
          message: 'The 2025 form 1214 other details have 1 issue to fix.',
        }),
      ]);
    });

    it('is a warning when every issue of a section is a warning', () => {
      const result = buildAnnualAuditSetupChecks(
        completeFacts({
          report1214Issues: [issue({ path: 'company.email', severity: 'warning' })],
        }),
      );
      expect(find(result.items, 'profile1214.company.issues')?.severity).toBe('WARNING');
      expect(result.status).toBe('COMPLETED');
    });

    it("holds the step back on a shareholder's issue, such as an ID failing its check digit", () => {
      const result = buildAnnualAuditSetupChecks(
        completeFacts({
          report1214Issues: [
            issue({
              ruleId: 'field.checkDigit',
              path: 'shareholders[1].idNumber',
              message: 'Shareholder 2: the ID fails its check digit',
            }),
          ],
        }),
      );
      expect(find(result.items, 'profile1214.shareholders.issues')).toMatchObject({
        severity: 'ERROR',
        target: 'REPORT_1214_SHAREHOLDERS',
        details: ['Shareholder 2: the ID fails its check digit'],
      });
      expect(result.status).toBe('PENDING');
    });

    it('surfaces the related companies, the R&D investments and the other details sections', () => {
      const result = buildAnnualAuditSetupChecks(
        completeFacts({
          report1214Issues: [
            issue({ message: 'Related company ID invalid', path: 'relatedCompanies[0].idNumber' }),
            issue({
              message: 'R&D year out of range',
              path: 'rdInvestments[0].year',
              severity: 'warning',
            }),
            issue({ message: 'Other income code unknown', path: 'otherTaxableIncome[0].code' }),
            issue({ message: 'Gains summary incomplete', path: 'capitalGainsSummary' }),
          ],
        }),
      );
      expect(result.items.filter(item => item.area === 'PROFILE_1214')).toEqual([
        expect.objectContaining({
          checkId: 'profile1214.relatedCompanies.issues',
          severity: 'ERROR',
          target: 'REPORT_1214_RELATED_COMPANIES',
          details: ['Related company ID invalid'],
        }),
        expect.objectContaining({
          checkId: 'profile1214.otherDetails.issues',
          severity: 'ERROR',
          target: 'REPORT_1214_OTHER_DETAILS',
          details: ['Other income code unknown', 'Gains summary incomplete'],
        }),
        expect.objectContaining({
          checkId: 'profile1214.rdInvestments.issues',
          severity: 'WARNING',
          target: 'REPORT_1214_RD_INVESTMENTS',
          details: ['R&D year out of range'],
        }),
      ]);
    });

    it('puts an issue of a section it does not know in a catch-all item, the amounts aside', () => {
      const result = buildAnnualAuditSetupChecks(
        completeFacts({
          report1214Issues: [
            issue({ message: 'A new section is wrong', path: 'newSection[0].field' }),
            issue({ message: 'The report as a whole is wrong', path: '' }),
            issue({ message: 'Amount 010 is wrong', path: 'amounts["010"]' }),
            issue({ message: 'Appendix amounts are wrong', path: 'foreignAppendix.amounts' }),
          ],
        }),
      );
      expect(result.items.filter(item => item.area === 'PROFILE_1214')).toEqual([
        expect.objectContaining({
          checkId: 'profile1214.other.issues',
          severity: 'ERROR',
          target: 'REPORT_1214',
          details: ['A new section is wrong', 'The report as a whole is wrong'],
        }),
      ]);
    });

    it('leaves out what other checks report, the amounts and notes', () => {
      const result = buildAnnualAuditSetupChecks(
        completeFacts({
          report1214Issues: [
            issue({ ruleId: 'accounter.company.fileNumber.missing', path: 'company.fileNumber' }),
            issue({ ruleId: 'accounter.company.address.missing', path: 'company.mailingAddress' }),
            issue({ ruleId: 'input.shape', path: 'company.registeredName' }),
            issue({ ruleId: 'main.withholdingFile.format', path: 'company.withholdingFileNumber' }),
            issue({ ruleId: 'field.checkDigit', path: 'company.withholdingFileNumber' }),
            issue({ path: 'amounts.010' }),
            issue({ path: 'amounts' }),
            issue({ path: 'capitalGains[0].amounts' }),
            // the shareholder checks sum the dividend rights themselves
            issue({ ruleId: 'shareholders.dividendRights.total', path: 'shareholders' }),
            issue({ severity: 'info', path: 'company.email' }),
          ],
        }),
      );
      expect(result.items.filter(item => item.area === 'PROFILE_1214')).toEqual([]);
    });

    it('notes a tax year form 1214 does not support, and judges nothing else of the form', () => {
      const result = buildAnnualAuditSetupChecks(
        completeFacts({
          report1214Issues: [
            issue({
              ruleId: 'accounter.taxYear.unsupported',
              path: 'taxYear',
              message: 'Form 1214 cannot be generated for 2025',
            }),
            issue({ path: 'company.phone' }),
          ],
        }),
      );
      expect(result.items.filter(item => item.area === 'PROFILE_1214')).toEqual([
        expect.objectContaining({
          checkId: 'profile1214.yearUnsupported',
          severity: 'INFO',
          message: 'Form 1214 cannot be generated for 2025',
        }),
      ]);
    });
  });

  describe('regimes and the tax rate', () => {
    it('is an error when no rate is in force on 1 January', () => {
      const result = buildAnnualAuditSetupChecks(
        completeFacts({
          corporateTaxRates: [{ date: `${YEAR}-06-01`, taxRatePercent: 23, regularTaxRatePercent: 23 }],
        }),
      );
      expect(find(result.items, 'regimes.taxRate.missing')).toMatchObject({
        severity: 'ERROR',
        target: 'NONE',
      });
    });

    it('reports a reduced rate with no regime (checkTaxRateConsistency)', () => {
      const result = buildAnnualAuditSetupChecks(
        completeFacts({
          corporateTaxRates: [{ date: '2018-01-01', taxRatePercent: 16, regularTaxRatePercent: 23 }],
        }),
      );
      expect(find(result.items, 'regimes.reducedRateWithoutRegime')).toMatchObject({
        severity: 'WARNING',
        target: 'TAX_INCENTIVES',
      });
      expect(find(result.items, 'regimes.active')?.message).toBe(
        'No tax incentive regime is recorded for 2025.',
      );
    });

    it('reports a regime with the regular rate, and lists the regimes in force', () => {
      const result = buildAnnualAuditSetupChecks(
        completeFacts({ incentives: regimes({ regime: 'PREFERRED_ENTERPRISE' }) }),
      );
      expect(find(result.items, 'regimes.regimeWithRegularRate')).toBeDefined();
      expect(find(result.items, 'regimes.active')?.message).toMatch(/^Tax incentive regimes in force in 2025: /);
    });
  });

  describe('corporateTaxRateOfYear', () => {
    it('takes the latest rate that took effect on or before 1 January', () => {
      const rates = [
        { date: '2016-01-01', taxRatePercent: 25, regularTaxRatePercent: 25 },
        { date: '2018-01-01', taxRatePercent: 23, regularTaxRatePercent: 23 },
        { date: '2026-01-01', taxRatePercent: 20, regularTaxRatePercent: 20 },
      ];
      expect(corporateTaxRateOfYear(rates, 2025)?.taxRatePercent).toBe(23);
      expect(corporateTaxRateOfYear(rates, 2017)?.taxRatePercent).toBe(25);
      expect(corporateTaxRateOfYear(rates, 2015)).toBeUndefined();
    });
  });

  describe('shareholders', () => {
    const holder = (
      dividendRightsPercent: number | null,
      votingRightsPercent: number | null = null,
      otherRightsPercent: number | null = null,
    ) => ({ fullName: 'Holder', dividendRightsPercent, votingRightsPercent, otherRightsPercent });

    it('is an error when there are none', () => {
      const result = buildAnnualAuditSetupChecks(completeFacts({ shareholders: [] }));
      expect(find(result.items, 'shareholders.missing')).toMatchObject({
        severity: 'ERROR',
        target: 'REPORT_1214_SHAREHOLDERS',
      });
    });

    it('is an error when the stated dividend rights do not total 100', () => {
      const result = buildAnnualAuditSetupChecks(
        completeFacts({ shareholders: [holder(50, 50, 10), holder(40, 50, 20)] }),
      );
      expect(result.items.filter(item => item.area === 'SHAREHOLDERS')).toEqual([
        expect.objectContaining({ checkId: 'shareholders.dividendRights.total', severity: 'ERROR' }),
        expect.objectContaining({ checkId: 'shareholders.otherRights.total', severity: 'WARNING' }),
      ]);
      expect(find(result.items, 'shareholders.dividendRights.total')?.message).toContain('90%');
      expect(result.status).toBe('PENDING');
    });

    it('only warns when the voting or other rights do not total 100, as form 1214 accepts them', () => {
      const result = buildAnnualAuditSetupChecks(
        completeFacts({ shareholders: [holder(60, 50, 10), holder(40, 40, 20)] }),
      );
      expect(result.items.filter(item => item.area === 'SHAREHOLDERS')).toEqual([
        expect.objectContaining({
          checkId: 'shareholders.votingRights.total',
          severity: 'WARNING',
          message: "The shareholders' voting rights for 2025 total 90%; they must total 100%.",
        }),
        expect.objectContaining({ checkId: 'shareholders.otherRights.total', severity: 'WARNING' }),
      ]);
      expect(result.status).toBe('COMPLETED');
    });

    it("does not double the 1214 report's own dividend rights total issue", () => {
      const result = buildAnnualAuditSetupChecks(
        completeFacts({
          shareholders: [holder(50), holder(40)],
          report1214Issues: [
            {
              ruleId: 'shareholders.dividendRights.total',
              severity: 'error',
              message: "The shareholders' dividend rights total 90%; they must total 100%.",
              path: 'shareholders',
            },
          ],
        }),
      );
      expect(ids(result.items.filter(item => item.severity !== 'INFO'))).toEqual([
        'shareholders.dividendRights.total',
      ]);
    });

    it('sums in hundredths, so float noise is not an error', () => {
      const result = buildAnnualAuditSetupChecks(
        completeFacts({ shareholders: [holder(14.46), holder(49.59), holder(35.95)] }),
      );
      expect(result.items.filter(item => item.area === 'SHAREHOLDERS')).toEqual([]);
    });

    it('warns when no shareholder states dividend rights, and ignores other unstated rights', () => {
      const result = buildAnnualAuditSetupChecks(
        completeFacts({ shareholders: [holder(null), holder(null)] }),
      );
      expect(result.items.filter(item => item.area === 'SHAREHOLDERS')).toEqual([
        expect.objectContaining({ checkId: 'shareholders.dividendRights.unstated', severity: 'WARNING' }),
      ]);
    });
  });

  describe('form 973', () => {
    const technology = regimes({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE' });
    const area973 = (facts: AnnualAuditSetupFacts) =>
      buildAnnualAuditSetupChecks(facts).items.filter(item => item.area === 'FORM_973');

    it('only notes the form when the regimes do not require it', () => {
      expect(area973(completeFacts({ form973: form973() }))).toEqual([
        expect.objectContaining({ checkId: 'form973.notRequired', severity: 'INFO' }),
      ]);
    });

    it('has nothing to report for a complete technological enterprise', () => {
      expect(area973(completeFacts({ incentives: technology, form973: form973() }))).toEqual([]);
    });

    it('warns about a missing profile and declaration signer', () => {
      expect(
        ids(
          area973(
            completeFacts({
              incentives: technology,
              form973: form973({ profileExists: false, declaration: {} }),
            }),
          ),
        ),
      ).toEqual(['form973.profile.missing', 'form973.declaration.signerMissing']);
    });

    it('is an error with no benefited asset active in the year', () => {
      const facts = completeFacts({
        incentives: technology,
        form973: form973({
          assets: [{ ...form973().assets[0], fromYear: 2020, toYear: YEAR - 1 }],
        }),
      });
      expect(area973(facts)).toEqual([
        expect.objectContaining({
          checkId: 'form973.assets.missing',
          severity: 'ERROR',
          target: 'TAX_INCENTIVES',
        }),
      ]);
      expect(buildAnnualAuditSetupChecks(facts).status).toBe('PENDING');
    });

    it('warns when no worker of the year is flagged as R&D', () => {
      const flagged = area973(
        completeFacts({
          incentives: technology,
          form973: form973({ salaryRows: [{ employee_id: 'worker-1', rnd_employee: null }] }),
        }),
      );
      expect(flagged).toEqual([
        expect.objectContaining({ checkId: 'form973.rndEmployees.missing', target: 'WORKERS' }),
      ]);
      expect(flagged[0].message).toContain('No worker paid in 2025');
      const none = area973(
        completeFacts({ incentives: technology, form973: form973({ salaryRows: [] }) }),
      );
      expect(none[0].message).toContain('No salary record');
    });

    it('does not ask a preferred (not technological) enterprise for assets or R&D workers', () => {
      expect(
        area973(
          completeFacts({
            incentives: regimes({ regime: 'PREFERRED_ENTERPRISE' }),
            form973: form973({ assets: [], salaryRows: [] }),
          }),
        ),
      ).toEqual([]);
    });

    it("surfaces the report's own Part A, Part C and declaration issues, one item per rule", () => {
      const items = area973(
        completeFacts({
          incentives: technology,
          form973: form973({
            issues: [
              { ruleId: '973.partA.regulation10AfterTransition', severity: 'ERROR', message: 'Field 7 after 2021', part: 'A' },
              { ruleId: '973.partA.approvalUnanswered', severity: 'WARNING', message: 'Field 3 blank', part: 'A' },
              { ruleId: '973.partC.multipleAssets', severity: 'WARNING', message: 'Asset one', part: 'C' },
              { ruleId: '973.partC.multipleAssets', severity: 'WARNING', message: 'Asset two', part: 'C' },
              // reported by the checks above, or about the parts the books feed
              { ruleId: '973.partA.identityMissing', severity: 'WARNING', message: 'Name blank', part: 'A' },
              { ruleId: '973.partC.noAsset', severity: 'WARNING', message: 'No asset', part: 'C' },
              { ruleId: '973.partF.noNexusRatio', severity: 'WARNING', message: 'No ratio', part: 'F' },
              { ruleId: '973.regime.noneActive', severity: 'INFO', message: 'No regime' },
            ],
          }),
        }),
      );
      expect(items).toEqual([
        expect.objectContaining({
          checkId: 'form973.partA.regulation10AfterTransition',
          severity: 'ERROR',
          target: 'REPORT_973',
          message: 'Field 7 after 2021',
          details: [],
        }),
        expect.objectContaining({
          checkId: 'form973.partA.approvalUnanswered',
          severity: 'WARNING',
          target: 'TAX_INCENTIVES',
        }),
        expect.objectContaining({
          checkId: 'form973.partC.multipleAssets',
          target: 'TAX_INCENTIVES',
          message: 'Form 973: 2 findings.',
          details: ['Asset one', 'Asset two'],
        }),
      ]);
    });
  });

  describe('form 901א', () => {
    it('notes whether the regimes require the form', () => {
      const required = buildAnnualAuditSetupChecks(
        completeFacts({ incentives: regimes({ regime: 'PREFERRED_ENTERPRISE', isIndustrial: true }) }),
      );
      expect(find(required.items, 'form901a.required')).toMatchObject({
        severity: 'INFO',
        target: 'REPORT_901A',
      });
      expect(find(buildAnnualAuditSetupChecks(completeFacts()).items, 'form901a.notRequired')).toBeDefined();
    });
  });
});
