import { describe, expect, it } from 'vitest';
import {
  addBlock,
  addNote,
  addNoteRow,
  addTableColumn,
  addTableRow,
  breakdownItems,
  countFlags,
  findFlags,
  formatSettings,
  moveNote,
  moveNoteRow,
  nodeOptions,
  parseSettings,
  parseStructure,
  refusalSentences,
  removeBlock,
  removeNote,
  removeNoteRow,
  removeTableColumn,
  removeTableRow,
  serializeSettings,
  setAlwaysShow,
  setBlock,
  setLabelWhenNegative,
  setLinks,
  setRowLabel,
  setSplitBySignTo,
  setTableCell,
  setTableColumnName,
  splitTargets,
  unusedKey,
  updateRetainedEarnings,
} from '../settings-draft.js';
import type { StatementItemRow, StatementsSettings, StatementTableBlock } from '../settings-types.js';
import { BALANCE_SHEET_NODES, PROFIT_AND_LOSS_NODES, settingsFixture } from './fixtures.js';

const item = (settings: StatementsSettings, key: string): StatementItemRow => {
  const found = [...settings.statements.balanceSheet, ...settings.statements.profitAndLoss].find(
    row => row.key === key,
  );
  if (found?.kind !== 'item') {
    throw new Error(`No item "${key}"`);
  }
  return found;
};

describe('reading and writing the settings', () => {
  it('reads what it wrote, and gives null for a year with no settings', () => {
    const settings = settingsFixture();
    expect(parseSettings(serializeSettings(settings))).toEqual(settings);
    expect(parseSettings(null)).toBeNull();
    expect(parseSettings('')).toBeNull();
  });

  it('does not take text that is not settings for settings', () => {
    expect(parseSettings('{')).toBeNull();
    expect(parseSettings('{"version":1}')).toBeNull();
    expect(parseSettings('[]')).toBeNull();
  });

  it('tells invalid JSON from JSON of another shape in the structure dialog', () => {
    const settings = settingsFixture();
    expect(parseStructure(formatSettings(settings))).toEqual({ settings, problem: null });
    expect(parseStructure('{ not json')).toEqual({ settings: null, problem: 'json' });
    expect(parseStructure('{"statements":{}}')).toEqual({ settings: null, problem: 'shape' });
    // an item without its links would crash the editor, so it is not taken
    const broken = structuredClone(settings) as unknown as {
      statements: { balanceSheet: Record<string, unknown>[] };
    };
    delete broken.statements.balanceSheet[1]!['nodeIds'];
    expect(parseStructure(JSON.stringify(broken)).problem).toBe('shape');
  });

  it('formats the settings over several lines', () => {
    expect(formatSettings(settingsFixture())).toContain('\n  "version": 1');
  });

  it("splits a refusal into the server's sentences", () => {
    expect(
      refusalSentences(
        'The key "cash" is used by more than one row.\n\n  The item "x" points at the note "y", which does not exist.\n',
      ),
    ).toEqual([
      'The key "cash" is used by more than one row.',
      'The item "x" points at the note "y", which does not exist.',
    ]);
  });
});

describe('rows of a statement', () => {
  it('sets the label of an item and of a note row, leaving the given settings alone', () => {
    const settings = settingsFixture();
    const before = serializeSettings(settings);
    const renamed = setRowLabel(settings, 'balanceSheet', 'customers', 'לקוחות והמחאות לגבייה');
    expect(item(renamed, 'customers').label).toBe('לקוחות והמחאות לגבייה');
    const noteRenamed = setRowLabel(settings, 'balanceSheet', 'debtors.government', 'רשויות');
    expect(item(noteRenamed, 'debtors').noteRows![0]!.label).toBe('רשויות');
    expect(serializeSettings(settings)).toBe(before);
  });

  it('sets the links of an item and of a note row, once each', () => {
    const settings = settingsFixture();
    const linked = setLinks(settings, 'balanceSheet', 'cash', ['a', 'b', 'a']);
    expect(item(linked, 'cash').nodeIds).toEqual(['a', 'b']);
    const noteLinked = setLinks(settings, 'balanceSheet', 'debtors.supplierAdvances', ['c']);
    expect(item(noteLinked, 'debtors').noteRows![1]!.nodeIds).toEqual(['c']);
    // a key of the other statement changes nothing
    expect(setLinks(settings, 'profitAndLoss', 'cash', ['a'])).toEqual(settings);
  });

  it('leaves the optional fields out when they are cleared', () => {
    const settings = settingsFixture();
    const cleared = setLabelWhenNegative(settings, 'balanceSheet', 'retainedEarnings', '  ');
    expect('labelWhenNegative' in item(cleared, 'retainedEarnings')).toBe(false);
    expect(
      item(setLabelWhenNegative(settings, 'balanceSheet', 'cash', 'משיכת יתר'), 'cash')
        .labelWhenNegative,
    ).toBe('משיכת יתר');

    const shown = setAlwaysShow(settings, 'balanceSheet', 'cash', true);
    expect(item(shown, 'cash').alwaysShow).toBe(true);
    expect('alwaysShow' in item(setAlwaysShow(shown, 'balanceSheet', 'cash', false), 'cash')).toBe(
      false,
    );

    const unsplit = setSplitBySignTo(settings, 'balanceSheet', 'suppliers', null);
    expect('splitBySignTo' in item(unsplit, 'suppliers')).toBe(false);
    const split = setSplitBySignTo(settings, 'balanceSheet', 'debtors.government', 'cash');
    expect(item(split, 'debtors').noteRows![0]!.splitBySignTo).toBe('cash');
  });

  it('offers every other item and note row of the statement as a split target', () => {
    const targets = splitTargets(settingsFixture(), 'balanceSheet', 'suppliers');
    expect(targets.map(target => target.key)).toEqual([
      'cash',
      'customers',
      'debtors',
      'debtors.government',
      'debtors.supplierAdvances',
      'retainedEarnings',
    ]);
    expect(targets[3]!.label).toBe('חייבים ויתרות חובה > מוסדות ממשלתיים');
  });

  it('adds a note row with a key nothing uses', () => {
    const settings = settingsFixture();
    const once = addNoteRow(settings, 'balanceSheet', 'cash', 'שורה חדשה');
    const twice = addNoteRow(once, 'balanceSheet', 'cash', 'שורה חדשה');
    expect(item(twice, 'cash').noteRows).toEqual([
      { key: 'cash.row1', label: 'שורה חדשה', nodeIds: [] },
      { key: 'cash.row2', label: 'שורה חדשה', nodeIds: [] },
    ]);
    expect(unusedKey(new Set(['note1', 'note2']), 'note')).toBe('note3');
  });

  it('removes a note row with what pointed at it', () => {
    const removed = removeNoteRow(
      settingsFixture(),
      'balanceSheet',
      'debtors',
      'debtors.supplierAdvances',
    );
    expect(item(removed, 'debtors').noteRows!.map(row => row.key)).toEqual(['debtors.government']);
    // the suppliers sent it their debit balances
    expect('splitBySignTo' in item(removed, 'suppliers')).toBe(false);

    const none = removeNoteRow(removed, 'balanceSheet', 'debtors', 'debtors.government');
    expect('noteRows' in item(none, 'debtors')).toBe(false);
    expect(none.priorOverrides).toEqual({});
  });

  it('moves a note row within its item, and not past either end', () => {
    const settings = settingsFixture();
    const keys = (moved: StatementsSettings) => item(moved, 'debtors').noteRows!.map(r => r.key);
    const down = moveNoteRow(settings, 'balanceSheet', 'debtors', 'debtors.government', 1);
    expect(keys(down)).toEqual(['debtors.supplierAdvances', 'debtors.government']);
    expect(keys(moveNoteRow(down, 'balanceSheet', 'debtors', 'debtors.government', 1))).toEqual(
      keys(down),
    );
    expect(keys(moveNoteRow(settings, 'balanceSheet', 'debtors', 'debtors.government', -1))).toEqual(
      keys(settings),
    );
  });
});

describe('retained earnings', () => {
  it('changes the movement, and nothing when the settings have none', () => {
    const settings = settingsFixture();
    const changed = updateRetainedEarnings(settings, current => ({
      ...current,
      dividendNodeIds: ['bs-retained'],
    }));
    expect(changed.retainedEarnings!.dividendNodeIds).toEqual(['bs-retained']);
    const without = { ...settings, retainedEarnings: null };
    expect(updateRetainedEarnings(without, current => ({ ...current, title: 'x' }))).toBe(without);
  });
});

describe('notes', () => {
  it('adds a note at the end, not reviewed, under a key of its own', () => {
    const added = addNote(addNote(settingsFixture(), 'ביאור חדש'), 'ביאור חדש');
    expect(added.notes.slice(-2)).toEqual([
      { key: 'note1', title: 'ביאור חדש', reviewed: false, blocks: [{ type: 'text', body: '' }] },
      { key: 'note2', title: 'ביאור חדש', reviewed: false, blocks: [{ type: 'text', body: '' }] },
    ]);
  });

  it('removes a note, and the pointer of the item it detailed', () => {
    const removed = removeNote(settingsFixture(), 'debtors');
    expect(removed.notes.map(note => note.key)).toEqual(['general', 'shareCapital']);
    expect('noteKey' in item(removed, 'debtors')).toBe(false);
  });

  it('moves a note up and down', () => {
    const settings = settingsFixture();
    const keys = (moved: StatementsSettings) => moved.notes.map(note => note.key);
    expect(keys(moveNote(settings, 'shareCapital', -1))).toEqual([
      'general',
      'shareCapital',
      'debtors',
    ]);
    expect(keys(moveNote(settings, 'general', 1))).toEqual(['debtors', 'general', 'shareCapital']);
    expect(keys(moveNote(settings, 'general', -1))).toEqual(keys(settings));
    expect(moveNote(settings, 'nothing', 1)).toBe(settings);
  });

  it('adds, replaces and removes blocks', () => {
    const settings = settingsFixture();
    expect(breakdownItems(settings)).toEqual([{ key: 'debtors', label: 'חייבים ויתרות חובה' }]);
    const added = addBlock(addBlock(settings, 'general', 'breakdown'), 'general', 'table');
    expect(added.notes[0]!.blocks).toEqual([
      { type: 'text', body: '' },
      { type: 'breakdown', itemKey: 'debtors' },
      { type: 'table', columns: [''], rows: [] },
    ]);
    const typed = setBlock(added, 'general', 0, { type: 'text', body: '{{company}} נוסדה ב-2019' });
    expect(typed.notes[0]!.blocks[0]).toEqual({ type: 'text', body: '{{company}} נוסדה ב-2019' });
    expect(removeBlock(typed, 'general', 1).notes[0]!.blocks.map(block => block.type)).toEqual([
      'text',
      'table',
    ]);
  });

  it('keeps every row of a table as wide as its columns', () => {
    let table: StatementTableBlock = { type: 'table', columns: ['סוג הנכס'], rows: [] };
    table = addTableRow(table);
    table = addTableColumn(table);
    table = setTableColumnName(table, 1, 'שיעור פחת');
    table = setTableCell(table, 0, 0, 'מחשבים');
    table = setTableCell(table, 0, 1, '33%');
    table = addTableRow(table);
    expect(table).toEqual({
      type: 'table',
      columns: ['סוג הנכס', 'שיעור פחת'],
      rows: [
        ['מחשבים', '33%'],
        ['', ''],
      ],
    });
    expect(removeTableColumn(table, 0)).toEqual({
      type: 'table',
      columns: ['שיעור פחת'],
      rows: [['33%'], ['']],
    });
    expect(removeTableRow(table, 0).rows).toEqual([['', '']]);
  });
});

describe('template nodes and flags', () => {
  it('shows each node by its path from the top of the template', () => {
    const options = nodeOptions(BALANCE_SHEET_NODES);
    expect(options.find(option => option.id === 'bs-customers')).toEqual({
      id: 'bs-customers',
      path: 'נכסים שוטפים > לקוחות',
      isHeading: true,
    });
    expect(options.find(option => option.id === 'acc-globex')).toEqual({
      id: 'acc-globex',
      path: 'נכסים שוטפים > לקוחות > גלובקס מדיה',
      isHeading: false,
    });
  });

  it('does not loop on a template whose nodes point at each other', () => {
    expect(
      nodeOptions([
        { id: 'a', parent: 'b', label: 'A', isHeading: true },
        { id: 'b', parent: 'a', label: 'B', isHeading: true },
      ]).map(option => option.path),
    ).toEqual(['B > A', 'A > B']);
  });

  it('flags rows with no links and links the template no longer has', () => {
    const flags = findFlags(settingsFixture(), {
      balanceSheet: BALANCE_SHEET_NODES,
      profitAndLoss: PROFIT_AND_LOSS_NODES,
    });
    // debtors has note rows, so its rows are flagged and not the item
    expect([...flags.unlinked]).toEqual(['cash', 'debtors.supplierAdvances']);
    expect([...flags.missing]).toEqual([['suppliers', ['bs-gone']]]);
    expect(flags.missingDividendNodes).toEqual([]);
    expect(countFlags(flags)).toEqual({ unlinked: 2, missing: 1 });
  });

  it('cannot call a link missing without the template, and still flags the unlinked', () => {
    const settings = updateRetainedEarnings(settingsFixture(), current => ({
      ...current,
      dividendNodeIds: ['bs-old-dividend'],
    }));
    const unknown = findFlags(settings, { balanceSheet: null, profitAndLoss: null });
    expect(unknown.missing.size).toBe(0);
    expect(unknown.missingDividendNodes).toEqual([]);
    expect(unknown.unlinked.has('cash')).toBe(true);

    const known = findFlags(settings, { balanceSheet: BALANCE_SHEET_NODES, profitAndLoss: null });
    expect(known.missingDividendNodes).toEqual(['bs-old-dividend']);
    expect(countFlags(known).missing).toBe(2);
  });
});
