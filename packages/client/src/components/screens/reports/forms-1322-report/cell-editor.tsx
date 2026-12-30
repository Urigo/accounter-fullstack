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
import { useReport1322Editing, type Report1322Editing } from './editing-context.js';
import { parseCellText, type CellKind } from './helpers.js';

/** A click target over the cell around it, which must be `relative`. Never printed */
function CellPopover({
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
const COMPUTED = 'COMPUTED';

function YesNoSelect({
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
}: CellProps & { editing: Report1322Editing; onDone: () => void }): ReactElement {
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
          inputMode={kind === 'RATIO' ? 'decimal' : 'numeric'}
          dir="ltr"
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
function TypedMark(): ReactElement {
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
  const editing = useReport1322Editing();
  return (
    <div
      data-testid={cell.cellId}
      className={cn('relative flex min-h-6 items-center justify-center px-1', className)}
    >
      {cell.value == null && cell.kind !== 'COUNT' ? (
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

type SaleProps = {
  saleId: string;
  security: string;
  withheld: boolean;
  foreignAsset: boolean;
  /** Which of the two answers were typed */
  typed: readonly string[];
};

/** Decides which form 1322 a sale goes on: both answers belong to the sale, not to one line of it */
function SaleForm({
  saleId,
  security,
  withheld,
  foreignAsset,
  typed,
  editing,
  onDone,
}: SaleProps & { editing: Report1322Editing; onDone: () => void }): ReactElement {
  const started = {
    withheld: typed.includes('withheld') ? String(withheld) : COMPUTED,
    foreignAsset: typed.includes('foreignAsset') ? String(foreignAsset) : COMPUTED,
  };
  const [draft, setDraft] = useState(started);
  const id = useId();
  const changed = (['withheld', 'foreignAsset'] as const).filter(
    field => draft[field] !== started[field],
  );

  const save = async () => {
    const saved = await editing.saveCells(
      changed.map(field => ({
        cellId: `sale:${saleId}:${field}`,
        value: draft[field] === COMPUTED ? null : draft[field],
      })),
    );
    if (saved) {
      onDone();
    }
  };

  return (
    <div className="space-y-3" data-testid="sale-form">
      <div>
        <p className="font-semibold">{t('Which form this sale goes on')}</p>
        <p className="text-xs text-muted-foreground" dir="auto">
          {security}
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-withheld`}>{t('Israeli tax was withheld on the sale')}</Label>
        <YesNoSelect
          id={`${id}-withheld`}
          value={draft.withheld}
          computed={t('By the rule of the year')}
          onChange={value => setDraft(previous => ({ ...previous, withheld: value }))}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-foreign`}>{t('The security is an asset abroad')}</Label>
        <YesNoSelect
          id={`${id}-foreign`}
          value={draft.foreignAsset}
          computed={t('By the rule of the year')}
          onChange={value => setDraft(previous => ({ ...previous, foreignAsset: value }))}
        />
      </div>
      <div className="flex justify-end">
        <Button
          type="button"
          size="sm"
          disabled={editing.saving || changed.length === 0}
          data-testid="sale-save"
          onClick={() => void save()}
        >
          {t('Save')}
        </Button>
      </div>
    </div>
  );
}

/** The security of a line, which opens the choice of the form its sale goes on */
export function SaleCell(sale: SaleProps): ReactElement {
  const editing = useReport1322Editing();
  return (
    <div data-testid={`sale:${sale.saleId}`} className="relative min-h-6 px-1 text-start">
      <bdi dir="auto" className="wrap-anywhere">
        {sale.security}
      </bdi>
      {sale.typed.length > 0 && <TypedMark />}
      {editing && (
        <CellPopover
          label={t('the form of the sale of {security}', { security: sale.security })}
          cellId={`sale:${sale.saleId}`}
        >
          {close => <SaleForm {...sale} editing={editing} onDone={close} />}
        </CellPopover>
      )}
    </div>
  );
}
