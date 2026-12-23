import { useMemo, type ReactElement, type Ref } from 'react';
import { formatIrsCode, getIrsCodeOptions, isIrsSummaryCode } from '../../../helpers/irs-codes.js';
import { t } from '../../../i18n/index.js';
import { ComboBox } from './combo-box.js';

type IrsCodeSelectProps = {
  /** Currently selected IRS code. */
  value?: number | string | null;
  /** Called with the numeric IRS code, or `null` when the selection is cleared. */
  onChange: (value: number | null) => void;
  disabled?: boolean;
  placeholder?: string;
  /** Render inside a shadcn `FormControl` (forwards form styling). */
  formPart?: boolean;
  error?: string;
  triggerClassName?: string;
  /** Offer clearing the selection back to `null`. On by default: IRS codes are optional. */
  clearable?: boolean;
  id?: string;
  onBlur?: () => void;
  ref?: Ref<HTMLButtonElement>;
};

/**
 * Searchable IRS code selector.
 *
 * Options are every assignable code in the SHAAM 6111 code lists (balance sheet, profit & loss and
 * tax adjustment), labelled `name (code)` and searchable by either. Summary codes are left out: they
 * are computed from other codes, so nothing is assigned to them directly. A current value that is
 * not offered stays visible rather than blanking the field: a summary code under its name, marked
 * as one, any other code as `Unknown (code)`.
 */
export function IrsCodeSelect({
  value,
  onChange,
  disabled,
  placeholder = t('Select IRS code'),
  formPart,
  error,
  triggerClassName,
  clearable = true,
  id,
  onBlur,
  ref,
}: IrsCodeSelectProps): ReactElement {
  const stringValue = value === undefined || value === null || value === '' ? null : String(value);

  const options = useMemo(() => {
    const list = [...getIrsCodeOptions()];
    if (stringValue !== null && !list.some(option => option.value === stringValue)) {
      list.unshift({
        value: stringValue,
        label: formatIrsCode(stringValue),
        description: isIrsSummaryCode(stringValue) ? t('Summary code: not assignable') : '',
      });
    }
    return list;
  }, [stringValue]);

  return (
    <ComboBox
      data={options}
      value={stringValue}
      onChange={selected => onChange(selected ? Number(selected) : null)}
      disabled={disabled}
      placeholder={placeholder}
      formPart={formPart}
      error={error}
      triggerProps={triggerClassName ? { className: triggerClassName } : undefined}
      clearable={clearable}
      clearLabel={t('Clear IRS code')}
      id={id}
      onBlur={onBlur}
      ref={ref}
    />
  );
}
