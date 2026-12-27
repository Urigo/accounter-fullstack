import { withholdingFileNumberProblem } from '@accounter/opcn1214-generator';
import { yearlyIdsSchema } from '../../financial-entities/helpers/admin-businesses.helper.js';
import { isAssetActiveIn } from '../../report-973/domain/part-c.js';
import type { Form973Part, Form973Severity } from '../../report-973/domain/types.js';
import type { Report973DeclarationData } from '../../report-973/types.js';
import type { Report1214IssueProto, ShareholderProto } from '../../report-1214/types.js';
import {
  resolveCompanyIdentity,
  type CompanyIdentityAdminBusiness,
  type CompanyIdentityBusiness,
  type CompanyIdentityProfile,
} from '../../reports/helpers/company-identity.helper.js';
import { selectWithholdingTaxFileNumber } from '../../reports/helpers/shaam6111-computation.helper.js';
import { regimeTypeLabel } from '../../tax-incentives/helpers/tax-incentives.helper.js';
import { checkTaxRateConsistency } from '../../tax-incentives/helpers/tax-rate-consistency.helper.js';
import type { TaxIncentivesDerivation } from '../../tax-incentives/types.js';

/**
 * The "company and year setup" step (step 0) of the annual audit: the company and year facts the
 * annual forms (1214, 1342, 6111, 901א, 973) share, and what is missing or inconsistent about
 * them for the audited year.
 *
 * Each shared fact has one home (the business record, the admin business, the tax incentive
 * regimes, the shareholders, a yearly form profile) and the forms read it from there; a per-form
 * override is optional. So besides a fact that is missing, the step flags drift: an override that
 * differs from the fact's home.
 *
 * Everything here is pure: `loadAnnualAuditSetupFacts` gathers the facts through the providers, and
 * the rules of each form stay with the form (`withholdingFileNumberProblem`, `checkTaxRateConsistency`,
 * the 1214 and 973 report issues). The step is done when no item is an `ERROR`.
 */

export type SetupCheckArea =
  | 'IDENTITY'
  | 'REPRESENTATIVE'
  | 'YEARLY_IDS'
  | 'PROFILE_1214'
  | 'REGIMES'
  | 'SHAREHOLDERS'
  | 'FORM_973'
  | 'FORM_901A';

export type SetupCheckSeverity = 'ERROR' | 'WARNING' | 'INFO';

/** Where the user edits the fact an item is about (the client maps each one to a route). */
export type SetupCheckTarget =
  | 'BUSINESS_CONTACT'
  | 'BUSINESS_ADMIN'
  | 'TAX_INCENTIVES'
  /** The form 1214 page as a whole, for an issue of no known section. */
  | 'REPORT_1214'
  | 'REPORT_1214_COMPANY'
  | 'REPORT_1214_PREPARER'
  | 'REPORT_1214_DECLARATIONS'
  | 'REPORT_1214_OTHER_DETAILS'
  | 'REPORT_1214_SHAREHOLDERS'
  | 'REPORT_1214_RELATED_COMPANIES'
  | 'REPORT_1214_RD_INVESTMENTS'
  | 'REPORT_973'
  | 'REPORT_901A'
  | 'WORKERS'
  /** The fact has no edit screen yet. */
  | 'NONE';

export interface SetupCheckItem {
  /** Stable, e.g. `identity.address.drift`. */
  checkId: string;
  area: SetupCheckArea;
  severity: SetupCheckSeverity;
  message: string;
  target: SetupCheckTarget;
  /** The individual findings an item sums up (e.g. the issues of a form section); often empty. */
  details: string[];
}

export interface SetupChecksResult {
  /** `COMPLETED` when no item is an `ERROR`; warnings and notes never hold the step back. */
  status: 'COMPLETED' | 'PENDING';
  /** Errors first, then warnings, then notes; by area within each severity. */
  items: SetupCheckItem[];
}

/** A corporate tax variables row, rates in percent. */
export interface SetupCorporateTaxRate {
  /** `YYYY-MM-DD`: the day the rate takes effect. */
  date: string;
  taxRatePercent: number;
  regularTaxRatePercent: number;
}

/** A finding of the year's form 973 report (`assembleReport973`). */
export interface SetupForm973Issue {
  ruleId: string;
  severity: Form973Severity;
  message: string;
  part?: Form973Part;
}

/** A salary record of the year, with the worker's R&D flag (`employees.rnd_employee`). */
export interface SetupSalaryRow {
  employee_id?: string | null;
  rnd_employee?: boolean | null;
}

/** What form 973 needs checked; only gathered when the year's regimes require the form. */
export interface SetupForm973Facts {
  /** Whether a form 973 profile row is stored for the year. */
  profileExists: boolean;
  declaration: Report973DeclarationData;
  /** Every benefited intangible asset of the owner, whatever its years. */
  assets: ReadonlyArray<Parameters<typeof isAssetActiveIn>[0]>;
  /** The salary records of the audited year. */
  salaryRows: ReadonlyArray<SetupSalaryRow>;
  /** The report's own issues, as `assembleReport973` returns them. */
  issues: ReadonlyArray<SetupForm973Issue>;
}

/** The admin-business columns the checks read. */
export type SetupAdminBusiness = CompanyIdentityAdminBusiness & {
  company_tax_id?: string | null;
  tax_nikuim_pinkas_number?: string | null;
  /** JSON `[{ year, id }]`. */
  tax_advances_ids?: unknown;
  /** JSON `[{ year, id }]`. */
  withholding_tax_annual_ids?: unknown;
};

export interface AnnualAuditSetupFacts {
  year: number;
  business: CompanyIdentityBusiness | null;
  /** `null` when the owner has no admin business record. */
  adminBusiness: SetupAdminBusiness | null;
  /** The year's 1214 profile: whether a row is stored, and its `company` block. */
  profile1214: {
    exists: boolean;
    company: CompanyIdentityProfile & { withholdingFileNumber?: string };
  };
  /**
   * The issues of the year's form 1214, built without the books (`collectReport1214Issues`):
   * errors and warnings together.
   */
  report1214Issues: ReadonlyArray<Report1214IssueProto>;
  shareholders: ReadonlyArray<
    Pick<
      ShareholderProto,
      'fullName' | 'dividendRightsPercent' | 'votingRightsPercent' | 'otherRightsPercent'
    >
  >;
  /** The owner's corporate tax variables, any order. */
  corporateTaxRates: ReadonlyArray<SetupCorporateTaxRate>;
  /** What the owner's regimes say about the year (`taxIncentivesForYear`). */
  incentives: TaxIncentivesDerivation;
  /** `null` when form 973 is not required for the year (then nothing of it is checked). */
  form973: SetupForm973Facts | null;
}

const AREA_ORDER: readonly SetupCheckArea[] = [
  'IDENTITY',
  'REPRESENTATIVE',
  'YEARLY_IDS',
  'PROFILE_1214',
  'REGIMES',
  'SHAREHOLDERS',
  'FORM_973',
  'FORM_901A',
];

const SEVERITY_ORDER: Record<SetupCheckSeverity, number> = { ERROR: 0, WARNING: 1, INFO: 2 };

function item(
  checkId: string,
  area: SetupCheckArea,
  severity: SetupCheckSeverity,
  target: SetupCheckTarget,
  message: string,
  details: string[] = [],
): SetupCheckItem {
  return { checkId, area, severity, message, target, details };
}

function text(value: string | null | undefined): string | undefined {
  return value?.trim() || undefined;
}

/** Text compared loosely: case, runs of spaces and commas / periods do not count as a difference. */
function looselyEqual(a: string, b: string): boolean {
  const normalize = (value: string) =>
    value.replace(/[,.]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  return normalize(a) === normalize(b);
}

// ---------------------------------------------------------------------------------------------
// Identity and representative
// ---------------------------------------------------------------------------------------------

function identityChecks(facts: AnnualAuditSetupFacts): SetupCheckItem[] {
  const { year, business, adminBusiness, profile1214 } = facts;
  const identity = resolveCompanyIdentity({
    business,
    adminBusiness,
    profile1214: profile1214.company,
  });
  const items: SetupCheckItem[] = [];
  const contact = (checkId: string, message: string) =>
    items.push(item(checkId, 'IDENTITY', 'ERROR', 'BUSINESS_CONTACT', message));

  if (!business) {
    contact('identity.business.missing', 'The business record of the company was not found.');
    return items;
  }
  if (!identity.companyName) {
    contact('identity.name.missing', 'The company name is not set on the business.');
  }
  if (!identity.fileNumber) {
    contact(
      'identity.fileNumber.missing',
      'The company file number (government ID / VAT number) is not set on the business.',
    );
  }
  if (!identity.booksAddress) {
    contact(
      'identity.address.missing',
      identity.businessAddressOverride
        ? `The business address is not set on the business; only the ${year} form 1214 profile has one. Set it on the business: it is the address every form reads.`
        : 'The business address is not set on the business.',
    );
  }

  if (adminBusiness) {
    if (!identity.assessingOffice) {
      items.push(
        item(
          'identity.assessingOffice.missing',
          'IDENTITY',
          'ERROR',
          'BUSINESS_ADMIN',
          'The tax assessing office is not set on the admin business.',
        ),
      );
    }
    if (!identity.incorporationDate) {
      items.push(
        item(
          'identity.incorporationDate.missing',
          'IDENTITY',
          'ERROR',
          'BUSINESS_ADMIN',
          'The incorporation (registration) date is not set on the admin business.',
        ),
      );
    }
  } else {
    items.push(
      item(
        'identity.adminBusiness.missing',
        'IDENTITY',
        'ERROR',
        'BUSINESS_ADMIN',
        'The company has no admin business record: the assessing office, incorporation date, tax representative and yearly tax IDs have nowhere to live.',
      ),
    );
  }

  // Drift: the year's 1214 profile overrides a fact whose home is the business record.
  const registeredName = text(profile1214.company.registeredName);
  const recordName = identity.hebrewName ?? text(identity.name);
  if (registeredName && recordName && !looselyEqual(registeredName, recordName)) {
    items.push(
      item(
        'identity.name.drift',
        'IDENTITY',
        'WARNING',
        'REPORT_1214_COMPANY',
        `The ${year} form 1214 profile overrides the registered name with "${registeredName}", but the business record says "${recordName}". Clear the override or make the two agree.`,
      ),
    );
  }
  const addressOverride = identity.businessAddressOverride;
  if (
    addressOverride &&
    identity.booksAddress &&
    !looselyEqual(addressOverride, identity.booksAddress)
  ) {
    items.push(
      item(
        'identity.address.drift',
        'IDENTITY',
        'WARNING',
        'REPORT_1214_COMPANY',
        `The ${year} form 1214 profile overrides the business address with "${addressOverride}", but the business record says "${identity.booksAddress}". Clear the override or make the two agree.`,
      ),
    );
  }
  return items;
}

function representativeChecks(facts: AnnualAuditSetupFacts): SetupCheckItem[] {
  const { adminBusiness } = facts;
  if (!adminBusiness) {
    return [];
  }
  const items: SetupCheckItem[] = [];
  if (!text(adminBusiness.tax_representative_name)) {
    items.push(
      item(
        'representative.name.missing',
        'REPRESENTATIVE',
        'WARNING',
        'BUSINESS_ADMIN',
        'The tax representative (CPA) name is not set on the admin business.',
      ),
    );
  }
  if (!text(adminBusiness.tax_representative_license)) {
    items.push(
      item(
        'representative.license.missing',
        'REPRESENTATIVE',
        'WARNING',
        'BUSINESS_ADMIN',
        'The tax representative licence number is not set on the admin business.',
      ),
    );
  }
  return items;
}

// ---------------------------------------------------------------------------------------------
// Yearly IDs
// ---------------------------------------------------------------------------------------------

/** How many ids of `year` a `[{ year, id }]` JSON list holds; 0 when absent or unreadable. */
function annualIdCount(raw: unknown, year: number): number {
  const parsed = yearlyIdsSchema.safeParse(raw ?? []);
  if (!parsed.success) {
    return 0;
  }
  return parsed.data.filter(entry => entry.year === year && text(entry.id)).length;
}

function withholdingFileChecks(facts: AnnualAuditSetupFacts): SetupCheckItem[] {
  const { year, business, adminBusiness, profile1214 } = facts;
  const items: SetupCheckItem[] = [];
  const override = text(profile1214.company.withholdingFileNumber);
  const companyNumber = text(business?.vat_number);
  const adminValues = [adminBusiness?.company_tax_id, adminBusiness?.tax_nikuim_pinkas_number]
    .map(value => text(value))
    .filter((value): value is string => !!value);
  // The admin business value the 1214 and 6111 read. A set but unusable value is still reported,
  // since the forms would print it; the company's own number is skipped, as the forms skip it.
  const adminValue =
    selectWithholdingTaxFileNumber(adminBusiness, business?.vat_number) ??
    adminValues.find(value => value !== companyNumber);
  const value = override ?? adminValue;

  if (!value) {
    // the forms print no withholding file in either case, so both are the same warning
    const holdsCompanyNumber = !!companyNumber && adminValues.includes(companyNumber);
    items.push(
      item(
        'yearlyIds.withholdingFile.missing',
        'YEARLY_IDS',
        'WARNING',
        'BUSINESS_ADMIN',
        holdsCompanyNumber
          ? `The withholding tax file number (תיק ניכויים) is not set on the admin business: its field holds the company number (${companyNumber}), not the withholding file (a 9-digit number starting with 9).`
          : 'The withholding tax file number (תיק ניכויים) is not set on the admin business.',
      ),
    );
    return items;
  }

  const target: SetupCheckTarget = override ? 'REPORT_1214_COMPANY' : 'BUSINESS_ADMIN';
  const where = override ? `in the ${year} form 1214 profile` : 'on the admin business';
  switch (withholdingFileNumberProblem(value)) {
    case 'format':
      items.push(
        item(
          'yearlyIds.withholdingFile.invalid',
          'YEARLY_IDS',
          'ERROR',
          target,
          `The withholding tax file number ${where} (${value}) is not 9 digits starting with 9.`,
        ),
      );
      break;
    case 'checkDigit':
      items.push(
        item(
          'yearlyIds.withholdingFile.invalid',
          'YEARLY_IDS',
          'ERROR',
          target,
          `The withholding tax file number ${where} (${value}) fails the check digit.`,
        ),
      );
      break;
    case null:
      break;
  }

  if (override && adminValue && override !== adminValue) {
    items.push(
      item(
        'yearlyIds.withholdingFile.drift',
        'YEARLY_IDS',
        'WARNING',
        'REPORT_1214_COMPANY',
        `The ${year} form 1214 profile overrides the withholding tax file number with ${override}, but the admin business has ${adminValue}. Clear the override or make the two agree.`,
      ),
    );
  }
  return items;
}

function yearlyIdChecks(facts: AnnualAuditSetupFacts): SetupCheckItem[] {
  const { year, adminBusiness } = facts;
  const items = withholdingFileChecks(facts);
  if (!adminBusiness) {
    return items;
  }
  // The yearly tax advances and withholding IDs are payment references from the Tax Authority's
  // vouchers. No annual form prints them and no computation reads them, so they are only noted.
  const yearlyIds = [
    {
      raw: adminBusiness.tax_advances_ids,
      name: 'tax advances ID',
      missing: 'yearlyIds.taxAdvancesId.missing',
      several: 'yearlyIds.taxAdvancesId.several',
    },
    {
      raw: adminBusiness.withholding_tax_annual_ids,
      name: 'withholding tax annual ID',
      missing: 'yearlyIds.withholdingAnnualId.missing',
      several: 'yearlyIds.withholdingAnnualId.several',
    },
  ] as const;
  for (const { raw, name, missing, several } of yearlyIds) {
    const count = annualIdCount(raw, year);
    if (count === 0) {
      items.push(
        item(
          missing,
          'YEARLY_IDS',
          'INFO',
          'BUSINESS_ADMIN',
          `No ${name} is recorded for ${year} on the admin business. No form uses it; it is a payment reference.`,
        ),
      );
    } else if (count > 1) {
      items.push(
        item(
          several,
          'YEARLY_IDS',
          'INFO',
          'BUSINESS_ADMIN',
          `${count} ${name}s are recorded for ${year} on the admin business; one is expected per year.`,
        ),
      );
    }
  }
  return items;
}

// ---------------------------------------------------------------------------------------------
// The 1214 profile
// ---------------------------------------------------------------------------------------------

/** Rules the identity checks above already report, in their own words. */
const IDENTITY_1214_RULES: ReadonlySet<string> = new Set([
  'accounter.company.fileNumber.missing',
  'accounter.company.address.missing',
]);
const IDENTITY_1214_PATHS: ReadonlySet<string> = new Set([
  'company.fileNumber',
  'company.vatFileNumber',
  'company.registeredName',
  'company.businessAddress',
  'company.mailingAddress',
]);
const UNSUPPORTED_YEAR_RULE = 'accounter.taxYear.unsupported';

/**
 * Rules the shareholder checks below already report, in their own words: the same total is summed
 * there from the shareholders, so the report's issue would only double it.
 */
const SHAREHOLDER_1214_RULES: ReadonlySet<string> = new Set(['shareholders.dividendRights.total']);

/**
 * The 1214 page sections an issue is fixed in, by the root of its path (as the 1214 page groups
 * them: `SECTION_BY_ROOT` of the client's `form-1214-report/issues.ts`). The page follows the
 * printed form, so a small block is fixed in the part that asks for it: the bank account with the
 * company details (part ב), the qualifying company with the declarations (part א, item 26), the
 * preparer in part ה, and the rest among the amount lines. The amounts themselves come from the
 * books, so their issues are never read here (see `isAmountsPath`).
 */
const SECTIONS_1214 = [
  {
    key: 'company',
    roots: ['company', 'bankAccount'],
    target: 'REPORT_1214_COMPANY',
    label: 'company details',
  },
  {
    key: 'preparer',
    roots: ['preparer'],
    target: 'REPORT_1214_PREPARER',
    label: 'preparer details',
  },
  {
    key: 'shareholders',
    roots: ['shareholders'],
    target: 'REPORT_1214_SHAREHOLDERS',
    label: 'shareholders',
  },
  {
    key: 'declarations',
    roots: ['declarations', 'qualifyingCompany'],
    target: 'REPORT_1214_DECLARATIONS',
    label: 'declarations',
  },
  {
    key: 'relatedCompanies',
    roots: ['relatedCompanies'],
    target: 'REPORT_1214_RELATED_COMPANIES',
    label: 'related companies',
  },
  {
    key: 'rdInvestments',
    roots: ['rdInvestments'],
    target: 'REPORT_1214_RD_INVESTMENTS',
    label: 'R&D investments',
  },
  {
    key: 'otherDetails',
    roots: ['attachments', 'otherTaxableIncome', 'capitalGainsSummary'],
    target: 'REPORT_1214_OTHER_DETAILS',
    label: 'other details',
  },
] as const satisfies ReadonlyArray<{
  key: string;
  roots: readonly string[];
  target: SetupCheckTarget;
  label: string;
}>;

/** Any other issue the build raises, so a form section the step does not know is not dropped. */
const OTHER_1214_SECTION = {
  key: 'other',
  target: 'REPORT_1214',
  label: 'other sections',
} as const satisfies { key: string; target: SetupCheckTarget; label: string };

/** The top-level member of an issue path (`shareholders[0].idNumber` -> `shareholders`). */
function pathRoot(path: string): string {
  return path.match(/^[A-Za-z]+/)?.[0] ?? '';
}

/**
 * Whether an issue is about the amounts, which the books feed: the record 1000 amounts
 * (`amounts`, `amounts["010"]`) or an appendix's own (`foreignAppendix.amounts`).
 */
function isAmountsPath(path: string): boolean {
  return path.split('.').some(segment => segment.replace(/\[.*$/, '') === 'amounts');
}

/** One item for the issues of a 1214 section: an error when any of them is one. */
function section1214Item(
  year: number,
  section: { key: string; target: SetupCheckTarget; label: string },
  issues: ReadonlyArray<Report1214IssueProto>,
): SetupCheckItem | undefined {
  const messages = [...new Set(issues.map(issue => issue.message))];
  if (messages.length === 0) {
    return undefined;
  }
  return item(
    `profile1214.${section.key}.issues`,
    'PROFILE_1214',
    issues.some(issue => issue.severity === 'error') ? 'ERROR' : 'WARNING',
    section.target,
    `The ${year} form 1214 ${section.label} have ${messages.length} issue${messages.length === 1 ? '' : 's'} to fix.`,
    messages,
  );
}

function profile1214Checks(facts: AnnualAuditSetupFacts): SetupCheckItem[] {
  const { year, profile1214, report1214Issues } = facts;
  const items: SetupCheckItem[] = [];
  if (!profile1214.exists) {
    items.push(
      item(
        'profile1214.missing',
        'PROFILE_1214',
        'WARNING',
        'REPORT_1214_COMPANY',
        `No form 1214 profile is saved for ${year}.`,
      ),
    );
  }
  const unsupported = report1214Issues.find(issue => issue.ruleId === UNSUPPORTED_YEAR_RULE);
  if (unsupported) {
    items.push(
      item('profile1214.yearUnsupported', 'PROFILE_1214', 'INFO', 'NONE', unsupported.message),
    );
    return items;
  }

  const relevant = report1214Issues.filter(
    issue =>
      issue.severity !== 'info' &&
      !isAmountsPath(issue.path) &&
      issue.ruleId !== 'main.withholdingFile.format' &&
      issue.path !== 'company.withholdingFileNumber' &&
      !IDENTITY_1214_RULES.has(issue.ruleId) &&
      !SHAREHOLDER_1214_RULES.has(issue.ruleId) &&
      !(issue.ruleId === 'input.shape' && IDENTITY_1214_PATHS.has(issue.path)),
  );
  const unmatched = new Set(relevant);
  for (const section of SECTIONS_1214) {
    const roots: readonly string[] = section.roots;
    const issues = relevant.filter(issue => roots.includes(pathRoot(issue.path)));
    for (const issue of issues) {
      unmatched.delete(issue);
    }
    const sectionItem = section1214Item(year, section, issues);
    if (sectionItem) {
      items.push(sectionItem);
    }
  }
  const otherItem = section1214Item(year, OTHER_1214_SECTION, [...unmatched]);
  if (otherItem) {
    items.push(otherItem);
  }
  return items;
}

// ---------------------------------------------------------------------------------------------
// Regimes and the tax rate
// ---------------------------------------------------------------------------------------------

/** The rate in force on 1 January of `year` (as the tax report reads it); `undefined` when none. */
export function corporateTaxRateOfYear(
  rates: ReadonlyArray<SetupCorporateTaxRate>,
  year: number,
): SetupCorporateTaxRate | undefined {
  const yearStart = `${year}-01-01`;
  return [...rates]
    .filter(rate => rate.date <= yearStart)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))[0];
}

function regimeChecks(facts: AnnualAuditSetupFacts): SetupCheckItem[] {
  const { year, incentives, corporateTaxRates } = facts;
  const items: SetupCheckItem[] = [];
  const rate = corporateTaxRateOfYear(corporateTaxRates, year);
  if (rate) {
    for (const finding of checkTaxRateConsistency({
      year,
      taxRatePercent: rate.taxRatePercent,
      regularTaxRatePercent: rate.regularTaxRatePercent,
      incentives,
    })) {
      items.push(
        item(
          `regimes.${finding.ruleId.replace(/^accounter\.taxIncentives\./, '')}`,
          'REGIMES',
          'WARNING',
          'TAX_INCENTIVES',
          finding.message,
        ),
      );
    }
  } else {
    items.push(
      item(
        'regimes.taxRate.missing',
        'REGIMES',
        'ERROR',
        'NONE',
        `No corporate tax rate is recorded for ${year}: the tax report cannot compute the tax of the year.`,
      ),
    );
  }

  const regimes = [
    ...new Set(incentives.activeRegimes.map(regime => regimeTypeLabel(regime.regime))),
  ];
  items.push(
    item(
      'regimes.active',
      'REGIMES',
      'INFO',
      'TAX_INCENTIVES',
      regimes.length > 0
        ? `Tax incentive regimes in force in ${year}: ${regimes.join(', ')}.`
        : `No tax incentive regime is recorded for ${year}.`,
    ),
  );
  return items;
}

// ---------------------------------------------------------------------------------------------
// Shareholders
// ---------------------------------------------------------------------------------------------

const RIGHTS = [
  { field: 'dividendRightsPercent', key: 'dividendRights', label: 'dividend rights' },
  { field: 'votingRightsPercent', key: 'votingRights', label: 'voting rights' },
  { field: 'otherRightsPercent', key: 'otherRights', label: 'other rights' },
] as const;

/** 100.00 percent in hundredths: totals are summed in hundredths, as form 1214 does. */
const FULL_RIGHTS_HUNDREDTHS = 10_000;

function shareholderChecks(facts: AnnualAuditSetupFacts): SetupCheckItem[] {
  const { year, shareholders } = facts;
  if (shareholders.length === 0) {
    return [
      item(
        'shareholders.missing',
        'SHAREHOLDERS',
        'ERROR',
        'REPORT_1214_SHAREHOLDERS',
        `No shareholders are recorded for ${year}.`,
      ),
    ];
  }
  const items: SetupCheckItem[] = [];
  for (const { field, key, label } of RIGHTS) {
    const stated = shareholders
      .map(shareholder => shareholder[field])
      .filter((value): value is number => typeof value === 'number');
    if (stated.length === 0) {
      if (field === 'dividendRightsPercent') {
        items.push(
          item(
            `shareholders.${key}.unstated`,
            'SHAREHOLDERS',
            'WARNING',
            'REPORT_1214_SHAREHOLDERS',
            `No shareholder of ${year} states ${label}.`,
          ),
        );
      }
      continue;
    }
    const hundredths = stated.reduce((sum, value) => sum + Math.round(value * 100), 0);
    if (hundredths !== FULL_RIGHTS_HUNDREDTHS) {
      items.push(
        item(
          `shareholders.${key}.total`,
          'SHAREHOLDERS',
          // form 1214 rejects only the dividend rights total (shareholders.dividendRights.total)
          field === 'dividendRightsPercent' ? 'ERROR' : 'WARNING',
          'REPORT_1214_SHAREHOLDERS',
          `The shareholders' ${label} for ${year} total ${hundredths / 100}%; they must total 100%.`,
        ),
      );
    }
  }
  return items;
}

// ---------------------------------------------------------------------------------------------
// Form 973 and form 901א
// ---------------------------------------------------------------------------------------------

/** Form 973 issues the checks above or below already report in their own words. */
const FORM_973_OWN_RULES: ReadonlySet<string> = new Set([
  '973.partA.identityMissing',
  '973.partC.noAsset',
]);
const FORM_973_SURFACED_PARTS: ReadonlySet<Form973Part> = new Set(['A', 'C', 'DECLARATION']);
/** The 973 facts kept on the regimes or the assets, not in the 973 profile. */
const FORM_973_REGIME_RULE = /^973\.(partA\.(area|distributedShare|approval)|partC\.)/;

function form973Checks(facts: AnnualAuditSetupFacts): SetupCheckItem[] {
  const { year, incentives, form973 } = facts;
  if (!incentives.requiresForm973 || !form973) {
    return [
      item(
        'form973.notRequired',
        'FORM_973',
        'INFO',
        'REPORT_973',
        `Form 973 is not required for ${year}: no preferred or technological enterprise regime is in force.`,
      ),
    ];
  }
  const items: SetupCheckItem[] = [];
  if (!form973.profileExists) {
    items.push(
      item(
        'form973.profile.missing',
        'FORM_973',
        'WARNING',
        'REPORT_973',
        `No form 973 profile is saved for ${year}: its yearly answers (competitive enterprise, regulation 10, declaration signer) are unanswered.`,
      ),
    );
  }
  if (!text(form973.declaration.signerName)) {
    items.push(
      item(
        'form973.declaration.signerMissing',
        'FORM_973',
        'WARNING',
        'REPORT_973',
        `The signer of the ${year} form 973 declaration is not set.`,
      ),
    );
  }
  if (incentives.technologyEnterprise) {
    if (!form973.assets.some(asset => isAssetActiveIn(asset, year))) {
      items.push(
        item(
          'form973.assets.missing',
          'FORM_973',
          'ERROR',
          'TAX_INCENTIVES',
          `No benefited intangible asset is active in ${year}: form 973 Parts D and F cannot be computed without one.`,
        ),
      );
    }
    if (!form973.salaryRows.some(row => row.rnd_employee === true)) {
      items.push(
        item(
          'form973.rndEmployees.missing',
          'FORM_973',
          'WARNING',
          'WORKERS',
          form973.salaryRows.length === 0
            ? `No salary record is booked for ${year}, so no worker is an R&D employee.`
            : `No worker paid in ${year} is flagged as an R&D employee.`,
        ),
      );
    }
  }

  // The report's own findings about Part A, Part C and the declaration, one item per rule
  const byRule = new Map<string, SetupForm973Issue[]>();
  for (const issue of form973.issues) {
    if (
      !issue.part ||
      !FORM_973_SURFACED_PARTS.has(issue.part) ||
      FORM_973_OWN_RULES.has(issue.ruleId)
    ) {
      continue;
    }
    byRule.set(issue.ruleId, [...(byRule.get(issue.ruleId) ?? []), issue]);
  }
  for (const [ruleId, issues] of byRule) {
    const [first] = issues;
    const messages = [...new Set(issues.map(issue => issue.message))];
    items.push(
      item(
        `form973.${ruleId.replace(/^973\./, '')}`,
        'FORM_973',
        first.severity,
        FORM_973_REGIME_RULE.test(ruleId) ? 'TAX_INCENTIVES' : 'REPORT_973',
        messages.length === 1 ? messages[0] : `Form 973: ${messages.length} findings.`,
        messages.length === 1 ? [] : messages,
      ),
    );
  }
  return items;
}

function form901aChecks(facts: AnnualAuditSetupFacts): SetupCheckItem[] {
  const { year, incentives } = facts;
  return [
    incentives.requiresForm901a
      ? item(
          'form901a.required',
          'FORM_901A',
          'INFO',
          'REPORT_901A',
          `Form 901א is required for ${year}: an industrial preferred enterprise regime is in force.`,
        )
      : item(
          'form901a.notRequired',
          'FORM_901A',
          'INFO',
          'REPORT_901A',
          `Form 901א is not required for ${year}: no industrial preferred enterprise regime is in force.`,
        ),
  ];
}

/** Every check of the setup step, sorted, and the status they imply. */
export function buildAnnualAuditSetupChecks(facts: AnnualAuditSetupFacts): SetupChecksResult {
  const items = [
    ...identityChecks(facts),
    ...representativeChecks(facts),
    ...yearlyIdChecks(facts),
    ...profile1214Checks(facts),
    ...regimeChecks(facts),
    ...shareholderChecks(facts),
    ...form973Checks(facts),
    ...form901aChecks(facts),
  ]
    .map((entry, index) => ({ entry, index }))
    .sort(
      (a, b) =>
        SEVERITY_ORDER[a.entry.severity] - SEVERITY_ORDER[b.entry.severity] ||
        AREA_ORDER.indexOf(a.entry.area) - AREA_ORDER.indexOf(b.entry.area) ||
        a.index - b.index,
    )
    .map(({ entry }) => entry);
  return {
    status: items.some(entry => entry.severity === 'ERROR') ? 'PENDING' : 'COMPLETED',
    items,
  };
}
