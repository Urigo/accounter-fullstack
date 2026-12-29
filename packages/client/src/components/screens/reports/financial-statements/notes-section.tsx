import { useContext, useState, type ReactElement } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { textDirection } from '../../../../helpers/text-direction.js';
import { t } from '../../../../i18n/index.js';
import { ConfirmationModal } from '../../../common/modals/confirmation-modal.js';
import { Badge } from '../../../ui/badge.js';
import { Button } from '../../../ui/button.js';
import { Checkbox } from '../../../ui/checkbox.js';
import { Input } from '../../../ui/input.js';
import { Label } from '../../../ui/label.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../ui/select.js';
import {
  ListActions,
  ReservedKeysContext,
  TextAreaField,
  TextField,
  type ChangeSettings,
} from './fields.js';
import {
  addBlock,
  addHeaderGroup,
  addNote,
  addTableColumn,
  addTableRow,
  blockHasContent,
  breakdownItems,
  headerGroupsSpan,
  moveBlock,
  moveNote,
  removeBlock,
  removeNote,
  removeTableColumn,
  removeTableRow,
  setBlock,
  setHeaderGroups,
  setTableCell,
  setTableColumnName,
  setTableTotalRow,
  updateNote,
} from './settings-draft.js';
import type {
  StatementNote,
  StatementNoteBlock,
  StatementsSettings,
  StatementTableBlock,
  TableHeaderGroup,
} from './settings-types.js';

/** The title a new note starts with: it prints in the Hebrew document, and must not be empty */
const NEW_NOTE_TITLE = 'ביאור חדש';

/** What a note's text can name; the document fills each in when it is built. */
export const TEXT_VARIABLES = [
  '{{company}}',
  '{{year}}',
  '{{priorYear}}',
  '{{periodEnd}}',
  '{{priorPeriodEnd}}',
  '{{approvalDate}}',
] as const;

type SpanInputProps = { span: number; label: string; onChange: (span: number) => void };

/**
 * How many columns a header group spans, as text: the field can be emptied and typed again, and
 * the group follows whenever the text is a whole number from 1 up. Until then the group keeps its
 * span and the field is marked; left that way, the field shows the span again.
 */
function SpanInput({ span, label, onChange }: SpanInputProps): ReactElement {
  const [typed, setTyped] = useState<string | null>(null);
  const valid = typed === null || /^[1-9]\d?$/.test(typed.trim());
  return (
    <Input
      inputMode="numeric"
      className="w-20"
      value={typed ?? String(span)}
      aria-label={label}
      aria-invalid={!valid || undefined}
      onChange={event => {
        const next = event.target.value;
        setTyped(next);
        if (/^[1-9]\d?$/.test(next.trim())) {
          onChange(Number(next.trim()));
        }
      }}
      onBlur={() => setTyped(null)}
    />
  );
}

type TableEditorProps = {
  table: StatementTableBlock;
  onChange: (table: StatementTableBlock) => void;
};

/** A table typed by a person: column names, and cells as text. */
function TableEditor({ table, onChange }: TableEditorProps): ReactElement {
  const groups = table.headerGroups ?? [];
  const covered = headerGroupsSpan(table);
  const setGroup = (at: number, patch: Partial<TableHeaderGroup>) =>
    onChange(
      setHeaderGroups(
        table,
        groups.map((current, index) => (index === at ? { ...current, ...patch } : current)),
      ),
    );
  return (
    <div className="flex flex-col gap-2" data-block="table">
      <div
        className="flex flex-col gap-2 rounded-md border bg-white p-2"
        data-testid="header-groups"
      >
        <Label>{t('Upper header level')}</Label>
        <p className="text-xs text-gray-500">
          {t(
            'Captions over groups of columns, in the order of the columns. Each spans a number of columns, and together they must cover every column.',
          )}
        </p>
        {groups.map((group, at) => (
          // A group has no identity but its place
          // oxlint-disable-next-line react/no-array-index-key
          <div key={at} className="flex items-center gap-2" data-header-group={at}>
            <Input
              dir={textDirection(group.label, 'rtl')}
              value={group.label}
              aria-label={t('Caption of group {number}', { number: at + 1 })}
              onChange={event => setGroup(at, { label: event.target.value })}
            />
            <SpanInput
              span={group.span}
              label={t('Columns that group {number} spans', { number: at + 1 })}
              onChange={span => setGroup(at, { span })}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t('Remove group {number}', { number: at + 1 })}
              onClick={() =>
                onChange(
                  setHeaderGroups(
                    table,
                    groups.filter((_group, index) => index !== at),
                  ),
                )
              }
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </div>
        ))}
        {groups.length > 0 && covered !== table.columns.length && (
          <p className="text-xs text-red-700" data-testid="header-groups-mismatch">
            {t('The groups span {covered} columns, and the table has {columns}.', {
              covered,
              columns: table.columns.length,
            })}
          </p>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-fit"
          data-testid="add-header-group"
          onClick={() => onChange(addHeaderGroup(table))}
        >
          <Plus aria-hidden="true" />
          {t('Add a group')}
        </Button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-separate border-spacing-1" dir="rtl">
          <thead>
            <tr>
              {table.columns.map((name, column) => (
                // A column has no identity but its place
                // oxlint-disable-next-line react/no-array-index-key
                <th key={column} className="font-normal">
                  <div className="flex items-center gap-1">
                    <Input
                      dir={textDirection(name, 'rtl')}
                      value={name}
                      aria-label={t('Name of column {number}', { number: column + 1 })}
                      onChange={event =>
                        onChange(setTableColumnName(table, column, event.target.value))
                      }
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t('Remove column {number}', { number: column + 1 })}
                      onClick={() => onChange(removeTableColumn(table, column))}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </div>
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {table.rows.map((cells, row) => (
              // oxlint-disable-next-line react/no-array-index-key
              <tr key={row}>
                {table.columns.map((_name, column) => (
                  // oxlint-disable-next-line react/no-array-index-key
                  <td key={column}>
                    <Input
                      dir={textDirection(cells[column], 'rtl')}
                      value={cells[column] ?? ''}
                      aria-label={t('Row {row}, column {column}', {
                        row: row + 1,
                        column: column + 1,
                      })}
                      onChange={event =>
                        onChange(setTableCell(table, row, column, event.target.value))
                      }
                    />
                  </td>
                ))}
                <td>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t('Remove row {number}', { number: row + 1 })}
                    onClick={() => onChange(removeTableRow(table, row))}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChange(addTableRow(table))}
        >
          <Plus aria-hidden="true" />
          {t('Add a row')}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChange(addTableColumn(table))}
        >
          <Plus aria-hidden="true" />
          {t('Add a column')}
        </Button>
        <Label className="ms-auto h-8">
          <Checkbox
            checked={table.totalRow === true}
            data-testid="table-total-row"
            onCheckedChange={checked => onChange(setTableTotalRow(table, checked === true))}
          />
          {t('The last row is a total')}
        </Label>
      </div>
    </div>
  );
}

function blockName(type: StatementNoteBlock['type']): string {
  switch (type) {
    case 'text':
      return t('Text');
    case 'table':
      return t('Table');
    case 'breakdown':
      return t('Breakdown of an item');
  }
}

type BlockEditorProps = {
  note: StatementNote;
  block: StatementNoteBlock;
  index: number;
  breakdowns: { key: string; label: string }[];
  onChange: (block: StatementNoteBlock) => void;
};

function BlockEditor({ note, block, index, breakdowns, onChange }: BlockEditorProps): ReactElement {
  switch (block.type) {
    case 'text':
      return (
        <TextAreaField
          label={blockName('text')}
          value={block.body}
          testId={`note-text-${note.key}-${index}`}
          hint={
            <>
              {t('The text can name these, and the document fills them in:')}{' '}
              <span dir="ltr">{TEXT_VARIABLES.join(' ')}</span>
              <br />
              {t(
                'Two asterisks on each side make words bold, such as a numbered sub-heading: **1. Heading**. A blank line starts a new paragraph.',
              )}
            </>
          }
          onChange={body => onChange({ type: 'text', body })}
        />
      );
    case 'table':
      return <TableEditor table={block} onChange={onChange} />;
    case 'breakdown':
      return (
        <div className="flex flex-col gap-1.5" data-block="breakdown">
          <Label>{t('The item whose note rows are listed, with both years and a total')}</Label>
          <Select
            value={block.itemKey}
            onValueChange={itemKey => onChange({ type: 'breakdown', itemKey })}
          >
            <SelectTrigger className="w-72" aria-label={t('Item to break down')}>
              <SelectValue placeholder={t('Choose an item')} />
            </SelectTrigger>
            <SelectContent>
              {breakdowns.map(item => (
                <SelectItem key={item.key} value={item.key}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {breakdowns.length === 0 && (
            <p className="text-xs text-gray-500">{t('No item has note rows yet.')}</p>
          )}
        </div>
      );
  }
}

type NoteCardProps = {
  note: StatementNote;
  number: number;
  isFirst: boolean;
  isLast: boolean;
  settings: StatementsSettings;
  onChange: ChangeSettings;
  /** Asks before something a person typed is removed, and removes it on a yes */
  confirmRemoval: (removal: Removal) => void;
};

/** A removal that is asked about first: what goes, and how it goes */
type Removal = { title: string; description: string; remove: () => void };

function NoteCard({
  note,
  number,
  isFirst,
  isLast,
  settings,
  onChange,
  confirmRemoval,
}: NoteCardProps): ReactElement {
  const breakdowns = breakdownItems(settings);
  return (
    <li className="rounded-lg border bg-white p-3" data-note-key={note.key}>
      <div className="flex flex-wrap items-end gap-3">
        <Badge variant="secondary" className="mb-2">
          {t('Note {number}', { number })}
        </Badge>
        <TextField
          label={t('Title')}
          hebrew
          className="grow"
          value={note.title}
          testId={`note-title-${note.key}`}
          onChange={title =>
            onChange(current => updateNote(current, note.key, n => ({ ...n, title })))
          }
        />
        <Label className="h-9">
          <Checkbox
            checked={note.reviewed}
            data-testid={`note-reviewed-${note.key}`}
            onCheckedChange={checked =>
              onChange(current =>
                updateNote(current, note.key, n => ({ ...n, reviewed: checked === true })),
              )
            }
          />
          {t('Reviewed')}
        </Label>
        <ListActions
          name={note.title}
          onMoveUp={
            isFirst ? undefined : () => onChange(current => moveNote(current, note.key, -1))
          }
          onMoveDown={
            isLast ? undefined : () => onChange(current => moveNote(current, note.key, 1))
          }
          onRemove={() =>
            confirmRemoval({
              title: t('Remove the note {name}?', { name: note.title }),
              description: t(
                'Its texts and tables go with it, and items that refer to it no longer do. It comes back only by leaving without saving.',
              ),
              remove: () => onChange(current => removeNote(current, note.key)),
            })
          }
        />
      </div>
      <ul className="mt-3 flex flex-col gap-3">
        {note.blocks.map((block, index) => (
          // A block has no identity but its place
          // oxlint-disable-next-line react/no-array-index-key
          <li key={index} className="flex items-start gap-2 rounded-md bg-gray-50 p-2">
            <div className="min-w-0 grow">
              <BlockEditor
                note={note}
                block={block}
                index={index}
                breakdowns={breakdowns}
                onChange={next => onChange(current => setBlock(current, note.key, index, next))}
              />
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={index === 0}
                aria-label={t('Move the {kind} block up', { kind: blockName(block.type) })}
                data-testid={`block-up-${note.key}-${index}`}
                onClick={() => onChange(current => moveBlock(current, note.key, index, -1))}
              >
                <ArrowUp aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={index === note.blocks.length - 1}
                aria-label={t('Move the {kind} block down', { kind: blockName(block.type) })}
                data-testid={`block-down-${note.key}-${index}`}
                onClick={() => onChange(current => moveBlock(current, note.key, index, 1))}
              >
                <ArrowDown aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t('Remove the {kind} block', { kind: blockName(block.type) })}
                data-testid={`block-remove-${note.key}-${index}`}
                onClick={() => {
                  const remove = () => onChange(current => removeBlock(current, note.key, index));
                  // An empty block is nothing to lose
                  if (!blockHasContent(block)) {
                    remove();
                    return;
                  }
                  confirmRemoval({
                    title: t('Remove the {kind} block of {name}?', {
                      kind: blockName(block.type),
                      name: note.title,
                    }),
                    description: t(
                      'What it holds is removed. It comes back only by leaving without saving.',
                    ),
                    remove,
                  });
                }}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        {(['text', 'table', 'breakdown'] as const).map(type => (
          <Button
            key={type}
            type="button"
            variant="outline"
            size="sm"
            data-testid={`add-${type}-${note.key}`}
            onClick={() => onChange(current => addBlock(current, note.key, type))}
          >
            <Plus aria-hidden="true" />
            {blockName(type)}
          </Button>
        ))}
      </div>
    </li>
  );
}

type Props = { settings: StatementsSettings; onChange: ChangeSettings };

/** The notes, in the order they print: titles, texts, typed tables and breakdowns. */
export function NotesSection({ settings, onChange }: Props): ReactElement {
  const reserved = useContext(ReservedKeysContext);
  // One question at a time; it stays as it was asked while its dialog closes
  const [removal, setRemoval] = useState<Removal | null>(null);
  const [asking, setAsking] = useState(false);
  const confirmRemoval = (next: Removal) => {
    setRemoval(next);
    setAsking(true);
  };
  return (
    <div className="flex flex-col gap-3" data-testid="notes">
      <ConfirmationModal
        open={asking}
        setOpen={setAsking}
        title={removal?.title ?? ''}
        description={removal?.description}
        labels={{ cancel: t('Cancel'), confirm: t('Remove') }}
        onConfirm={() => removal?.remove()}
      />
      <ul className="flex flex-col gap-3">
        {settings.notes.map((note, index) => (
          <NoteCard
            key={note.key}
            note={note}
            number={index + 1}
            isFirst={index === 0}
            isLast={index === settings.notes.length - 1}
            settings={settings}
            onChange={onChange}
            confirmRemoval={confirmRemoval}
          />
        ))}
      </ul>
      <Button
        type="button"
        variant="outline"
        className="w-fit"
        data-testid="add-note"
        onClick={() => onChange(current => addNote(current, NEW_NOTE_TITLE, reserved))}
      >
        <Plus aria-hidden="true" />
        {t('Add a note')}
      </Button>
    </div>
  );
}
