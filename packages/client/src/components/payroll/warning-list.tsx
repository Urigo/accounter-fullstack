import type { ComponentProps, ReactElement } from 'react';
import { AlertTriangle } from 'lucide-react';
import { serverText } from '../../i18n/server-text.js';
import { cn } from '../../lib/utils.js';

type Props = Omit<ComponentProps<'ul'>, 'children'> & { warnings: readonly string[] };

/** What the server warns of about a payslip or a form; nothing when there is nothing to say. */
export function WarningList({ warnings, className, ...props }: Props): ReactElement | null {
  if (warnings.length === 0) {
    return null;
  }
  return (
    <ul
      className={cn(
        'flex flex-col gap-1 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900',
        className,
      )}
      {...props}
    >
      {warnings.map(warning => (
        <li key={warning} className="flex items-start gap-2">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>
            {/* A browser may break a month (2026-11) after its hyphen, which is hard to read in Hebrew */}
            {serverText(warning)
              .split(/(\d{4}-\d{2})/)
              .map((part, index) =>
                index % 2 === 1 ? (
                  <span key={index} className="whitespace-nowrap">
                    {part}
                  </span>
                ) : (
                  part
                ),
              )}
          </span>
        </li>
      ))}
    </ul>
  );
}
