import { useMemo, type ReactElement } from 'react';
import { Minus, X } from 'lucide-react';
import { useFormContext, useWatch } from 'react-hook-form';
import { ChargeFilterType } from '../../../gql/graphql.js';
import { t } from '../../../i18n/index.js';
import { cn } from '../../../lib/utils.js';
import { Badge } from '../../ui/badge.js';
import { Button } from '../../ui/button.js';
import { missingInfoOptions } from './constants.js';
import { COMPLETENESS_KEYS } from './counts.js';
import type { ChargeFilterFormValues } from './schema.js';

/** Chips rendered before collapsing the tail into a count. */
const MAX_VISIBLE_CHIPS = 8;

type Option = { value: string; label: string };

/** Sets one field of the filter, to remove a chip's value from it. */
export type SetChipValue = <K extends keyof ChargeFilterFormValues>(
  field: K,
  value: ChargeFilterFormValues[K],
) => void;

export type Chip = {
  key: string;
  label: string;
  excluded?: boolean;
  onRemove: () => void;
};

export type ChipLabelSources = {
  owners: Option[];
  businesses: Option[];
  financialAccounts: Option[];
  tags: Option[];
  businessTrips: Option[];
  tripTravellers: Option[];
  chargeTypes: Option[];
  accountantStatus: Option[];
};

const COMPLETENESS_LABELS: Record<(typeof COMPLETENESS_KEYS)[number], string> = {
  withoutInvoice: t('Without invoice'),
  withoutReceipt: t('Without receipts'),
  withPaymentsAwaitingReceipt: t('Payments awaiting a receipt'),
  withoutDocuments: t('Without documents'),
  withoutTransactions: t('Without transactions'),
  withoutLedger: t('Without ledger'),
  withoutTags: t('Without tags'),
  withOpenDocuments: t('With open documents'),
  withOpenIssues: t('With open issues'),
  withMissingCounterparty: t('Missing counterparty'),
  withIncompleteTransfers: t('Transfers not completed'),
  unbalanced: t('Unbalanced businesses'),
};

/**
 * One chip per selected value, so anything reachable in the filter is removable from
 * here. Labels fall back to the raw id when an option list doesn't contain it — a
 * bookmarked URL can hold a value that is no longer offered by its picker, and without
 * the fallback it would be invisible and unremovable.
 */
export function buildChips(
  values: ChargeFilterFormValues,
  sources: ChipLabelSources,
  setValue: SetChipValue,
): Chip[] {
  const chips: Chip[] = [];
  const labelOf = (options: Option[], value: string): string =>
    options.find(option => option.value === value)?.label ?? value;

  const addList = (
    field:
      | 'byOwners'
      | 'byBusinesses'
      | 'excludedBusinesses'
      | 'byFinancialAccounts'
      | 'excludedFinancialAccounts'
      | 'byTags'
      | 'excludedTags'
      | 'byBusinessTrips'
      | 'byTripTravellers'
      | 'byChargeTypes'
      | 'accountantStatus'
      | 'missingInfo',
    options: Option[],
    excluded = false,
  ): void => {
    for (const value of (values[field] as string[] | undefined) ?? []) {
      chips.push({
        key: `${field}-${value}`,
        label: labelOf(options, value),
        excluded,
        onRemove: (): void => {
          const next = (values[field] as string[]).filter(item => item !== value);
          setValue(field, next.length > 0 ? (next as never) : undefined);
        },
      });
    }
  };

  if (values.freeText) {
    chips.push({
      key: 'freeText',
      label: `"${values.freeText}"`,
      onRemove: (): void => setValue('freeText', undefined),
    });
  }
  if (values.excludedFreeText) {
    chips.push({
      key: 'excludedFreeText',
      label: `"${values.excludedFreeText}"`,
      excluded: true,
      onRemove: (): void => setValue('excludedFreeText', undefined),
    });
  }
  if (values.fromAnyDate) {
    chips.push({
      key: 'fromAnyDate',
      label: t('From {date}', { date: values.fromAnyDate }),
      onRemove: (): void => setValue('fromAnyDate', undefined),
    });
  }
  if (values.toAnyDate) {
    chips.push({
      key: 'toAnyDate',
      label: t('To {date}', { date: values.toAnyDate }),
      onRemove: (): void => setValue('toAnyDate', undefined),
    });
  }

  addList('byOwners', sources.owners);
  addList('byBusinesses', sources.businesses);
  addList('excludedBusinesses', sources.businesses, true);
  addList('byFinancialAccounts', sources.financialAccounts);
  addList('excludedFinancialAccounts', sources.financialAccounts, true);
  addList('byTags', sources.tags);
  addList('excludedTags', sources.tags, true);
  addList('byBusinessTrips', sources.businessTrips);
  addList('byTripTravellers', sources.tripTravellers);

  if (values.chargesType && values.chargesType !== ChargeFilterType.All) {
    chips.push({
      key: 'chargesType',
      label: values.chargesType === ChargeFilterType.Income ? t('Income') : t('Expense'),
      onRemove: (): void => setValue('chargesType', ChargeFilterType.All),
    });
  }

  addList('byChargeTypes', sources.chargeTypes);
  addList('accountantStatus', sources.accountantStatus);

  for (const key of COMPLETENESS_KEYS) {
    if (values[key]) {
      chips.push({
        key,
        label: COMPLETENESS_LABELS[key],
        onRemove: (): void => setValue(key, undefined),
      });
    }
  }
  addList(
    'missingInfo',
    missingInfoOptions.map(option => ({
      ...option,
      label: t('Missing {label}', { label: option.label }),
    })),
  );

  return chips;
}

export function ActiveFilterChips({
  sources,
  onClearAll,
}: {
  sources: ChipLabelSources;
  onClearAll: () => void;
}): ReactElement | null {
  const { setValue } = useFormContext<ChargeFilterFormValues>();
  const values = useWatch<ChargeFilterFormValues>() as ChargeFilterFormValues;

  const chips = useMemo(
    () =>
      buildChips(values, sources, (field, value) =>
        setValue(field, value as never, { shouldDirty: true, shouldValidate: true }),
      ),
    [values, sources, setValue],
  );

  return <FilterChipList chips={chips} onClearAll={onClearAll} clearLabel={t('Clear all')} />;
}

/** The chips, one per filter value, and a button that clears them all. */
export function FilterChipList({
  chips,
  onClearAll,
  clearLabel,
}: {
  chips: Chip[];
  onClearAll: () => void;
  clearLabel: string;
}): ReactElement | null {
  if (chips.length === 0) return null;

  // The header is shrink-0 and sits outside the scrollable body, so an unbounded chip
  // list squeezes the form until it is unreachable -- trivial to hit with "select all"
  // on financial entities. Past the cap, the last slot becomes a count instead.
  const visible = chips.length > MAX_VISIBLE_CHIPS ? chips.slice(0, MAX_VISIBLE_CHIPS - 1) : chips;
  const hiddenCount = chips.length - visible.length;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {visible.map(chip => (
        <Badge
          key={chip.key}
          variant="outline"
          className={cn(
            'gap-1 py-1 pe-1',
            chip.excluded
              ? 'border-destructive/40 bg-destructive/5 text-destructive'
              : 'border-border bg-secondary text-secondary-foreground',
          )}
        >
          {chip.excluded && <Minus className="size-3 shrink-0" />}
          <span className="max-w-48 truncate">{chip.label}</span>
          <button
            type="button"
            onClick={chip.onRemove}
            aria-label={t('Remove {label}', { label: chip.label })}
            className="flex items-center rounded-sm opacity-60 hover:opacity-100"
          >
            <X className="size-3" />
          </button>
        </Badge>
      ))}
      {hiddenCount > 0 && (
        // Always plural: at the cap everything is shown, so the smallest possible
        // overflow is 2 (9 chips -> 7 visible).
        <Badge variant="secondary" className="py-1 font-normal text-muted-foreground">
          {t('{count} more filters', { count: hiddenCount })}
        </Badge>
      )}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onClearAll}
        className="h-6 px-2 text-xs text-muted-foreground"
      >
        {clearLabel}
      </Button>
    </div>
  );
}
