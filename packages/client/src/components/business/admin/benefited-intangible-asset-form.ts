import type { BenefitedIntangibleAssetKind } from '@/gql/graphql.js';
import type { BenefitedIntangibleAssetInput } from '@/gql/schema-types.js';
import type { TimelessDateString } from '@/helpers/dates.js';
import { t } from '../../../i18n/index.js';

/**
 * The asset kinds, in the order form 973 Part C lists them, with English and Hebrew names. The
 * Hebrew follows the box labels of the server (`PART_C_BOX_LABELS`), which print on the form.
 */
export const ASSET_KIND_OPTIONS = [
  { value: 'PATENT', label: 'Patent (זכות לפי חוק הפטנטים)' },
  { value: 'SOFTWARE', label: 'Software (תוכנת מחשב)' },
  { value: 'PLANT_BREEDERS_RIGHT', label: "Plant breeder's right (זכות לפי חוק זכות מטפחים)" },
  { value: 'OTHER_KNOWHOW', label: 'Other know-how (ידע אחר)' },
] as const satisfies ReadonlyArray<{ value: BenefitedIntangibleAssetKind; label: string }>;

export function assetKindLabel(kind: BenefitedIntangibleAssetKind): string {
  return ASSET_KIND_OPTIONS.find(option => option.value === kind)?.label ?? kind;
}

/** The form's fields as the inputs hold them: text, with an empty string for "not set". */
export type BenefitedIntangibleAssetFormState = {
  kind: BenefitedIntangibleAssetKind;
  description: string;
  developmentStartDate: string;
  fromYear: string;
  toYear: string;
  productGroup: string;
  openingQualifyingRd: string;
  openingTotalRd: string;
  openingAsOfYear: string;
};

export const EMPTY_ASSET_FORM: BenefitedIntangibleAssetFormState = {
  kind: 'SOFTWARE',
  description: '',
  developmentStartDate: '',
  fromYear: '',
  toYear: '',
  productGroup: '',
  openingQualifyingRd: '',
  openingTotalRd: '',
  openingAsOfYear: '',
};

/** A stored asset, as the section's query returns it. */
export type StoredBenefitedIntangibleAsset = {
  kind: BenefitedIntangibleAssetKind;
  description: string;
  developmentStartDate: string;
  fromYear: number;
  toYear?: number | null;
  productGroup?: string | null;
  openingQualifyingRd: number;
  openingTotalRd: number;
  openingAsOfYear?: number | null;
};

export function assetToFormState(
  asset: StoredBenefitedIntangibleAsset,
): BenefitedIntangibleAssetFormState {
  return {
    kind: asset.kind,
    description: asset.description,
    developmentStartDate: asset.developmentStartDate,
    fromYear: String(asset.fromYear),
    toYear: asset.toYear == null ? '' : String(asset.toYear),
    productGroup: asset.productGroup ?? '',
    openingQualifyingRd: asset.openingQualifyingRd === 0 ? '' : String(asset.openingQualifyingRd),
    openingTotalRd: asset.openingTotalRd === 0 ? '' : String(asset.openingTotalRd),
    openingAsOfYear: asset.openingAsOfYear == null ? '' : String(asset.openingAsOfYear),
  };
}

function parseYear(value: string): number | null {
  const trimmed = value.trim();
  return /^\d{4}$/.test(trimmed) ? Number(trimmed) : null;
}

/** The largest amount the server keeps (a `numeric(15,2)` column). */
export const MAX_ASSET_AMOUNT = 9_999_999_999_999.99;

/**
 * A non-negative amount with up to two decimals (what the server keeps), at most
 * {@link MAX_ASSET_AMOUNT}; empty means 0.
 */
function parseAmount(value: string): number | null {
  const trimmed = value.trim().replaceAll(',', '');
  if (trimmed === '') {
    return 0;
  }
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return null;
  }
  const amount = Number(trimmed);
  return amount <= MAX_ASSET_AMOUNT ? amount : null;
}

/**
 * The mutation input of a form, or the first problem to show the user. The server validates again.
 *
 * The opening balance is two amounts with the year they are as of: any amount needs the year.
 */
export function formStateToInput(
  form: BenefitedIntangibleAssetFormState,
): { input: BenefitedIntangibleAssetInput } | { error: string } {
  const description = form.description.trim();
  if (!description) {
    return { error: t('Describe the asset') };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.developmentStartDate)) {
    return { error: t('Enter the date the development started') };
  }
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
  const openingQualifyingRd = parseAmount(form.openingQualifyingRd);
  if (openingQualifyingRd === null) {
    return {
      error: t('Enter the qualifying R&D amount as a number up to {max}, with up to two decimals', {
        max: MAX_ASSET_AMOUNT,
      }),
    };
  }
  const openingTotalRd = parseAmount(form.openingTotalRd);
  if (openingTotalRd === null) {
    return {
      error: t('Enter the total R&D amount as a number up to {max}, with up to two decimals', {
        max: MAX_ASSET_AMOUNT,
      }),
    };
  }
  if (openingQualifyingRd > openingTotalRd) {
    return { error: t('The qualifying R&D amount cannot exceed the total') };
  }
  let openingAsOfYear: number | null = null;
  if (form.openingAsOfYear.trim()) {
    openingAsOfYear = parseYear(form.openingAsOfYear);
    if (openingAsOfYear === null) {
      return { error: t('Enter the opening balance year as four digits, or leave it empty') };
    }
    const developmentStartYear = Number(form.developmentStartDate.slice(0, 4));
    if (openingAsOfYear < developmentStartYear) {
      return {
        error: t(
          'The opening balance year cannot be before the year development started ({year})',
          {
            year: developmentStartYear,
          },
        ),
      };
    }
  } else if (openingTotalRd > 0) {
    return { error: t('Enter the year the opening balance is as of') };
  }
  return {
    input: {
      kind: form.kind,
      description,
      developmentStartDate: form.developmentStartDate as TimelessDateString,
      fromYear,
      toYear,
      productGroup: form.productGroup.trim() || null,
      openingQualifyingRd,
      openingTotalRd,
      openingAsOfYear,
    },
  };
}
