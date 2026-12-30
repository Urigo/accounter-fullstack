import { type ReactElement } from 'react';
import { t } from '../../../i18n/index.js';
import { TaxCategorySelect } from '../inputs/tax-category-select.js';

const DEFAULT_OPTION = { value: '', label: "Charge's tax category (default)" };
const LEADING_OPTIONS = [DEFAULT_OPTION];

/**
 * A depreciation record's asset account: a tax category, or none to take the tax category of the
 * charge that bought the asset. `null` means none.
 */
export function AssetAccountInput({
  value,
  onChange,
  form,
}: {
  value?: string | null;
  onChange: (value: string | null) => void;
  /** Associates the input with a form element rendered outside it */
  form?: string;
}): ReactElement {
  return (
    <div className="flex flex-col gap-1">
      <TaxCategorySelect
        leadingOptions={LEADING_OPTIONS}
        value={value ?? ''}
        onChange={option => onChange(option || null)}
        label={t('Asset account')}
        form={form}
      />
      <p className="text-muted-foreground text-xs">
        Defaults to the charge&apos;s tax category; set it when one charge buys several assets
      </p>
    </div>
  );
}
