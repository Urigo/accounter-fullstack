import type { ReactElement, ReactNode } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { t, tc } from '../../../i18n/index.js';
import { Button } from '../../ui/button.js';

type Props<T> = {
  label: string;
  items: T[];
  onChange: (items: T[]) => void;
  /** a new, empty item */
  create: () => T;
  renderItem: (item: T, update: (patch: Partial<T>) => void, index: number) => ReactNode;
  disabled?: boolean;
};

/** Rows of inputs for a list field (allowances, children, degrees...), with add and remove. */
export function ListEditor<T>({
  label,
  items,
  onChange,
  create,
  renderItem,
  disabled,
}: Props<T>): ReactElement {
  return (
    <fieldset className="flex flex-col gap-2 rounded-md border p-3">
      <legend className="px-1 text-sm font-medium">{label}</legend>
      {items.length === 0 && <p className="text-sm text-gray-500">{tc('empty', 'None')}</p>}
      {items.map((item, index) => (
        // The rows have no identity of their own; they are edited in place by position.
        <div key={index} className="flex flex-wrap items-end gap-2">
          {renderItem(
            item,
            patch =>
              onChange(items.map((other, i) => (i === index ? { ...other, ...patch } : other))),
            index,
          )}
          {!disabled && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t('Remove {label} {number}', {
                label: label.toLowerCase(),
                number: index + 1,
              })}
              onClick={() => onChange(items.filter((_, i) => i !== index))}
            >
              <Trash2 className="size-4" />
            </Button>
          )}
        </div>
      ))}
      {!disabled && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-fit"
          onClick={() => onChange([...items, create()])}
        >
          <Plus className="size-4" />
          {t('Add')}
        </Button>
      )}
    </fieldset>
  );
}

/** A labelled input cell inside a list row. */
export function Cell({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}): ReactElement {
  return (
    <label className={`flex flex-col gap-1 text-xs text-gray-600 ${className ?? ''}`}>
      {label}
      {children}
    </label>
  );
}
