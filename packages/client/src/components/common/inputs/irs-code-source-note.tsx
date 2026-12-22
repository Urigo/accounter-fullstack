import { type ReactElement } from 'react';
import { formatIrsCode, getIrsCodeSource } from '../../../helpers/irs-codes.js';
import { Button } from '../../ui/button.js';
import { FormDescription } from '../../ui/form.js';
import type { SortCode } from './sort-code-select.js';

function sortCodeLabel(sortCode: Pick<SortCode, 'key' | 'name'>): string {
  return sortCode.name ? `${sortCode.name} (${sortCode.key})` : String(sortCode.key);
}

/**
 * Says where a tax category's or a business's IRS code comes from. Most leave it empty and follow
 * their sort code's default IRS code; only a few should override it. Renders inside a `FormItem`,
 * below the IRS code field.
 */
export function IrsCodeSourceNote({
  irsCode,
  sortCode,
  onUseDefault,
}: {
  /** The entity's own IRS code, as the form holds it. */
  irsCode: number | string | null | undefined;
  /** The entity's sort code, when it has one and it is known. */
  sortCode: Pick<SortCode, 'key' | 'name' | 'defaultIrsCode'> | null | undefined;
  /** Clears the entity's own IRS code, so it follows the sort code's default. */
  onUseDefault?: () => void;
}): ReactElement | null {
  const defaultIrsCode = sortCode?.defaultIrsCode ?? null;
  const source = getIrsCodeSource(irsCode, defaultIrsCode);
  if (!sortCode || source === 'none') {
    return null;
  }
  if (source === 'derived') {
    return (
      <FormDescription data-testid="irs-code-source" data-source={source}>
        Derived from sort code {sortCodeLabel(sortCode)}: {formatIrsCode(defaultIrsCode!)}
      </FormDescription>
    );
  }
  if (source === 'override' && defaultIrsCode == null) {
    return null;
  }
  const redundant = source === 'redundant';
  return (
    <div
      data-testid="irs-code-source"
      data-source={source}
      className={`flex flex-wrap items-center gap-x-2 text-sm ${
        redundant ? 'text-amber-700 dark:text-amber-400' : 'text-gray-500 dark:text-gray-400'
      }`}
    >
      <span>
        {redundant
          ? `Redundant override: sort code ${sortCodeLabel(sortCode)} already defaults to this IRS code. Clear it to follow the sort code.`
          : `Overrides the default of sort code ${sortCodeLabel(sortCode)}: ${formatIrsCode(defaultIrsCode!)}`}
      </span>
      {onUseDefault && (
        <Button
          type="button"
          variant="link"
          size="sm"
          className="h-auto p-0 text-inherit underline"
          onClick={onUseDefault}
        >
          {redundant ? 'Clear override' : "Use the sort code's default"}
        </Button>
      )}
    </div>
  );
}
