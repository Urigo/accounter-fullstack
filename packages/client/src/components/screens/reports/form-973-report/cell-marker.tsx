import { useState, type ReactElement } from 'react';
import { t } from '../../../../i18n/index.js';
import { serverText } from '../../../../i18n/server-text.js';
import { cn } from '../../../../lib/utils.js';
import { Button } from '../../../ui/button.js';
import { Checkbox } from '../../../ui/checkbox.js';
import { Input } from '../../../ui/input.js';
import { Label } from '../../../ui/label.js';
import { Popover, PopoverContent, PopoverTrigger } from '../../../ui/popover.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../ui/select.js';
import { useForm973Editing, type Form973Editing } from './editing-context.js';
import {
  displayValue,
  isCellEditable,
  overrideDraftFor,
  overrideRangeOf,
  parseOverrideDraft,
  sourceNote,
  withoutOverride,
  withOverride,
  type CellIssue,
  type CellOverrideValue,
  type CellView,
} from './helpers.js';

type OverrideFormProps = {
  cell: CellView;
  /** The override saved for the cell, if any */
  saved?: CellOverrideValue;
  saving: boolean;
  onSave: (value: { numberValue: number } | { textValue: string }) => void;
  onClear: () => void;
  onCancel: () => void;
};

/**
 * The small form to set, change or clear the override of one cell: an input suited to the cell's
 * kind, started from the saved override or from what the form shows now. Validation messages come
 * from `parseOverrideDraft`.
 */
export function OverrideForm({
  cell,
  saved,
  saving,
  onSave,
  onClear,
  onCancel,
}: OverrideFormProps): ReactElement {
  const [draft, setDraft] = useState(() => overrideDraftFor(cell, saved));
  const [error, setError] = useState<string | null>(null);
  const hasComputed = cell.computedNumberValue !== null || cell.computedTextValue !== null;

  const submit = () => {
    const result = parseOverrideDraft(cell.kind, draft, {
      options: cell.options,
      range: overrideRangeOf(cell.cellId),
    });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    onSave(result.value);
  };

  const inputId = `override-${cell.cellId}`;
  let input: ReactElement;
  switch (cell.kind) {
    case 'CHECKBOX': {
      input = (
        <div className="flex items-center gap-2">
          <Checkbox
            id={inputId}
            checked={draft === 'true'}
            onCheckedChange={checked => setDraft(checked === true ? 'true' : 'false')}
          />
          <Label htmlFor={inputId}>{t('Ticked')}</Label>
        </div>
      );
      break;
    }
    case 'CHOICE': {
      input = (
        <Select value={draft} onValueChange={setDraft}>
          <SelectTrigger id={inputId}>
            <SelectValue placeholder={t('Choose')} />
          </SelectTrigger>
          <SelectContent>
            {cell.options.map(option => (
              <SelectItem key={option} value={option}>
                {option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
      break;
    }
    default: {
      // a number cell that may print a text instead (Part B's "מעל 75"): a number, or one of them
      const textOptions =
        (cell.kind === 'NUMBER' || cell.kind === 'PERCENT') && cell.options.length > 0
          ? cell.options
          : null;
      const printsText = textOptions?.includes(draft.trim()) ?? false;
      input = (
        <div className="space-y-2">
          {textOptions && (
            <div
              role="radiogroup"
              aria-label={t('Value type')}
              data-testid="override-value-type"
              className="inline-flex rounded-lg bg-gray-100 p-1 "
            >
              {[
                { label: t('Number'), value: null },
                ...textOptions.map(o => ({ label: o, value: o })),
              ].map(option => {
                const active = option.value === null ? !printsText : draft.trim() === option.value;
                return (
                  <button
                    key={option.label}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    dir="auto"
                    onClick={() => setDraft(option.value ?? '')}
                    className={cn(
                      'rounded-md px-3 py-1 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring',
                      active
                        ? 'bg-white text-gray-950 shadow-sm '
                        : 'text-gray-500 hover:text-gray-900 ',
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          )}
          {!printsText && (
            <Input
              id={inputId}
              type={cell.kind === 'DATE' ? 'date' : 'text'}
              inputMode={cell.kind === 'NUMBER' || cell.kind === 'PERCENT' ? 'decimal' : undefined}
              dir={cell.kind === 'TEXT' ? 'auto' : 'ltr'}
              value={draft}
              onChange={event => setDraft(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter') {
                  submit();
                }
              }}
            />
          )}
        </div>
      );
    }
  }

  return (
    <div className="space-y-3" data-testid="override-form">
      <div>
        <Label htmlFor={inputId} dir="auto" className="font-semibold">
          {cell.label}
        </Label>
        <p className="mt-1 text-xs text-muted-foreground">
          {hasComputed
            ? t('Computed: {value}', {
                value: displayValue({
                  ...cell,
                  numberValue: cell.computedNumberValue,
                  textValue: cell.computedTextValue,
                }),
              })
            : t('Nothing is computed for this cell.')}
        </p>
      </div>
      {input}
      {error && (
        <p role="alert" className="text-xs text-red-600" data-testid="override-error">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {saved && (
          <Button type="button" variant="outline" size="sm" disabled={saving} onClick={onClear}>
            {t('Clear override')}
          </Button>
        )}
        <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={onCancel}>
          {t('Cancel')}
        </Button>
        <Button type="button" size="sm" disabled={saving} onClick={submit}>
          {t('Save override')}
        </Button>
      </div>
    </div>
  );
}

/** The report's findings about one cell, for its popover */
function CellIssues({ issues }: { issues: readonly CellIssue[] }): ReactElement | null {
  if (issues.length === 0) {
    return null;
  }
  return (
    <ul data-testid="cell-issues" className="space-y-1 text-xs text-red-700">
      {issues.map(issue => (
        <li key={issue.id}>
          <span className="font-semibold">{issue.severity}</span> {serverText(issue.message)}
        </li>
      ))}
    </ul>
  );
}

function OverridePopover({
  cell,
  editing,
  note,
}: {
  cell: CellView;
  editing: Form973Editing;
  note: string | null;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const saved = editing.overrides.find(override => override.cellId === cell.cellId);

  const save = async (next: CellOverrideValue[], what: string) => {
    if (await editing.saveOverrides(next, what)) {
      setOpen(false);
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={t('Edit {label}', { label: cell.label })}
          title={note ?? t('Click to override the value')}
          data-testid="cell-edit"
          className="absolute inset-0 cursor-pointer rounded-sm hover:bg-blue-500/10 focus-visible:outline-2 focus-visible:outline-blue-500"
        />
      </PopoverTrigger>
      <PopoverContent align="center" className="w-80">
        <CellIssues issues={cell.issues} />
        {open && (
          <OverrideForm
            cell={cell}
            saved={saved}
            saving={editing.saving}
            onSave={value =>
              save(
                withOverride(editing.overrides, { cellId: cell.cellId, ...value }),
                t('override of {label}', { label: cell.label }),
              )
            }
            onClear={() =>
              save(
                withoutOverride(editing.overrides, cell.cellId),
                t('cleared override of {label}', { label: cell.label }),
              )
            }
            onCancel={() => setOpen(false)}
          />
        )}
      </PopoverContent>
    </Popover>
  );
}

/**
 * The on-screen marking of a cell: a dot when its value is not computed (an override or a profile
 * answer, with a tooltip saying which), and, when the page offers editing, a click target over the
 * whole cell that opens the override form. The cell around it must be a positioning context
 * (`relative`). Never printed: pass it as the `marker` of a kit cell, or inside a `print:hidden`
 * wrapper.
 */
export function CellMarker({
  cell,
  locked = false,
}: {
  cell: CellView;
  /** The cell cannot be overridden here (a crossed-out cell that holds nothing) */
  locked?: boolean;
}): ReactElement | null {
  const editing = useForm973Editing();
  const note = sourceNote(cell);
  const editable = editing !== null && !locked && isCellEditable(cell);
  const hasIssues = cell.issues.length > 0;
  if (note === null && !editable && !hasIssues) {
    return null;
  }
  const issueNote = cell.issues.map(issue => serverText(issue.message)).join('\n');
  // with an edit target over the cell the marks sit under it and cannot be hovered: its tooltip
  // carries what they say. Without one the marks take the pointer themselves.
  const hover = editable ? 'pointer-events-none' : 'pointer-events-auto size-2.5';
  return (
    <>
      {hasIssues && (
        <span
          data-testid="cell-issue-mark"
          title={issueNote}
          className={cn('absolute start-0.5 top-0.5 size-1.5 rounded-full bg-red-600', hover)}
        />
      )}
      {note !== null && (
        <span
          data-testid="cell-source-mark"
          data-source={cell.source}
          title={note}
          className={cn(
            'absolute end-0.5 top-0.5 size-1.5 rounded-full',
            hover,
            cell.source === 'OVERRIDE' ? 'bg-amber-500' : 'bg-blue-500',
          )}
        />
      )}
      {editable && (
        <OverridePopover
          cell={cell}
          editing={editing}
          note={[note, issueNote || null].filter(part => part !== null).join('\n') || null}
        />
      )}
    </>
  );
}
