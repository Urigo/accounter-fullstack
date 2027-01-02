/**
 * The details an authority has on record about a business, next to the same details in
 * Accounter.
 *
 * The two are compared and never merged: what Accounter holds stays what Accounter believes, and
 * a detail that differs is a difference for a person to decide about.
 */
import {
  compareValues,
  subjectKeys,
  type Difference,
  type StoredResolution,
} from './differences.helper.js';
import type { AuthorityAccountKind } from './views.helper.js';

/** What Accounter holds about the business, as far as an authority has the same detail. */
export interface BooksFacts {
  companyName: string | null;
  taxId: string | null;
  deductionsFileNumber: string | null;
  assessingOffice: string | null;
  industryCode: string | null;
  occupationDescription: string | null;
  businessType: string | null;
  reportingMethod: string | null;
  accountingMethod: string | null;
  representativeName: string | null;
  representativeLicense: string | null;
  registrationDate: string | null;
  mailingAddress: string | null;
  booksAddress: string | null;
  /** the rate of income tax advances in force, in percent */
  advanceRatePercent: string | null;
  /** how often the business reports on this file, as the account says */
  reportingFrequency: string | null;
}

type FactKind = 'text' | 'digits' | 'date' | 'number';

interface FactDefinition {
  key: string;
  /** what the detail is called, in English */
  label: string;
  kind: FactKind;
  /** the detail of the books it is compared with; none means the authority alone has it */
  books?: keyof BooksFacts;
}

/**
 * The details the comparison knows. A snapshot may carry any key; one that is not listed is
 * shown as the authority gives it and compared with nothing.
 */
export const KNOWN_FACTS: readonly FactDefinition[] = [
  { key: 'company_name', label: 'Name', kind: 'text', books: 'companyName' },
  { key: 'tax_id', label: 'Tax file number', kind: 'digits', books: 'taxId' },
  {
    key: 'deductions_file_number',
    label: 'Withholding file number',
    kind: 'digits',
    books: 'deductionsFileNumber',
  },
  { key: 'assessing_office', label: 'Assessing office', kind: 'text', books: 'assessingOffice' },
  { key: 'industry_code', label: 'Industry code', kind: 'digits', books: 'industryCode' },
  {
    key: 'occupation_description',
    label: 'Description of the occupation',
    kind: 'text',
    books: 'occupationDescription',
  },
  { key: 'business_type', label: 'Type of business', kind: 'text', books: 'businessType' },
  { key: 'reporting_method', label: 'Reporting method', kind: 'text', books: 'reportingMethod' },
  { key: 'accounting_method', label: 'Accounting method', kind: 'text', books: 'accountingMethod' },
  {
    key: 'representative_name',
    label: 'Representative',
    kind: 'text',
    books: 'representativeName',
  },
  {
    key: 'representative_license',
    label: "Representative's licence number",
    kind: 'digits',
    books: 'representativeLicense',
  },
  {
    key: 'registration_date',
    label: 'Date of registration',
    kind: 'date',
    books: 'registrationDate',
  },
  { key: 'mailing_address', label: 'Mailing address', kind: 'text', books: 'mailingAddress' },
  { key: 'books_address', label: 'Where the books are kept', kind: 'text', books: 'booksAddress' },
  {
    key: 'advance_rate_percent',
    label: 'Rate of income tax advances (%)',
    kind: 'number',
    books: 'advanceRatePercent',
  },
  {
    key: 'reporting_frequency',
    label: 'Reporting frequency',
    kind: 'text',
    books: 'reportingFrequency',
  },
  { key: 'file_opened_on', label: 'Date the file was opened', kind: 'date' },
  { key: 'file_status', label: 'Status of the file', kind: 'text' },
  { key: 'bank_account_for_refunds', label: 'Bank account for refunds', kind: 'text' },
  { key: 'bookkeeping_approval', label: 'Bookkeeping approval', kind: 'text' },
  { key: 'withholding_exemption', label: 'Exemption from withholding at source', kind: 'text' },
  { key: 'last_year_open_to_audit', label: 'Last tax year open to audit', kind: 'digits' },
  // What the Companies Registrar shows.
  {
    key: 'registry_name',
    label: 'Name at the Companies Registrar',
    kind: 'text',
    books: 'companyName',
  },
  { key: 'registry_english_name', label: 'English name at the Companies Registrar', kind: 'text' },
  { key: 'registry_status', label: 'Status at the Companies Registrar', kind: 'text' },
  { key: 'registry_sub_status', label: 'Sub-status at the Companies Registrar', kind: 'text' },
  { key: 'registry_corporation_type', label: 'Type of corporation', kind: 'text' },
  { key: 'registry_limit_type', label: 'Type of liability', kind: 'text' },
  {
    key: 'registry_registration_date',
    label: 'Date of incorporation',
    kind: 'date',
    books: 'registrationDate',
  },
  { key: 'registry_last_annual_report', label: 'Year of the last annual report', kind: 'digits' },
  { key: 'registry_violations', label: 'Violations on record', kind: 'text' },
  { key: 'registry_address', label: 'Registered address', kind: 'text' },
  { key: 'registry_purpose', label: 'Purpose of the company', kind: 'text' },
];

const FACT_BY_KEY = new Map(KNOWN_FACTS.map(fact => [fact.key, fact]));

/** The keys of the details each kind of account is expected to carry. */
export const EXPECTED_FACTS: Record<AuthorityAccountKind, readonly string[]> = {
  VAT: ['company_name', 'tax_id', 'reporting_frequency', 'industry_code', 'mailing_address'],
  INCOME_TAX: [
    'company_name',
    'tax_id',
    'assessing_office',
    'industry_code',
    'advance_rate_percent',
    'representative_name',
    'mailing_address',
  ],
  WITHHOLDING: ['deductions_file_number', 'reporting_frequency'],
  NATIONAL_INSURANCE: [],
  COMPANY_RECORD: ['registry_name', 'registry_status', 'registry_registration_date'],
};

const PUNCTUATION = /["'`׳״.,;:()\-–/\\]/g;

const DMY = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/;
const YMD = /^(\d{4})-(\d{2})-(\d{2})/;

/** Brings a value to the form two spellings of the same thing share. Null for an empty value. */
export function normalizeFact(kind: FactKind, value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  switch (kind) {
    case 'digits': {
      const digits = trimmed.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
      return digits || null;
    }
    case 'number': {
      const number = Number(trimmed.replace(/[^\d.-]/g, ''));
      return Number.isFinite(number) ? String(Math.round(number * 1000) / 1000) : null;
    }
    case 'date': {
      const dmy = DMY.exec(trimmed);
      if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
      return YMD.exec(trimmed)?.[0] ?? trimmed;
    }
    default:
      return (
        trimmed.replace(PUNCTUATION, ' ').replace(/\s+/g, ' ').trim().toLocaleLowerCase() || null
      );
  }
}

export interface FactComparison {
  key: string;
  label: string;
  /** whether the comparison knows this detail, or it is shown as the authority gave it */
  known: boolean;
  authorityValue: string | null;
  /** the date of the snapshot the authority's value is from */
  asOfDate: string | null;
  validFrom: string | null;
  booksValue: string | null;
  /** whether Accounter holds this detail at all */
  hasBooksSide: boolean;
  difference: Difference;
}

export function compareFacts({
  accountKind,
  facts,
  books,
  resolutions,
}: {
  accountKind: AuthorityAccountKind;
  facts: ReadonlyArray<{ key: string; value: string; validFrom: string | null; asOfDate: string }>;
  books: BooksFacts;
  resolutions: ReadonlyMap<string, StoredResolution>;
}): FactComparison[] {
  const byKey = new Map(facts.map(fact => [fact.key, fact]));
  const keys = [...new Set([...EXPECTED_FACTS[accountKind], ...byKey.keys()])];

  return keys.map(key => {
    const definition = FACT_BY_KEY.get(key);
    const fact = byKey.get(key);
    const kind = definition?.kind ?? 'text';
    const authorityValue = fact?.value.trim() || null;
    const booksValue = definition?.books ? books[definition.books]?.trim() || null : null;
    const subjectKey = subjectKeys.fact(key);
    return {
      key,
      label: definition?.label ?? key,
      known: !!definition,
      authorityValue,
      asOfDate: fact?.asOfDate ?? null,
      validFrom: fact?.validFrom ?? null,
      booksValue,
      hasBooksSide: !!definition?.books,
      difference: compareValues({
        subjectKey,
        authority: normalizeFact(kind, authorityValue),
        books: definition?.books ? normalizeFact(kind, booksValue) : null,
        authorityRaw: authorityValue,
        booksRaw: booksValue,
        resolution: resolutions.get(subjectKey),
      }),
    };
  });
}
