import { describe, expect, it } from 'vitest';
import type { Report1214ProfileProto } from '../../types.js';
import {
  assembleReport1214Input,
  REPORT_1214_MAPPING_RULES,
  type AssembleReport1214InputParams,
} from '../report-1214-input.helper.js';

/**
 * Characterisation of the form 1214 `company` block (the identity mapping), before it moved into
 * the shared company identity: the books first, the profile's overrides win (invented company).
 */

const YEAR = 2024;
const OWNER_ID = '00000000-0000-0000-0000-0000000000aa';

const BUSINESS = {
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

const declarations = {
  hasTaxPlanningAction: false,
  hadRelatedPartyTransactions: false,
  controlsBodyOfPersons: false,
  holdsRightsInBodyOfPersons: false,
  appliesAccountingStandards: false,
  directorsReceivedOpinion: false,
  tookReportablePosition: false,
};

function profile(company: Report1214ProfileProto['company'] = {}): Report1214ProfileProto {
  return {
    ownerId: OWNER_ID,
    year: YEAR,
    company,
    declarations,
    preparer: {},
    attachments: {},
    bankAccount: {},
    otherTaxableIncome: {},
    capitalGainsSummary: {},
    qualifyingCompany: {},
    relatedCompanies: [],
    rdInvestments: [],
    // the defaulted codes answered, so their note stays out of the company block's issues
    amountOverrides: { '072': 0, '081': 0, '122': 2, '162': 9, '263': 9 },
    updatedAt: null,
  };
}

function assemble(overrides: Partial<AssembleReport1214InputParams> = {}) {
  return assembleReport1214Input({
    year: YEAR,
    business: BUSINESS,
    adminBusiness: { company_tax_id: '951400001' },
    profile: profile(),
    shareholders: [],
    ...overrides,
  });
}

describe('assembleReport1214Input: the company block (characterisation)', () => {
  it('maps the whole identity from the books', () => {
    const { input, mappingIssues } = assemble();
    expect(input?.company).toEqual({
      fileNumber: '514000009',
      registeredName: 'אקמי בע"מ',
      withholdingFileNumber: '951400001',
      vatFileNumber: '514000009',
      mailingAddress: 'רחוב הרצל 1, תל אביב 6100000',
      businessAddress: 'רחוב הרצל 1, תל אביב 6100000',
      email: 'office@example.com',
      phone: { prefix: '03', number: '1234567' },
    });
    expect(mappingIssues).toEqual([]);
  });

  it('lets every override of the profile win, and keeps the books for the rest', () => {
    const { input } = assemble({
      profile: profile({
        registeredName: 'שם רשום בע"מ',
        occupationDescription: 'פיתוח תוכנה',
        mailingAddress: 'ת.ד. 5, תל אביב',
        businessAddress: 'דרך בגין 2, תל אביב',
        booksAddress: 'רחוב הספרים 3, חיפה',
        email: 'books@example.com',
        phone: { prefix: '04', number: '7654321' },
        fax: { prefix: '04', number: '7654322' },
        withholdingFileNumber: '951400002',
      }),
    });
    expect(input?.company).toEqual({
      fileNumber: '514000009', // always from the books
      registeredName: 'שם רשום בע"מ',
      withholdingFileNumber: '951400002',
      vatFileNumber: '514000009',
      occupationDescription: 'פיתוח תוכנה',
      mailingAddress: 'ת.ד. 5, תל אביב',
      businessAddress: 'דרך בגין 2, תל אביב',
      booksAddress: 'רחוב הספרים 3, חיפה',
      email: 'books@example.com',
      phone: { prefix: '04', number: '7654321' },
      fax: { prefix: '04', number: '7654322' },
    });
  });

  it('overrides the two addresses independently', () => {
    const { input } = assemble({ profile: profile({ businessAddress: 'דרך בגין 2, תל אביב' }) });
    expect(input?.company).toMatchObject({
      mailingAddress: 'רחוב הרצל 1, תל אביב 6100000',
      businessAddress: 'דרך בגין 2, תל אביב',
    });
  });

  it('falls back from the Hebrew name to the name, and the Hebrew address to the address', () => {
    const { input } = assemble({
      business: { ...BUSINESS, hebrew_name: ' ', address_hebrew: null },
    });
    expect(input?.company).toMatchObject({
      registeredName: 'Acme Ltd',
      businessAddress: 'Herzl 1, תל אביב 6100000',
    });
  });

  it('reports a missing file number, address and phone, and leaves them out', () => {
    const { input, mappingIssues } = assemble({
      business: {
        ...BUSINESS,
        vat_number: null,
        address: null,
        address_hebrew: null,
        city: null,
        zip_code: null,
        phone_number: null,
      },
    });
    expect(mappingIssues.map(issue => [issue.ruleId, issue.path])).toEqual([
      [REPORT_1214_MAPPING_RULES.fileNumberMissing, 'company.fileNumber'],
      [REPORT_1214_MAPPING_RULES.addressMissing, 'company.mailingAddress'],
      [REPORT_1214_MAPPING_RULES.addressMissing, 'company.businessAddress'],
      [REPORT_1214_MAPPING_RULES.phoneMissing, 'company.phone'],
    ]);
    expect(input?.company).toEqual({
      registeredName: 'אקמי בע"מ',
      withholdingFileNumber: '951400001', // from the admin business
      email: 'office@example.com',
    });
  });

  it('reports an unparsable business phone, but not when the profile has one', () => {
    const unparsable = assemble({ business: { ...BUSINESS, phone_number: '+1 212 555 0100' } });
    expect(unparsable.mappingIssues.map(issue => issue.ruleId)).toEqual([
      REPORT_1214_MAPPING_RULES.phoneUnparsable,
    ]);
    const overridden = assemble({
      business: { ...BUSINESS, phone_number: '+1 212 555 0100' },
      profile: profile({ phone: { prefix: '03', number: '7654321' } }),
    });
    expect(overridden.mappingIssues).toEqual([]);
  });

  it('handles a missing business', () => {
    const { input, mappingIssues } = assemble({ business: null });
    expect(input?.company).toEqual({ registeredName: '', withholdingFileNumber: '951400001' });
    expect(mappingIssues.map(issue => issue.ruleId)).toEqual([
      REPORT_1214_MAPPING_RULES.fileNumberMissing,
      REPORT_1214_MAPPING_RULES.addressMissing,
      REPORT_1214_MAPPING_RULES.addressMissing,
      REPORT_1214_MAPPING_RULES.phoneMissing,
    ]);
  });
});
