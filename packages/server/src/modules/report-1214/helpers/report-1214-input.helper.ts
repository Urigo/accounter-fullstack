import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import {
  supportedTaxYears,
  type CompanyDetails,
  type Declarations,
  type Phone,
  type PhonePrefix,
  type Report1214Input,
  type Shareholder,
  type SupportedTaxYear,
} from '@accounter/opcn1214-generator';
import { selectAnnualId } from '../../financial-entities/helpers/admin-businesses.helper.js';
import { AdminBusinessesProvider } from '../../financial-entities/providers/admin-businesses.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import type { IGetAdminBusinessesByIdsResult } from '../../financial-entities/types.js';
import { withActiveOwnerBooks } from '../../reports/helpers/active-owner-books.helper.js';
import {
  loadAnnualTaxData,
  type AnnualTaxData,
} from '../../reports/helpers/annual-tax-data.helper.js';
import {
  resolveCompanyIdentity,
  type CompanyIdentity,
  type CompanyIdentityAdminBusiness,
  type CompanyIdentityBusiness,
} from '../../reports/helpers/company-identity.helper.js';
import { selectWithholdingTaxFileNumber } from '../../reports/helpers/shaam6111-computation.helper.js';
import { mapTaxIncentiveRegimeRow } from '../../tax-incentives/helpers/tax-incentive-regime-row.helper.js';
import { taxIncentivesForYear } from '../../tax-incentives/helpers/tax-incentives.helper.js';
import { TaxIncentivesProvider } from '../../tax-incentives/providers/tax-incentives.provider.js';
import type { TaxIncentivesDerivation } from '../../tax-incentives/types.js';
import { Report1214ProfileProvider } from '../providers/report-1214-profile.provider.js';
import { ShareholdersProvider } from '../providers/shareholders.provider.js';
import type {
  Report1214AmountProto,
  Report1214BuildResult,
  Report1214IssueProto,
  Report1214ProfileProto,
  ShareholderProto,
} from '../types.js';
import { isActiveReport1214Owner } from './owner.helper.js';
import {
  CODE_SOURCES,
  codeSourcesNeedTaxData,
  computeMainFormAmounts,
  REPORT_1214_AMOUNT_RULES,
  type Report1214CodeSources,
} from './report-1214-amounts.helper.js';
import {
  amountDefaultsFor,
  applyForm6111ObligationDefault,
  checkAmountOverridesAgainstDefaults,
  TURNOVER_CODE,
} from './report-1214-defaults.helper.js';
import {
  amountOverrideCodes,
  bankAccountToGql,
  compact,
  emptyToNull,
  mapReport1214ProfileRow,
  PHONE_PREFIX_SET,
  type AssertNever,
} from './report-1214-profile.helper.js';
import {
  applyRegimeDeclarationDefaults,
  checkAmountOverridesAgainstRegime,
  regimeAmountDefaults,
} from './report-1214-regime-defaults.helper.js';
import { mapShareholderRow } from './shareholders.helper.js';

/**
 * Rule IDs of the issues raised while building the generator input (before `validate1214` runs).
 * They share the generator's issue shape; the `accounter.` prefix tells them apart.
 */
export const REPORT_1214_MAPPING_RULES = {
  /** error: the generator has no layout for the tax year; no input is built. */
  taxYearUnsupported: 'accounter.taxYear.unsupported',
  /** error: the business has no company (tax file) number. */
  fileNumberMissing: 'accounter.company.fileNumber.missing',
  /** error: neither the profile nor the business supplies an address (mailing / business). */
  addressMissing: 'accounter.company.address.missing',
  /** error: neither the profile nor the business supplies a phone number. */
  phoneMissing: 'accounter.company.phone.missing',
  /** error: the business phone number is not an Israeli number form 1214 accepts. */
  phoneUnparsable: 'accounter.company.phone.unparsable',
  /** warning: the admin business fax number is not an Israeli number form 1214 accepts. */
  faxUnparsable: 'accounter.company.fax.unparsable',
  /** warning: the year's withholding tax annual ID is not a withholding file number (1-9 digits). */
  withholdingAnnualIdInvalid: 'accounter.company.withholdingFileNumber.annualIdInvalid',
  /** error: a required yes/no declaration is unanswered. */
  declarationMissing: 'accounter.declarations.missing',
  /** warning: a stored amount override of a code the report derives was left out. */
  derivedOverrideDropped: 'accounter.amounts.derivedOverrideDropped',
  ...REPORT_1214_AMOUNT_RULES,
  /** warning: the stored bank account lacks a member, so no bank account is reported. */
  bankAccountIncomplete: 'accounter.bankAccount.incomplete',
} as const;

/**
 * The required members of `Declarations`, all yes/no. The check below makes TypeScript fail if
 * the generator adds or drops a required member.
 */
const REQUIRED_DECLARATION_KEYS = [
  'hasTaxPlanningAction',
  'hadRelatedPartyTransactions',
  'controlsBodyOfPersons',
  'holdsRightsInBodyOfPersons',
  'appliesAccountingStandards',
  'directorsReceivedOpinion',
  'tookReportablePosition',
] as const satisfies ReadonlyArray<keyof Declarations>;
type RequiredKeys<T> = {
  [K in keyof T]-?: object extends Pick<T, K> ? never : K;
}[keyof T];
export type _RequiredDeclarationsCovered = AssertNever<
  Exclude<RequiredKeys<Declarations>, (typeof REQUIRED_DECLARATION_KEYS)[number]>
>;

/** Human labels of the required declarations, for the "answer …" messages. */
const REQUIRED_DECLARATION_LABELS: Record<(typeof REQUIRED_DECLARATION_KEYS)[number], string> = {
  hasTaxPlanningAction: 'whether the company took a tax-planning action (878)',
  hadRelatedPartyTransactions: 'whether the company had related-party transactions (879)',
  controlsBodyOfPersons: 'whether the company controls a body of persons (880)',
  holdsRightsInBodyOfPersons: 'whether the company holds rights in a body of persons (881)',
  appliesAccountingStandards: 'whether the company applies accounting standards (882)',
  directorsReceivedOpinion: 'whether the directors received an opinion (1029)',
  tookReportablePosition: 'whether the company took a reportable position (1030)',
};

/**
 * What the 2025 layout of form 1214 changed in the declarations (SPEC §14 of the generator): 1032
 * (`fewMembersCompany62A`) became a required yes/no, and 1103
 * (`undistributedProfitsSection6Applies`) is a new field that earlier years do not have.
 */
const FIRST_YEAR_OF_2025_DECLARATIONS = 2025;

/**
 * Parses an Israeli phone number as people type it into the `{ prefix, number }` form 1214 wants.
 * Accepts `+972` / `972` / `00972` country codes (with or without the trunk 0 after them), spaces,
 * dashes, dots, parentheses and invisible format characters (bidi marks pasted with Hebrew text).
 * The prefix must be one form 1214 allows (2 digits for landlines,
 * 3 for mobile and 07x numbers), followed by exactly 7 digits. Anything else (extensions, foreign
 * numbers, other prefixes) is `null`.
 */
export function parseIsraeliPhone(raw: string | null | undefined): Phone | null {
  const trimmed = raw?.replace(/\p{Cf}/gu, '').trim();
  if (!trimmed || !/^\+?[\d\s\-.()]+$/.test(trimmed)) {
    return null;
  }
  let digits = trimmed.replace(/\D/g, '');
  const international = /^(?:00)?972/.exec(digits);
  if (international) {
    digits = digits.slice(international[0].length);
    if (!digits.startsWith('0')) {
      digits = `0${digits}`;
    }
  } else if (trimmed.startsWith('+')) {
    return null; // another country code
  }
  if (!digits.startsWith('0')) {
    return null;
  }
  for (const prefixLength of [3, 2]) {
    const prefix = digits.slice(0, prefixLength);
    const number = digits.slice(prefixLength);
    if (PHONE_PREFIX_SET.has(prefix) && /^\d{7}$/.test(number)) {
      return { prefix: prefix as PhonePrefix, number };
    }
  }
  return null;
}

/** `undefined` for an empty (unset) block, the block otherwise. */
function nonEmpty<T extends object>(value: T): T | undefined {
  return emptyToNull(value) ?? undefined;
}

/** `undefined` for an empty list, the list otherwise. */
function nonEmptyList<T>(value: T[]): T[] | undefined {
  return value.length === 0 ? undefined : value;
}

function mappingIssue(
  ruleId: string,
  severity: Report1214IssueProto['severity'],
  path: string,
  message: string,
  code?: string,
): Report1214IssueProto {
  return compact({ ruleId, severity, path, message, code });
}

/** A stored shareholder → the generator's `Shareholder` (unset members left out). */
export function shareholderToInput(shareholder: ShareholderProto): Shareholder {
  return compact({
    idNumber: shareholder.idNumber,
    fullName: shareholder.fullName,
    isControllingShareholder: shareholder.isControllingShareholder,
    dividendRightsPercent: shareholder.dividendRightsPercent ?? undefined,
    votingRightsPercent: shareholder.votingRightsPercent ?? undefined,
    otherRightsPercent: shareholder.otherRightsPercent ?? undefined,
    isMaterialShareholder: shareholder.isMaterialShareholder ?? undefined,
    salaryMonths1To9: shareholder.salaryMonths1To9 ?? undefined,
    salaryMonths10To12: shareholder.salaryMonths10To12 ?? undefined,
    otherPayments: shareholder.otherPayments ?? undefined,
  });
}

/** The business columns the report takes the company identity from. */
export type Report1214BusinessIdentity = CompanyIdentityBusiness;

/**
 * The admin-business columns the report takes the company identity (`CompanyIdentityAdminBusiness`),
 * the withholding file and the 1214-only company details (fax, mailing and books address) from.
 */
export type Report1214AdminBusinessIdentity = CompanyIdentityAdminBusiness &
  Partial<
    Pick<
      IGetAdminBusinessesByIdsResult,
      | 'company_tax_id'
      | 'tax_nikuim_pinkas_number'
      | 'withholding_tax_annual_ids'
      | 'fax'
      | 'mailing_address'
      | 'books_address'
    >
  >;

/**
 * The company details the DB gives for a tax year: what form 1214 reports for each member when the
 * year's profile saves no override. Unset members are absent.
 */
export type Report1214CompanyDbValues = Pick<
  Partial<CompanyDetails>,
  | 'registeredName'
  | 'phone'
  | 'fax'
  | 'email'
  | 'occupationDescription'
  | 'mailingAddress'
  | 'businessAddress'
  | 'booksAddress'
  | 'withholdingFileNumber'
>;

export interface Report1214CompanyDbResolution {
  values: Report1214CompanyDbValues;
  /** The stored phone and fax text, set even when it does not parse (for the issue messages). */
  rawPhone?: string;
  rawFax?: string;
  /** The year's withholding tax annual ID when it is not 1-9 digits (and so was not used). */
  invalidWithholdingAnnualId?: string;
}

/** A withholding file number as form 1214 takes it (the same rule as the profile override). */
const WITHHOLDING_FILE_NUMBER_PATTERN = /^\d{1,9}$/;

/**
 * The company details the DB gives for `year`, before any profile override:
 * - registered name, email, phone, business address and line of business from the shared company
 *   identity without the profile (`resolveCompanyIdentity`: Hebrew name and address first, the
 *   line of business from `businesses_admin`);
 * - fax, mailing and books address from `businesses_admin`. The mailing address
 *   falls back to the business address; the books address has no fallback, as the form leaves it
 *   empty when the books are kept at the business address;
 * - the withholding file number from the year's entry in `businesses_admin.withholding_tax_annual_ids`,
 *   falling back to the number the 6111 report picks (`selectWithholdingTaxFileNumber`).
 */
export function resolveReport1214CompanyDbValues({
  year,
  business,
  adminBusiness,
}: {
  year: number;
  business: Report1214BusinessIdentity | null | undefined;
  adminBusiness: Report1214AdminBusinessIdentity | null | undefined;
}): Report1214CompanyDbResolution {
  // the books alone (no profile): `companyName` is the Hebrew name, else the name, and
  // `booksAddress` the composed business address
  const identity = resolveCompanyIdentity({ business, adminBusiness });
  const rawPhone = identity.phone;
  const rawFax = adminBusiness?.fax?.trim() || undefined;

  const annualId = selectAnnualId(adminBusiness?.withholding_tax_annual_ids, year);
  const annualIdUsable = !!annualId && WITHHOLDING_FILE_NUMBER_PATTERN.test(annualId);

  return compact({
    values: compact({
      registeredName: identity.companyName,
      phone: parseIsraeliPhone(rawPhone) ?? undefined,
      fax: parseIsraeliPhone(rawFax) ?? undefined,
      email: identity.email,
      occupationDescription: identity.occupationDescription,
      mailingAddress: adminBusiness?.mailing_address?.trim() || identity.booksAddress,
      businessAddress: identity.booksAddress,
      booksAddress: adminBusiness?.books_address?.trim() || undefined,
      withholdingFileNumber: annualIdUsable
        ? annualId
        : selectWithholdingTaxFileNumber(adminBusiness, business?.vat_number),
    }),
    rawPhone,
    rawFax,
    invalidWithholdingAnnualId: annualId && !annualIdUsable ? annualId : undefined,
  });
}

export interface AssembleReport1214InputParams {
  year: number;
  business: Report1214BusinessIdentity | null;
  adminBusiness: Report1214AdminBusinessIdentity | null;
  profile: Report1214ProfileProto;
  shareholders: ReadonlyArray<ShareholderProto>;
  /**
   * The books of the year for the computed amounts (`resolveReport1214TaxData`), with the issues
   * raised while loading them. Absent: only the amounts that need no books are computed.
   */
  taxData?: Report1214TaxDataResult;
  /** The code sources of the computed amounts; `CODE_SOURCES` unless a test passes its own. */
  codeSources?: Report1214CodeSources;
  /**
   * What the business's tax incentive regimes say about `year` (`taxIncentivesForYear`): the source
   * of the defaults of declarations 849 / 850 / 851-852 and codes 018 / 102. Absent or `null`: no
   * regime information, the profile alone decides.
   */
  taxIncentives?: TaxIncentivesDerivation | null;
}

/**
 * Builds the company details: the DB values first, profile overrides win. The name, the business
 * address, the email and the occupation description come from the shared identity
 * (`resolveCompanyIdentity`, which applies those overrides); the mailing address, the books
 * address, the phone, the fax and the withholding file are 1214-only: the profile's overrides,
 * else the DB values of the year (`resolveReport1214CompanyDbValues`). Missing required members
 * are reported as mapping issues and left out (the generator then reports `input.shape` as well).
 */
function assembleCompany(
  year: number,
  identity: CompanyIdentity,
  business: Report1214BusinessIdentity | null,
  adminBusiness: Report1214AdminBusinessIdentity | null,
  overrides: Report1214ProfileProto['company'],
  issues: Report1214IssueProto[],
): CompanyDetails {
  const fileNumber = identity.fileNumber;
  if (!fileNumber) {
    issues.push(
      mappingIssue(
        REPORT_1214_MAPPING_RULES.fileNumberMissing,
        'error',
        'company.fileNumber',
        'The business has no company number: set it (government ID / VAT number) on the business',
      ),
    );
  }

  const {
    values: db,
    rawPhone,
    rawFax,
    invalidWithholdingAnnualId,
  } = resolveReport1214CompanyDbValues({ year, business, adminBusiness });

  const mailingAddress = overrides.mailingAddress ?? db.mailingAddress;
  const businessAddress = identity.address;
  for (const [member, value] of [
    ['mailingAddress', mailingAddress],
    ['businessAddress', businessAddress],
  ] as const) {
    if (!value) {
      issues.push(
        mappingIssue(
          REPORT_1214_MAPPING_RULES.addressMissing,
          'error',
          `company.${member}`,
          `No ${member === 'mailingAddress' ? 'mailing' : 'business'} address: set the business address, or set it in the 1214 profile`,
        ),
      );
    }
  }

  const phone = overrides.phone ?? db.phone;
  if (!phone) {
    issues.push(
      rawPhone
        ? mappingIssue(
            REPORT_1214_MAPPING_RULES.phoneUnparsable,
            'error',
            'company.phone',
            `The business phone number "${rawPhone}" is not an Israeli number form 1214 accepts: set the company phone in the 1214 profile`,
          )
        : mappingIssue(
            REPORT_1214_MAPPING_RULES.phoneMissing,
            'error',
            'company.phone',
            'The business has no phone number: set the company phone in the 1214 profile',
          ),
    );
  }

  const fax = overrides.fax ?? db.fax;
  if (!fax && rawFax) {
    issues.push(
      mappingIssue(
        REPORT_1214_MAPPING_RULES.faxUnparsable,
        'warning',
        'company.fax',
        `The admin business fax number "${rawFax}" is not an Israeli number form 1214 accepts, so no fax is reported: fix it in the admin business settings, or set the company fax in the 1214 profile`,
      ),
    );
  }

  if (!overrides.withholdingFileNumber && invalidWithholdingAnnualId) {
    issues.push(
      mappingIssue(
        REPORT_1214_MAPPING_RULES.withholdingAnnualIdInvalid,
        'warning',
        'company.withholdingFileNumber',
        `The withholding tax annual ID for ${year} ("${invalidWithholdingAnnualId}") is not a withholding file number (up to 9 digits), so it was not used: fix it in the admin business settings, or set the withholding file number in the 1214 profile`,
      ),
    );
  }

  return compact({
    fileNumber: fileNumber!,
    registeredName: identity.companyName ?? '',
    withholdingFileNumber: overrides.withholdingFileNumber ?? db.withholdingFileNumber,
    vatFileNumber: identity.fileNumber,
    occupationDescription: identity.occupationDescription,
    mailingAddress: mailingAddress!,
    businessAddress: businessAddress!,
    booksAddress: overrides.booksAddress ?? db.booksAddress,
    email: identity.email,
    phone: phone!,
    fax,
  });
}

/**
 * The stored declarations with every required member answered. Each unanswered one is a mapping
 * error; it is filled with `false` only so the rest of the input can still be validated (the
 * error blocks the file).
 *
 * The members the business's tax incentive regimes decide (849, 850, 851-852) take the regime's
 * value while the profile leaves them unset; a stored value that differs from the regimes is kept
 * and raises a warning (`applyRegimeDeclarationDefaults`). Stored profiles are never rewritten.
 */
function assembleDeclarations(
  stored: Report1214ProfileProto['declarations'],
  issues: Report1214IssueProto[],
  taxIncentives: TaxIncentivesDerivation | null,
  year: number,
): Declarations {
  const regime = applyRegimeDeclarationDefaults(stored, taxIncentives, year);
  issues.push(...regime.issues);
  const filled: Partial<Declarations> = regime.declarations;
  for (const key of REQUIRED_DECLARATION_KEYS) {
    if (typeof stored[key] !== 'boolean') {
      issues.push(
        mappingIssue(
          REPORT_1214_MAPPING_RULES.declarationMissing,
          'error',
          `declarations.${key}`,
          `Answer ${REQUIRED_DECLARATION_LABELS[key]} in the 1214 profile`,
        ),
      );
      filled[key] = false;
    }
  }
  if (year >= FIRST_YEAR_OF_2025_DECLARATIONS) {
    if (typeof filled.fewMembersCompany62A !== 'boolean') {
      issues.push(
        mappingIssue(
          REPORT_1214_MAPPING_RULES.declarationMissing,
          'error',
          'declarations.fewMembersCompany62A',
          'Answer whether the company is a company of few members under section 62A (1032) in the 1214 profile',
        ),
      );
      filled.fewMembersCompany62A = false;
    }
  } else {
    // The form of an earlier year has no field 1103: the generator rejects the property there.
    delete filled.undistributedProfitsSection6Applies;
  }
  return filled as Declarations;
}

/** The benefit-type codes `main.investmentLaw.flag` ties to 849: they need 849 marked. */
const INVESTMENT_LAW_BENEFIT_CODES: ReadonlySet<string> = new Set(['101', '102']);

/**
 * The regime defaults of codes 018 and 102 (`regimeAmountDefaults`), for the codes the year's
 * layout takes as input. While the profile explicitly answers 849
 * (`claimsCapitalInvestmentLawBenefits`) with "no", the benefit-type codes (102) are skipped: a
 * filled one needs 849 marked (`main.investmentLaw.flag`), and the conflict is already raised as a
 * warning (`applyRegimeDeclarationDefaults`). Code 018 is kept: the layout requires it and the
 * company type is a fact about the enterprise even in a year it claims no benefits. A computed
 * value wins over a regime default, and a stored override wins over both (`assembleAmounts`).
 */
function regimeAmountDefaultsFor(
  year: number,
  taxIncentives: TaxIncentivesDerivation | null,
  storedDeclarations: Report1214ProfileProto['declarations'],
): Record<string, number> {
  const claimsNoBenefits = storedDeclarations.claimsCapitalInvestmentLawBenefits === false;
  const { inputCodes } = amountOverrideCodes(year);
  return Object.fromEntries(
    Object.entries(regimeAmountDefaults(taxIncentives)).filter(
      ([code]) =>
        inputCodes.has(code) && !(claimsNoBenefits && INVESTMENT_LAW_BENEFIT_CODES.has(code)),
    ),
  );
}

/**
 * Where an amount comes from: an override wins, then the computed amount, then the regime, then
 * the code's default.
 */
function amountSource(
  code: string,
  overrides: Readonly<Record<string, number>>,
  computedAmounts: Readonly<Record<string, number>>,
  regimeDefaults: Readonly<Record<string, number>>,
): Report1214AmountProto['source'] {
  if (Object.hasOwn(overrides, code)) {
    return 'OVERRIDE';
  }
  if (Object.hasOwn(computedAmounts, code)) {
    return 'COMPUTED';
  }
  return Object.hasOwn(regimeDefaults, code) ? 'REGIME' : 'DEFAULT';
}

/**
 * The record 1000 amounts: the computed ones (`computeMainFormAmounts`) under the profile's
 * overrides. An override wins by its presence, so an override of 0 replaces (or, for a code that
 * does not allow 0, suppresses) the computed amount. A code with no computed amount takes its
 * regime default (`regimeAmountDefaultsFor`), else its fixed default (`amountDefaultsFor`).
 * Overrides of codes the year's layout derives are left out, each with a warning.
 */
function assembleAmounts(
  year: number,
  computedAmounts: Readonly<Record<string, number>>,
  regimeDefaults: Readonly<Record<string, number>>,
  fixedDefaults: Readonly<Record<string, number>>,
  storedOverrides: Report1214ProfileProto['amountOverrides'],
  codeSources: Report1214CodeSources,
  issues: Report1214IssueProto[],
): { amounts: Report1214Input['amounts']; rows: Report1214AmountProto[] } {
  const { derivedCodes } = amountOverrideCodes(year);
  const overrides: Record<string, number> = {};
  for (const [code, amount] of Object.entries(storedOverrides)) {
    if (typeof amount !== 'number') {
      continue;
    }
    if (derivedCodes.has(code)) {
      issues.push(
        mappingIssue(
          REPORT_1214_MAPPING_RULES.derivedOverrideDropped,
          'warning',
          `amounts["${code}"]`,
          `The stored amount of code ${code} was left out: the ${year} report derives this code from other data. Remove the override from the 1214 profile`,
          code,
        ),
      );
      continue;
    }
    overrides[code] = amount;
  }

  const amounts: Record<string, number> = {
    ...fixedDefaults,
    ...regimeDefaults,
    ...computedAmounts,
    ...overrides,
  };
  const rows = Object.keys(amounts)
    .sort()
    .map((code): Report1214AmountProto => ({
      code,
      amount: amounts[code],
      source: amountSource(code, overrides, computedAmounts, regimeDefaults),
      computedAmount: Object.hasOwn(computedAmounts, code) ? computedAmounts[code] : null,
      defaultAmount: Object.hasOwn(fixedDefaults, code) ? fixedDefaults[code] : null,
      label: codeSources[code as keyof Report1214CodeSources]?.label ?? null,
    }));
  return { amounts: amounts as Report1214Input['amounts'], rows };
}

/**
 * Pure part of `buildReport1214Input`: the generator input for a tax year, from the business
 * identity, the 1214 profile, the shareholders and the books. Amounts are the computed ones
 * (`computeMainFormAmounts`) under the profile's overrides (`assembleAmounts`).
 *
 * Never invents data: what is missing is reported as a mapping issue (rule IDs in
 * `REPORT_1214_MAPPING_RULES`) and left out, so `validate1214` reports the rest. A missing required
 * identity member (file number, address, phone) leaves the input short of the generator's shape:
 * `validate1214` then stops at its `input.shape` stage, so the form's other rules only run in full
 * once the identity is complete (the resolver drops the `input.shape` issues that repeat a mapping
 * error). The only filler
 * is `false` for unanswered required declarations, each already an error that blocks the file.
 * A tax year without a generator layout yields `input: null`.
 */
export function assembleReport1214Input({
  year,
  business,
  adminBusiness,
  profile,
  shareholders,
  taxData,
  codeSources = CODE_SOURCES,
  taxIncentives = null,
}: AssembleReport1214InputParams): Report1214BuildResult {
  if (!supportedTaxYears().includes(year)) {
    return {
      input: null,
      mappingIssues: [
        mappingIssue(
          REPORT_1214_MAPPING_RULES.taxYearUnsupported,
          'error',
          'taxYear',
          `Form 1214 cannot be generated for ${year}: supported tax years are ${supportedTaxYears().join(', ')}`,
        ),
      ],
      amounts: [],
    };
  }

  const mappingIssues: Report1214IssueProto[] = [...(taxData?.issues ?? [])];
  const identity = resolveCompanyIdentity({
    business,
    adminBusiness,
    profile1214: profile.company,
  });
  const company = assembleCompany(
    year,
    identity,
    business,
    adminBusiness,
    profile.company,
    mappingIssues,
  );
  const declarations = assembleDeclarations(
    profile.declarations,
    mappingIssues,
    taxIncentives,
    year,
  );
  const computed = computeMainFormAmounts(
    { year, tax: taxData?.tax ?? null, profile },
    codeSources,
  );
  mappingIssues.push(...computed.issues);
  mappingIssues.push(
    ...checkAmountOverridesAgainstRegime(profile.amountOverrides, taxIncentives, year),
    ...checkAmountOverridesAgainstDefaults(profile.amountOverrides, year),
  );
  const { amounts, rows } = assembleAmounts(
    year,
    computed.amounts,
    regimeAmountDefaultsFor(year, taxIncentives, profile.declarations),
    amountDefaultsFor(year),
    profile.amountOverrides,
    codeSources,
    mappingIssues,
  );
  // 834 follows the turnover the report uses for 094 (an override of 094 included)
  mappingIssues.push(
    ...applyForm6111ObligationDefault(
      declarations,
      (amounts as Record<string, number | undefined>)[TURNOVER_CODE],
      year,
    ),
  );

  const bankAccount = bankAccountToGql(profile.bankAccount) ?? undefined;
  if (!bankAccount && Object.keys(profile.bankAccount).length > 0) {
    mappingIssues.push(
      mappingIssue(
        REPORT_1214_MAPPING_RULES.bankAccountIncomplete,
        'warning',
        'bankAccount',
        'The stored bank account lacks its bank, branch or account number, so no changed bank account is reported: complete it or clear it in the 1214 profile',
      ),
    );
  }
  const input: Report1214Input = compact({
    taxYear: year as SupportedTaxYear,
    company,
    preparer: nonEmpty(profile.preparer),
    declarations,
    otherTaxableIncome: nonEmpty(profile.otherTaxableIncome),
    attachments: nonEmpty(profile.attachments),
    capitalGainsSummary: nonEmpty(profile.capitalGainsSummary),
    qualifyingCompany: nonEmpty(profile.qualifyingCompany),
    bankAccount,
    amounts,
    relatedCompanies: nonEmptyList(profile.relatedCompanies),
    shareholders: shareholders.map(shareholderToInput),
    rdInvestments: nonEmptyList(profile.rdInvestments),
  });
  return { input, mappingIssues, amounts: rows };
}

/** The books of a tax year for the computed amounts, or `null` with the reason as an issue. */
export interface Report1214TaxDataResult {
  tax: AnnualTaxData | null;
  issues: Report1214IssueProto[];
}

export interface ResolveReport1214TaxDataParams {
  year: number;
  ownerId: string;
  /** Whether `ownerId` is the session's active business (see `isActiveReport1214Owner`). */
  isActiveOwner: () => Promise<boolean>;
  /** Loads the books (`loadAnnualTaxData`). */
  load: () => Promise<AnnualTaxData>;
  /** The code sources of the computed amounts; `CODE_SOURCES` unless a test passes its own. */
  codeSources?: Report1214CodeSources;
}

/**
 * Loads the books of a tax year for the computed amounts, when it is safe and useful:
 *
 * - Nothing is loaded (and nothing reported) when no code of the year needs the books.
 * - The year must have a generator layout, and the owner must be the session's active business:
 *   the tax computation reads the session's settings, so another owner's books would be mixed
 *   with them. Otherwise a `computationSkipped` warning says why.
 * - A failing load or tax computation (e.g. no corporate tax rate for the year) is a
 *   `computationFailed` warning; the report goes on with the overrides only.
 */
export async function resolveReport1214TaxData({
  year,
  ownerId,
  isActiveOwner,
  load,
  codeSources = CODE_SOURCES,
}: ResolveReport1214TaxDataParams): Promise<Report1214TaxDataResult> {
  // also false for a year without a layout
  if (!codeSourcesNeedTaxData(year, codeSources)) {
    return { tax: null, issues: [] };
  }
  const outcome = await withActiveOwnerBooks(isActiveOwner, load, {
    // the check's own failures (FORBIDDEN included) are not a reason to skip: they propagate
    noActiveBusiness: 'THROW',
    loadFailure: 'CAPTURE',
  });
  switch (outcome.status) {
    case 'LOADED':
      return { tax: outcome.data, issues: [] };
    case 'SKIPPED':
      return {
        tax: null,
        issues: [
          mappingIssue(
            REPORT_1214_MAPPING_RULES.computationSkipped,
            'warning',
            'amounts',
            `Amounts were not computed from the books: business ${ownerId} is not the active business. Switch to it to compute them, or set them in the 1214 profile`,
          ),
        ],
      };
    case 'FAILED': {
      console.error('Failed to compute 1214 amounts from the books:', outcome.error);
      // only a GraphQLError (e.g. "No tax rate for year") carries a message meant for users
      const reason =
        outcome.error instanceof GraphQLError
          ? outcome.error.message
          : 'The tax computation from the books failed (see server log)';
      return {
        tax: null,
        issues: [
          mappingIssue(
            REPORT_1214_MAPPING_RULES.computationFailed,
            'warning',
            'amounts',
            `Amounts could not be computed from the books of ${year} (${reason}): set them in the 1214 profile`,
          ),
        ],
      };
    }
  }
}

/**
 * Builds the form 1214 generator input of an owner and tax year from the books (business and
 * admin-business identity), the stored 1214 profile and the shareholders. See
 * `assembleReport1214Input` for the mapping rules.
 */
export async function buildReport1214Input(
  injector: Injector,
  ownerId: string,
  year: number,
): Promise<Report1214BuildResult> {
  const [business, adminBusiness, profileRow, shareholderRows, taxData, regimeRows] =
    await Promise.all([
      injector.get(BusinessesProvider).getBusinessByIdLoader.load(ownerId),
      injector.get(AdminBusinessesProvider).getAdminBusinessByIdLoader.load(ownerId),
      injector
        .get(Report1214ProfileProvider)
        .getProfileByOwnerAndYearLoader.load({ ownerId, year }),
      injector
        .get(ShareholdersProvider)
        .getShareholdersByOwnerAndYearLoader.load({ ownerId, year }),
      resolveReport1214TaxData({
        year,
        ownerId,
        isActiveOwner: () => isActiveReport1214Owner(injector, ownerId),
        load: () => loadAnnualTaxData(injector, ownerId, year),
      }),
      injector.get(TaxIncentivesProvider).getRegimesByOwnerIdLoader.load(ownerId),
    ]);
  return assembleReport1214Input({
    year,
    business: business ?? null,
    adminBusiness: adminBusiness ?? null,
    profile: mapReport1214ProfileRow(profileRow, ownerId, year),
    shareholders: shareholderRows.map(mapShareholderRow),
    taxData,
    taxIncentives: taxIncentivesForYear(regimeRows.map(mapTaxIncentiveRegimeRow), year),
  });
}
