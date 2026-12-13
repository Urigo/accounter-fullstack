import type {
  DevelopmentArea,
  TaxIncentiveRegimeInput,
  TaxIncentiveRegimeType,
} from '@/gql/graphql.js';
import type { TimelessDateString } from '@/helpers/dates.js';

/** The regime types, in the order the Law introduced them, with their English and Hebrew names. */
export const REGIME_TYPE_OPTIONS = [
  { value: 'APPROVED_ENTERPRISE', label: 'Approved enterprise (מפעל מאושר)' },
  { value: 'BENEFITED_ENTERPRISE', label: 'Benefited enterprise (מפעל מוטב)' },
  { value: 'PREFERRED_ENTERPRISE', label: 'Preferred enterprise (מפעל מועדף)' },
  {
    value: 'SPECIAL_PREFERRED_ENTERPRISE',
    label: 'Special preferred enterprise (מפעל מועדף מיוחד)',
  },
  {
    value: 'PREFERRED_TECHNOLOGY_ENTERPRISE',
    label: 'Preferred technology enterprise (מפעל טכנולוגי מועדף)',
  },
  {
    value: 'SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE',
    label: 'Special preferred technology enterprise (מפעל טכנולוגי מועדף מיוחד)',
  },
] as const satisfies ReadonlyArray<{ value: TaxIncentiveRegimeType; label: string }>;

export const DEVELOPMENT_AREA_OPTIONS = [
  { value: 'AREA_A', label: 'Development area A' },
  { value: 'OTHER', label: 'Other area' },
] as const satisfies ReadonlyArray<{ value: DevelopmentArea; label: string }>;

export function regimeLabel(regime: TaxIncentiveRegimeType): string {
  return REGIME_TYPE_OPTIONS.find(option => option.value === regime)?.label ?? regime;
}

/** The form's fields as the inputs hold them: text, with an empty string for "not set". */
export type TaxIncentiveRegimeFormState = {
  regime: TaxIncentiveRegimeType;
  isIndustrial: boolean;
  developmentArea: DevelopmentArea | '';
  fromYear: string;
  toYear: string;
  electionYear: string;
  form908FiledOn: string;
  noticeDate: string;
  taxRulingReference: string;
};

export const EMPTY_REGIME_FORM: TaxIncentiveRegimeFormState = {
  regime: 'PREFERRED_ENTERPRISE',
  isIndustrial: false,
  developmentArea: '',
  fromYear: '',
  toYear: '',
  electionYear: '',
  form908FiledOn: '',
  noticeDate: '',
  taxRulingReference: '',
};

/** A stored regime, as the section's query returns it. */
export type StoredTaxIncentiveRegime = {
  regime: TaxIncentiveRegimeType;
  isIndustrial: boolean;
  developmentArea?: DevelopmentArea | null;
  fromYear: number;
  toYear?: number | null;
  electionYear?: number | null;
  form908FiledOn?: string | null;
  noticeDate?: string | null;
  taxRulingReference?: string | null;
};

export function regimeToFormState(regime: StoredTaxIncentiveRegime): TaxIncentiveRegimeFormState {
  return {
    regime: regime.regime,
    isIndustrial: regime.isIndustrial,
    developmentArea: regime.developmentArea ?? '',
    fromYear: String(regime.fromYear),
    toYear: regime.toYear == null ? '' : String(regime.toYear),
    electionYear: regime.electionYear == null ? '' : String(regime.electionYear),
    form908FiledOn: regime.form908FiledOn ?? '',
    noticeDate: regime.noticeDate ?? '',
    taxRulingReference: regime.taxRulingReference ?? '',
  };
}

function parseYear(value: string): number | null {
  const trimmed = value.trim();
  return /^\d{4}$/.test(trimmed) ? Number(trimmed) : null;
}

/**
 * The mutation input of a form, or the first problem to show the user. The server validates again
 * and decides overlaps with other rows of the same regime.
 */
export function formStateToInput(
  form: TaxIncentiveRegimeFormState,
): { input: TaxIncentiveRegimeInput } | { error: string } {
  const fromYear = parseYear(form.fromYear);
  if (fromYear === null) {
    return { error: 'Enter the first year as four digits' };
  }
  let toYear: number | null = null;
  if (form.toYear.trim()) {
    toYear = parseYear(form.toYear);
    if (toYear === null) {
      return { error: 'Enter the last year as four digits, or leave it empty' };
    }
    if (toYear < fromYear) {
      return { error: 'The last year cannot be before the first year' };
    }
  }
  let electionYear: number | null = null;
  if (form.electionYear.trim()) {
    electionYear = parseYear(form.electionYear);
    if (electionYear === null) {
      return { error: 'Enter the election year as four digits, or leave it empty' };
    }
  }
  return {
    input: {
      regime: form.regime,
      isIndustrial: form.isIndustrial,
      developmentArea: form.developmentArea || null,
      fromYear,
      toYear,
      electionYear,
      form908FiledOn: (form.form908FiledOn || null) as TimelessDateString | null,
      noticeDate: (form.noticeDate || null) as TimelessDateString | null,
      taxRulingReference: form.taxRulingReference.trim() || null,
    },
  };
}

/** `2020–2022` (en dash), or `2020–` for a regime still in force. */
export function formatYearRange(fromYear: number, toYear: number | null | undefined): string {
  return `${fromYear}–${toYear ?? ''}`;
}
