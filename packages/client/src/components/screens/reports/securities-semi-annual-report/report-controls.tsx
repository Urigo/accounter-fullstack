import { useEffect, useState, type ReactElement } from 'react';
import { SecuritiesCapitalLossOffsetRule, YearHalf } from '../../../../gql/schema-types.js';
import { useBusinessYearRange } from '../../../../hooks/use-business-year-range.js';
import type { AdminBusinesses } from '../../../../hooks/use-get-admin-businesses.js';
import { t } from '../../../../i18n/index.js';
import { cn } from '../../../../lib/utils.js';
import { Input } from '../../../ui/input.js';
import { Label } from '../../../ui/label.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../ui/select.js';
import { selectableYears, type SemiAnnualFilter } from './helpers.js';

const HALVES = [YearHalf.H1, YearHalf.H2];

const LOSS_OFFSET_RULE_LABELS: Record<SecuritiesCapitalLossOffsetRule, string> = {
  [SecuritiesCapitalLossOffsetRule.NotCoveredByForeignTaxCredit]: t(
    'Income the foreign tax credit does not cover',
  ),
  [SecuritiesCapitalLossOffsetRule.AllTaxableIncome]: t(
    'All taxable income (the earlier calculation, for reports already filed)',
  ),
  [SecuritiesCapitalLossOffsetRule.SelectedItems]: t('Only the items selected in Appendix B'),
};

const HALF_TOGGLE_LABELS: Record<YearHalf, { label: string; months: string }> = {
  [YearHalf.H1]: { label: t('First half'), months: t('Jan – Jun') },
  [YearHalf.H2]: { label: t('Second half'), months: t('Jul – Dec') },
};

function HalfToggle({
  value,
  onChange,
}: {
  value: YearHalf;
  onChange: (half: YearHalf) => void;
}): ReactElement {
  return (
    <div
      role="radiogroup"
      aria-label={t('Half of the year')}
      className="inline-flex rounded-lg bg-gray-100 p-1 "
    >
      {HALVES.map(half => (
        <button
          key={half}
          type="button"
          role="radio"
          aria-checked={value === half}
          onClick={() => onChange(half)}
          className={cn(
            'rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring',
            value === half
              ? 'bg-white text-gray-950 shadow-sm '
              : 'text-gray-500 hover:text-gray-900 ',
          )}
        >
          {HALF_TOGGLE_LABELS[half].label}
          <span className="ms-1.5 text-xs font-normal text-gray-500">
            {HALF_TOGGLE_LABELS[half].months}
          </span>
        </button>
      ))}
    </div>
  );
}

/**
 * The prior years' carried-forward losses, applied when the field is left or Enter is pressed —
 * not on every keystroke, since each change reruns the report.
 */
function LossesInput({
  value,
  onCommit,
}: {
  value?: number;
  onCommit: (value: number | undefined) => void;
}): ReactElement {
  const [draft, setDraft] = useState(value == null ? '' : String(value));
  useEffect(() => setDraft(value == null ? '' : String(value)), [value]);

  const commit = () => {
    const parsed = Number(draft.replaceAll(',', ''));
    if (draft.trim() === '' || !Number.isFinite(parsed) || parsed <= 0) {
      setDraft('');
      onCommit(undefined);
      return;
    }
    onCommit(parsed);
  };

  return (
    <Input
      id="prior-years-losses"
      inputMode="decimal"
      placeholder="0"
      className="w-40 tabular-nums"
      value={draft}
      onChange={event => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={event => {
        if (event.key === 'Enter') {
          commit();
        }
      }}
    />
  );
}

type Props = {
  filter: SemiAnnualFilter;
  onChange: (filter: SemiAnnualFilter) => void;
  businesses: AdminBusinesses;
  /** The business shown when the filter names none */
  defaultBusinessId?: string;
};

export function ReportControls({
  filter,
  onChange,
  businesses,
  defaultBusinessId,
}: Props): ReactElement {
  const { minYear: firstYear } = useBusinessYearRange();
  return (
    <div className="flex flex-wrap items-end gap-6 rounded-xl border bg-white p-4 shadow-sm print:hidden">
      <div className="space-y-1.5">
        <Label>{t('Tax year')}</Label>
        <Select
          value={String(filter.year)}
          // the carried-forward losses are as of 1 January of a year, and the loss offset selection
          // is the year's, so neither carries to another
          onValueChange={year =>
            onChange({
              ...filter,
              year: Number(year),
              priorYearsLosses: undefined,
              lossOffsetRule: undefined,
              lossOffsetItemIds: undefined,
            })
          }
        >
          <SelectTrigger className="w-28">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {selectableYears(new Date(), { firstYear, selectedYear: filter.year }).map(year => (
              <SelectItem key={year} value={String(year)}>
                {year}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1.5">
        <Label>{t('Period')}</Label>
        <HalfToggle value={filter.half} onChange={half => onChange({ ...filter, half })} />
      </div>

      {businesses.length > 1 && (
        <div className="space-y-1.5">
          <Label>{t('Company')}</Label>
          <Select
            value={filter.businessId ?? defaultBusinessId}
            onValueChange={businessId => onChange({ ...filter, businessId })}
          >
            <SelectTrigger className="w-56">
              <SelectValue placeholder={t('Select a company')} />
            </SelectTrigger>
            <SelectContent>
              {businesses.map(business => (
                <SelectItem key={business.id} value={business.id}>
                  {business.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="prior-years-losses">
          {t('Losses carried forward from prior years (₪)')}
        </Label>
        <LossesInput
          value={filter.priorYearsLosses}
          onCommit={priorYearsLosses => onChange({ ...filter, priorYearsLosses })}
        />
      </div>

      <div className="space-y-1.5">
        <Label>{t('Capital loss offsets')}</Label>
        <Select
          value={
            filter.lossOffsetRule ?? SecuritiesCapitalLossOffsetRule.NotCoveredByForeignTaxCredit
          }
          onValueChange={rule =>
            onChange({
              ...filter,
              lossOffsetRule:
                rule === SecuritiesCapitalLossOffsetRule.NotCoveredByForeignTaxCredit
                  ? undefined
                  : (rule as SecuritiesCapitalLossOffsetRule),
              lossOffsetItemIds:
                rule === SecuritiesCapitalLossOffsetRule.SelectedItems
                  ? filter.lossOffsetItemIds
                  : undefined,
            })
          }
        >
          <SelectTrigger className="w-80">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.values(SecuritiesCapitalLossOffsetRule).map(rule => (
              <SelectItem key={rule} value={rule}>
                {LOSS_OFFSET_RULE_LABELS[rule]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
