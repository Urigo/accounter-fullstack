import { describe, expect, it } from 'vitest';
import {
  generate1214,
  getLayout,
  parse1214,
  validate1214,
  type Report1214Input,
} from '@accounter/opcn1214-generator';
import {
  fillOfficial1214,
  loadTemplate,
  OFFICIAL_1214_TEMPLATES_DIRECTORY,
  official1214Template,
} from '@accounter/opcn1214-generator/official-form';
import type { AnnualTaxData } from '../../../reports/helpers/annual-tax-data.helper.js';
import type { Form1322 } from '../../../report-1322/helpers/form-1322.helper.js';
import { booksOf, typedCells } from '../../../report-1323/helpers/__tests__/fixtures.js';
import { Form1323Cells } from '../../../report-1323/helpers/form-1323-cells.helper.js';
import { amountOfForm, buildForm1323 } from '../../../report-1323/helpers/form-1323.helper.js';
import { taxIncentivesForYear } from '../../../tax-incentives/helpers/tax-incentives.helper.js';
import type { TaxIncentiveRegimeProto } from '../../../tax-incentives/types.js';
import type { Report1214ProfileProto, ShareholderProto } from '../../types.js';
import { REPORT_1214_DEFAULT_RULES } from '../report-1214-defaults.helper.js';
import { REPORT_1214_REGIME_RULES } from '../report-1214-regime-defaults.helper.js';
import {
  computeForm1344,
  FORM_1344_FIELDS_1214,
  type Form1344Column,
} from '../../../report-1344/domain/form-1344.js';
import { CODE_SOURCES, type Report1214CodeSources } from '../report-1214-amounts.helper.js';
import { collectReport1214Issues, issueToGql } from '../report-1214-issues.helper.js';
import { REPORT_1214_PHONE_PREFIXES } from '../report-1214-profile.helper.js';
import { payrollSalariesByWorker } from '../shareholder-payroll-salary.helper.js';
import {
  assembleReport1214Input,
  parseIsraeliPhone,
  REPORT_1214_MAPPING_RULES,
  resolveReport1214CompanyDbValues,
  type AssembleReport1214InputParams,
  type Report1214BusinessIdentity,
  type Report1214TaxDataResult,
} from '../report-1214-input.helper.js';

const OWNER_ID = '00000000-0000-0000-0000-0000000000aa';
const YEAR = 2024;

describe('parseIsraeliPhone', () => {
  it.each([
    ['03-1234567', { prefix: '03', number: '1234567' }],
    ['031234567', { prefix: '03', number: '1234567' }],
    ['(03) 123 45 67', { prefix: '03', number: '1234567' }],
    ['02.123.4567', { prefix: '02', number: '1234567' }],
    ['054-1234567', { prefix: '054', number: '1234567' }],
    ['054 123 4567', { prefix: '054', number: '1234567' }],
    ['072-2345678', { prefix: '072', number: '2345678' }],
    ['+972-54-1234567', { prefix: '054', number: '1234567' }],
    ['+972 3 123 4567', { prefix: '03', number: '1234567' }],
    ['972541234567', { prefix: '054', number: '1234567' }],
    ['00972-9-1234567', { prefix: '09', number: '1234567' }],
    ['+972 (0)3 1234567', { prefix: '03', number: '1234567' }],
    ['  08-1234567  ', { prefix: '08', number: '1234567' }],
    ['0721234567', { prefix: '072', number: '1234567' }],
    ['\u200f03-1234567\u200f', { prefix: '03', number: '1234567' }], // RLM-wrapped, as pasted from Hebrew text
    ['\u202a+972-54-1234567\u202c', { prefix: '054', number: '1234567' }],
  ])('parses %j', (raw, expected) => {
    expect(parseIsraeliPhone(raw)).toEqual(expected);
  });

  it.each([
    [null],
    [undefined],
    [''],
    ['   '],
    ['1234567'], // no prefix
    ['03-123456'], // 6 digits
    ['03-12345678'], // 8 digits
    ['051-1234567'], // prefix form 1214 does not allow
    ['05-1234567'], // incomplete mobile prefix
    ['+1 212 555 1234'], // foreign
    ['+44 20 7946 0958'],
    ['03-1234567 ext. 12'], // extension
    ['not a phone'],
    ['1-800-123-456'], // toll-free
    ['1700-500-500'],
  ])('rejects %j', raw => {
    expect(parseIsraeliPhone(raw)).toBeNull();
  });
});

describe('parseIsraeliPhone and validate1214', () => {
  it.each(REPORT_1214_PHONE_PREFIXES)('accepts a phone with prefix %s', prefix => {
    const phone = parseIsraeliPhone(`${prefix}-2345678`);
    expect(phone).toEqual({ prefix, number: '2345678' });
    const { input } = assemble({ profile: profile({ company: { phone: phone! } }) });
    const result = validate1214(input);
    expect(result.errors).toEqual([]);
  });
});

const business: Report1214BusinessIdentity = {
  name: 'Example Ltd',
  hebrew_name: 'חברה לדוגמה בע"מ',
  vat_number: '514000009',
  address: 'Herzl 1',
  address_hebrew: 'רחוב הרצל 1',
  city: 'תל אביב',
  zip_code: '6100000',
  email: 'office@example.com',
  phone_number: '+972-3-1234567',
};

const completeDeclarations = {
  hasTaxPlanningAction: false,
  hadRelatedPartyTransactions: false,
  controlsBodyOfPersons: false,
  holdsRightsInBodyOfPersons: false,
  appliesAccountingStandards: false,
  directorsReceivedOpinion: false,
  tookReportablePosition: false,
  // agrees with the turnover of the overrides below (094 = 0), so no 834 issue is raised
  form6111Obligation: 'notObliged' as const,
};

function profile(overrides: Partial<Report1214ProfileProto> = {}): Report1214ProfileProto {
  return {
    ownerId: OWNER_ID,
    year: YEAR,
    company: {},
    declarations: completeDeclarations,
    preparer: {},
    attachments: {},
    bankAccount: {},
    otherTaxableIncome: {},
    capitalGainsSummary: {},
    qualifyingCompany: {},
    relatedCompanies: [],
    rdInvestments: [],
    amountOverrides: { '018': 4, '072': 0, '081': 0, '094': 0, '122': 2, '162': 9, '263': 1 },
    updatedAt: null,
    ...overrides,
  };
}

function shareholder(overrides: Partial<ShareholderProto> = {}): ShareholderProto {
  return {
    id: 'sh-1',
    ownerId: OWNER_ID,
    year: YEAR,
    businessId: null,
    idNumber: '123456782',
    fullName: 'ישראל ישראלי',
    isControllingShareholder: true,
    dividendRightsPercent: 100,
    votingRightsPercent: null,
    otherRightsPercent: null,
    isMaterialShareholder: null,
    salaryMonths1To9: null,
    salaryMonths10To12: null,
    otherPayments: null,
    sortOrder: 0,
    ...overrides,
  };
}

function assemble(overrides: Partial<AssembleReport1214InputParams> = {}) {
  return assembleReport1214Input({
    year: YEAR,
    business,
    adminBusiness: { company_tax_id: null },
    profile: profile(),
    shareholders: [shareholder()],
    ...overrides,
  });
}

const ruleIds = (issues: ReadonlyArray<{ ruleId: string }>) => issues.map(issue => issue.ruleId);

describe('assembleReport1214Input', () => {
  it('takes the company identity from the books', () => {
    const { input, mappingIssues } = assemble({ adminBusiness: { company_tax_id: '951400001' } });
    expect(mappingIssues).toEqual([]);
    expect(input!.company).toEqual({
      fileNumber: '514000009',
      registeredName: 'חברה לדוגמה בע"מ',
      withholdingFileNumber: '951400001',
      vatFileNumber: '514000009',
      mailingAddress: 'רחוב הרצל 1, תל אביב 6100000',
      businessAddress: 'רחוב הרצל 1, תל אביב 6100000',
      email: 'office@example.com',
      phone: { prefix: '03', number: '1234567' },
    });
    expect(input!.taxYear).toBe(2024);
  });

  it('falls back to the English name and address', () => {
    const { input } = assemble({
      business: { ...business, hebrew_name: null, address_hebrew: null, city: null, zip_code: '' },
    });
    expect(input!.company.registeredName).toBe('Example Ltd');
    expect(input!.company.mailingAddress).toBe('Herzl 1');
  });

  it('falls back to the English address when the Hebrew one is blank', () => {
    const { input } = assemble({ business: { ...business, address_hebrew: '   ' } });
    expect(input!.company.mailingAddress).toBe('Herzl 1, תל אביב 6100000');
  });

  it('picks the withholding file as the 6111 report does, unless the profile overrides it', () => {
    const withholding = (adminBusiness: Record<string, string | null>, override?: string) =>
      assemble({
        adminBusiness,
        profile: profile({ company: override ? { withholdingFileNumber: override } : {} }),
      }).input!.company.withholdingFileNumber;

    expect(withholding({ company_tax_id: '951400001' })).toBe('951400001');
    // the company's own number is never its withholding file
    expect(withholding({ company_tax_id: '514000009' })).toBeUndefined();
    expect(
      withholding({ company_tax_id: '514000009', tax_nikuim_pinkas_number: '951400001' }),
    ).toBe('951400001');
    // not a valid Israeli ID
    expect(withholding({ company_tax_id: '951400002' })).toBeUndefined();
    expect(withholding({ company_tax_id: null, tax_nikuim_pinkas_number: '951400001' })).toBe(
      '951400001',
    );
    // the profile override wins, as entered
    expect(withholding({ company_tax_id: '951400001' }, '951400019')).toBe('951400019');
  });

  it('lets profile company overrides win', () => {
    const { input, mappingIssues } = assemble({
      adminBusiness: { company_tax_id: '951400001' },
      profile: profile({
        company: {
          registeredName: 'שם אחר בע"מ',
          phone: { prefix: '054', number: '7654321' },
          fax: { prefix: '03', number: '7654321' },
          email: 'tax@example.com',
          occupationDescription: 'פיתוח תוכנה',
          mailingAddress: 'ת.ד. 1, חיפה',
          businessAddress: 'רחוב העצמאות 5, חיפה',
          booksAddress: 'משרד רואה החשבון',
          withholdingFileNumber: '951400002',
        },
      }),
    });
    expect(mappingIssues).toEqual([]);
    expect(input!.company).toEqual({
      fileNumber: '514000009',
      vatFileNumber: '514000009',
      registeredName: 'שם אחר בע"מ',
      phone: { prefix: '054', number: '7654321' },
      fax: { prefix: '03', number: '7654321' },
      email: 'tax@example.com',
      occupationDescription: 'פיתוח תוכנה',
      mailingAddress: 'ת.ד. 1, חיפה',
      businessAddress: 'רחוב העצמאות 5, חיפה',
      booksAddress: 'משרד רואה החשבון',
      withholdingFileNumber: '951400002',
    });
  });

  it('reports missing identity data without inventing it', () => {
    const { input, mappingIssues } = assemble({
      business: {
        ...business,
        vat_number: null,
        address: null,
        address_hebrew: null,
        city: null,
        zip_code: null,
        phone_number: null,
      },
    });
    expect(mappingIssues.map(issue => [issue.ruleId, issue.path, issue.severity])).toEqual([
      [REPORT_1214_MAPPING_RULES.fileNumberMissing, 'company.fileNumber', 'error'],
      [REPORT_1214_MAPPING_RULES.addressMissing, 'company.mailingAddress', 'error'],
      [REPORT_1214_MAPPING_RULES.addressMissing, 'company.businessAddress', 'error'],
      [REPORT_1214_MAPPING_RULES.phoneMissing, 'company.phone', 'error'],
    ]);
    expect(input!.company).not.toHaveProperty('fileNumber');
    expect(input!.company).not.toHaveProperty('phone');
    expect(input!.company).not.toHaveProperty('mailingAddress');
    // the best-effort input still validates; the generator's shape issues at the same paths
    const result = validate1214(input);
    expect(result.valid).toBe(false);
    expect(result.errors.map(issue => [issue.ruleId, issue.path])).toEqual([
      ['input.shape', 'company.fileNumber'],
      ['input.shape', 'company.mailingAddress'],
      ['input.shape', 'company.businessAddress'],
      ['input.shape', 'company.phone'],
    ]);
    // ... are dropped from the report's issues, which name each missing item once
    const { errors, warnings } = collectReport1214Issues({ input, mappingIssues });
    expect(errors).toEqual(mappingIssues);
    expect(warnings).toEqual([]);
  });

  it('reports a business phone it cannot parse, and uses a profile phone instead', () => {
    const bad = assemble({ business: { ...business, phone_number: '+1 212 555 1234' } });
    expect(bad.mappingIssues).toMatchObject([
      { ruleId: REPORT_1214_MAPPING_RULES.phoneUnparsable, path: 'company.phone' },
    ]);
    expect(bad.mappingIssues[0].message).toContain('1214 profile');

    const fixed = assemble({
      business: { ...business, phone_number: '+1 212 555 1234' },
      profile: profile({ company: { phone: { prefix: '052', number: '1111111' } } }),
    });
    expect(fixed.mappingIssues).toEqual([]);
    expect(fixed.input!.company.phone).toEqual({ prefix: '052', number: '1111111' });
  });

  it("takes the withholding file from the admin business, not from the year's annual ID", () => {
    const withholding = (annualIds: Array<{ year: number; id: string }>, override?: string) =>
      assemble({
        adminBusiness: withAnnualIds({ company_tax_id: ' 951400001 ' }, annualIds),
        profile: profile({ company: override ? { withholdingFileNumber: override } : {} }),
      });

    // the year has an annual ID, a well-formed file number or a short payment reference: the
    // admin value, trimmed, with no issue either way
    for (const id of ['951400027', '951400', '95-1400']) {
      const withAnnualId = withholding([
        { year: YEAR - 1, id: '951400019' },
        { year: YEAR, id },
      ]);
      expect(withAnnualId.mappingIssues).toEqual([]);
      expect(withAnnualId.input!.company.withholdingFileNumber).toBe('951400001');
    }

    // the year has none: unchanged
    const withoutAnnualId = withholding([{ year: YEAR - 1, id: '951400019' }]);
    expect(withoutAnnualId.mappingIssues).toEqual([]);
    expect(withoutAnnualId.input!.company.withholdingFileNumber).toBe('951400001');

    // the profile override wins over the admin value
    const overridden = withholding([{ year: YEAR, id: '951400027' }], '951400035');
    expect(overridden.mappingIssues).toEqual([]);
    expect(overridden.input!.company.withholdingFileNumber).toBe('951400035');
  });

  it('takes fax, line of business and mailing and books addresses from the admin business', () => {
    const { input, mappingIssues } = assemble({
      adminBusiness: {
        company_tax_id: null,
        fax: '03-7654321',
        occupation_description: ' פיתוח תוכנה ',
        mailing_address: 'ת.ד. 1, חיפה',
        books_address: 'משרד רואה החשבון',
      },
    });
    expect(mappingIssues).toEqual([]);
    expect(input!.company).toMatchObject({
      fax: { prefix: '03', number: '7654321' },
      occupationDescription: 'פיתוח תוכנה',
      mailingAddress: 'ת.ד. 1, חיפה',
      businessAddress: 'רחוב הרצל 1, תל אביב 6100000',
      booksAddress: 'משרד רואה החשבון',
    });
  });

  it('lets profile overrides win over the admin business details', () => {
    const { input } = assemble({
      adminBusiness: {
        company_tax_id: null,
        fax: '03-7654321',
        occupation_description: 'פיתוח תוכנה',
        mailing_address: 'ת.ד. 1, חיפה',
        books_address: 'משרד רואה החשבון',
      },
      profile: profile({
        company: {
          fax: { prefix: '04', number: '1111111' },
          occupationDescription: 'ייעוץ',
          mailingAddress: 'ת.ד. 2, ירושלים',
          booksAddress: 'משרדי החברה',
        },
      }),
    });
    expect(input!.company).toMatchObject({
      fax: { prefix: '04', number: '1111111' },
      occupationDescription: 'ייעוץ',
      mailingAddress: 'ת.ד. 2, ירושלים',
      booksAddress: 'משרדי החברה',
    });
  });

  it('warns about an admin business fax it cannot parse, unless the profile sets one', () => {
    const bad = assemble({ adminBusiness: { company_tax_id: null, fax: '+1 212 555 1234' } });
    expect(bad.input!.company).not.toHaveProperty('fax');
    expect(bad.mappingIssues).toMatchObject([
      { ruleId: REPORT_1214_MAPPING_RULES.faxUnparsable, severity: 'warning', path: 'company.fax' },
    ]);

    const fixed = assemble({
      adminBusiness: { company_tax_id: null, fax: '+1 212 555 1234' },
      profile: profile({ company: { fax: { prefix: '03', number: '7654321' } } }),
    });
    expect(fixed.mappingIssues).toEqual([]);
    expect(fixed.input!.company.fax).toEqual({ prefix: '03', number: '7654321' });
  });

  it('drops empty profile blocks and lists', () => {
    const { input, mappingIssues } = assemble();
    expect(mappingIssues).toEqual([]);
    for (const key of [
      'preparer',
      'attachments',
      'bankAccount',
      'otherTaxableIncome',
      'capitalGainsSummary',
      'qualifyingCompany',
      'relatedCompanies',
      'rdInvestments',
    ]) {
      expect(input).not.toHaveProperty(key);
    }
  });

  it('leaves out an incomplete bank account with a warning', () => {
    const { input, mappingIssues } = assemble({ profile: profile({ bankAccount: { bank: '12' } }) });
    expect(input).not.toHaveProperty('bankAccount');
    expect(mappingIssues).toEqual([
      expect.objectContaining({
        ruleId: REPORT_1214_MAPPING_RULES.bankAccountIncomplete,
        severity: 'warning',
        path: 'bankAccount',
      }),
    ]);
  });

  it('passes set profile blocks through', () => {
    const blocks = {
      preparer: { officeName: 'משרד רו"ח', phone: { prefix: '03' as const, number: '2222222' } },
      attachments: { donationReceiptsCount: 2 },
      bankAccount: { bank: '12', branch: '345', account: '678' },
      otherTaxableIncome: { source: 'ריבית', amount: 100 },
      capitalGainsSummary: { totalAppendicesCount: 1 },
      qualifyingCompany: { purchased: false },
      relatedCompanies: [{ companyName: 'חברת בת', relationType: 'subsidiary' as const }],
      rdInvestments: [{ companyName: 'מו"פ בע"מ', investmentAmount: 5000 }],
    };
    const { input, mappingIssues } = assemble({ profile: profile(blocks) });
    expect(mappingIssues).toEqual([]);
    expect(input).toMatchObject(blocks);
    // every block has the generator's input shape
    expect(ruleIds(validate1214(input).errors)).not.toContain('input.shape');
  });

  it('requires 1032 as a yes/no from tax year 2025, and sends 1103 only from 2025', () => {
    const declarations = { ...completeDeclarations, undistributedProfitsSection6Applies: true };
    const in2025 = assemble({ year: 2025, profile: profile({ year: 2025, declarations }) });
    expect(in2025.mappingIssues.map(issue => [issue.ruleId, issue.path])).toEqual([
      [REPORT_1214_MAPPING_RULES.declarationMissing, 'declarations.fewMembersCompany62A'],
    ]);
    expect(in2025.input!.declarations).toEqual({ ...declarations, fewMembersCompany62A: false });

    const answered = { ...declarations, fewMembersCompany62A: true };
    const complete = assemble({
      year: 2025,
      profile: profile({ year: 2025, declarations: answered }),
    });
    expect(complete.mappingIssues).toEqual([]);
    expect(complete.input!.declarations).toEqual(answered);
    expect(ruleIds(validate1214(complete.input).errors)).not.toContain('input.shape');

    // 2024 has no field 1103, and 1032 is an optional mark there
    const in2024 = assemble({ profile: profile({ declarations }) });
    expect(in2024.mappingIssues).toEqual([]);
    expect(in2024.input!.declarations).toEqual(completeDeclarations);
  });

  it('reports each unanswered required declaration and fills it with false', () => {
    const { input, mappingIssues } = assemble({
      profile: profile({
        declarations: {
          hasTaxPlanningAction: true,
          isHouseCompany: true,
          form6111Obligation: 'notRelevant',
        },
      }),
    });
    expect(mappingIssues.map(issue => issue.path)).toEqual([
      'declarations.hadRelatedPartyTransactions',
      'declarations.controlsBodyOfPersons',
      'declarations.holdsRightsInBodyOfPersons',
      'declarations.appliesAccountingStandards',
      'declarations.directorsReceivedOpinion',
      'declarations.tookReportablePosition',
    ]);
    expect(new Set(ruleIds(mappingIssues))).toEqual(
      new Set([REPORT_1214_MAPPING_RULES.declarationMissing]),
    );
    expect(mappingIssues.every(issue => issue.severity === 'error')).toBe(true);
    expect(mappingIssues[0].message).toMatch(/^Answer /);
    expect(input!.declarations).toEqual({
      ...completeDeclarations,
      hasTaxPlanningAction: true,
      isHouseCompany: true,
      form6111Obligation: 'notRelevant',
    });
  });

  it('drops amount overrides of derived codes with a warning', () => {
    const derived = getLayout(YEAR).records['1000'].codes.find(def => def.derived)!.code;
    const { input, mappingIssues } = assemble({
      profile: profile({
        amountOverrides: { '018': 4, [derived]: 5 } as Report1214ProfileProto['amountOverrides'],
      }),
    });
    // the other codes are the fixed defaults
    expect(input!.amounts).toEqual({ '018': 4, '072': 0, '081': 0, '122': 2, '162': 9, '263': 9 });
    expect(mappingIssues).toEqual([
      expect.objectContaining({
        ruleId: REPORT_1214_MAPPING_RULES.derivedOverrideDropped,
        severity: 'warning',
        path: `amounts["${derived}"]`,
        code: derived,
      }),
      expect.objectContaining({
        ruleId: REPORT_1214_DEFAULT_RULES.defaultUsed,
        message: expect.stringContaining('Codes 072 = 0, 081 = 0, 122 = 2, 162 = 9, 263 = 9 are not set'),
      }),
    ]);
  });

  it('keeps an override of 0', () => {
    const { input } = assemble();
    expect(input!.amounts).toMatchObject({ '072': 0, '094': 0 });
  });

  it('lists the amounts as rows sorted by code: the overrides, then the fixed defaults', () => {
    const { amounts, mappingIssues } = assemble({
      profile: profile({ amountOverrides: { '018': 4, '072': 0, '081': 0, '094': 0, '263': 1 } }),
    });
    const defaults: Record<string, number> = { '072': 0, '081': 0, '122': 2, '162': 9, '263': 9 };
    const row = (code: string, amount: number, source: string) => ({
      code,
      amount,
      source,
      computedAmount: null,
      defaultAmount: defaults[code] ?? null,
      label: CODE_SOURCES[code as keyof typeof CODE_SOURCES]?.label ?? null,
    });
    expect(amounts).toEqual([
      row('018', 4, 'OVERRIDE'),
      row('072', 0, 'OVERRIDE'),
      row('081', 0, 'OVERRIDE'),
      row('094', 0, 'OVERRIDE'),
      row('122', 2, 'DEFAULT'),
      row('162', 9, 'DEFAULT'),
      row('263', 1, 'OVERRIDE'),
    ]);
    // the defaults used are named, as the accountant has yet to confirm them
    expect(mappingIssues).toEqual([
      {
        ruleId: REPORT_1214_DEFAULT_RULES.defaultUsed,
        severity: 'info',
        path: 'amounts',
        message:
          'Codes 122 = 2, 162 = 9 are not set and take their defaults, which the accountant has yet to confirm. Set them in the 1214 profile if they do not apply',
      },
    ]);
  });

  it('computes code 165 from the R&D investments', () => {
    const { input, amounts, mappingIssues } = assemble({
      profile: profile({
        rdInvestments: [
          { companyName: 'חברה א', investmentAmount: 1000 },
          { companyName: 'חברה ב', investmentAmount: 2000 },
        ],
      }),
    });
    expect(mappingIssues).toEqual([]);
    expect(input!.amounts['165']).toBe(3000);
    expect(amounts.find(row => row.code === '165')).toEqual({
      code: '165',
      amount: 3000,
      source: 'COMPUTED',
      computedAmount: 3000,
      defaultAmount: null,
      label: 'סך השקעות בחברות מו"פ',
    });
    const { errors, warnings } = validate1214(input);
    expect([...errors, ...warnings].map(issue => issue.ruleId)).not.toContain('main.rd.total');
  });

  it('lets an override beat the computed amount, and keeps the computed one alongside', () => {
    const rdInvestments = [{ companyName: 'חברה א', investmentAmount: 1000 }];
    for (const override of [1500, 0]) {
      const { input, amounts } = assemble({
        profile: profile({
          rdInvestments,
          amountOverrides: { ...profile().amountOverrides, '165': override },
        }),
      });
      expect(input!.amounts['165']).toBe(override);
      expect(amounts.find(row => row.code === '165')).toMatchObject({
        amount: override,
        source: 'OVERRIDE',
        computedAmount: 1000,
      });
    }
  });

  it('adds the issues of loading the books, and computes without them', () => {
    const issue = {
      ruleId: REPORT_1214_MAPPING_RULES.computationFailed,
      severity: 'warning' as const,
      path: 'amounts',
      message: 'failed',
    };
    const { input, mappingIssues } = assemble({
      profile: profile({ rdInvestments: [{ companyName: 'חברה א', investmentAmount: 7 }] }),
      taxData: { tax: null, issues: [issue] },
    });
    expect(mappingIssues).toEqual([issue]);
    expect(input!.amounts['165']).toBe(7);
  });

  it('computes the codes that need the books from the loaded books, under the overrides', () => {
    const tax = {
      profitLoss: { revenue: { amount: 1234.4, records: [] } },
      taxAmounts: {
        taxableIncomeAmount: 4321.6,
        businessTripsExcessExpensesAmount: 0,
        salaryExcessExpensesAmount: 0,
      },
    } as unknown as AnnualTaxData;
    const codeSources: Report1214CodeSources = {
      ...CODE_SOURCES,
      '010': {
        label: 'בדיקה',
        specRef: 'p.0',
        requiresTaxData: true,
        compute: ({ tax }) => tax.taxAmounts.taxableIncomeAmount,
      },
      '011': {
        label: 'לא סופי',
        specRef: 'p.0',
        requiresTaxData: true,
        compute: () => Number.NaN,
      },
    };
    const loadIssue = {
      ruleId: 'accounter.test.loaded',
      severity: 'warning' as const,
      path: 'amounts',
      message: 'loaded',
    };

    const computed = assemble({ taxData: { tax, issues: [loadIssue] }, codeSources });
    expect(computed.input!.amounts['010']).toBe(4322);
    expect(computed.amounts.find(row => row.code === '010')).toEqual({
      code: '010',
      amount: 4322,
      source: 'COMPUTED',
      computedAmount: 4322,
      defaultAmount: null,
      label: 'בדיקה',
    });
    expect(computed.mappingIssues).toEqual([
      loadIssue,
      expect.objectContaining({
        ruleId: REPORT_1214_MAPPING_RULES.computedInvalid,
        code: '011',
      }),
    ]);

    const overridden = assemble({
      taxData: { tax, issues: [] },
      codeSources,
      profile: profile({ amountOverrides: { ...profile().amountOverrides, '010': 5 } }),
    });
    expect(overridden.input!.amounts['010']).toBe(5);
    expect(overridden.amounts.find(row => row.code === '010')).toMatchObject({
      amount: 5,
      source: 'OVERRIDE',
      computedAmount: 4322,
    });

    // without the books, the code is not computed at all
    expect(assemble({ codeSources }).input!.amounts).not.toHaveProperty('010');
  });

  describe('a business without losses', () => {
    const noLosses = computeForm1344(
      {
        technologyEnterprise: false,
        income: { all: 40_000 },
        capitalResult: 0,
        capitalLossOffset: 0,
        deferredTaxAssetCarriedIn: false,
        lastYearCarried: {},
        lastYear1214Amounts: {},
        form1214Amounts: {},
      },
      {},
      null,
    );

    it.each([
      ['nothing set by hand', {}],
      ['losses set by hand', { '086': 777, '225': 5, '299': 3 }],
    ])('has the same report as without form 1344: %s', (_, losses) => {
      const stored = profile();
      const params = {
        profile: { ...stored, amountOverrides: { ...stored.amountOverrides, ...losses } },
      };
      expect(noLosses.required).toBe(false);
      expect(assemble({ ...params, form1344: noLosses })).toEqual(assemble(params));
    });
  });

  describe('the losses of form 1344 on the official form 1214', () => {
    const columns = Object.entries(FORM_1344_FIELDS_1214) as Array<[Form1344Column, string]>;

    it.each([2024, 2025])('prints each of the seven in its field, in %i', async year => {
      const openings = columns.map(([column], index) => [`${column}.OPENING`, 1_234_561 + index]);
      const form1344 = computeForm1344(
        {
          technologyEnterprise: false,
          income: { all: 0 },
          capitalResult: 0,
          capitalLossOffset: 0,
          deferredTaxAssetCarriedIn: false,
          lastYearCarried: {},
          lastYear1214Amounts: {},
          form1214Amounts: {},
        },
        Object.fromEntries(openings),
        'Example merger loss',
      );
      const { input } = assemble({ year, form1344 });
      const file = generate1214(input!);
      const { placed } = await fillOfficial1214({
        file: file.bytes,
        fileName: file.fileName,
        fileId: '0123456789ab',
        template: await loadTemplate(official1214Template(year)!, OFFICIAL_1214_TEMPLATES_DIRECTORY),
        signatories: [],
        creationDate: new Date('2026-03-31T09:30:00Z'),
      });
      const printed = columns.map(([, code]) =>
        placed.filter(({ ref }) => ref.endsWith(code)).map(({ text }) => text),
      );
      expect(printed).toEqual(columns.map((_, index) => [String(1_234_561 + index)]));
    });
  });

  describe('turnover (094), the 6111 obligation (834) and the fixed defaults', () => {
    const books = (revenue: number, excessExpenses = 0): Report1214TaxDataResult => ({
      tax: {
        profitLoss: { revenue: { amount: revenue, records: [] } },
        taxAmounts: {
          businessTripsExcessExpensesAmount: excessExpenses,
          salaryExcessExpensesAmount: 0,
        },
      } as unknown as AnnualTaxData,
      issues: [],
    });
    // no 094 override and 834 unanswered: both follow the books
    const { form6111Obligation: _834, ...declarationsWithout834 } = completeDeclarations;
    const fromBooks = (overrides: Report1214ProfileProto['amountOverrides'] = { '018': 4 }) =>
      profile({ declarations: declarationsWithout834, amountOverrides: overrides });
    // the note naming the defaults used: all five without the books (which compute 072), unless a
    // test overrides some
    const withBooks = '081 = 0, 122 = 2, 162 = 9, 263 = 9';
    const defaultsNote = (list = `072 = 0, ${withBooks}`) =>
      expect.objectContaining({
        ruleId: REPORT_1214_DEFAULT_RULES.defaultUsed,
        severity: 'info',
        message: expect.stringContaining(`Codes ${list} are not set`),
      });

    it('computes 094 from the revenue and sets 834 from it', () => {
      const { input, amounts, mappingIssues } = assemble({
        taxData: books(1_000_000.4),
        profile: fromBooks(),
      });
      expect(input!.amounts['094']).toBe(1_000_000);
      expect(amounts.find(row => row.code === '094')).toMatchObject({
        source: 'COMPUTED',
        computedAmount: 1_000_000,
      });
      expect(input!.declarations.form6111Obligation).toBe('obliged');
      expect(mappingIssues).toEqual([
        defaultsNote(withBooks),
        expect.objectContaining({
          ruleId: REPORT_1214_DEFAULT_RULES.form6111ObligationFromTurnover,
          severity: 'info',
        }),
      ]);
      expect(validate1214(input).errors).toEqual([]);
    });

    it('does the same on the 2025 layout: 094, the 834 threshold and the defaults', () => {
      const answered = { ...declarationsWithout834, fewMembersCompany62A: true };
      const in2025 = (revenue: number) =>
        assemble({
          year: 2025,
          taxData: books(revenue),
          profile: profile({ year: 2025, declarations: answered, amountOverrides: { '018': 4 } }),
        });
      const above = in2025(256_411);
      expect(above.input!.amounts).toMatchObject({
        '094': 256_411,
        '072': 0,
        '081': 0,
        '122': 2,
        '162': 9,
        '263': 9,
      });
      expect(above.input!.declarations.form6111Obligation).toBe('obliged');
      expect(above.mappingIssues).toEqual([
        defaultsNote(withBooks),
        expect.objectContaining({
          ruleId: REPORT_1214_DEFAULT_RULES.form6111ObligationFromTurnover,
          message: expect.stringContaining('above the 2025 threshold of 256410'),
        }),
      ]);
      expect(validate1214(above.input).errors).toEqual([]);
      expect(in2025(256_410).input!.declarations.form6111Obligation).toBe('notObliged');
    });

    it('is not obliged at or below the threshold', () => {
      const { input } = assemble({ taxData: books(256_410), profile: fromBooks() });
      expect(input!.declarations.form6111Obligation).toBe('notObliged');
    });

    it('lets a 094 override win, and follows it for 834', () => {
      const { input, amounts } = assemble({
        taxData: books(1_000_000),
        profile: fromBooks({ '018': 4, '094': 100 }),
      });
      expect(input!.amounts['094']).toBe(100);
      expect(amounts.find(row => row.code === '094')).toMatchObject({
        source: 'OVERRIDE',
        computedAmount: 1_000_000,
      });
      expect(input!.declarations.form6111Obligation).toBe('notObliged');
    });

    it('keeps a stored 834 that disagrees with the turnover, with a warning', () => {
      const { input, mappingIssues } = assemble({
        taxData: books(1_000_000),
        profile: profile({ amountOverrides: { '018': 4 } }), // 834 answered "not obliged"
      });
      expect(input!.declarations.form6111Obligation).toBe('notObliged');
      expect(ruleIds(mappingIssues)).toEqual([
        REPORT_1214_DEFAULT_RULES.defaultUsed,
        REPORT_1214_DEFAULT_RULES.form6111ObligationConflict,
      ]);
    });

    it('leaves 094 and 834 unset without the books', () => {
      const { input, mappingIssues } = assemble({ profile: fromBooks() });
      expect(input!.amounts).not.toHaveProperty('094');
      expect(input!.declarations.form6111Obligation).toBeUndefined();
      expect(mappingIssues).toEqual([defaultsNote()]);
    });

    it.each([
      ['072', 0],
      ['081', 0],
      ['122', 2],
      ['162', 9],
      ['263', 9],
    ])('defaults %s to %s, under an override', (code, value) => {
      const defaulted = assemble({ profile: fromBooks() });
      expect(defaulted.input!.amounts[code as '072']).toBe(value);
      expect(defaulted.amounts.find(row => row.code === code)).toMatchObject({
        source: 'DEFAULT',
        defaultAmount: value,
        computedAmount: null,
      });

      const overridden = assemble({ profile: fromBooks({ '018': 4, [code]: 1 }) });
      expect(overridden.input!.amounts[code as '072']).toBe(1);
      expect(overridden.amounts.find(row => row.code === code)).toMatchObject({
        source: 'OVERRIDE',
        defaultAmount: value,
      });
    });

    it('notes a non-zero 081 override, and not one of 072, which the books compute', () => {
      const { mappingIssues } = assemble({
        profile: fromBooks({ '018': 4, '072': 5, '081': 5 }),
      });
      expect(mappingIssues).toEqual([
        expect.objectContaining({
          ruleId: REPORT_1214_DEFAULT_RULES.overrideDiffersFromDefault,
          severity: 'info',
          code: '081',
        }),
        defaultsNote('122 = 2, 162 = 9, 263 = 9'),
        // an amount in 072, typed or computed, asks to compare it with form 6111
        {
          ruleId: REPORT_1214_DEFAULT_RULES.excessExpensesOnForm6111,
          severity: 'warning',
          path: 'amounts["072"]',
          code: '072',
          message:
            'Code 072 reports excess expenses of 5. Check that line 110 of form 6111 (the tax adjustment) reports the same amount',
        },
      ]);
    });

    it('computes 072 from the excess expenses of the tax adjustment report, under an override', () => {
      const computed = assemble({ taxData: books(1_000_000, 1500.4), profile: fromBooks() });
      expect(computed.input!.amounts['072']).toBe(1500);
      expect(computed.mappingIssues.map(issue => issue.ruleId)).toContain(
        REPORT_1214_DEFAULT_RULES.excessExpensesOnForm6111,
      );
      expect(computed.amounts.find(row => row.code === '072')).toEqual({
        code: '072',
        amount: 1500,
        source: 'COMPUTED',
        computedAmount: 1500,
        defaultAmount: 0,
        label: CODE_SOURCES['072']!.label,
      });
      expect(validate1214(computed.input).errors).toEqual([]);

      // no excess expenses: the required code is reported as 0, as a computed amount
      const none = assemble({ taxData: books(1_000_000), profile: fromBooks() });
      expect(none.mappingIssues.map(issue => issue.ruleId)).not.toContain(
        REPORT_1214_DEFAULT_RULES.excessExpensesOnForm6111,
      );
      expect(none.amounts.find(row => row.code === '072')).toMatchObject({
        amount: 0,
        source: 'COMPUTED',
      });

      const overridden = assemble({
        taxData: books(1_000_000, 1500.4),
        profile: fromBooks({ '018': 4, '072': 900 }),
      });
      expect(overridden.amounts.find(row => row.code === '072')).toMatchObject({
        amount: 900,
        source: 'OVERRIDE',
        computedAmount: 1500,
      });
      // the override is used, and the report says that it replaces a different computed amount
      expect(overridden.mappingIssues).toContainEqual(
        expect.objectContaining({
          ruleId: REPORT_1214_MAPPING_RULES.excessExpensesOverridden,
          severity: 'info',
          code: '072',
        }),
      );
      expect(ruleIds(computed.mappingIssues)).not.toContain(
        REPORT_1214_MAPPING_RULES.excessExpensesOverridden,
      );
    });

    it('fills the required 263 so a report with no override of it validates', () => {
      const { input } = assemble({ profile: profile({ amountOverrides: { '018': 4, '094': 0 } }) });
      expect(input!.amounts).toMatchObject({ '072': 0, '081': 0, '263': 9 });
      expect(validate1214(input).errors).toEqual([]);
    });

    it('names a single default used, with its code', () => {
      const { mappingIssues } = assemble({
        profile: profile({
          amountOverrides: { '018': 4, '072': 0, '081': 0, '094': 0, '122': 2, '162': 9 },
        }),
      });
      expect(mappingIssues).toEqual([
        {
          ruleId: REPORT_1214_DEFAULT_RULES.defaultUsed,
          severity: 'info',
          path: 'amounts["263"]',
          code: '263',
          message:
            'Code 263 is not set and takes its default of 9, which the accountant has yet to confirm. Set it in the 1214 profile if it does not apply',
        },
      ]);
    });
  });

  it('fills a salary that is not stored from the payroll of the shareholder', () => {
    const workerId = '00000000-0000-0000-0000-0000000000cc';
    const { input } = assemble({
      shareholders: [
        shareholder({ dividendRightsPercent: 60, salaryMonths10To12: 0 }),
        shareholder({ id: 'sh-2', idNumber: '000000018', dividendRightsPercent: 40 }),
      ],
      payroll: {
        workers: [{ business_id: workerId, national_id: '123456782' }],
        salariesByWorker: new Map([
          [workerId, { salaryMonths1To9: 90_000, salaryMonths10To12: 30_000 }],
        ]),
      },
    });
    // the stored 0 stays; the shareholder that is not a worker gets no salary
    expect(input!.shareholders).toEqual([
      expect.objectContaining({ salaryMonths1To9: 90_000, salaryMonths10To12: 0 }),
      expect.not.objectContaining({ salaryMonths1To9: expect.anything() }),
    ]);
  });

  it('files a payroll salary that has agorot as whole shekels, which the form accepts', () => {
    const workerId = '00000000-0000-0000-0000-0000000000cc';
    const { input } = assemble({
      payroll: {
        workers: [{ business_id: workerId, national_id: '123456782' }],
        salariesByWorker: payrollSalariesByWorker(
          [
            {
              month: '2025-03',
              employee_id: workerId,
              base_salary: '10000',
              travel_and_subsistence: '250.55',
            },
            { month: '2025-11', employee_id: workerId, base_salary: '10000.49' },
          ],
          2025,
        ),
      },
    });
    expect(input!.shareholders[0]).toMatchObject({
      salaryMonths1To9: 10_251,
      salaryMonths10To12: 10_000,
    });
    // a fraction is a field.integer error on the shareholder, and the file is not produced
    expect(
      validate1214(input).errors.filter(error => error.path.startsWith('shareholders')),
    ).toEqual([]);
  });

  describe('payroll salaries of shareholders', () => {
    const workerId = '00000000-0000-0000-0000-0000000000cc';
    const otherWorkerId = '00000000-0000-0000-0000-0000000000cd';
    const shareholderIssues = (build: ReturnType<typeof assemble>) => {
      const { errors, warnings } = collectReport1214Issues(build);
      const ofShareholders = (issue: { path: string }) => issue.path.startsWith('shareholders');
      return { errors: errors.filter(ofShareholders), warnings: warnings.filter(ofShareholders) };
    };

    it('passes validate1214 with salaries derived from payroll records', () => {
      const build = assemble({
        shareholders: [
          shareholder({ dividendRightsPercent: 60 }),
          shareholder({ id: 'sh-2', idNumber: '000000018', dividendRightsPercent: 40 }),
        ],
        payroll: {
          workers: [
            { business_id: workerId, national_id: '12345678-2' },
            { business_id: otherWorkerId, national_id: '18' },
          ],
          salariesByWorker: payrollSalariesByWorker(
            [
              { month: `${YEAR}-02`, employee_id: workerId, base_salary: '12000.40', bonus: '99.9' },
              { month: `${YEAR}-12`, employee_id: workerId, base_salary: '12000.40' },
              { month: `${YEAR}-06`, employee_id: otherWorkerId, base_salary: '7000' },
            ],
            YEAR,
          ),
        },
      });
      expect(build.input!.shareholders).toEqual([
        expect.objectContaining({ salaryMonths1To9: 12_100, salaryMonths10To12: 12_000 }),
        expect.objectContaining({ salaryMonths1To9: 7000, salaryMonths10To12: 0 }),
      ]);
      expect(validate1214(build.input).errors.filter(e => e.path.startsWith('shareholders'))).toEqual(
        [],
      );
      expect(shareholderIssues(build)).toEqual({ errors: [], warnings: [] });
    });

    it('blocks the file over a negative payroll salary with an error that names the row and the months', () => {
      const build = assemble({
        shareholders: [
          shareholder({ dividendRightsPercent: 60 }),
          shareholder({
            id: 'sh-2',
            idNumber: '000000018',
            fullName: 'דנה לדוגמה',
            dividendRightsPercent: 40,
          }),
        ],
        payroll: {
          workers: [{ business_id: workerId, national_id: '000000018' }],
          salariesByWorker: payrollSalariesByWorker(
            [
              { month: `${YEAR}-03`, employee_id: workerId, base_salary: '8000' },
              // a correction month
              { month: `${YEAR}-11`, employee_id: workerId, base_salary: '-1500.5' },
            ],
            YEAR,
          ),
        },
      });
      // the good months are filed, the negative ones are left out rather than clamped
      expect(build.input!.shareholders[1]).toMatchObject({ salaryMonths1To9: 8000 });
      expect(build.input!.shareholders[1]).not.toHaveProperty('salaryMonths10To12');
      // one error, ours: the generator has no negative field to complain about
      expect(shareholderIssues(build).errors).toEqual([
        {
          ruleId: REPORT_1214_MAPPING_RULES.payrollSalaryNegative,
          severity: 'error',
          path: 'shareholders[1].salaryMonths10To12',
          message:
            'Shareholder row 2 (דנה לדוגמה): the payroll salary of months 10-12 is negative (-1501), and form 1214 takes no negative salary, so it was left out. Type the salary of months 10-12 in this row by hand (0 when none was paid)',
        },
      ]);
      // a mapping error is what the file resolver refuses on
      expect(build.mappingIssues.some(issue => issue.severity === 'error')).toBe(true);
    });

    it('does not report a negative payroll salary that a typed salary replaces', () => {
      const build = assemble({
        shareholders: [shareholder({ salaryMonths10To12: 0 })],
        payroll: {
          workers: [{ business_id: workerId, national_id: '123456782' }],
          salariesByWorker: new Map([
            [workerId, { salaryMonths1To9: 8000, salaryMonths10To12: -1501 }],
          ]),
        },
      });
      expect(build.input!.shareholders[0]).toMatchObject({
        salaryMonths1To9: 8000,
        salaryMonths10To12: 0,
      });
      expect(shareholderIssues(build)).toEqual({ errors: [], warnings: [] });
    });

    it('adds up two workers with the ID number of one shareholder, and says so', () => {
      const build = assemble({
        payroll: {
          workers: [
            { business_id: workerId, national_id: '123456782' },
            { business_id: otherWorkerId, national_id: '123456782' },
          ],
          salariesByWorker: new Map([
            [workerId, { salaryMonths1To9: 50_000, salaryMonths10To12: 0 }],
            [otherWorkerId, { salaryMonths1To9: 10_000, salaryMonths10To12: 30_000 }],
          ]),
        },
      });
      expect(build.input!.shareholders[0]).toMatchObject({
        salaryMonths1To9: 60_000,
        salaryMonths10To12: 30_000,
      });
      expect(shareholderIssues(build)).toEqual({
        errors: [],
        warnings: [
          expect.objectContaining({
            ruleId: REPORT_1214_MAPPING_RULES.payrollWorkersSummed,
            path: 'shareholders[0]',
            message: expect.stringContaining(
              `Shareholder row 1 (ישראל ישראלי): 2 workers with a salary in ${YEAR}`,
            ),
          }),
        ],
      });
    });

    it('files the salary of one worker on one row only, and says which row lost it', () => {
      const payroll = {
        workers: [{ business_id: workerId, national_id: '123456782' }],
        salariesByWorker: new Map([
          [workerId, { salaryMonths1To9: 90_000, salaryMonths10To12: 30_000 }],
        ]),
      };
      const build = assemble({
        shareholders: [
          shareholder({ dividendRightsPercent: 60 }),
          shareholder({
            id: 'sh-2',
            idNumber: '999999964',
            businessId: workerId,
            fullName: 'אחזקות לדוגמה',
            dividendRightsPercent: 40,
          }),
        ],
        payroll,
      });
      // the linked row has it; the row that only carries the ID number does not
      expect(build.input!.shareholders[0]).not.toHaveProperty('salaryMonths1To9');
      expect(build.input!.shareholders[1]).toMatchObject({
        salaryMonths1To9: 90_000,
        salaryMonths10To12: 30_000,
      });
      expect(shareholderIssues(build)).toEqual({
        errors: [],
        warnings: [
          expect.objectContaining({
            ruleId: REPORT_1214_MAPPING_RULES.payrollWorkerCountedElsewhere,
            path: 'shareholders[0]',
            message: expect.stringContaining(
              "a worker with this row's ID number is linked to shareholder row 2 and counted there",
            ),
          }),
        ],
      });

      // with both salaries typed on the row that lost the worker, there is nothing to say
      const typed = assemble({
        shareholders: [
          shareholder({ dividendRightsPercent: 60, salaryMonths1To9: 0, salaryMonths10To12: 0 }),
          shareholder({
            id: 'sh-2',
            idNumber: '999999964',
            businessId: workerId,
            dividendRightsPercent: 40,
          }),
        ],
        payroll,
      });
      expect(shareholderIssues(typed)).toEqual({ errors: [], warnings: [] });
    });

    it('says so when the link and the ID number of a row name different workers', () => {
      const build = assemble({
        shareholders: [shareholder({ businessId: workerId })],
        payroll: {
          workers: [
            { business_id: workerId, national_id: '000000018' },
            { business_id: otherWorkerId, national_id: '123456782' },
          ],
          salariesByWorker: new Map([
            [workerId, { salaryMonths1To9: 50_000, salaryMonths10To12: 0 }],
            [otherWorkerId, { salaryMonths1To9: 10_000, salaryMonths10To12: 30_000 }],
          ]),
        },
      });
      expect(build.input!.shareholders[0]).toMatchObject({
        salaryMonths1To9: 60_000,
        salaryMonths10To12: 30_000,
      });
      expect(shareholderIssues(build)).toEqual({
        errors: [],
        warnings: [
          expect.objectContaining({
            ruleId: REPORT_1214_MAPPING_RULES.payrollLinkAndIdNumberDiffer,
            path: 'shareholders[0]',
            message: expect.stringContaining(
              "the row is linked to a worker whose ID number is 000000018, and another worker has the row's ID number 123456782",
            ),
          }),
        ],
      });
    });

    it('names the linked worker as the one left out when another row has it', () => {
      const build = assemble({
        shareholders: [
          shareholder({ idNumber: '999999964', businessId: workerId, dividendRightsPercent: 60 }),
          shareholder({
            id: 'sh-2',
            idNumber: '000000018',
            businessId: workerId,
            dividendRightsPercent: 40,
          }),
        ],
        payroll: {
          workers: [
            { business_id: workerId, national_id: null },
            { business_id: otherWorkerId, national_id: '000000018' },
          ],
          salariesByWorker: new Map([
            [workerId, { salaryMonths1To9: 50_000, salaryMonths10To12: 0 }],
            [otherWorkerId, { salaryMonths1To9: 10_000, salaryMonths10To12: 30_000 }],
          ]),
        },
      });
      // the second row still has the salary of the worker with its ID number
      expect(build.input!.shareholders[1]).toMatchObject({
        salaryMonths1To9: 10_000,
        salaryMonths10To12: 30_000,
      });
      expect(shareholderIssues(build).warnings).toEqual([
        expect.objectContaining({
          ruleId: REPORT_1214_MAPPING_RULES.payrollWorkerCountedElsewhere,
          path: 'shareholders[1]',
          message: expect.stringContaining(
            "the worker this row is linked to is already counted for shareholder row 1, so that worker's payroll salary is not part of this row's salary",
          ),
        }),
      ]);
    });

    it('gives no payroll salary to placeholder and all-zero IDs', () => {
      const build = assemble({
        shareholders: [
          shareholder({ idNumber: '999999964', dividendRightsPercent: 30 }),
          shareholder({ id: 'sh-2', idNumber: '999999964', dividendRightsPercent: 30 }),
          shareholder({ id: 'sh-3', idNumber: '000000000', dividendRightsPercent: 40 }),
        ],
        payroll: {
          workers: [
            { business_id: workerId, national_id: '999999964' },
            { business_id: otherWorkerId, national_id: '0' },
          ],
          salariesByWorker: new Map([
            [workerId, { salaryMonths1To9: 90_000, salaryMonths10To12: 30_000 }],
            [otherWorkerId, { salaryMonths1To9: 90_000, salaryMonths10To12: 30_000 }],
          ]),
        },
      });
      for (const filed of build.input!.shareholders) {
        expect(filed).not.toHaveProperty('salaryMonths1To9');
        expect(filed).not.toHaveProperty('salaryMonths10To12');
      }
      expect(
        build.mappingIssues.filter(issue => issue.ruleId.includes('payrollSalary')),
      ).toEqual([]);
    });
  });

  it('maps shareholders to the generator shape', () => {
    const { input } = assemble({
      shareholders: [
        shareholder({ dividendRightsPercent: 60, votingRightsPercent: 60, salaryMonths1To9: 9000 }),
        shareholder({
          id: 'sh-2',
          idNumber: '000000018',
          fullName: 'שרה כהן',
          isControllingShareholder: false,
          dividendRightsPercent: 40,
          isMaterialShareholder: true,
          businessId: '00000000-0000-0000-0000-0000000000bb',
        }),
      ],
    });
    expect(input!.shareholders).toEqual([
      {
        idNumber: '123456782',
        fullName: 'ישראל ישראלי',
        isControllingShareholder: true,
        dividendRightsPercent: 60,
        votingRightsPercent: 60,
        salaryMonths1To9: 9000,
      },
      {
        idNumber: '000000018',
        fullName: 'שרה כהן',
        isControllingShareholder: false,
        dividendRightsPercent: 40,
        isMaterialShareholder: true,
      },
    ]);
  });

  it('builds no input for a year the generator does not support', () => {
    const { input, mappingIssues, amounts } = assemble({ year: 2023 });
    expect(input).toBeNull();
    expect(amounts).toEqual([]);
    expect(mappingIssues).toMatchObject([
      { ruleId: REPORT_1214_MAPPING_RULES.taxYearUnsupported, severity: 'error', path: 'taxYear' },
    ]);
  });

  describe('with the forms 1322 of the year', () => {
    const today = () => '2025-03-31';
    const form = (over: Partial<Form1322> = {}): Form1322 => ({
      key: 'LOCAL-WITHHELD',
      foreignAsset: false,
      period: 'WITHHELD',
      transactionSymbol: 60,
      soldToRelatedParty: false,
      boughtFromRelatedParty: false,
      reit: false,
      withholdingAccounts: [{ bank: 12, branch: 600, account: 100_000 }],
      forms867Count: 1,
      rows: [],
      totalRealGain: 500,
      totalLoss: 0,
      gain: 500,
      currentLossOffset: 200,
      carriedLossOffset: 0,
      otherCapitalLossOffset: 0,
      businessLossOffset: 0,
      taxableIncome: 300,
      salesTotal: 2000,
      lossesCarriedForward: 0,
      overridden: [],
      ...over,
    });
    const withForms = (forms: Form1322[], over: Partial<AssembleReport1214InputParams> = {}) => {
      const salesTotal = forms.reduce((total, one) => total + one.salesTotal, 0);
      return assemble({
        profile: profile({
          amountOverrides: { ...profile().amountOverrides, '029': salesTotal },
        }),
        securitiesForms: {
          source: { isFinal: true, forms, salesTotal, failedChecks: 0 },
          issues: [],
        },
        ...over,
      });
    };

    it('writes a record for each, counts them in 028, and validates', () => {
      const { input, mappingIssues } = withForms([
        form(),
        form({ key: 'LOCAL-H1', period: 'H1', transactionSymbol: 65, withholdingAccounts: [] }),
        form({
          key: 'FOREIGN-H2',
          foreignAsset: true,
          period: 'H2',
          transactionSymbol: 65,
          withholdingAccounts: [],
          gain: 0,
          currentLossOffset: 0,
          lossesCarriedForward: 40,
        }),
        form({
          key: 'FOREIGN-H1',
          foreignAsset: true,
          period: 'H1',
          reit: true,
          transactionSymbol: 64,
          withholdingAccounts: [],
        }),
      ]);
      expect(mappingIssues).toEqual([]);
      expect(validate1214(input).errors).toEqual([]);
      const { bytes } = generate1214(input!, { today });
      const lines = new TextDecoder('windows-1255').decode(bytes).split('\r\n');
      expect(lines.map(line => line.slice(4, 8)).filter(type => type.startsWith('30'))).toEqual([
        '3060',
        '3064',
        '3065',
        '3065',
      ]);
      const { report } = parse1214(bytes);
      const bySymbol = (list: Report1214Input['capitalGains'] = []) =>
        [...list].sort((a, b) => a.symbol - b.symbol);
      expect(bySymbol(report.capitalGains)).toMatchObject([
        { symbol: 60, amounts: { '013': 500, '033': 200, '056': 2000 } },
        { symbol: 64, gainFromInvestmentFund: true },
        { symbol: 65, withholdingStatus: 'notWithheldFirstHalf' },
        { symbol: 65, withholdingStatus: 'notWithheldSecondHalf', lossesCarriedForward: 40 },
      ]);
      // code 028, in the code and amount pairs of record 1000
      const main = lines.find(line => line.slice(4, 8) === '1000')!;
      expect(main).toMatch(/028\d*4/);
    });

    it('leaves the file of a year without any exactly as it was', () => {
      const fileOf = (securitiesForms?: AssembleReport1214InputParams['securitiesForms']) => {
        const { input, mappingIssues } = assemble({ securitiesForms });
        expect(mappingIssues).toEqual([]);
        expect(input).not.toHaveProperty('capitalGains');
        return Buffer.from(generate1214(input!, { today }).bytes).toString('base64');
      };
      const before = fileOf();
      const empty = { isFinal: false, forms: [], salesTotal: 0, failedChecks: 0 };
      expect(fileOf({ source: empty, issues: [] })).toBe(before);
      expect(fileOf({ source: null, issues: [] })).toBe(before);
    });

    it('still makes a file when a form cannot be in it, and never changes a typed count', () => {
      const account = { bank: 12, branch: 600, account: 100_000 };
      const { input, mappingIssues } = withForms(
        [form({ withholdingAccounts: Array.from({ length: 5 }, () => account) })],
        { profile: profile({ capitalGainsSummary: { untransmittedCount: 1 } }) },
      );
      expect(ruleIds(mappingIssues)).toContain('accounter.capitalGains.securitiesFormOnPaper');
      expect(input!.capitalGainsSummary).toEqual({ untransmittedCount: 1 });
      expect(input).not.toHaveProperty('capitalGains');
    });
  });

  describe('with form 1323 of the year', () => {
    const today = () => '2025-03-31';
    const foreignIncome = (typed: Record<string, string>) => {
      const form = buildForm1323(booksOf(), new Form1323Cells(typedCells(typed)));
      return {
        totals: {
          income: amountOfForm(form, 'totalIncome'),
          loss: amountOfForm(form, 'totalLoss'),
          failedChecks: 0,
          awaitsAccountant: false,
        },
        source: { isFinal: true, form },
        issues: [],
      };
    };

    it('writes the foreign appendix and its countries, with codes 290 and 299 of the same form', () => {
      const { input, mappingIssues } = assemble({
        foreignIncome: foreignIncome({
          'answer:refundDeclared': 'false',
          'country:420:FR': '30',
          'country:420:US': '50',
          'amount:425': '7',
        }),
      });
      expect(ruleIds(mappingIssues)).toEqual(['accounter.amounts.foreignLossOnForm1344']);
      expect(input!.amounts).toMatchObject({ '290': 80, '299': 7 });
      expect(validate1214(input).errors).toEqual([]);
      const { bytes } = generate1214(input!, { today });
      const lines = new TextDecoder('windows-1255').decode(bytes).split('\r\n');
      expect(lines.map(line => line.slice(4, 8)).filter(type => type.startsWith('2'))).toEqual([
        '2000',
        '2200',
      ]);
      expect(parse1214(bytes).report.foreignAppendix).toMatchObject({
        totalForeignTaxableIncome: 80,
        totalForeignLoss: 7,
        taxRefundDeclaration: false,
        amounts: { '420': 80, '425': 7 },
        countryBreakdown: {
          '420': {
            countries: [
              { country: '840', income: 50 },
              { country: '250', income: 30 },
            ],
          },
        },
      });
    });

    it('leaves the file of a year without anything from abroad exactly as it was', () => {
      const fileOf = (income?: AssembleReport1214InputParams['foreignIncome']) => {
        const { input, mappingIssues } = assemble({ foreignIncome: income });
        expect(mappingIssues).toEqual([]);
        expect(input).not.toHaveProperty('foreignAppendix');
        return Buffer.from(generate1214(input!, { today }).bytes).toString('base64');
      };
      expect(fileOf(foreignIncome({}))).toBe(fileOf());
    });

    it('still makes a file without a form that cannot be in it', () => {
      const { input, mappingIssues } = assemble({
        foreignIncome: foreignIncome({ 'country:420:FR': '30' }),
      });
      expect(ruleIds(mappingIssues)).toContain('accounter.foreignAppendix.refundUnanswered');
      expect(input).not.toHaveProperty('foreignAppendix');
      expect(input!.amounts).toMatchObject({ '290': 30 });
      expect(validate1214(input).errors).toEqual([]);
    });
  });

  it('builds a complete report that validates and round-trips through the file', () => {
    const { input, mappingIssues } = assemble({
      adminBusiness: { company_tax_id: '951400001' },
      profile: profile({
        company: { occupationDescription: 'פיתוח תוכנה', fax: { prefix: '03', number: '7654321' } },
        preparer: { officeName: 'משרד רו"ח', phone: { prefix: '03', number: '2222222' } },
      }),
      shareholders: [
        shareholder({ dividendRightsPercent: 60, votingRightsPercent: 60 }),
        shareholder({
          id: 'sh-2',
          idNumber: '000000018',
          fullName: 'שרה כהן',
          isControllingShareholder: false,
          dividendRightsPercent: 40,
          votingRightsPercent: 40,
        }),
      ],
    });
    expect(mappingIssues).toEqual([]);
    const validation = validate1214(input);
    expect(validation.errors).toEqual([]);
    expect(validation.valid).toBe(true);

    const generated = generate1214(input!, { today: () => '2025-03-31' });
    const { report } = parse1214(generated.bytes);
    const omitted = new Set(
      generated.summary.omittedZeroCodes
        .filter(entry => entry.record === '1000')
        .map(entry => entry.code),
    );
    const expectedAmounts = Object.fromEntries(
      Object.entries(input!.amounts).filter(([code]) => !omitted.has(code)),
    );
    expect(report.taxYear).toBe(input!.taxYear);
    expect(report.company).toEqual(input!.company);
    expect(report.preparer).toEqual(input!.preparer);
    expect(report.declarations).toEqual(input!.declarations);
    expect(report.amounts).toEqual(expectedAmounts);
    expect(report.shareholders).toEqual(input!.shareholders);
  });
});

type AdminBusiness = NonNullable<AssembleReport1214InputParams['adminBusiness']>;

/**
 * An admin business row that also carries yearly withholding IDs, as the stored row does. The
 * report does not read them, so its input type does not list them.
 */
function withAnnualIds(
  adminBusiness: AdminBusiness,
  annualIds: Array<{ year: number; id: string }>,
): AdminBusiness {
  const row = { ...adminBusiness, withholding_tax_annual_ids: annualIds };
  return row;
}

describe('resolveReport1214CompanyDbValues', () => {
  it('gives the DB value of each company member for the year', () => {
    expect(
      resolveReport1214CompanyDbValues({
        business,
        adminBusiness: withAnnualIds(
          {
            company_tax_id: '951400001',
            fax: 'not a number',
            occupation_description: 'פיתוח תוכנה',
            mailing_address: null,
            books_address: '  ',
          },
          [{ year: YEAR, id: '951400027' }],
        ),
      }),
    ).toEqual({
      values: {
        registeredName: 'חברה לדוגמה בע"מ',
        phone: { prefix: '03', number: '1234567' },
        email: 'office@example.com',
        occupationDescription: 'פיתוח תוכנה',
        // no admin mailing address: the business address
        mailingAddress: 'רחוב הרצל 1, תל אביב 6100000',
        businessAddress: 'רחוב הרצל 1, תל אביב 6100000',
        // the admin business's withholding file, not the year's annual ID
        withholdingFileNumber: '951400001',
      },
      rawPhone: '+972-3-1234567',
      rawFax: 'not a number',
    });
  });

  it('gives nothing without a business or admin business', () => {
    expect(
      resolveReport1214CompanyDbValues({ business: null, adminBusiness: undefined }),
    ).toEqual({ values: {} });
  });

  it("has no withholding file when only the year's annual ID is set", () => {
    const { values } = resolveReport1214CompanyDbValues({
      business,
      adminBusiness: withAnnualIds({}, [{ year: YEAR, id: '951400027' }]),
    });
    expect(values).not.toHaveProperty('withholdingFileNumber');
  });

  it("does not take the company's own number as the withholding file", () => {
    const { values } = resolveReport1214CompanyDbValues({
      business,
      adminBusiness: { company_tax_id: business.vat_number },
    });
    expect(values).not.toHaveProperty('withholdingFileNumber');
  });
});

describe('assembleReport1214Input with tax incentive regimes', () => {
  const regimes = (...rows: Array<Partial<TaxIncentiveRegimeProto>>) =>
    taxIncentivesForYear(
      rows.map(row => ({
        id: 'r',
        ownerId: OWNER_ID,
        regime: 'PREFERRED_ENTERPRISE',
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
  const amountRow = (result: ReturnType<typeof assemble>, code: string) =>
    result.amounts.find(row => row.code === code);

  it('takes codes 018 and 102 and declarations 849 / 850 from the regime when the profile has none', () => {
    const result = assemble({
      taxIncentives: regimes({}),
      profile: profile({
        amountOverrides: { '072': 0, '081': 0, '094': 0, '122': 2, '162': 9, '263': 1 },
      }),
    });
    expect(result.mappingIssues.filter(issue => issue.severity !== 'info')).toEqual([]);
    // each declaration filled from the regime is announced as an INFO issue
    expect(
      result.mappingIssues.map(issue => [issue.ruleId, issue.severity, issue.path]),
    ).toEqual([
      [REPORT_1214_REGIME_RULES.declarationFromRegime, 'info', 'declarations.claimsCapitalInvestmentLawBenefits'],
      [REPORT_1214_REGIME_RULES.declarationFromRegime, 'info', 'declarations.preferredEnterprise'],
    ]);
    expect(result.input!.amounts).toMatchObject({ '018': 2, '102': 4 });
    expect(amountRow(result, '018')).toMatchObject({ amount: 2, source: 'REGIME', computedAmount: null });
    expect(amountRow(result, '102')).toMatchObject({ amount: 4, source: 'REGIME', computedAmount: null });
    expect(result.input!.declarations).toMatchObject({
      claimsCapitalInvestmentLawBenefits: true,
      preferredEnterprise: true,
    });
  });

  it('keeps a stored override that differs from the regime and raises an issue', () => {
    const result = assemble({ taxIncentives: regimes({}) });
    // the default profile overrides 018 with 4
    expect(result.input!.amounts).toMatchObject({ '018': 4, '102': 4 });
    expect(amountRow(result, '018')).toMatchObject({
      amount: 4,
      source: 'OVERRIDE',
      computedAmount: null,
    });
    const conflicts = result.mappingIssues.filter(
      issue => issue.ruleId === REPORT_1214_REGIME_RULES.codeConflict,
    );
    expect(conflicts.map(issue => issue.code)).toEqual(['018']);
  });

  it('keeps a stored declaration that differs from the regime and raises an issue', () => {
    const result = assemble({
      taxIncentives: regimes({}),
      profile: profile({
        declarations: { ...completeDeclarations, preferredEnterprise: false },
        amountOverrides: { '018': 2, '072': 0, '081': 0, '094': 0, '263': 1 },
      }),
    });
    expect(result.input!.declarations.preferredEnterprise).toBe(false);
    expect(result.input!.declarations.claimsCapitalInvestmentLawBenefits).toBe(true);
    expect(
      result.mappingIssues
        .filter(issue => issue.ruleId === REPORT_1214_REGIME_RULES.declarationConflict)
        .map(issue => issue.path),
    ).toEqual(['declarations.preferredEnterprise']);
  });

  describe('item 9 (849 / 850) in the file', () => {
    const unsetProfile = () =>
      profile({ amountOverrides: { '072': 0, '081': 0, '094': 0, '122': 2, '162': 9, '263': 1 } });
    const fileDeclarations = (result: ReturnType<typeof assemble>) => {
      expect(result.mappingIssues.filter(issue => issue.severity === 'error')).toEqual([]);
      expect(validate1214(result.input).errors).toEqual([]);
      const generated = generate1214(result.input!, { today: () => '2025-03-31' });
      return parse1214(generated.bytes).report.declarations;
    };

    it.each([
      'PREFERRED_ENTERPRISE',
      'SPECIAL_PREFERRED_ENTERPRISE',
      'PREFERRED_TECHNOLOGY_ENTERPRISE',
      'SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE',
    ] as const)('marks both for a %s regime while the profile leaves them unset', regime => {
      const result = assemble({ taxIncentives: regimes({ regime }), profile: unsetProfile() });
      expect(
        result.mappingIssues.map(issue => [issue.ruleId, issue.severity, issue.path]),
      ).toEqual([
        [REPORT_1214_REGIME_RULES.declarationFromRegime, 'info', 'declarations.claimsCapitalInvestmentLawBenefits'],
        [REPORT_1214_REGIME_RULES.declarationFromRegime, 'info', 'declarations.preferredEnterprise'],
      ]);
      expect(fileDeclarations(result)).toMatchObject({
        claimsCapitalInvestmentLawBenefits: true,
        preferredEnterprise: true,
      });
    });

    it('keeps a stored "no" to 850 under a preferred enterprise, with a warning', () => {
      const result = assemble({
        taxIncentives: regimes({}),
        profile: profile({
          declarations: { ...completeDeclarations, preferredEnterprise: false },
          amountOverrides: { '072': 0, '081': 0, '094': 0, '122': 2, '162': 9, '263': 1 },
        }),
      });
      expect(
        result.mappingIssues
          .filter(issue => issue.path === 'declarations.preferredEnterprise')
          .map(issue => [issue.ruleId, issue.severity]),
      ).toEqual([[REPORT_1214_REGIME_RULES.declarationConflict, 'warning']]);
      const declarations = fileDeclarations(result);
      expect(declarations.claimsCapitalInvestmentLawBenefits).toBe(true);
      expect(declarations.preferredEnterprise).not.toBe(true);
    });

    it('marks neither when no regime is recorded for the year', () => {
      for (const taxIncentives of [regimes(), regimes({ fromYear: YEAR + 1 })]) {
        // no regime gives code 018 (the company type), so the profile sets it
        const stored = unsetProfile();
        const result = assemble({
          taxIncentives,
          profile: { ...stored, amountOverrides: { ...stored.amountOverrides, '018': 4 } },
        });
        expect(result.mappingIssues.filter(issue => issue.path.startsWith('declarations.'))).toEqual(
          [],
        );
        const declarations = fileDeclarations(result);
        expect(declarations.claimsCapitalInvestmentLawBenefits).not.toBe(true);
        expect(declarations.preferredEnterprise).not.toBe(true);
      }
    });
  });

  it('does not rewrite the stored profile', () => {
    const stored = profile();
    const snapshot = structuredClone(stored);
    assemble({ taxIncentives: regimes({}), profile: stored });
    expect(stored).toEqual(snapshot);
  });

  it('behaves as before when no regime information is given', () => {
    const withRegimes = assemble({ taxIncentives: null });
    const without = assemble();
    expect(withRegimes).toEqual(without);
    expect(without.input!.declarations.preferredEnterprise).toBeUndefined();
  });

  it('produces a valid report with the regime defaults', () => {
    const { input } = assemble({
      taxIncentives: regimes({
        regime: 'BENEFITED_ENTERPRISE',
        electionYear: 2024,
        noticeDate: '2024-02-01',
      }),
      profile: profile({ amountOverrides: { '072': 0, '081': 0, '094': 0, '263': 1 } }),
    });
    expect(input!.amounts).toMatchObject({ '018': 2, '102': 2 });
    expect(input!.declarations.beneficiaryEnterprise).toEqual({ noticeDate: '2024-02-01' });
    expect(validate1214(input).errors).toEqual([]);
  });

  it('derives no notice date from a regime notice before the tax year, and validates', () => {
    // 851-852: the generator rejects a notice date before the start of the tax year
    const { input, mappingIssues } = assemble({
      taxIncentives: regimes({ regime: 'BENEFITED_ENTERPRISE', noticeDate: '2023-05-01' }),
      profile: profile({ amountOverrides: { '072': 0, '081': 0, '094': 0, '263': 1 } }),
    });
    expect(input!.declarations.beneficiaryEnterprise).toBeUndefined();
    expect(
      mappingIssues.filter(issue => issue.path === 'declarations.beneficiaryEnterprise'),
    ).toEqual([]);
    expect(validate1214(input).errors).toEqual([]);
  });

  it('skips 102, 850 and 851-852 but keeps 018 while 849 is stored as "no"', () => {
    const { input, amounts, mappingIssues } = assemble({
      taxIncentives: regimes({ regime: 'BENEFITED_ENTERPRISE', noticeDate: '2024-02-01' }),
      profile: profile({
        declarations: { ...completeDeclarations, claimsCapitalInvestmentLawBenefits: false },
        amountOverrides: { '072': 0, '081': 0, '094': 0, '263': 1 },
      }),
    });
    // 018 is required by the layout, and the company type is a fact about the enterprise
    expect(input!.amounts).toMatchObject({ '018': 2 });
    expect(amountRow({ amounts } as ReturnType<typeof assemble>, '018')).toMatchObject({
      source: 'REGIME',
    });
    expect(input!.amounts).not.toHaveProperty('102');
    expect(input!.declarations.preferredEnterprise).toBeUndefined();
    expect(input!.declarations.beneficiaryEnterprise).toBeUndefined();
    // the stored "no" is still reported as a conflict
    expect(
      mappingIssues
        .filter(issue => issue.ruleId === REPORT_1214_REGIME_RULES.declarationConflict)
        .map(issue => issue.path),
    ).toEqual(['declarations.claimsCapitalInvestmentLawBenefits']);
    expect(mappingIssues.filter(issue => issue.severity === 'error')).toEqual([]);
    // and the whole report validates
    expect(validate1214(input).errors).toEqual([]);
  });
});

describe('INFO issues', () => {
  const info = {
    ruleId: REPORT_1214_REGIME_RULES.declarationFromRegime,
    severity: 'info' as const,
    path: 'declarations.preferredEnterprise',
    message: '850 set to yes',
  };

  it('maps to the INFO severity', () => {
    expect(issueToGql(info)).toMatchObject({ severity: 'INFO', path: info.path });
  });

  it('are listed with the warnings and never block', () => {
    const { input } = assemble();
    const { errors, warnings } = collectReport1214Issues({ input, mappingIssues: [info] });
    expect(errors).toEqual([]);
    expect(warnings).toContainEqual(info);
  });
});

describe('issueToGql', () => {
  it('maps a generator issue', () => {
    expect(
      issueToGql({
        ruleId: 'shareholders.dividendRights.total',
        severity: 'error',
        message: 'Dividend rights total 90, not 100',
        path: 'shareholders',
        recordType: '1020',
        recordIndex: 0,
        code: '081',
        specRef: { page: 22, note: 'total 100' },
      }),
    ).toEqual({
      ruleId: 'shareholders.dividendRights.total',
      severity: 'ERROR',
      message: 'Dividend rights total 90, not 100',
      path: 'shareholders',
      code: '081',
      recordType: '1020',
      recordIndex: 0,
      specRef: 'p.22: total 100',
    });
  });

  it('maps a report-level mapping warning', () => {
    expect(
      issueToGql({
        ruleId: 'accounter.amounts.derivedOverrideDropped',
        severity: 'warning',
        message: 'dropped',
        path: '',
      }),
    ).toEqual({
      ruleId: 'accounter.amounts.derivedOverrideDropped',
      severity: 'WARNING',
      message: 'dropped',
      path: null,
      code: null,
      recordType: null,
      recordIndex: null,
      specRef: null,
    });
    expect(
      issueToGql({ ruleId: 'x', severity: 'error', message: 'm', path: 'p', specRef: { page: 5 } })
        .specRef,
    ).toBe('p.5');
  });
});
