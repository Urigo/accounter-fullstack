import { useId, useState, type ReactElement, type ReactNode } from 'react';
import { t } from '../../../../i18n/index.js';
import { cn } from '../../../../lib/utils.js';
import { Button } from '../../../ui/button.js';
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
import { parseCellText, type CellKind } from './cell-text.js';
import { useFormEditing, type FormEditing } from './editing-context.js';

/** A click target over the cell around it, which must be `relative`. Never printed */
export function CellPopover({
  label,
  cellId,
  children,
}: {
  label: string;
  cellId: string;
  children: (close: () => void) => ReactNode;
}): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={t('Edit {label}', { label })}
          title={t('Click to type a value')}
          data-testid="cell-edit"
          data-cell={cellId}
          className="absolute inset-0 cursor-pointer rounded-sm hover:bg-blue-500/10 focus-visible:outline-2 focus-visible:outline-blue-500 print:hidden"
        />
      </PopoverTrigger>
      <PopoverContent align="center" className="w-80">
        {open && children(() => setOpen(false))}
      </PopoverContent>
    </Popover>
  );
}

/** The choice that leaves an answer to the computation: an option's value cannot be empty */
export const COMPUTED = 'COMPUTED';

export function YesNoSelect({
  id,
  value,
  onChange,
  computed,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** The caption of a third choice, which leaves the answer to the computation */
  computed?: string;
}): ReactElement {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {computed && <SelectItem value={COMPUTED}>{computed}</SelectItem>}
        <SelectItem value="true">{t('Yes')}</SelectItem>
        <SelectItem value="false">{t('No')}</SelectItem>
      </SelectContent>
    </Select>
  );
}

function CellForm({
  cellId,
  kind,
  label,
  value,
  typed,
  editing,
  onDone,
}: CellProps & { editing: FormEditing; onDone: () => void }): ReactElement {
  const [draft, setDraft] = useState(value == null ? '' : String(value));
  const [error, setError] = useState<string | null>(null);
  const id = useId();

  const save = async (next: string | null) => {
    if (await editing.saveCells([{ cellId, value: next }])) {
      onDone();
    }
  };
  const submit = () => {
    const parsed = parseCellText(kind, draft);
    if ('error' in parsed) {
      setError(parsed.error);
      return;
    }
    setError(null);
    void save(parsed.value);
  };

  return (
    <form
      className="space-y-3"
      data-testid="cell-form"
      onSubmit={event => {
        event.preventDefault();
        submit();
      }}
    >
      <Label htmlFor={id} className="font-semibold">
        {label}
      </Label>
      {kind === 'BOOLEAN' ? (
        <YesNoSelect id={id} value={draft} onChange={setDraft} />
      ) : (
        <Input
          id={id}
          type={kind === 'DATE' ? 'date' : 'text'}
          inputMode={kind === 'TEXT' ? 'text' : kind === 'RATIO' ? 'decimal' : 'numeric'}
          dir={kind === 'TEXT' ? 'auto' : 'ltr'}
          value={draft}
          onChange={event => setDraft(event.target.value)}
        />
      )}
      {error && (
        <p role="alert" className="text-xs text-red-600" data-testid="cell-error">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {typed && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={editing.saving}
            data-testid="cell-clear"
            onClick={() => void save(null)}
          >
            {t('Use the computed value')}
          </Button>
        )}
        <Button type="submit" size="sm" disabled={editing.saving} data-testid="cell-save">
          {t('Save')}
        </Button>
      </div>
    </form>
  );
}

/** The dot of a cell whose value a person typed. Never printed */
export function TypedMark(): ReactElement {
  return (
    <span
      data-testid="typed-mark"
      title={t('Typed by hand, not computed')}
      className="absolute end-0.5 top-0.5 size-1.5 rounded-full bg-amber-500 print:hidden"
    />
  );
}

type CellProps = {
  cellId: string;
  kind: CellKind;
  /** The cell's name in the interface language, for the form that opens over it */
  label: string;
  value: string | number | boolean | null | undefined;
  /** Whether the value was typed rather than computed */
  typed: boolean;
  /** Whether the form may leave the cell empty: no question mark is shown for it then */
  optional?: boolean;
};

/**
 * A cell of the printed forms that a person may type over: its content, a dot when the value was
 * typed, and, while the forms can be edited, a click target that opens a small form. A value that
 * could not be worked out shows as a question mark on screen and prints as an empty cell.
 */
export function EditableCell({
  children,
  className,
  ...cell
}: CellProps & { children: ReactNode; className?: string }): ReactElement {
  const editing = useFormEditing();
  return (
    <div
      data-testid={cell.cellId}
      className={cn('relative flex min-h-6 items-center justify-center px-1', className)}
    >
      {cell.value == null && cell.kind !== 'COUNT' && !cell.optional ? (
        <span className="font-bold text-amber-600 print:hidden" title={t('Not known: type it')}>
          ?
        </span>
      ) : (
        children
      )}
      {cell.typed && <TypedMark />}
      {editing && (
        <CellPopover label={cell.label} cellId={cell.cellId}>
          {close => <CellForm {...cell} editing={editing} onDone={close} />}
        </CellPopover>
      )}
    </div>
  );
}
