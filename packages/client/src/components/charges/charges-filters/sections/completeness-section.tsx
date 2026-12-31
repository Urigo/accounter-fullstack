import type { ReactElement } from 'react';
import { Info } from 'lucide-react';
import type { Control } from 'react-hook-form';
import type { MissingChargeInfo } from '../../../../gql/graphql.js';
import { t } from '../../../../i18n/index.js';
import { cn } from '../../../../lib/utils.js';
import { Button } from '../../../ui/button.js';
import { FormControl, FormField, FormItem, FormLabel } from '../../../ui/form.js';
import { Switch } from '../../../ui/switch.js';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../../ui/tooltip.js';
import { missingInfoOptions } from '../constants.js';
import type { COMPLETENESS_KEYS } from '../counts.js';
import type { ChargeFilterFormValues } from '../schema.js';
import { useFilterValue } from '../use-filter-value.js';

type ToggleKey = (typeof COMPLETENESS_KEYS)[number];
type ToggleDef = { name: ToggleKey; label: string; tooltip?: string };

const MISSING_DATA: ToggleDef[] = [
  { name: 'withoutInvoice', label: t('Without Invoice') },
  { name: 'withoutReceipt', label: t('Without Receipts') },
  {
    name: 'withPaymentsAwaitingReceipt',
    label: t('Payments Awaiting Receipt'),
    tooltip: t(
      'Income with a payment no receipt covers yet, including one paid in parts that has a receipt for some payments',
    ),
  },
  { name: 'withoutDocuments', label: t('Without Documents') },
  { name: 'withoutTransactions', label: t('Without Transactions') },
  { name: 'withoutLedger', label: t('Without Ledger') },
  { name: 'withoutTags', label: t('Without Tags') },
];

const CHARGE_STATE: ToggleDef[] = [
  {
    name: 'withOpenDocuments',
    label: t('With Open Documents'),
    tooltip: t('Show only charges with documents that are currently open'),
  },
  {
    name: 'withOpenIssues',
    label: t('With Open Issues'),
    tooltip: t(
      'Show only charges with an unresolved issue, on the charge itself or on any of its documents or transactions',
    ),
  },
  {
    name: 'withMissingCounterparty',
    label: t('Missing Counterparty'),
    tooltip: t(
      'Show charges with a transaction missing a business, or a document missing a creditor / debtor',
    ),
  },
  {
    name: 'withIncompleteTransfers',
    label: t('Transfers Not Completed'),
    tooltip: t(
      'Show charges with a foreign (SWIFT) transfer the bank does not report as done: pending, awaiting the foreign bank, or cancelled',
    ),
  },
  { name: 'unbalanced', label: t('Unbalanced Businesses') },
];

const EMPTY_MISSING_INFO: MissingChargeInfo[] = [];

const MISSING_INFO_TOOLTIP = t(
  'Show charges missing any of the selected, by the same rules as the missing-info marks on each charge',
);

function MissingInfoField({ control }: { control: Control<ChargeFilterFormValues> }): ReactElement {
  // Cleared to `undefined` below, like the accountant status buttons.
  const missingInfo = useFilterValue(control, 'missingInfo') ?? EMPTY_MISSING_INFO;
  const allSelected = missingInfoOptions.every(option => missingInfo.includes(option.value));

  return (
    <FormField
      control={control}
      name="missingInfo"
      render={({ field }): ReactElement => (
        <FormItem className="space-y-2">
          <div className="flex items-center gap-1.5">
            <FormLabel className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {t('Missing info')}
            </FormLabel>
            <Tooltip>
              <TooltipTrigger asChild>
                <button type="button" aria-label={t('About Missing info')} className="flex">
                  <Info className="size-3.5 text-muted-foreground" />
                </button>
              </TooltipTrigger>
              <TooltipContent className="max-w-56">
                <p>{MISSING_INFO_TOOLTIP}</p>
              </TooltipContent>
            </Tooltip>
            {/* One click for the common case: a charge missing anything at all. */}
            <Button
              type="button"
              variant="link"
              size="sm"
              className="ms-auto h-auto p-0 text-xs"
              onClick={(): void =>
                field.onChange(
                  allSelected ? undefined : missingInfoOptions.map(option => option.value),
                )
              }
            >
              {allSelected ? t('Clear') : t('Select all')}
            </Button>
          </div>
          <FormControl>
            <div className="flex flex-wrap gap-1.5">
              {missingInfoOptions.map(option => {
                const selected = missingInfo.includes(option.value);
                return (
                  <Button
                    key={option.value}
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-pressed={selected}
                    className={cn(selected && 'border-hc-accent-line bg-accent')}
                    onClick={(): void => {
                      const next = selected
                        ? missingInfo.filter(item => item !== option.value)
                        : [...missingInfo, option.value];
                      field.onChange(next.length > 0 ? next : undefined);
                    }}
                  >
                    {option.label}
                  </Button>
                );
              })}
            </div>
          </FormControl>
        </FormItem>
      )}
    />
  );
}

function ToggleRow({
  control,
  def,
}: {
  control: Control<ChargeFilterFormValues>;
  def: ToggleDef;
}): ReactElement {
  // Switching a toggle off writes `undefined`, which is exactly what makes the
  // controller's own value fall back to the state the modal opened with.
  const checked = useFilterValue(control, def.name) ?? false;

  return (
    <FormField
      control={control}
      name={def.name}
      render={({ field }): ReactElement => (
        <FormItem className="flex flex-row items-center justify-between px-3 py-2">
          <div className="flex items-center gap-1.5">
            <FormLabel className="font-normal">{def.label}</FormLabel>
            {def.tooltip && (
              // The tooltip hangs off an icon rather than wrapping the Switch: a
              // TooltipTrigger around a Switch nests a button inside a button.
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label={t('About {label}', { label: def.label })}
                    className="flex"
                  >
                    <Info className="size-3.5 text-muted-foreground" />
                  </button>
                </TooltipTrigger>
                <TooltipContent className="max-w-56">
                  <p>{def.tooltip}</p>
                </TooltipContent>
              </Tooltip>
            )}
          </div>
          <FormControl>
            {/* Controlled, so Reset / Clear all (resetFilterForm) move the switch. */}
            <Switch
              checked={checked}
              onCheckedChange={(next): void => field.onChange(next || undefined)}
            />
          </FormControl>
        </FormItem>
      )}
    />
  );
}

export function CompletenessSection({
  control,
}: {
  control: Control<ChargeFilterFormValues>;
}): ReactElement {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-2">
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          {t('Missing data')}
        </p>
        <div className="divide-y rounded-lg border">
          {MISSING_DATA.map(def => (
            <ToggleRow key={def.name} control={control} def={def} />
          ))}
        </div>
      </div>
      <div className="space-y-2">
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          {t('Charge state')}
        </p>
        <div className="divide-y rounded-lg border">
          {CHARGE_STATE.map(def => (
            <ToggleRow key={def.name} control={control} def={def} />
          ))}
        </div>
      </div>
      <div className="sm:col-span-2">
        <MissingInfoField control={control} />
      </div>
    </div>
  );
}
