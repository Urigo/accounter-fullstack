import { useMemo, type ReactElement } from 'react';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip.js';
import { cn } from '@/lib/utils.js';
import { t } from '../../../i18n/index.js';
import { ComboBox } from '../../common/inputs/combo-box.js';

export type CodeOption = { value: string; label: string; description?: string };

/** How one kind of entity code (IRS code, sort code) is named, shown and picked. */
export type CodeDisplay = {
  /** Singular, lower case: `IRS code`, `sort code`. */
  noun: string;
  /** Plural, for a branch that holds several. */
  plural: string;
  /** The label of a code: `name (code)`. */
  format: (code: number) => string;
  /** The codes that can be assigned, in the picker. */
  options: readonly CodeOption[];
  /** Describes a current code that isn't among `options`, in the picker. */
  describeUnlisted?: (code: number) => string;
};

/** What a row shows in a code slot while that code's layer is on. */
export type RowCode = { display: CodeDisplay } & (
  | {
      kind: 'leaf';
      /** The entity's code; null when it has none, undefined when the report doesn't know it. */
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
      /** How many leaves under the branch have no code. */
      missing: number;
    }
);

/**
 * A row's code. A leaf shows its entity's code, as a picker that saves straight to the entity when
 * it can be changed; a branch summarises the codes of the leaves under it, so a branch that mixes
 * codes (or holds leaves with none) stands out.
 */
export function RowCodeSlot({ code: rowCode }: { code: RowCode }): ReactElement | null {
  const { display } = rowCode;

  if (rowCode.kind === 'branch') {
    return <BranchCodes display={display} codes={rowCode.codes} missing={rowCode.missing} />;
  }

  const { code, onChange, isSaving } = rowCode;

  if (onChange) {
    return (
      <CodePicker display={display} code={code ?? null} onChange={onChange} disabled={isSaving} />
    );
  }

  if (code === undefined) return null;

  const label = code === null ? t('No {noun}', { noun: display.noun }) : display.format(code);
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

function CodePicker({
  display,
  code,
  onChange,
  disabled,
}: {
  display: CodeDisplay;
  code: number | null;
  onChange: (code: number) => void;
  disabled?: boolean;
}): ReactElement {
  const value = code === null ? null : String(code);

  // A current code that can't be picked (a summary IRS code, a sort code of another owner) stays
  // visible rather than blanking the picker.
  const options = useMemo(() => {
    if (value === null || display.options.some(option => option.value === value)) {
      return display.options as CodeOption[];
    }
    return [
      {
        value,
        label: display.format(Number(value)),
        description: display.describeUnlisted?.(Number(value)) ?? '',
      },
      ...display.options,
    ];
  }, [display, value]);

  return (
    <ComboBox
      data={options}
      value={value}
      // The API keeps a field that is sent empty, so a code can be changed here but not cleared.
      onChange={selected => {
        if (selected !== null && selected !== value) onChange(Number(selected));
      }}
      disabled={disabled}
      placeholder={t('Set {noun}', { noun: display.noun })}
      triggerProps={{
        className: cn(
          'h-7 min-w-0 px-2 text-xs font-normal border-transparent bg-transparent shadow-none hover:border-input',
          code === null && 'text-amber-700',
        ),
      }}
    />
  );
}

function BranchCodes({
  display,
  codes,
  missing,
}: {
  display: CodeDisplay;
  codes: readonly number[];
  missing: number;
}): ReactElement | null {
  if (codes.length === 0 && missing === 0) return null;

  const isUniform = codes.length === 1 && missing === 0;
  let text: string;
  if (isUniform) {
    text = display.format(codes[0]);
  } else if (codes.length === 0) {
    text = t('No {noun}', { noun: display.noun });
  } else {
    const count = t('{count} {noun}', {
      count: codes.length,
      noun: codes.length === 1 ? display.noun : display.plural,
    });
    text = missing > 0 ? t('{count} · {missing} missing', { count, missing }) : count;
  }

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            className={cn(
              'block truncate px-2 text-xs',
              isUniform ? 'text-muted-foreground' : 'text-amber-700',
            )}
          >
            {text}
          </span>
        </TooltipTrigger>
        <TooltipContent>
          {codes.map(code => (
            <div key={code}>{display.format(code)}</div>
          ))}
          {missing > 0 && (
            <div>
              {missing === 1
                ? t('1 entity has no {noun}', { noun: display.noun })
                : t('{count} entities have no {noun}', { count: missing, noun: display.noun })}
            </div>
          )}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
