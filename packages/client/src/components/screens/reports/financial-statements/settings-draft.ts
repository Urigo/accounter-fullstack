import {
  STATEMENT_KEYS,
  type SplitBy,
  type StatementItemRow,
  type StatementKey,
  type StatementNote,
  type StatementNoteBlock,
  type StatementNoteRow,
  type StatementRow,
  type StatementsSettings,
  type StatementTableBlock,
  type StatementTemplateNodes,
  type TableHeaderGroup,
  type TemplateNode,
  type TitleKey,
  type ZeroText,
  type ZeroTextKey,
} from './settings-types.js';

/**
 * The editing of a settings draft, as pure functions: each takes the settings and returns new ones,
 * leaving what it was given unchanged. The server validates on save; nothing here refuses a draft,
 * apart from text that is not settings at all.
 */

// ── Reading and writing ───────────────────────────────────────────────────────────────────────

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Whether a note's block has the parts its form reads: a table's cells, a text, an item's key. */
function looksLikeBlock(block: unknown): boolean {
  if (!isRecord(block)) {
    return false;
  }
  switch (block['type']) {
    case 'text':
      return typeof block['body'] === 'string';
    case 'breakdown':
      return typeof block['itemKey'] === 'string';
    case 'table':
      return (
        Array.isArray(block['columns']) &&
        block['columns'].every(column => typeof column === 'string') &&
        Array.isArray(block['rows']) &&
        block['rows'].every(
          row => Array.isArray(row) && row.every(cell => typeof cell === 'string'),
        ) &&
        (block['headerGroups'] === undefined ||
          (Array.isArray(block['headerGroups']) &&
            block['headerGroups'].every(
              group =>
                isRecord(group) &&
                typeof group['label'] === 'string' &&
                typeof group['span'] === 'number',
            )))
      );
    default:
      return false;
  }
}

/** A part that may be left out, and is an object of the given kind of values when it is there. */
function optionalRecord(value: unknown, isValue: (entry: unknown) => boolean): boolean {
  return value === undefined || (isRecord(value) && Object.values(value).every(isValue));
}

/**
 * Whether a value has the parts of the settings the editor reads without checking: every list it
 * walks and every text it puts in a field, so nothing typed into the structure dialog can take the
 * editor down. The rest is the server's to validate, with a sentence per problem.
 */
export function looksLikeSettings(value: unknown): value is StatementsSettings {
  if (!isRecord(value) || !isRecord(value['statements']) || !Array.isArray(value['notes'])) {
    return false;
  }
  const { statements } = value;
  const rowsAreRows = STATEMENT_KEYS.every(statement => {
    const rows = statements[statement];
    return (
      Array.isArray(rows) &&
      rows.every(
        row =>
          isRecord(row) &&
          typeof row['key'] === 'string' &&
          typeof row['label'] === 'string' &&
          (row['kind'] !== 'item' ||
            (Array.isArray(row['nodeIds']) &&
              (row['noteRows'] === undefined ||
                (Array.isArray(row['noteRows']) &&
                  row['noteRows'].every(
                    noteRow =>
                      isRecord(noteRow) &&
                      typeof noteRow['key'] === 'string' &&
                      typeof noteRow['label'] === 'string' &&
                      Array.isArray(noteRow['nodeIds']),
                  ))))) &&
          ((row['kind'] !== 'subtotal' && row['kind'] !== 'total') ||
            (Array.isArray(row['terms']) &&
              row['terms'].every(term => isRecord(term) && typeof term['key'] === 'string'))),
      )
    );
  });
  const retained = value['retainedEarnings'];
  return (
    rowsAreRows &&
    value['notes'].every(
      note =>
        isRecord(note) &&
        typeof note['key'] === 'string' &&
        typeof note['title'] === 'string' &&
        Array.isArray(note['blocks']) &&
        note['blocks'].every(looksLikeBlock),
    ) &&
    (retained === null ||
      (isRecord(retained) &&
        Array.isArray(retained['dividendNodeIds']) &&
        isRecord(retained['labels']))) &&
    isRecord(value['company']) &&
    isRecord(value['approval']) &&
    Array.isArray(value['approval']['signatories']) &&
    value['approval']['signatories'].every(isRecord) &&
    isRecord(value['auditorReport']) &&
    optionalRecord(
      value['priorOverrides'],
      override => isRecord(override) && typeof override['amount'] === 'number',
    ) &&
    optionalRecord(value['titles'], title => typeof title === 'string') &&
    optionalRecord(value['texts'], text => typeof text === 'string') &&
    optionalRecord(value['zeroText'], text => typeof text === 'string')
  );
}

/**
 * Settings that passed `looksLikeSettings`, with the one part the editor always reads filled in
 * when it was left out: the prior-year overrides, which the server takes as none.
 */
function withDefaults(settings: StatementsSettings): StatementsSettings {
  return (settings.priorOverrides as unknown) === undefined
    ? { ...settings, priorOverrides: {} }
    : settings;
}

/** The saved settings of a year from the server's JSON string; null when the year has none. */
export function parseSettings(json: string | null | undefined): StatementsSettings | null {
  if (!json) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(json);
    return looksLikeSettings(parsed) ? withDefaults(parsed) : null;
  } catch {
    return null;
  }
}

/** The settings as they are sent to the server, and as two drafts are compared. */
export function serializeSettings(settings: StatementsSettings): string {
  return JSON.stringify(settings);
}

/** The settings as a person reads them in the structure dialog. */
export function formatSettings(settings: StatementsSettings): string {
  return JSON.stringify(settings, null, 2);
}

export type StructureResult =
  { settings: StatementsSettings; problem: null } | { settings: null; problem: 'json' | 'shape' };

/** What the structure dialog's text holds: settings, or why it cannot be taken as a draft. */
export function parseStructure(text: string): StructureResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { settings: null, problem: 'json' };
  }
  return looksLikeSettings(parsed)
    ? { settings: withDefaults(parsed), problem: null }
    : { settings: null, problem: 'shape' };
}

/** A refusal of the server as its sentences: one per line of the message. */
export function refusalSentences(message: string): string[] {
  return message
    .split('\n')
    .map(sentence => sentence.trim())
    .filter(sentence => sentence.length > 0);
}

// ── Rows of a statement ───────────────────────────────────────────────────────────────────────

/** The items of a statement, in print order. */
export function itemsOf(settings: StatementsSettings, statement: StatementKey): StatementItemRow[] {
  return settings.statements[statement].filter(
    (row): row is StatementItemRow => row.kind === 'item',
  );
}

function mapRows(
  settings: StatementsSettings,
  statement: StatementKey,
  change: (row: StatementRow) => StatementRow,
): StatementsSettings {
  return {
    ...settings,
    statements: {
      ...settings.statements,
      [statement]: settings.statements[statement].map(change),
    },
  };
}

function mapItem(
  settings: StatementsSettings,
  statement: StatementKey,
  itemKey: string,
  change: (item: StatementItemRow) => StatementItemRow,
): StatementsSettings {
  return mapRows(settings, statement, row =>
    row.kind === 'item' && row.key === itemKey ? change(row) : row,
  );
}

/** Changes the item or the note row that has the key, whichever it is. */
function mapLinkable(
  settings: StatementsSettings,
  statement: StatementKey,
  rowKey: string,
  change: <TRow extends StatementItemRow | StatementNoteRow>(row: TRow) => TRow,
): StatementsSettings {
  return mapRows(settings, statement, row => {
    if (row.kind !== 'item') {
      return row;
    }
    if (row.key === rowKey) {
      return change(row);
    }
    if (!row.noteRows?.some(noteRow => noteRow.key === rowKey)) {
      return row;
    }
    return {
      ...row,
      noteRows: row.noteRows.map(noteRow => (noteRow.key === rowKey ? change(noteRow) : noteRow)),
    };
  });
}

/** A copy of an object with one optional text set, or left out when it is empty. */
function withOptional<TRow extends object, TField extends string>(
  row: TRow,
  field: TField,
  value: string | null | undefined,
): TRow {
  const { [field]: _dropped, ...rest } = row as Record<string, unknown>;
  return (value ? { ...rest, [field]: value } : rest) as TRow;
}

/** The label of any row or note row. */
export function setRowLabel(
  settings: StatementsSettings,
  statement: StatementKey,
  rowKey: string,
  label: string,
): StatementsSettings {
  return mapRows(settings, statement, row => {
    if (row.key === rowKey) {
      return { ...row, label };
    }
    if (row.kind === 'item' && row.noteRows?.some(noteRow => noteRow.key === rowKey)) {
      return {
        ...row,
        noteRows: row.noteRows.map(noteRow =>
          noteRow.key === rowKey ? { ...noteRow, label } : noteRow,
        ),
      };
    }
    return row;
  });
}

/** The label an item prints when its amount is negative; empty removes it. */
export function setLabelWhenNegative(
  settings: StatementsSettings,
  statement: StatementKey,
  itemKey: string,
  label: string,
): StatementsSettings {
  return mapItem(settings, statement, itemKey, item =>
    withOptional(item, 'labelWhenNegative', label.trim() ? label : null),
  );
}

/** Whether an item prints when it is zero in both years. */
export function setAlwaysShow(
  settings: StatementsSettings,
  statement: StatementKey,
  itemKey: string,
  alwaysShow: boolean,
): StatementsSettings {
  return mapItem(settings, statement, itemKey, item => {
    const { alwaysShow: _dropped, ...rest } = item;
    return alwaysShow ? { ...rest, alwaysShow: true } : rest;
  });
}

/** Whether a subtotal prints only when more than one of the rows it adds up prints. */
export function setOnlyWithSeveralRows(
  settings: StatementsSettings,
  statement: StatementKey,
  subtotalKey: string,
  onlyWithSeveralRows: boolean,
): StatementsSettings {
  return mapRows(settings, statement, row => {
    if (row.kind !== 'subtotal' || row.key !== subtotalKey) {
      return row;
    }
    const { onlyWithSeveralRows: _dropped, ...rest } = row;
    return onlyWithSeveralRows ? { ...rest, onlyWithSeveralRows: true } : rest;
  });
}

/** The note that details an item, whose number prints beside it; null for none. */
export function setNoteKey(
  settings: StatementsSettings,
  statement: StatementKey,
  itemKey: string,
  noteKey: string | null,
): StatementsSettings {
  return mapItem(settings, statement, itemKey, item => withOptional(item, 'noteKey', noteKey));
}

/** The template nodes an item or a note row adds up. */
export function setLinks(
  settings: StatementsSettings,
  statement: StatementKey,
  rowKey: string,
  nodeIds: readonly string[],
): StatementsSettings {
  const unique = [...new Set(nodeIds)];
  return mapLinkable(settings, statement, rowKey, row => ({ ...row, nodeIds: unique }));
}

/** Where an item or a note row sends the balances of the other sign; null keeps them. */
export function setSplitBySignTo(
  settings: StatementsSettings,
  statement: StatementKey,
  rowKey: string,
  target: string | null,
): StatementsSettings {
  // How the row decides belongs to its target: with none, there is nothing to decide
  return mapLinkable(settings, statement, rowKey, row =>
    withOptional(target ? row : withOptional(row, 'splitBy', null), 'splitBySignTo', target),
  );
}

/**
 * How a row that sends its other-sign balances elsewhere decides what moves. Per account is the
 * default, and is left out; a row with no target has nothing to decide.
 */
export function setSplitBy(
  settings: StatementsSettings,
  statement: StatementKey,
  rowKey: string,
  splitBy: SplitBy,
): StatementsSettings {
  return mapLinkable(settings, statement, rowKey, row =>
    withOptional(row, 'splitBy', row.splitBySignTo && splitBy === 'net' ? 'net' : null),
  );
}

/** The rows a row of the statement can send its other-sign balances to: every other item and note row. */
export function splitTargets(
  settings: StatementsSettings,
  statement: StatementKey,
  rowKey: string,
): { key: string; label: string }[] {
  return itemsOf(settings, statement)
    .flatMap(item => [
      { key: item.key, label: item.label },
      ...(item.noteRows ?? []).map(noteRow => ({
        key: noteRow.key,
        label: `${item.label} > ${noteRow.label}`,
      })),
    ])
    .filter(target => target.key !== rowKey);
}

/** Every key the rows and note rows of both statements use. */
function rowKeys(settings: StatementsSettings): Set<string> {
  return new Set(
    STATEMENT_KEYS.flatMap(statement =>
      settings.statements[statement].flatMap(row => [
        row.key,
        ...(row.kind === 'item' ? (row.noteRows ?? []) : []).map(noteRow => noteRow.key),
      ]),
    ),
  );
}

/**
 * Every key settings name: their rows and note rows, their notes, and the rows their prior-year
 * overrides are for, which may be gone. A new row or note takes none of them.
 */
export function namedKeys(settings: StatementsSettings): Set<string> {
  return new Set([
    ...rowKeys(settings),
    ...settings.notes.map(note => note.key),
    ...Object.keys(settings.priorOverrides ?? {}),
  ]);
}

/**
 * `prefix1`, `prefix2`, …: the one after the highest that was ever taken, never the first gap. A
 * key is what last year's final statements know a row by, so the key of a row that was removed
 * must not come back on another row: it would print the old row's prior-year figure.
 */
export function unusedKey(taken: Iterable<string>, prefix: string): string {
  let highest = 0;
  for (const key of taken) {
    const rest = key.startsWith(prefix) ? key.slice(prefix.length) : '';
    if (/^\d+$/.test(rest)) {
      highest = Math.max(highest, Number(rest));
    }
  }
  return `${prefix}${highest + 1}`;
}

/**
 * Adds a note row at the end of an item's note table, with a key of its own and no links. `reserved`
 * are keys the draft no longer has and a new row must still not take: those of the saved settings
 * and of rows removed since the editor opened.
 */
export function addNoteRow(
  settings: StatementsSettings,
  statement: StatementKey,
  itemKey: string,
  label: string,
  reserved: Iterable<string> = [],
): StatementsSettings {
  const key = unusedKey([...namedKeys(settings), ...reserved], `${itemKey}.row`);
  return mapItem(settings, statement, itemKey, item => ({
    ...item,
    noteRows: [...(item.noteRows ?? []), { key, label, nodeIds: [] }],
  }));
}

/**
 * Removes a note row, with what pointed at it: rows that sent it their other-sign balances keep
 * them (and forget how they decided what to send), and its prior-year override goes.
 */
export function removeNoteRow(
  settings: StatementsSettings,
  statement: StatementKey,
  itemKey: string,
  noteRowKey: string,
): StatementsSettings {
  const withoutRow = mapItem(settings, statement, itemKey, item => {
    const noteRows = (item.noteRows ?? []).filter(noteRow => noteRow.key !== noteRowKey);
    const { noteRows: _dropped, ...rest } = item;
    return noteRows.length > 0 ? { ...rest, noteRows } : rest;
  });
  const unsplit = <TRow extends StatementItemRow | StatementNoteRow>(row: TRow): TRow =>
    // with nowhere to send to there is nothing to decide: `splitBy` alone is refused by the server
    row.splitBySignTo === noteRowKey
      ? withOptional(withOptional(row, 'splitBy', null), 'splitBySignTo', null)
      : row;
  const cleaned = mapRows(withoutRow, statement, row =>
    row.kind === 'item'
      ? unsplit(row.noteRows ? { ...row, noteRows: row.noteRows.map(unsplit) } : row)
      : row,
  );
  if (!(noteRowKey in cleaned.priorOverrides)) {
    return cleaned;
  }
  const { [noteRowKey]: _override, ...priorOverrides } = cleaned.priorOverrides;
  return { ...cleaned, priorOverrides };
}

/** A copy of a list with one entry moved a place up (-1) or down (1); unchanged at either end. */
function moved<TEntry>(list: readonly TEntry[], index: number, direction: -1 | 1): TEntry[] {
  const target = index + direction;
  const copy = [...list];
  if (index < 0 || target < 0 || target >= copy.length) {
    return copy;
  }
  [copy[index], copy[target]] = [copy[target]!, copy[index]!];
  return copy;
}

/** Moves a note row a place up or down within its item. */
export function moveNoteRow(
  settings: StatementsSettings,
  statement: StatementKey,
  itemKey: string,
  noteRowKey: string,
  direction: -1 | 1,
): StatementsSettings {
  return mapItem(settings, statement, itemKey, item => {
    const noteRows = item.noteRows ?? [];
    const index = noteRows.findIndex(noteRow => noteRow.key === noteRowKey);
    return index < 0 ? item : { ...item, noteRows: moved(noteRows, index, direction) };
  });
}

// ── Retained earnings ─────────────────────────────────────────────────────────────────────────

/** Changes the retained earnings movement, when the settings have one. */
export function updateRetainedEarnings(
  settings: StatementsSettings,
  change: (
    current: NonNullable<StatementsSettings['retainedEarnings']>,
  ) => NonNullable<StatementsSettings['retainedEarnings']>,
): StatementsSettings {
  return settings.retainedEarnings
    ? { ...settings, retainedEarnings: change(settings.retainedEarnings) }
    : settings;
}

// ── Notes ─────────────────────────────────────────────────────────────────────────────────────

/** Adds a note at the end, not reviewed, with one empty text; `reserved` as for `addNoteRow`. */
export function addNote(
  settings: StatementsSettings,
  title: string,
  reserved: Iterable<string> = [],
): StatementsSettings {
  const key = unusedKey([...namedKeys(settings), ...reserved], 'note');
  return {
    ...settings,
    notes: [
      ...settings.notes,
      { key, title, reviewed: false, blocks: [{ type: 'text', body: '' }] },
    ],
  };
}

/** Removes a note; the items that named it as their note no longer do. */
export function removeNote(settings: StatementsSettings, noteKey: string): StatementsSettings {
  const statements = { ...settings.statements };
  for (const statement of STATEMENT_KEYS) {
    statements[statement] = statements[statement].map(row =>
      row.kind === 'item' && row.noteKey === noteKey ? withOptional(row, 'noteKey', null) : row,
    );
  }
  return {
    ...settings,
    statements,
    notes: settings.notes.filter(note => note.key !== noteKey),
  };
}

/** Moves a note a place up or down in the order the notes print. */
export function moveNote(
  settings: StatementsSettings,
  noteKey: string,
  direction: -1 | 1,
): StatementsSettings {
  const index = settings.notes.findIndex(note => note.key === noteKey);
  return index < 0 ? settings : { ...settings, notes: moved(settings.notes, index, direction) };
}

/** Changes one note. */
export function updateNote(
  settings: StatementsSettings,
  noteKey: string,
  change: (note: StatementNote) => StatementNote,
): StatementsSettings {
  return {
    ...settings,
    notes: settings.notes.map(note => (note.key === noteKey ? change(note) : note)),
  };
}

/** The items a breakdown block can show: the ones that have note rows, of both statements. */
export function breakdownItems(settings: StatementsSettings): { key: string; label: string }[] {
  return STATEMENT_KEYS.flatMap(statement =>
    itemsOf(settings, statement)
      .filter(item => (item.noteRows?.length ?? 0) > 0)
      .map(item => ({ key: item.key, label: item.label })),
  );
}

/** A new block of a kind; a breakdown starts on the first item that has note rows, if any. */
export function newBlock(
  settings: StatementsSettings,
  type: StatementNoteBlock['type'],
): StatementNoteBlock {
  switch (type) {
    case 'text':
      return { type: 'text', body: '' };
    case 'breakdown':
      return { type: 'breakdown', itemKey: breakdownItems(settings)[0]?.key ?? '' };
    case 'table':
      return { type: 'table', columns: [''], rows: [] };
  }
}

/** Adds a block at the end of a note. */
export function addBlock(
  settings: StatementsSettings,
  noteKey: string,
  type: StatementNoteBlock['type'],
): StatementsSettings {
  return updateNote(settings, noteKey, note => ({
    ...note,
    blocks: [...note.blocks, newBlock(settings, type)],
  }));
}

/** Removes the block at a place of a note. */
export function removeBlock(
  settings: StatementsSettings,
  noteKey: string,
  blockIndex: number,
): StatementsSettings {
  return updateNote(settings, noteKey, note => ({
    ...note,
    blocks: note.blocks.filter((_block, index) => index !== blockIndex),
  }));
}

/** Moves the block at a place of a note a place up or down. */
export function moveBlock(
  settings: StatementsSettings,
  noteKey: string,
  blockIndex: number,
  direction: -1 | 1,
): StatementsSettings {
  return updateNote(settings, noteKey, note => ({
    ...note,
    blocks: moved(note.blocks, blockIndex, direction),
  }));
}

/** Replaces the block at a place of a note. */
export function setBlock(
  settings: StatementsSettings,
  noteKey: string,
  blockIndex: number,
  block: StatementNoteBlock,
): StatementsSettings {
  return updateNote(settings, noteKey, note => ({
    ...note,
    blocks: note.blocks.map((current, index) => (index === blockIndex ? block : current)),
  }));
}

// A typed table: every row keeps as many cells as the table has columns, which a save requires.

export function addTableColumn(table: StatementTableBlock): StatementTableBlock {
  return {
    ...table,
    columns: [...table.columns, ''],
    rows: table.rows.map(cells => [...cells, '']),
  };
}

export function removeTableColumn(table: StatementTableBlock, column: number): StatementTableBlock {
  return {
    ...table,
    columns: table.columns.filter((_name, index) => index !== column),
    rows: table.rows.map(cells => cells.filter((_cell, index) => index !== column)),
  };
}

export function setTableColumnName(
  table: StatementTableBlock,
  column: number,
  name: string,
): StatementTableBlock {
  return {
    ...table,
    columns: table.columns.map((current, index) => (index === column ? name : current)),
  };
}

export function addTableRow(table: StatementTableBlock): StatementTableBlock {
  return { ...table, rows: [...table.rows, table.columns.map(() => '')] };
}

export function removeTableRow(table: StatementTableBlock, row: number): StatementTableBlock {
  return { ...table, rows: table.rows.filter((_cells, index) => index !== row) };
}

/** Whether the last row of a table is its total. */
export function setTableTotalRow(
  table: StatementTableBlock,
  totalRow: boolean,
): StatementTableBlock {
  const { totalRow: _dropped, ...rest } = table;
  return totalRow ? { ...rest, totalRow: true } : rest;
}

/** The second header level of a table; an empty list is left out. */
export function setHeaderGroups(
  table: StatementTableBlock,
  headerGroups: TableHeaderGroup[],
): StatementTableBlock {
  const { headerGroups: _dropped, ...rest } = table;
  return headerGroups.length > 0 ? { ...rest, headerGroups } : rest;
}

/** Adds a group over the columns no group covers yet, or over one column when all are covered. */
export function addHeaderGroup(table: StatementTableBlock): StatementTableBlock {
  const groups = table.headerGroups ?? [];
  const left = table.columns.length - headerGroupsSpan(table);
  return setHeaderGroups(table, [...groups, { label: '', span: Math.max(1, left) }]);
}

/** How many columns the groups of a table cover: a save needs it to equal the columns. */
export function headerGroupsSpan(table: StatementTableBlock): number {
  return (table.headerGroups ?? []).reduce((sum, group) => sum + group.span, 0);
}

export function setTableCell(
  table: StatementTableBlock,
  row: number,
  column: number,
  text: string,
): StatementTableBlock {
  return {
    ...table,
    rows: table.rows.map((cells, rowIndex) =>
      rowIndex === row
        ? cells.map((cell, columnIndex) => (columnIndex === column ? text : cell))
        : cells,
    ),
  };
}

// ── Wording and print options ─────────────────────────────────────────────────────────────────

/** A copy of the settings with one optional part set, or left out when it holds nothing. */
function withPart<TPart extends 'titles' | 'texts' | 'zeroText'>(
  settings: StatementsSettings,
  part: TPart,
  value: NonNullable<StatementsSettings[TPart]>,
): StatementsSettings {
  const next: StatementsSettings = { ...settings };
  delete next[part];
  if (Object.keys(value).length > 0) {
    next[part] = value;
  }
  return next;
}

/** Replaces a caption of the document; a blank one goes back to the default. */
export function setTitle(
  settings: StatementsSettings,
  key: TitleKey,
  title: string,
): StatementsSettings {
  return withPart(
    settings,
    'titles',
    withOptional(settings.titles ?? {}, key, title.trim() ? title : null),
  );
}

/**
 * The line under each statement: a text of the person's own, `null` for the standard line, or
 * `false` for no line (stored as an empty text).
 */
export function setIntegralNotesLine(
  settings: StatementsSettings,
  line: string | null | false,
): StatementsSettings {
  const { integralNotesLine: _dropped, ...texts } = settings.texts ?? {};
  if (line === false) {
    return withPart(settings, 'texts', { ...texts, integralNotesLine: '' });
  }
  return withPart(settings, 'texts', line?.trim() ? { ...texts, integralNotesLine: line } : texts);
}

/** Whether the line under each statement prints: an empty text turns it off. */
export function printsIntegralNotesLine(settings: StatementsSettings): boolean {
  return settings.texts?.integralNotesLine !== '';
}

/** How zero prints beside a figure of the other year; the dash is the default, and is left out. */
export function setZeroText(
  settings: StatementsSettings,
  key: ZeroTextKey,
  text: ZeroText,
): StatementsSettings {
  return withPart(
    settings,
    'zeroText',
    withOptional(settings.zeroText ?? {}, key, text === '0' ? '0' : null),
  );
}

/** Whether the dividend prints in brackets; that is the default, and is left out. */
export function setDividendInBrackets(
  settings: StatementsSettings,
  inBrackets: boolean,
): StatementsSettings {
  return updateRetainedEarnings(settings, retained => {
    const { dividendInBrackets: _dropped, ...rest } = retained;
    return inBrackets ? rest : { ...rest, dividendInBrackets: false };
  });
}

/** Whether a line for the auditor's signature prints; none is the default, and is left out. */
export function setAuditorSignatureLine(
  settings: StatementsSettings,
  signatureLine: boolean,
): StatementsSettings {
  const { signatureLine: _dropped, ...rest } = settings.auditorReport;
  return { ...settings, auditorReport: signatureLine ? { ...rest, signatureLine: true } : rest };
}

// ── Prior-year figures ────────────────────────────────────────────────────────────────────────

/** The fixed keys of the four rows of the retained earnings movement. */
export const MOVEMENT_KEYS = ['opening', 'profit', 'dividend', 'closing'] as const;
export type MovementKey = (typeof MOVEMENT_KEYS)[number];
export const MOVEMENT_KEY_PREFIX = 'retainedEarningsMovement.';

export type OverridableRow = {
  key: string;
  label: string;
  kind: 'item' | 'noteRow' | 'subtotal' | 'total' | 'movement';
};

export type OverridableGroup = {
  group: StatementKey | 'retainedEarnings';
  rows: OverridableRow[];
};

/**
 * The rows whose prior-year figure the settings can replace, in print order: the items, note rows,
 * subtotals and totals of each statement, then the four rows of the retained earnings movement
 * when the settings have one. A heading has no figure.
 */
export function overridableRows(settings: StatementsSettings): OverridableGroup[] {
  const groups: OverridableGroup[] = STATEMENT_KEYS.map(statement => ({
    group: statement,
    rows: settings.statements[statement].flatMap((row): OverridableRow[] => {
      if (row.kind === 'heading') {
        return [];
      }
      if (row.kind !== 'item') {
        return [{ key: row.key, label: row.label, kind: row.kind }];
      }
      return [
        { key: row.key, label: row.label, kind: 'item' },
        ...(row.noteRows ?? []).map((noteRow): OverridableRow => ({
          key: noteRow.key,
          label: noteRow.label,
          kind: 'noteRow',
        })),
      ];
    }),
  }));
  const movement = settings.retainedEarnings;
  if (movement) {
    groups.push({
      group: 'retainedEarnings',
      rows: MOVEMENT_KEYS.map(key => ({
        key: `${MOVEMENT_KEY_PREFIX}${key}`,
        label: movement.labels[key],
        kind: 'movement',
      })),
    });
  }
  return groups;
}

/** The overrides whose key names no row any more: a save refuses them, so they can be removed. */
export function orphanOverrides(settings: StatementsSettings): string[] {
  const known = new Set(overridableRows(settings).flatMap(group => group.rows.map(row => row.key)));
  return Object.keys(settings.priorOverrides ?? {}).filter(key => !known.has(key));
}

/**
 * Sets the prior-year amount of a row, in shekels and positive on the row's own side. The remark
 * the row already has is kept; a new override has none.
 */
export function setPriorOverrideAmount(
  settings: StatementsSettings,
  key: string,
  amount: number,
): StatementsSettings {
  return {
    ...settings,
    priorOverrides: {
      ...settings.priorOverrides,
      [key]: { ...settings.priorOverrides?.[key], amount },
    },
  };
}

/**
 * Sets the remark of a row's prior-year override; a row with no override has no remark. An empty
 * remark is left out: the row then prints its amount with no footnote.
 */
export function setPriorOverrideRemark(
  settings: StatementsSettings,
  key: string,
  remark: string,
): StatementsSettings {
  const current = settings.priorOverrides?.[key];
  if (!current) {
    return settings;
  }
  return {
    ...settings,
    priorOverrides: {
      ...settings.priorOverrides,
      [key]: remark === '' ? { amount: current.amount } : { amount: current.amount, remark },
    },
  };
}

/** Removes the prior-year override of a row. */
export function removePriorOverride(settings: StatementsSettings, key: string): StatementsSettings {
  if (!settings.priorOverrides || !(key in settings.priorOverrides)) {
    return settings;
  }
  const { [key]: _removed, ...priorOverrides } = settings.priorOverrides;
  return { ...settings, priorOverrides };
}

/**
 * The amount a person typed, in shekels: digits with an optional minus sign and decimals. A comma
 * is read only as the separator of thousands, between groups of three digits ("1,234,567.89"):
 * anywhere else it may be a decimal comma, and "1,5" read as 15 would print. Null for anything
 * else, an empty text included.
 */
export function parseAmount(text: string): number | null {
  const compact = text.replace(/\s/g, '').replace(/^\u2212/, '-');
  if (!/^-?((\d{1,3}(,\d{3})+|\d+)(\.\d*)?|\.\d+)$/.test(compact)) {
    return null;
  }
  const amount = Number(compact.replaceAll(',', ''));
  return Number.isFinite(amount) ? amount : null;
}

// ── Template nodes ────────────────────────────────────────────────────────────────────────────

/** A template node as the picker offers it. */
export type NodeOption = {
  id: string;
  /** The node's place in the template: its headings from the top, then itself. */
  path: string;
  isHeading: boolean;
  /** Its name in the dynamic report, when the path does not end with it. */
  name?: string;
  /**
   * How many accounts the template places under a heading, at any depth: what a row linked to it
   * adds up. Null for an account.
   */
  accountCount: number | null;
  /**
   * True for a heading the template places no accounts under and sends none to: a link to it adds
   * nothing in any year.
   */
  isEmpty: boolean;
};

export const PATH_SEPARATOR = ' > ';

/**
 * How many accounts each heading of a template has under it, at any depth, by its id. An account
 * placed twice under a heading is counted once, as the statements count it.
 */
export function accountCounts(nodes: readonly TemplateNode[]): Map<string, number> {
  const headings = new Map(nodes.filter(node => node.isHeading).map(node => [node.id, node]));
  const accountsOf = new Map<string, Set<string>>(
    [...headings.keys()].map(id => [id, new Set<string>()]),
  );
  for (const node of nodes) {
    if (node.isHeading) {
      continue;
    }
    const seen = new Set<string>();
    let parent = headings.get(node.parent);
    while (parent && !seen.has(parent.id)) {
      accountsOf.get(parent.id)!.add(node.id);
      seen.add(parent.id);
      parent = headings.get(parent.parent);
    }
  }
  return new Map([...accountsOf].map(([id, accounts]) => [id, accounts.size]));
}

/**
 * The headings a link to which adds nothing in any year: the template places no accounts under
 * them, and no heading's rule sends accounts to them or to a heading under them.
 */
export function emptyHeadings(nodes: readonly TemplateNode[]): Set<string> {
  // Each heading a rule sends accounts to counts as holding one.
  const received = nodes.flatMap(node =>
    node.isHeading && node.sendsTo !== undefined
      ? [{ id: `\0received-${node.id}`, parent: node.sendsTo, label: '', isHeading: false }]
      : [],
  );
  const counts = accountCounts([...nodes, ...received]);
  return new Set([...counts].filter(([, count]) => count === 0).map(([id]) => id));
}

/** Every node of a template with its path, in the template's order. */
export function nodeOptions(nodes: readonly TemplateNode[]): NodeOption[] {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const counts = accountCounts(nodes);
  const empty = emptyHeadings(nodes);
  const pathOf = (node: TemplateNode): string => {
    const labels = [node.label];
    const seen = new Set([node.id]);
    let parent = byId.get(node.parent);
    while (parent && !seen.has(parent.id)) {
      labels.unshift(parent.label);
      seen.add(parent.id);
      parent = byId.get(parent.parent);
    }
    return labels.join(PATH_SEPARATOR);
  };
  return nodes.map(node => ({
    id: node.id,
    path: pathOf(node),
    isHeading: node.isHeading,
    ...(node.name === undefined ? {} : { name: node.name }),
    accountCount: node.isHeading ? (counts.get(node.id) ?? 0) : null,
    isEmpty: node.isHeading && empty.has(node.id),
  }));
}

// ── Flags ─────────────────────────────────────────────────────────────────────────────────────

export type SettingsFlags = {
  /**
   * Keys of the items and note rows that add up nothing: no template node is linked to them. An
   * item that has note rows is not flagged itself; its rows are.
   */
  unlinked: Set<string>;
  /** By row key, the linked node IDs the statement's template no longer has. */
  missing: Map<string, string[]>;
  /**
   * By row key, the linked headings that have no accounts under them in the template and are sent
   * none (`emptyHeadings`): such a link adds nothing, and a row with no other link prints nothing.
   */
  empty: Map<string, string[]>;
  /** The dividend nodes the balance sheet template no longer has. */
  missingDividendNodes: string[];
};

/**
 * What a person should look at before the statements are computed: rows with no links, and links to
 * template nodes that are gone. A statement whose template is not known is not checked for the
 * second.
 */
export function findFlags(
  settings: StatementsSettings,
  templates: StatementTemplateNodes,
): SettingsFlags {
  const flags: SettingsFlags = {
    unlinked: new Set(),
    missing: new Map(),
    empty: new Map(),
    missingDividendNodes: [],
  };
  for (const statement of STATEMENT_KEYS) {
    const nodes = templates[statement];
    const known = nodes ? new Set(nodes.map(node => node.id)) : null;
    const emptyNodes = nodes ? emptyHeadings(nodes) : null;
    const check = (row: StatementItemRow | StatementNoteRow, countsAsUnlinked: boolean) => {
      if (row.nodeIds.length === 0 && countsAsUnlinked) {
        flags.unlinked.add(row.key);
      }
      const gone = known ? row.nodeIds.filter(nodeId => !known.has(nodeId)) : [];
      if (gone.length > 0) {
        flags.missing.set(row.key, gone);
      }
      const empty = emptyNodes ? row.nodeIds.filter(nodeId => emptyNodes.has(nodeId)) : [];
      if (empty.length > 0) {
        flags.empty.set(row.key, empty);
      }
    };
    for (const item of itemsOf(settings, statement)) {
      const noteRows = item.noteRows ?? [];
      check(item, noteRows.length === 0);
      noteRows.forEach(noteRow => check(noteRow, true));
    }
  }
  const { balanceSheet } = templates;
  if (balanceSheet && settings.retainedEarnings) {
    const known = new Set(balanceSheet.map(node => node.id));
    flags.missingDividendNodes = settings.retainedEarnings.dividendNodeIds.filter(
      nodeId => !known.has(nodeId),
    );
  }
  return flags;
}

/** How many rows are flagged, for the line above the editor. */
export function countFlags(flags: SettingsFlags): { unlinked: number; missing: number } {
  return {
    unlinked: flags.unlinked.size,
    missing: flags.missing.size + (flags.missingDividendNodes.length > 0 ? 1 : 0),
  };
}

/** Whether a note's block holds anything a person would miss: removing an empty one asks nothing. */
export function blockHasContent(block: StatementNoteBlock): boolean {
  switch (block.type) {
    case 'text':
      return block.body.trim() !== '';
    case 'breakdown':
      return block.itemKey !== '';
    case 'table':
      return (
        block.rows.length > 0 ||
        block.columns.some(column => column.trim() !== '') ||
        (block.headerGroups ?? []).length > 0
      );
  }
}
