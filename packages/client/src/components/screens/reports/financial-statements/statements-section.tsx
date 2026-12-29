import { useContext, useMemo, useState, type ReactElement } from 'react';
import { AlertTriangle, Plus } from 'lucide-react';
import { t } from '../../../../i18n/index.js';
import { cn } from '../../../../lib/utils.js';
import { Badge } from '../../../ui/badge.js';
import { Button } from '../../../ui/button.js';
import { Checkbox } from '../../../ui/checkbox.js';
import { Label } from '../../../ui/label.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../ui/select.js';
import { ListActions, ReservedKeysContext, TextField, type ChangeSettings } from './fields.js';
import { NodePicker } from './node-picker.js';
import {
  addNoteRow,
  moveNoteRow,
  removeNoteRow,
  setAlwaysShow,
  setLabelWhenNegative,
  setLinks,
  setNoteKey,
  setOnlyWithSeveralRows,
  setRowLabel,
  setSplitBy,
  setSplitBySignTo,
  splitTargets,
  type NodeOption,
  type SettingsFlags,
} from './settings-draft.js';
import type {
  SplitBy,
  StatementItemRow,
  StatementKey,
  StatementNoteRow,
  StatementRow,
  StatementsSettings,
  StatementSumRow,
} from './settings-types.js';

/** The label a new note row starts with: it prints in the Hebrew document, and must not be empty */
const NEW_NOTE_ROW_LABEL = 'שורה חדשה';

/** The value of the "keep them here" option: a select has no empty value */
const NO_SPLIT = '__none__';

/** The value of the "no note" option */
const NO_NOTE = '__no_note__';

function kindLabel(kind: StatementRow['kind'] | 'noteRow'): string {
  switch (kind) {
    case 'heading':
      return t('Heading');
    case 'item':
      return t('Item');
    case 'subtotal':
      return t('Subtotal');
    case 'total':
      return t('Total');
    case 'noteRow':
      return t('Note row');
  }
}

function sideLabel(side: StatementItemRow['side']): string {
  return side === 'debit' ? t('Debit') : t('Credit');
}

type RowFlagsProps = { rowKey: string; flags: SettingsFlags };

/**
 * What a person should look at on a row: no links, links the template no longer has, or links to
 * headings that have no accounts under them.
 */
function RowFlags({ rowKey, flags }: RowFlagsProps): ReactElement | null {
  const unlinked = flags.unlinked.has(rowKey);
  const missing = flags.missing.get(rowKey)?.length ?? 0;
  const empty = flags.empty.get(rowKey)?.length ?? 0;
  if (!unlinked && missing === 0 && empty === 0) {
    return null;
  }
  return (
    <span className="flex flex-wrap gap-1">
      {unlinked && (
        <Badge
          variant="outline"
          className="gap-1 border-amber-400 text-amber-800"
          data-flag="unlinked"
        >
          <AlertTriangle className="size-3" aria-hidden="true" />
          {t('Not linked')}
        </Badge>
      )}
      {missing > 0 && (
        <Badge variant="destructive" className="gap-1" data-flag="missing">
          <AlertTriangle className="size-3" aria-hidden="true" />
          {missing === 1
            ? t('1 link is not in the template')
            : t('{count} links are not in the template', { count: missing })}
        </Badge>
      )}
      {empty > 0 && (
        <Badge
          variant="outline"
          className="gap-1 border-amber-400 text-amber-800"
          data-flag="empty"
        >
          <AlertTriangle className="size-3" aria-hidden="true" />
          {empty === 1
            ? t('1 linked heading has no accounts under it')
            : t('{count} linked headings have no accounts under them', { count: empty })}
        </Badge>
      )}
    </span>
  );
}

type SplitSelectProps = {
  row: StatementItemRow | StatementNoteRow;
  targets: { key: string; label: string }[];
  onChange: (target: string | null) => void;
  onSplitByChange: (splitBy: SplitBy) => void;
};

/**
 * Where what is on the other side of a row goes, and, once it goes somewhere, how the row
 * decides: account by account, or as a whole.
 */
function SplitSelect({ row, targets, onChange, onSplitByChange }: SplitSelectProps): ReactElement {
  return (
    <div className="flex flex-wrap items-start gap-4" data-testid={`split-${row.key}`}>
      <div className="flex min-w-56 flex-col gap-1.5">
        <Label>{t('Balances of the other sign go to')}</Label>
        <Select
          value={row.splitBySignTo ?? NO_SPLIT}
          onValueChange={value => onChange(value === NO_SPLIT ? null : value)}
        >
          <SelectTrigger
            aria-label={t('Where the balances of the other sign of {name} go', {
              name: row.label,
            })}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_SPLIT}>{t('They stay in this row')}</SelectItem>
            {targets.map(target => (
              <SelectItem key={target.key} value={target.key}>
                {target.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {row.splitBySignTo !== undefined && (
        <div className="flex min-w-56 flex-col gap-1.5" data-testid={`split-by-${row.key}`}>
          <Label>{t('Decided')}</Label>
          <Select
            value={row.splitBy ?? 'account'}
            onValueChange={value => onSplitByChange(value === 'net' ? 'net' : 'account')}
          >
            <SelectTrigger
              aria-label={t('How {name} decides what goes to the other row', { name: row.label })}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="account">{t('Per account')}</SelectItem>
              <SelectItem value="net">{t('The row as a whole')}</SelectItem>
            </SelectContent>
          </Select>
          <ul className="max-w-md text-xs text-gray-500">
            <li>{t('Per account: each account whose own balance is on the other side moves.')}</li>
            <li>
              {t(
                'The row as a whole: in a year when the net of the row is on the other side, all of it moves.',
              )}
            </li>
          </ul>
        </div>
      )}
    </div>
  );
}

type NoteSelectProps = {
  item: StatementItemRow;
  notes: StatementsSettings['notes'];
  onChange: (noteKey: string | null) => void;
};

/** The note that details an item: its number prints beside the item in the statement. */
function NoteSelect({ item, notes, onChange }: NoteSelectProps): ReactElement {
  // A key that names no note is still shown, so that it can be seen and replaced
  const unknown = item.noteKey !== undefined && !notes.some(note => note.key === item.noteKey);
  return (
    <div className="flex flex-col gap-1.5" data-testid={`note-of-${item.key}`}>
      <Label>{t('Note that details it')}</Label>
      <Select
        value={item.noteKey ?? NO_NOTE}
        onValueChange={value => onChange(value === NO_NOTE ? null : value)}
      >
        <SelectTrigger aria-label={t('The note that details {name}', { name: item.label })}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NO_NOTE}>{t('No note')}</SelectItem>
          {notes.map((note, index) => (
            <SelectItem key={note.key} value={note.key}>
              <span dir="rtl">
                {index + 1}. {note.title}
              </span>
            </SelectItem>
          ))}
          {unknown && item.noteKey !== undefined && (
            <SelectItem value={item.noteKey}>
              {t('{key} (no such note)', { key: item.noteKey })}
            </SelectItem>
          )}
        </SelectContent>
      </Select>
    </div>
  );
}

type ItemRowProps = {
  statement: StatementKey;
  item: StatementItemRow;
  settings: StatementsSettings;
  options: readonly NodeOption[] | null;
  flags: SettingsFlags;
  onChange: ChangeSettings;
};

function ItemRow({
  statement,
  item,
  settings,
  options,
  flags,
  onChange,
}: ItemRowProps): ReactElement {
  const [showMore, setShowMore] = useState(false);
  const reserved = useContext(ReservedKeysContext);
  const noteRows = item.noteRows ?? [];
  return (
    <li className="rounded-lg border bg-white p-3" data-row-key={item.key} data-row-kind="item">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">{kindLabel('item')}</Badge>
        <Badge variant="outline">{sideLabel(item.side)}</Badge>
        <RowFlags rowKey={item.key} flags={flags} />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="ms-auto"
          aria-expanded={showMore}
          onClick={() => setShowMore(current => !current)}
        >
          {showMore ? t('Fewer options') : t('More options')}
        </Button>
      </div>
      <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <TextField
          label={t('Label')}
          hebrew
          value={item.label}
          testId={`label-${item.key}`}
          onChange={label => onChange(current => setRowLabel(current, statement, item.key, label))}
        />
        <div className="flex flex-col gap-1.5">
          <Label>{t('Template rows it adds up')}</Label>
          <NodePicker
            options={options}
            value={item.nodeIds}
            label={item.label}
            testId={`links-${item.key}`}
            onChange={nodeIds =>
              onChange(current => setLinks(current, statement, item.key, nodeIds))
            }
          />
        </div>
        <NoteSelect
          item={item}
          notes={settings.notes}
          onChange={noteKey =>
            onChange(current => setNoteKey(current, statement, item.key, noteKey))
          }
        />
      </div>
      {showMore && (
        <div className="mt-3 flex flex-wrap items-end gap-4">
          <TextField
            label={t('Label when the amount is negative')}
            hebrew
            value={item.labelWhenNegative ?? ''}
            testId={`negative-label-${item.key}`}
            onChange={label =>
              onChange(current => setLabelWhenNegative(current, statement, item.key, label))
            }
          />
          <SplitSelect
            row={item}
            targets={splitTargets(settings, statement, item.key)}
            onChange={target =>
              onChange(current => setSplitBySignTo(current, statement, item.key, target))
            }
            onSplitByChange={splitBy =>
              onChange(current => setSplitBy(current, statement, item.key, splitBy))
            }
          />
          <Label className="h-9">
            <Checkbox
              checked={item.alwaysShow === true}
              onCheckedChange={checked =>
                onChange(current => setAlwaysShow(current, statement, item.key, checked === true))
              }
            />
            {t('Print the row even when it is zero in both years')}
          </Label>
        </div>
      )}
      <ul className="ms-6 mt-3 flex flex-col gap-2 border-s ps-3">
        {noteRows.map((noteRow, index) => (
          <li
            key={noteRow.key}
            className="rounded-md bg-gray-50 p-2"
            data-row-key={noteRow.key}
            data-row-kind="noteRow"
          >
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">{kindLabel('noteRow')}</Badge>
              <RowFlags rowKey={noteRow.key} flags={flags} />
              <div className="ms-auto">
                <ListActions
                  name={noteRow.label}
                  onMoveUp={
                    index > 0
                      ? () =>
                          onChange(current =>
                            moveNoteRow(current, statement, item.key, noteRow.key, -1),
                          )
                      : undefined
                  }
                  onMoveDown={
                    index < noteRows.length - 1
                      ? () =>
                          onChange(current =>
                            moveNoteRow(current, statement, item.key, noteRow.key, 1),
                          )
                      : undefined
                  }
                  onRemove={() =>
                    onChange(current => removeNoteRow(current, statement, item.key, noteRow.key))
                  }
                />
              </div>
            </div>
            <div className="mt-2 grid gap-3 md:grid-cols-2">
              <TextField
                label={t('Label')}
                hebrew
                value={noteRow.label}
                testId={`label-${noteRow.key}`}
                onChange={label =>
                  onChange(current => setRowLabel(current, statement, noteRow.key, label))
                }
              />
              <div className="flex flex-col gap-1.5">
                <Label>{t('Template rows it adds up')}</Label>
                <NodePicker
                  options={options}
                  value={noteRow.nodeIds}
                  label={noteRow.label}
                  testId={`links-${noteRow.key}`}
                  onChange={nodeIds =>
                    onChange(current => setLinks(current, statement, noteRow.key, nodeIds))
                  }
                />
              </div>
            </div>
            {showMore && (
              <div className="mt-2">
                <SplitSelect
                  row={noteRow}
                  targets={splitTargets(settings, statement, noteRow.key)}
                  onChange={target =>
                    onChange(current => setSplitBySignTo(current, statement, noteRow.key, target))
                  }
                  onSplitByChange={splitBy =>
                    onChange(current => setSplitBy(current, statement, noteRow.key, splitBy))
                  }
                />
              </div>
            )}
          </li>
        ))}
        <li>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid={`add-note-row-${item.key}`}
            onClick={() =>
              onChange(current =>
                addNoteRow(current, statement, item.key, NEW_NOTE_ROW_LABEL, reserved),
              )
            }
          >
            <Plus aria-hidden="true" />
            {t('Add a note row')}
          </Button>
        </li>
      </ul>
    </li>
  );
}

type SumRowProps = {
  row: StatementSumRow;
  labels: ReadonlyMap<string, string>;
  onLabelChange: (label: string) => void;
  onOnlyWithSeveralRowsChange: (only: boolean) => void;
};

/**
 * A subtotal or total: its caption is set here, what it adds up is read-only and changed in the
 * structure dialog. A subtotal may have no caption, and then prints as a figure alone under the
 * rows it adds up; a total needs one.
 */
function SumRow({
  row,
  labels,
  onLabelChange,
  onOnlyWithSeveralRowsChange,
}: SumRowProps): ReactElement {
  const captionNeeded = row.kind === 'total' && row.label.trim() === '';
  return (
    <li
      className={cn('rounded-lg border bg-gray-50 p-3', row.kind === 'total' && 'border-gray-400')}
      data-row-key={row.key}
      data-row-kind={row.kind}
    >
      <div className="flex flex-wrap items-end gap-2">
        <Badge variant="secondary" className="mb-2">
          {kindLabel(row.kind)}
        </Badge>
        <Badge variant="outline" className="mb-2">
          {sideLabel(row.side)}
        </Badge>
        <TextField
          label={t('Label')}
          hebrew
          className="grow"
          value={row.label}
          placeholder={
            row.kind === 'subtotal' ? t('No caption: the figure prints alone') : undefined
          }
          testId={`label-${row.key}`}
          onChange={onLabelChange}
        />
      </div>
      {captionNeeded && (
        <p className="mt-1 text-xs text-red-700" data-testid={`label-needed-${row.key}`}>
          {t('A total needs a caption; only a subtotal can print without one.')}
        </p>
      )}
      <ul className="mt-2 flex flex-wrap gap-1.5 text-sm text-gray-600" aria-label={t('Adds up')}>
        {row.terms.map(term => (
          <li key={term.key} className="rounded bg-white px-1.5 py-0.5">
            <span dir="ltr">{term.sign === 1 ? '+' : '−'}</span>{' '}
            <bdi dir="auto">{labels.get(term.key) || term.key}</bdi>
          </li>
        ))}
      </ul>
      {row.kind === 'subtotal' && (
        <Label className="mt-2">
          <Checkbox
            checked={row.onlyWithSeveralRows === true}
            onCheckedChange={checked => onOnlyWithSeveralRowsChange(checked === true)}
          />
          {t('Print only when more than one of its rows prints')}
        </Label>
      )}
    </li>
  );
}

type Props = {
  statement: StatementKey;
  settings: StatementsSettings;
  /** The nodes of the statement's template; null when it has none */
  options: readonly NodeOption[] | null;
  flags: SettingsFlags;
  onChange: ChangeSettings;
};

/** The rows of one statement, in print order, with what each item and note row adds up. */
export function StatementsSection({
  statement,
  settings,
  options,
  flags,
  onChange,
}: Props): ReactElement {
  const rows = settings.statements[statement];
  const labels = useMemo(() => new Map(rows.map(row => [row.key, row.label])), [rows]);
  return (
    <ul className="flex flex-col gap-2" data-testid={`statement-${statement}`}>
      {rows.map(row => {
        if (row.kind === 'heading') {
          return (
            <li
              key={row.key}
              className="mt-3 flex items-center gap-2 px-1"
              data-row-key={row.key}
              data-row-kind="heading"
            >
              <Badge variant="secondary">{kindLabel('heading')}</Badge>
              <bdi dir="auto" className="text-lg font-semibold">
                {row.label}
              </bdi>
            </li>
          );
        }
        if (row.kind === 'item') {
          return (
            <ItemRow
              key={row.key}
              statement={statement}
              item={row}
              settings={settings}
              options={options}
              flags={flags}
              onChange={onChange}
            />
          );
        }
        return (
          <SumRow
            key={row.key}
            row={row}
            labels={labels}
            onLabelChange={label =>
              onChange(current => setRowLabel(current, statement, row.key, label))
            }
            onOnlyWithSeveralRowsChange={only =>
              onChange(current => setOnlyWithSeveralRows(current, statement, row.key, only))
            }
          />
        );
      })}
    </ul>
  );
}
