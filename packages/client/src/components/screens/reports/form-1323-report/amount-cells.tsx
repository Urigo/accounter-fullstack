import { createContext, useContext, useId, useState, type ReactElement } from 'react';
import { t } from '../../../../i18n/index.js';
import { cn } from '../../../../lib/utils.js';
import { SelectWithSearch } from '../../../common/inputs/select-with-search.js';
import { Button } from '../../../ui/button.js';
import { Input } from '../../../ui/input.js';
import { Label } from '../../../ui/label.js';
import { formatFormAmount } from '../tax-form-print-kit/index.js';
import { CellPopover, EditableCell, TypedMark } from '../typed-form/cell-editor.js';
import { parseCellText } from '../typed-form/cell-text.js';
import { useFormEditing, type FormEditing } from '../typed-form/editing-context.js';
import { COUNTRIES_ABROAD, countryName, printedCountryName, UNKNOWN_COUNTRY } from './countries.js';

/** The cells of form 1323: an amount, one that earlier years add to, and an income by country */

export type FormAmount = {
  readonly field: string;
  readonly amount: number | null | undefined;
  readonly typed: boolean;
  readonly carried: number | null | undefined;
  readonly countries: readonly {
    readonly country: string | null | undefined;
    readonly cellId: string;
    readonly amount: number;
    readonly typed: boolean;
  }[];
};

/** The amounts of the form shown, by field */
export const FormAmountsContext = createContext<ReadonlyMap<string, FormAmount>>(new Map());

/** An amount of the form. One the form does not have is empty */
export function useFormAmount(field: string): FormAmount {
  const amounts = useContext(FormAmountsContext);
  return amounts.get(field) ?? { field, amount: null, typed: false, carried: null, countries: [] };
}

const Shekels = ({ amount }: { amount: number | null | undefined }) =>
  amount == null ? null : <span dir="ltr">{formatFormAmount(amount)}</span>;

/** An amount a person may type over */
export function AmountCell({ field, label }: { field: string; label: string }): ReactElement {
  const { amount, typed } = useFormAmount(field);
  return (
    <EditableCell
      cellId={`amount:${field}`}
      kind="AMOUNT"
      label={label}
      value={amount}
      typed={typed}
      optional
    >
      <Shekels amount={amount} />
    </EditableCell>
  );
}

type Part = {
  cellId: string;
  label: string;
  /** What the cell holds now; empty for nothing */
  value: string;
};

/**
 * Types several amounts at once. Only what changed is sent, and an amount that is cleared goes
 * back to what is computed. With `addCountry`, a country can be added to the list.
 */
function PartsForm({
  title,
  hint,
  parts,
  addCountry,
  editing,
  onDone,
}: {
  title: string;
  hint: string;
  parts: readonly Part[];
  /** The cell of a country's part, for a list that countries can be added to */
  addCountry?: (country: string) => string;
  editing: FormEditing;
  onDone: () => void;
}): ReactElement {
  const [added, setAdded] = useState<Part[]>([]);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [error, setError] = useState<{ cellId: string; message: string } | null>(null);
  const [search, setSearch] = useState<string | null>(null);
  const id = useId();
  const shown = [...parts, ...added];
  const changed = shown.filter(({ cellId, value }) => (texts[cellId] ?? value).trim() !== value);

  const save = async () => {
    const cells: { cellId: string; value: string | null }[] = [];
    for (const { cellId } of changed) {
      const text = (texts[cellId] ?? '').trim();
      const parsed = text === '' ? { value: null } : parseCellText('AMOUNT', text);
      if ('error' in parsed) {
        setError({ cellId, message: parsed.error });
        return;
      }
      cells.push({ cellId, value: parsed.value });
    }
    setError(null);
    if (await editing.saveCells(cells)) {
      onDone();
    }
  };

  return (
    <form
      className="space-y-3"
      data-testid="parts-form"
      onSubmit={event => {
        event.preventDefault();
        void save();
      }}
    >
      <div>
        <p className="font-semibold">{title}</p>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      {shown.map(({ cellId, label, value }) => (
        <div key={cellId} className="space-y-1">
          <Label htmlFor={`${id}-${cellId}`}>{label}</Label>
          <Input
            id={`${id}-${cellId}`}
            inputMode="numeric"
            dir="ltr"
            data-part={cellId}
            value={texts[cellId] ?? value}
            onChange={event =>
              setTexts(previous => ({ ...previous, [cellId]: event.target.value }))
            }
          />
          {error?.cellId === cellId && (
            <p role="alert" className="text-xs text-red-600" data-testid="cell-error">
              {error.message}
            </p>
          )}
        </div>
      ))}
      {addCountry && (
        <div className="space-y-1" data-testid="add-country">
          <p className="text-sm font-medium">{t('Add a country')}</p>
          <SelectWithSearch
            options={countryOptions(addCountry, shown)}
            value={null}
            onChange={country => {
              if (country) {
                setAdded(previous => [
                  ...previous,
                  { cellId: addCountry(country), label: partName(country), value: '' },
                ]);
                setSearch(null);
              }
            }}
            search={search}
            onSearchChange={setSearch}
            placeholder={t('Search a country...')}
            empty={t('No country found')}
          />
        </div>
      )}
      <div className="flex justify-end">
        <Button
          type="submit"
          size="sm"
          disabled={editing.saving || changed.length === 0}
          data-testid="parts-save"
        >
          {t('Save')}
        </Button>
      </div>
    </form>
  );
}

const partName = (country: string | null | undefined) =>
  country == null || country === UNKNOWN_COUNTRY ? t('Country not known') : countryName(country);

function countryOptions(cellIdOf: (country: string) => string, shown: readonly Part[]) {
  const taken = new Set(shown.map(({ cellId }) => cellId));
  return [...COUNTRIES_ABROAD, UNKNOWN_COUNTRY]
    .filter(country => !taken.has(cellIdOf(country)))
    .map(country => ({ value: country, label: partName(country) }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** An amount that earlier years can add to: unused foreign tax credit, or a capital loss */
export function CarriedAmountCell({
  field,
  label,
  carriedLabel,
}: {
  field: string;
  label: string;
  /** What earlier years add */
  carriedLabel: string;
}): ReactElement {
  const { amount, typed, carried } = useFormAmount(field);
  const editing = useFormEditing();
  const cellId = `amount:${field}`;
  return (
    <div data-testid={cellId} className="relative flex min-h-6 items-center justify-center px-1">
      <Shekels amount={amount} />
      {(typed || carried != null) && <TypedMark />}
      {editing && (
        <CellPopover label={label} cellId={cellId}>
          {close => (
            <PartsForm
              title={label}
              hint={t('An empty amount goes back to the computed one.')}
              parts={[
                {
                  cellId: `carried:${field}`,
                  label: carriedLabel,
                  value: carried == null ? '' : String(carried),
                },
                {
                  cellId,
                  label: t('The whole amount, instead of the computed one'),
                  value: typed && amount != null ? String(amount) : '',
                },
              ]}
              editing={editing}
              onDone={close}
            />
          )}
        </CellPopover>
      )}
    </div>
  );
}

/** An income the form states by country: its amount, which opens the amounts of the countries */
export function CountryAmountCell({
  field,
  label,
}: {
  field: string;
  label: string;
}): ReactElement {
  const { amount, typed, countries } = useFormAmount(field);
  const editing = useFormEditing();
  const cellId = `country:${field}`;
  return (
    <div data-testid={cellId} className="relative flex min-h-6 items-center justify-center px-1">
      <Shekels amount={amount} />
      {typed && <TypedMark />}
      {editing && (
        <CellPopover label={label} cellId={cellId}>
          {close => (
            <PartsForm
              title={label}
              hint={t(
                'The amount from each country. An empty amount goes back to the computed one.',
              )}
              parts={countries.map(part => ({
                cellId: part.cellId,
                label: partName(part.country),
                value: String(part.amount),
              }))}
              addCountry={country => `${cellId}:${country}`}
              editing={editing}
              onDone={close}
            />
          )}
        </CellPopover>
      )}
    </div>
  );
}

/** The countries that have a part in an amount, as the form prints them */
export const printedCountries = ({ countries }: FormAmount) =>
  countries
    .filter(({ amount }) => amount > 0)
    .map(({ country, amount }) => ({
      name: country == null ? 'לא ידועה' : printedCountryName(country),
      amount,
    }));

/** The country beside an income. More than one is listed on the attached page */
export function CountryNames({
  field,
  className,
}: {
  field: string;
  className?: string;
}): ReactElement {
  const countries = printedCountries(useFormAmount(field));
  return (
    <span
      data-testid={`countries:${field}`}
      className={cn('block min-h-4 border-b border-gray-900 text-center text-[7.5pt]', className)}
    >
      {countries.length > 1 ? 'ראו פירוט' : countries[0]?.name}
    </span>
  );
}
