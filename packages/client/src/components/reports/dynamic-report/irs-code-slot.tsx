import type { ReactElement } from 'react';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip.js';
import { cn } from '@/lib/utils.js';
import { formatIrsCode } from '../../../helpers/irs-codes.js';
import { IrsCodeSelect } from '../../common/inputs/irs-code-select.js';

/** What a row shows in its IRS code slot while the IRS codes layer is on. */
export type RowIrsCode =
  | {
      kind: 'leaf';
      /** The entity's IRS code; null when it has none, undefined when the report doesn't know it. */
      code: number | null | undefined;
      /** Saves a new code on the entity. Without it the code is read-only. */
      onChange?: (code: number) => void;
      /** A save of this row's code is in flight. */
      isSaving?: boolean;
    }
  | {
      kind: 'branch';
      /** The distinct codes of the leaves under the branch, sorted. */
      codes: readonly number[];
      /** How many leaves under the branch have no IRS code. */
      missing: number;
    };

/**
 * The IRS code of a row. A leaf shows its entity's code, as a picker that saves straight to the
 * entity when it can be changed; a branch summarises the codes of the leaves under it, so a branch
 * that mixes codes (or holds leaves with none) stands out.
 */
export function RowIrsCodeSlot({ irsCode }: { irsCode: RowIrsCode }): ReactElement | null {
  if (irsCode.kind === 'branch') {
    return <BranchIrsCodes codes={irsCode.codes} missing={irsCode.missing} />;
  }

  const { code, onChange, isSaving } = irsCode;

  if (onChange) {
    return (
      <IrsCodeSelect
        value={code}
        // The API keeps a field that is sent empty, so a code can be changed here but not cleared.
        clearable={false}
        onChange={next => {
          if (next !== null && next !== code) onChange(next);
        }}
        disabled={isSaving}
        placeholder="Set IRS code"
        triggerClassName={cn(
          'h-7 min-w-0 px-2 text-xs font-normal border-transparent bg-transparent shadow-none hover:border-input',
          code == null && 'text-amber-700',
        )}
      />
    );
  }

  if (code === undefined) return null;

  const label = code === null ? 'No IRS code' : formatIrsCode(code);
  return (
    <span
      className={cn(
        'block truncate px-2 text-xs',
        code === null ? 'text-amber-700' : 'text-muted-foreground',
      )}
      title={label}
    >
      {label}
    </span>
  );
}

function BranchIrsCodes({
  codes,
  missing,
}: {
  codes: readonly number[];
  missing: number;
}): ReactElement | null {
  if (codes.length === 0 && missing === 0) return null;

  let text: string;
  if (codes.length === 1 && missing === 0) {
    text = formatIrsCode(codes[0]);
  } else if (codes.length === 0) {
    text = 'No IRS code';
  } else {
    text = `${codes.length} IRS code${codes.length === 1 ? '' : 's'}${missing > 0 ? ` · ${missing} missing` : ''}`;
  }
  const isUniform = codes.length === 1 && missing === 0;

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            className={cn(
              'block truncate px-2 text-xs',
              isUniform ? 'text-muted-foreground' : 'text-amber-700',
            )}
            data-irs-branch-summary
          >
            {text}
          </span>
        </TooltipTrigger>
        <TooltipContent>
          {codes.map(code => (
            <div key={code}>{formatIrsCode(code)}</div>
          ))}
          {missing > 0 && (
            <div>
              {missing} {missing === 1 ? 'entity has' : 'entities have'} no IRS code
            </div>
          )}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
