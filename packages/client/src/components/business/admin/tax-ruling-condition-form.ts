import type {
  TaxRulingConditionDirection,
  TaxRulingConditionInput,
  TaxRulingConditionKind,
} from '@/gql/graphql.js';

export const CONDITION_KIND_OPTIONS: { value: TaxRulingConditionKind; label: string }[] = [
  { value: 'RND_SHARE_OF_INCOME', label: 'R&D share of income' },
  { value: 'LOCAL_SUBCONTRACTING_SHARE_OF_RND', label: 'Local subcontracting share of R&D' },
  { value: 'FOREIGN_SUBCONTRACTING_SHARE_OF_RND', label: 'Foreign subcontracting share of R&D' },
];

export const CONDITION_DIRECTION_OPTIONS: {
  value: TaxRulingConditionDirection;
  label: string;
}[] = [
  { value: 'AT_LEAST', label: 'At least' },
  { value: 'UNDER', label: 'Under' },
];

export function conditionKindLabel(kind: TaxRulingConditionKind): string {
  return CONDITION_KIND_OPTIONS.find(option => option.value === kind)?.label ?? kind;
}

/** A condition in a sentence: "Local subcontracting share of R&D under 10% (outside area A)". */
export function describeCondition(condition: {
  kind: TaxRulingConditionKind;
  direction: TaxRulingConditionDirection;
  thresholdPercent: number;
  excludeAreaA: boolean;
}): string {
  const direction = condition.direction === 'AT_LEAST' ? 'at least' : 'under';
  const suffix =
    condition.kind === 'LOCAL_SUBCONTRACTING_SHARE_OF_RND' && condition.excludeAreaA
      ? ' (outside development area A)'
      : '';
  return `${conditionKindLabel(condition.kind)} ${direction} ${condition.thresholdPercent}%${suffix}`;
}

export type TaxRulingConditionFormState = {
  kind: TaxRulingConditionKind;
  direction: TaxRulingConditionDirection;
  thresholdPercent: string;
  fromYear: string;
  toYear: string;
  excludeAreaA: boolean;
};

/** The default direction of a kind: R&D must reach its share, subcontracting must stay under. */
export function defaultDirection(kind: TaxRulingConditionKind): TaxRulingConditionDirection {
  return kind === 'RND_SHARE_OF_INCOME' ? 'AT_LEAST' : 'UNDER';
}

export const EMPTY_CONDITION_FORM: TaxRulingConditionFormState = {
  kind: 'LOCAL_SUBCONTRACTING_SHARE_OF_RND',
  direction: 'UNDER',
  thresholdPercent: '',
  fromYear: '',
  toYear: '',
  excludeAreaA: true,
};

export function conditionToFormState(condition: {
  kind: TaxRulingConditionKind;
  direction: TaxRulingConditionDirection;
  thresholdPercent: number;
  fromYear?: number | null;
  toYear?: number | null;
  excludeAreaA: boolean;
}): TaxRulingConditionFormState {
  return {
    kind: condition.kind,
    direction: condition.direction,
    thresholdPercent: String(condition.thresholdPercent),
    fromYear: condition.fromYear == null ? '' : String(condition.fromYear),
    toYear: condition.toYear == null ? '' : String(condition.toYear),
    excludeAreaA: condition.excludeAreaA,
  };
}

function parseYear(value: string, name: string): number | null | { error: string } {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  const year = Number(trimmed);
  if (!Number.isInteger(year) || year < 1959 || year > 2100) {
    return { error: `${name} must be a year from 1959 to 2100` };
  }
  return year;
}

/** The form as the mutation input, or the first problem with it. */
export function conditionFormToInput(
  form: TaxRulingConditionFormState,
): { input: TaxRulingConditionInput } | { error: string } {
  const threshold = Number(form.thresholdPercent.trim());
  if (form.thresholdPercent.trim() === '' || !Number.isFinite(threshold)) {
    return { error: 'Enter the threshold in percent' };
  }
  if (threshold < 0 || threshold > 100) {
    return { error: 'The threshold must be from 0 to 100 percent' };
  }
  const fromYear = parseYear(form.fromYear, 'First year');
  if (fromYear !== null && typeof fromYear === 'object') {
    return fromYear;
  }
  const toYear = parseYear(form.toYear, 'Last year');
  if (toYear !== null && typeof toYear === 'object') {
    return toYear;
  }
  if (fromYear !== null && toYear !== null && toYear < fromYear) {
    return { error: 'The last year cannot be before the first year' };
  }
  return {
    input: {
      kind: form.kind,
      direction: form.direction,
      thresholdPercent: threshold,
      fromYear,
      toYear,
      excludeAreaA: form.kind === 'LOCAL_SUBCONTRACTING_SHARE_OF_RND' ? form.excludeAreaA : true,
    },
  };
}
