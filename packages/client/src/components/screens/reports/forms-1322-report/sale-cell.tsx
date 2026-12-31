import { useId, useState, type ReactElement } from 'react';
import { t } from '../../../../i18n/index.js';
import { Button } from '../../../ui/button.js';
import { Label } from '../../../ui/label.js';
import { CellPopover, COMPUTED, TypedMark, YesNoSelect } from '../typed-form/cell-editor.js';
import { useFormEditing, type FormEditing } from '../typed-form/editing-context.js';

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
}: SaleProps & { editing: FormEditing; onDone: () => void }): ReactElement {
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
  const editing = useFormEditing();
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
