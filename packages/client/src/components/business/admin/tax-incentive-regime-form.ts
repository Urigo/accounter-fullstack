import type { DevelopmentArea } from '@/gql/graphql.js';
import type {
  TaxIncentiveApprovalAuthority,
  TaxIncentiveApprovalStatus,
  TaxIncentiveRegimeInput,
  TaxIncentiveRegimeType,
} from '@/gql/schema-types.js';
import type { TimelessDateString } from '@/helpers/dates.js';
import { t } from '../../../i18n/index.js';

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
  { value: 'AREA_A', label: t('Development area A') },
  { value: 'OTHER', label: t('Other area') },
  { value: 'DISTRIBUTED', label: 'Distributed enterprise (מפעל מבוזר)' },
] as const satisfies ReadonlyArray<{ value: DevelopmentArea; label: string }>;

/**
 * Form 973 Part A field 3, "התקבל אישור בגין המפעל": כן / הוגשה בקשה / לא. The labels carry the
 * form's words.
 */
export const APPROVAL_STATUS_OPTIONS = [
  { value: 'RECEIVED', label: 'Received (כן)' },
  { value: 'REQUESTED', label: 'Requested (הוגשה בקשה)' },
  { value: 'NONE', label: 'None (לא)' },
] as const satisfies ReadonlyArray<{ value: TaxIncentiveApprovalStatus; label: string }>;

/** Who granted a received approval, in the order form 973 lists them. */
export const APPROVAL_AUTHORITY_OPTIONS = [
  { value: 'TAX_AUTHORITY', label: 'Tax Authority (רשות המסים)' },
  { value: 'INVESTMENT_AUTHORITY', label: 'Investment Authority (הרשות להשקעות)' },
  { value: 'INNOVATION_AUTHORITY', label: 'Innovation Authority (הרשות לחדשנות)' },
  { value: 'MANAGERS_APPROVAL', label: "Managers' approval (אישור מנהלים)" },
] as const satisfies ReadonlyArray<{ value: TaxIncentiveApprovalAuthority; label: string }>;

/** The area for a table cell: a distributed enterprise shows its area A share. */
export function developmentAreaLabel(
  area: DevelopmentArea | null | undefined,
  areaAShare?: number | null,
): string {
  const label = DEVELOPMENT_AREA_OPTIONS.find(option => option.value === area)?.label;
  if (!label) {
    return '-';
  }
  return area === 'DISTRIBUTED' && areaAShare != null
    ? t('{label}, {share}% in area A', { label, share: areaAShare })
    : label;
}

/** The approval for a table cell: the status, with the authority and date of a received one. */
export function approvalLabel(approval: {
  approvalStatus?: TaxIncentiveApprovalStatus | null;
  approvalAuthority?: TaxIncentiveApprovalAuthority | null;
  approvalDate?: string | null;
}): string {
  const status = APPROVAL_STATUS_OPTIONS.find(option => option.value === approval.approvalStatus);
  if (!status) {
    return '-';
  }
  const authority = APPROVAL_AUTHORITY_OPTIONS.find(
    option => option.value === approval.approvalAuthority,
  );
  return [status.label, authority?.label, approval.approvalDate].filter(Boolean).join(', ');
}

export function regimeLabel(regime: TaxIncentiveRegimeType): string {
  return REGIME_TYPE_OPTIONS.find(option => option.value === regime)?.label ?? regime;
}

/** The form's fields as the inputs hold them: text, with an empty string for "not set". */
export type TaxIncentiveRegimeFormState = {
  regime: TaxIncentiveRegimeType;
  isIndustrial: boolean;
  developmentArea: DevelopmentArea | '';
  /** Percent, shown and kept only for a distributed enterprise */
  areaAShare: string;
  fromYear: string;
  toYear: string;
  electionYear: string;
  form908FiledOn: string;
  noticeDate: string;
  taxRulingReference: string;
  approvalStatus: TaxIncentiveApprovalStatus | '';
  /** Shown and kept only for a received approval */
  approvalAuthority: TaxIncentiveApprovalAuthority | '';
  /** Shown and kept only for a received approval */
  approvalDate: string;
};

export const EMPTY_REGIME_FORM: TaxIncentiveRegimeFormState = {
  regime: 'PREFERRED_ENTERPRISE',
  isIndustrial: false,
  developmentArea: '',
  areaAShare: '',
  fromYear: '',
  toYear: '',
  electionYear: '',
  form908FiledOn: '',
  noticeDate: '',
  taxRulingReference: '',
  approvalStatus: '',
  approvalAuthority: '',
  approvalDate: '',
};

/** A stored regime, as the section's query returns it. */
export type StoredTaxIncentiveRegime = {
  regime: TaxIncentiveRegimeType;
  isIndustrial: boolean;
  developmentArea?: DevelopmentArea | null;
  areaAShare?: number | null;
  fromYear: number;
  toYear?: number | null;
  electionYear?: number | null;
  form908FiledOn?: string | null;
  noticeDate?: string | null;
  taxRulingReference?: string | null;
  approvalStatus?: TaxIncentiveApprovalStatus | null;
  approvalAuthority?: TaxIncentiveApprovalAuthority | null;
  approvalDate?: string | null;
};

export function regimeToFormState(regime: StoredTaxIncentiveRegime): TaxIncentiveRegimeFormState {
  return {
    regime: regime.regime,
    isIndustrial: regime.isIndustrial,
    developmentArea: regime.developmentArea ?? '',
    areaAShare: regime.areaAShare == null ? '' : String(regime.areaAShare),
    fromYear: String(regime.fromYear),
    toYear: regime.toYear == null ? '' : String(regime.toYear),
    electionYear: regime.electionYear == null ? '' : String(regime.electionYear),
    form908FiledOn: regime.form908FiledOn ?? '',
    noticeDate: regime.noticeDate ?? '',
    taxRulingReference: regime.taxRulingReference ?? '',
    approvalStatus: regime.approvalStatus ?? '',
    approvalAuthority: regime.approvalAuthority ?? '',
    approvalDate: regime.approvalDate ?? '',
  };
}

function parseYear(value: string): number | null {
  const trimmed = value.trim();
  return /^\d{4}$/.test(trimmed) ? Number(trimmed) : null;
}

/** A percentage from 0 to 100 with up to two decimals (what the server keeps), or `null`. */
function parsePercent(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(trimmed)) {
    return null;
  }
  const percent = Number(trimmed);
  return percent <= 100 ? percent : null;
}

/**
 * The mutation input of a form, or the first problem to show the user. The server validates again
 * and decides overlaps with other rows of the same regime.
 *
 * The area A share is sent only for a distributed enterprise (and is required there), and the
 * approval authority and date only for a received approval: the form hides those fields otherwise,
 * so a value left from an earlier choice is dropped rather than rejected by the server.
 */
export function formStateToInput(
  form: TaxIncentiveRegimeFormState,
): { input: TaxIncentiveRegimeInput } | { error: string } {
  const fromYear = parseYear(form.fromYear);
  if (fromYear === null) {
    return { error: t('Enter the first year as four digits') };
  }
  let toYear: number | null = null;
  if (form.toYear.trim()) {
    toYear = parseYear(form.toYear);
    if (toYear === null) {
      return { error: t('Enter the last year as four digits, or leave it empty') };
    }
    if (toYear < fromYear) {
      return { error: t('The last year cannot be before the first year') };
    }
  }
  let electionYear: number | null = null;
  if (form.electionYear.trim()) {
    electionYear = parseYear(form.electionYear);
    if (electionYear === null) {
      return { error: t('Enter the election year as four digits, or leave it empty') };
    }
  }
  let areaAShare: number | null = null;
  if (form.developmentArea === 'DISTRIBUTED') {
    areaAShare = parsePercent(form.areaAShare);
    if (areaAShare === null) {
      return {
        error: t('Enter the area A share as a percentage from 0 to 100 (up to two decimals)'),
      };
    }
  }
  const received = form.approvalStatus === 'RECEIVED';
  return {
    input: {
      regime: form.regime,
      isIndustrial: form.isIndustrial,
      developmentArea: form.developmentArea || null,
      areaAShare,
      fromYear,
      toYear,
      electionYear,
      form908FiledOn: (form.form908FiledOn || null) as TimelessDateString | null,
      noticeDate: (form.noticeDate || null) as TimelessDateString | null,
      taxRulingReference: form.taxRulingReference.trim() || null,
      approvalStatus: form.approvalStatus || null,
      approvalAuthority: received ? form.approvalAuthority || null : null,
      approvalDate: received ? ((form.approvalDate || null) as TimelessDateString | null) : null,
    },
  };
}

/** `2020–2022` (en dash), or `2020–` for a regime still in force. */
export function formatYearRange(fromYear: number, toYear: number | null | undefined): string {
  return `${fromYear}–${toYear ?? ''}`;
}
