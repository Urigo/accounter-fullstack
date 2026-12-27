import { useState, type ReactElement } from 'react';
import { Trash2 } from 'lucide-react';
import { t } from '../../../../i18n/index.js';
import { cn } from '../../../../lib/utils.js';
import { Badge } from '../../../ui/badge.js';
import { Button } from '../../../ui/button.js';
import { Input } from '../../../ui/input.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../ui/table.js';
import type { ChangeSettings } from './fields.js';
import {
  orphanOverrides,
  overridableRows,
  parseAmount,
  removePriorOverride,
  setPriorOverrideAmount,
  setPriorOverrideRemark,
  type OverridableGroup,
  type OverridableRow,
} from './settings-draft.js';
import type { StatementsSettings } from './settings-types.js';

function groupName(group: OverridableGroup['group']): string {
  switch (group) {
    case 'balanceSheet':
      return t('Balance sheet');
    case 'profitAndLoss':
      return t('Profit and loss');
    case 'retainedEarnings':
      return t('Retained earnings');
  }
}

function kindName(kind: OverridableRow['kind']): string {
  switch (kind) {
    case 'item':
      return t('Item');
    case 'noteRow':
      return t('Note row');
    case 'subtotal':
      return t('Subtotal');
    case 'total':
      return t('Total');
    case 'movement':
      return t('Movement');
  }
}

type AmountInputProps = {
  /** The override's amount; undefined for a row with none */
  amount: number | undefined;
  name: string;
  testId: string;
  /** A number sets the amount; null (the field was emptied) removes the override */
  onChange: (amount: number | null) => void;
};

/**
 * The prior-year amount of a row, as text: what is typed is kept as typed, and the draft follows
 * whenever it reads as a number. Text that is not a number yet (a lone minus sign) changes
 * nothing, and is dropped when the field is left.
 */
function AmountInput({ amount, name, testId, onChange }: AmountInputProps): ReactElement {
  const [typed, setTyped] = useState<string | null>(null);
  const stored = amount === undefined ? '' : String(amount);
  // What was typed shows while it still says what the draft holds, or says nothing yet
  const typedAmount = typed === null ? null : parseAmount(typed);
  const inProgress = typed !== null && typed.trim() !== '' && typedAmount === null;
  const agrees =
    typed !== null &&
    (typed.trim() === '' ? amount === undefined : typedAmount !== null && typedAmount === amount);
  const text = typed !== null && (inProgress || agrees) ? typed : stored;
  return (
    <Input
      dir="ltr"
      inputMode="decimal"
      className="w-36 text-end tabular-nums"
      value={text}
      aria-label={t('Prior-year amount of {name}', { name })}
      aria-invalid={inProgress || undefined}
      data-testid={testId}
      onChange={event => {
        const next = event.target.value;
        setTyped(next);
        if (next.trim() === '') {
          onChange(null);
          return;
        }
        const parsed = parseAmount(next);
        if (parsed !== null) {
          onChange(parsed);
        }
      }}
      onBlur={() => setTyped(null)}
    />
  );
}

type Props = { settings: StatementsSettings; onChange: ChangeSettings };

/**
 * The prior-year figures typed by a person: a row of the statements, of a note's breakdown or of
 * the retained earnings movement prints the amount given here in its prior-year column, in place
 * of what last year's statements or the books say, with the remark as a footnote.
 */
export function PriorYearSection({ settings, onChange }: Props): ReactElement {
  const groups = overridableRows(settings);
  const orphans = orphanOverrides(settings);
  const overrides = settings.priorOverrides ?? {};
  return (
    <div className="flex flex-col gap-4" data-testid="prior-year">
      <p className="text-sm text-gray-600">
        {t(
          'A row with an amount here prints it in the prior-year column, instead of the figure of last year’s statements or of the books. The amount is in shekels, positive on the row’s own side. The remark is optional and prints as a footnote.',
        )}
      </p>
      {groups.map(({ group, rows }) => (
        <section key={group} data-prior-group={group}>
          <h4 className="mb-1 font-semibold">{groupName(group)}</h4>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('Row')}</TableHead>
                <TableHead className="w-40">{t('Prior-year amount')}</TableHead>
                <TableHead>{t('Remark')}</TableHead>
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(row => {
                const override = overrides[row.key];
                return (
                  <TableRow
                    key={row.key}
                    data-prior-key={row.key}
                    data-overridden={override ? true : undefined}
                  >
                    <TableCell>
                      <div
                        className={cn(
                          'flex flex-wrap items-center gap-2',
                          row.kind === 'noteRow' && 'ps-6',
                        )}
                      >
                        <bdi
                          dir="auto"
                          className={cn(
                            (row.kind === 'total' || row.kind === 'subtotal') && 'font-semibold',
                          )}
                        >
                          {row.label}
                        </bdi>
                        <Badge variant="outline" className="font-normal">
                          {kindName(row.kind)}
                        </Badge>
                      </div>
                    </TableCell>
                    <TableCell>
                      <AmountInput
                        amount={override?.amount}
                        name={row.label}
                        testId={`prior-amount-${row.key}`}
                        onChange={amount =>
                          onChange(current =>
                            amount === null
                              ? removePriorOverride(current, row.key)
                              : setPriorOverrideAmount(current, row.key, amount),
                          )
                        }
                      />
                    </TableCell>
                    <TableCell>
                      <Input
                        dir="rtl"
                        value={override?.remark ?? ''}
                        disabled={!override}
                        aria-label={t('Remark on the prior-year amount of {name}', {
                          name: row.label,
                        })}
                        data-testid={`prior-remark-${row.key}`}
                        onChange={event =>
                          onChange(current =>
                            setPriorOverrideRemark(current, row.key, event.target.value),
                          )
                        }
                      />
                    </TableCell>
                    <TableCell>
                      {override && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={t('Remove the prior-year amount of {name}', {
                            name: row.label,
                          })}
                          data-testid={`prior-remove-${row.key}`}
                          onClick={() => onChange(current => removePriorOverride(current, row.key))}
                        >
                          <Trash2 aria-hidden="true" />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </section>
      ))}
      {orphans.length > 0 && (
        <section data-testid="prior-orphans">
          <h4 className="mb-1 font-semibold text-red-700">
            {t('Amounts of rows the statements no longer have')}
          </h4>
          <ul className="flex flex-col gap-1">
            {orphans.map(key => (
              <li key={key} className="flex items-center gap-3" data-prior-key={key}>
                <code dir="ltr">{key}</code>
                <span dir="ltr" className="tabular-nums">
                  {overrides[key]?.amount}
                </span>
                <bdi dir="auto" className="text-gray-600">
                  {overrides[key]?.remark}
                </bdi>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t('Remove the prior-year amount of {name}', { name: key })}
                  data-testid={`prior-remove-${key}`}
                  onClick={() => onChange(current => removePriorOverride(current, key))}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
