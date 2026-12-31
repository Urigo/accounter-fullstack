import { useState, type ReactElement, type ReactNode } from 'react';
import type { Report1344CellInput } from '../../../../gql/schema-types.js';
import { t } from '../../../../i18n/index.js';
import { Button } from '../../../ui/button.js';
import { Input } from '../../../ui/input.js';
import { Label } from '../../../ui/label.js';
import { Popover, PopoverContent, PopoverTrigger } from '../../../ui/popover.js';
import { formatFormAmount } from '../tax-form-print-kit/index.js';
import { parseLossAmount } from './helpers.js';

/** Longest text the server stores for the other loss */
const MAX_DETAILS_LENGTH = 200;

/** What the page lets a person change on the form; a sheet without it is read-only */
export type Form1344Editing = {
  saving: boolean;
  /** Both resolve to whether it saved */
  saveCell: (cell: Report1344CellInput) => Promise<boolean>;
  saveDetails: (details: string | null) => Promise<boolean>;
};

export type EditableCell = {
  amount?: number | null;
  computedAmount?: number | null;
  suggestedAmount?: number | null;
  suggestedFrom?: string | null;
  source: string;
};

/** A click target over a whole cell, which opens a small form; never printed */
function CellPopover({
  label,
  title,
  children,
}: {
  label: string;
  title: string;
  children: (close: () => void) => ReactNode;
}): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={t('Edit {label}', { label })}
          title={title}
          data-testid="cell-edit"
          className="absolute inset-0 cursor-pointer hover:bg-blue-500/10 focus-visible:outline-2 focus-visible:outline-blue-500 print:hidden"
        />
      </PopoverTrigger>
      <PopoverContent align="center" className="w-80">
        {open && children(() => setOpen(false))}
      </PopoverContent>
    </Popover>
  );
}

function EditorActions({
  saving,
  onCancel,
  onSave,
  children,
}: {
  saving: boolean;
  onCancel: () => void;
  onSave: () => void;
  children?: ReactNode;
}): ReactElement {
  return (
    <div className="flex flex-wrap justify-end gap-2">
      {children}
      <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={onCancel}>
        {t('Cancel')}
      </Button>
      <Button type="button" size="sm" disabled={saving} onClick={onSave}>
        {t('Save')}
      </Button>
    </div>
  );
}

function AmountForm({
  id,
  label,
  cell,
  saving,
  onSave,
  onClose,
}: {
  id: string;
  label: string;
  cell: EditableCell;
  saving: boolean;
  /** null clears the typed amount */
  onSave: (amount: number | null) => Promise<boolean>;
  onClose: () => void;
}): ReactElement {
  // null until the person changes the amount
  const [typedDraft, setTypedDraft] = useState<string | null>(null);
  const draft = typedDraft ?? (cell.amount == null ? '' : String(cell.amount));
  const [invalid, setInvalid] = useState(false);
  const { computedAmount, suggestedAmount, suggestedFrom } = cell;

  const save = async (amount: number | null) => {
    if (await onSave(amount)) {
      onClose();
    }
  };
  const submit = () => {
    // Saving a computed amount nobody changed would freeze it: later corrections in the books would
    // no longer reach the form. Typing the same amount is a choice, and is saved.
    if (typedDraft === null && cell.source === 'COMPUTED') {
      onClose();
      return;
    }
    const amount = parseLossAmount(draft);
    setInvalid(amount === null);
    if (amount !== null) {
      void save(amount);
    }
  };

  return (
    <div className="space-y-3" data-testid="amount-form">
      <div>
        <Label htmlFor={id} dir="auto" className="font-semibold">
          {label}
        </Label>
        <p className="mt-1 text-xs text-muted-foreground">
          {computedAmount == null
            ? t('Nothing is computed for this cell.')
            : t('Computed: {value}', { value: formatFormAmount(computedAmount) })}
        </p>
      </div>
      {suggestedAmount != null && (
        <div className="flex items-center justify-between gap-2 text-xs">
          <span>
            {suggestedFrom === 'FORM_1344'
              ? t("Last year's form 1344 carries {amount} forward.", {
                  amount: formatFormAmount(suggestedAmount),
                })
              : t("Last year's form 1214 carried {amount} forward.", {
                  amount: formatFormAmount(suggestedAmount),
                })}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setTypedDraft(String(suggestedAmount))}
          >
            {t('Use this amount')}
          </Button>
        </div>
      )}
      <Input
        id={id}
        dir="ltr"
        inputMode="numeric"
        value={draft}
        aria-invalid={invalid}
        onChange={event => setTypedDraft(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !saving) {
            submit();
          }
        }}
      />
      {invalid && (
        <p role="alert" className="text-xs text-red-600">
          {t('Enter the loss as a positive amount, like 1234')}
        </p>
      )}
      <EditorActions saving={saving} onCancel={onClose} onSave={submit}>
        {cell.source === 'MANUAL' && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={saving}
            onClick={() => void save(null)}
          >
            {t('Clear typed amount')}
          </Button>
        )}
      </EditorActions>
    </div>
  );
}

/** The mark of a typed amount, and the click target that opens the cell's editor. Screen only */
export function AmountCellMarker({
  id,
  label,
  cell,
  target,
  editing,
}: {
  id: string;
  label: string;
  cell: EditableCell;
  target: Pick<Report1344CellInput, 'column' | 'row'>;
  editing?: Form1344Editing;
}): ReactElement {
  const typed = cell.source === 'MANUAL';
  const typedNote = typed ? t('Typed by hand') : null;
  return (
    <>
      {typed && (
        <span
          data-testid="typed-mark"
          title={t('Typed by hand')}
          className="absolute end-1 top-1 size-1.5 rounded-full bg-amber-500 print:hidden"
        />
      )}
      {editing && (
        <CellPopover label={label} title={typedNote ?? t('Click to type an amount')}>
          {close => (
            <AmountForm
              id={id}
              label={label}
              cell={cell}
              saving={editing.saving}
              onSave={amount => editing.saveCell({ ...target, amount })}
              onClose={close}
            />
          )}
        </CellPopover>
      )}
    </>
  );
}

function DetailsForm({
  details,
  editing,
  onClose,
}: {
  details: string | null;
  editing: Form1344Editing;
  onClose: () => void;
}): ReactElement {
  const [draft, setDraft] = useState(details ?? '');
  const submit = async () => {
    if (await editing.saveDetails(draft.trim() || null)) {
      onClose();
    }
  };
  return (
    <div className="space-y-3" data-testid="details-form">
      <Label htmlFor="other-loss-details" className="font-semibold">
        {t('What the other loss is')}
      </Label>
      <Input
        id="other-loss-details"
        dir="auto"
        maxLength={MAX_DETAILS_LENGTH}
        value={draft}
        onChange={event => setDraft(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !editing.saving) {
            void submit();
          }
        }}
      />
      <EditorActions saving={editing.saving} onCancel={onClose} onSave={() => void submit()} />
    </div>
  );
}

/** The click target over the heading of the other losses, to say what they are. Screen only */
export function DetailsMarker({
  details,
  editing,
}: {
  details: string | null;
  editing: Form1344Editing;
}): ReactElement {
  return (
    <CellPopover
      label={t('What the other loss is')}
      title={t('Click to say what the other loss is')}
    >
      {close => <DetailsForm details={details} editing={editing} onClose={close} />}
    </CellPopover>
  );
}
