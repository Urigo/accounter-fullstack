import type { ReactElement } from 'react';
import { cn } from '../../../../lib/utils.js';
import type { Tri } from './profile-forms.js';

/** A yes / no / not-set answer as three buttons; `unsetLabel` names the third ("Inherit", say) */
export function TriControl({
  label,
  value,
  onChange,
  unsetLabel = 'Not set',
}: {
  label: string;
  value: string;
  onChange: (value: Tri) => void;
  unsetLabel?: string;
}): ReactElement {
  const options: readonly { value: Tri; label: string }[] = [
    { value: '', label: unsetLabel },
    { value: 'yes', label: 'Yes' },
    { value: 'no', label: 'No' },
  ];
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex rounded-lg bg-gray-100 p-1 dark:bg-gray-800"
    >
      {options.map(option => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            'rounded-md px-3 py-1 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring',
            value === option.value
              ? 'bg-white text-gray-950 shadow-sm dark:bg-gray-950 dark:text-gray-50'
              : 'text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
