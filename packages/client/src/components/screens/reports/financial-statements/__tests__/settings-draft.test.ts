import { describe, expect, it } from 'vitest';
import {
  accountCounts,
  addBlock,
  addHeaderGroup,
  addNote,
  addNoteRow,
  addTableColumn,
  addTableRow,
  blockHasContent,
  breakdownItems,
  countFlags,
  emptyHeadings,
  findFlags,
  formatSettings,
  headerGroupsSpan,
  moveBlock,
  moveNote,
  moveNoteRow,
  namedKeys,
  nodeOptions,
  orphanOverrides,
  overridableRows,
  parseAmount,
  parseSettings,
  parseStructure,
  printsIntegralNotesLine,
  refusalSentences,
  removeBlock,
  removeNote,
  removeNoteRow,
  removePriorOverride,
  removeTableColumn,
  removeTableRow,
  serializeSettings,
  setAlwaysShow,
  setAuditorSignatureLine,
  setBlock,
  setDividendInBrackets,
  setHeaderGroups,
  setIntegralNotesLine,
  setLabelWhenNegative,
  setLinks,
  setNoteKey,
  setOnlyWithSeveralRows,
  setPriorOverrideAmount,
  setPriorOverrideRemark,
  setRowLabel,
  setSplitBy,
  setSplitBySignTo,
  setTableCell,
  setTableColumnName,
  setTableTotalRow,
  setTitle,
  setZeroText,
  splitTargets,
  unusedKey,
  updateRetainedEarnings,
} from '../settings-draft.js';
import type {
  StatementItemRow,
  StatementsSettings,
  StatementTableBlock,
  TemplateNode,
} from '../settings-types.js';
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

    const sumOf = (from: StatementsSettings) =>
      from.statements.balanceSheet.find(row => row.key === 'currentAssets')!;
    const several = setOnlyWithSeveralRows(settings, 'balanceSheet', 'currentAssets', true);
    expect(sumOf(several)).toMatchObject({ onlyWithSeveralRows: true });
    expect(sumOf(setOnlyWithSeveralRows(several, 'balanceSheet', 'currentAssets', false))).toEqual(
      sumOf(settings),
    );
    // a total always prints, so the setting is not for it
    expect(setOnlyWithSeveralRows(settings, 'profitAndLoss', 'netProfit', true)).toEqual(settings);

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

    // and how a row decided what to send goes with where it sent it: alone it is refused
    const byNet = setSplitBy(settingsFixture(), 'balanceSheet', 'suppliers', 'net');
    const withNoteRowSplit = mapNoteRowForTest(byNet);
    const cleaned = removeNoteRow(
      withNoteRowSplit,
      'balanceSheet',
      'debtors',
      'debtors.supplierAdvances',
    );
    expect(item(cleaned, 'suppliers')).not.toHaveProperty('splitBySignTo');
    expect(item(cleaned, 'suppliers')).not.toHaveProperty('splitBy');
    expect(item(cleaned, 'debtors').noteRows![0]).toEqual({
      key: 'debtors.government',
      label: 'מוסדות ממשלתיים',
      nodeIds: ['bs-government'],
    });
    // a row that sends elsewhere is left as it is
    const elsewhere = setSplitBy(
      setSplitBySignTo(settingsFixture(), 'balanceSheet', 'suppliers', 'cash'),
      'balanceSheet',
      'suppliers',
      'net',
    );
    expect(
      item(
        removeNoteRow(elsewhere, 'balanceSheet', 'debtors', 'debtors.supplierAdvances'),
        'suppliers',
      ),
    ).toMatchObject({ splitBySignTo: 'cash', splitBy: 'net' });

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

  it('moves a block up and down, and not past either end', () => {
    const settings = addBlock(settingsFixture(), 'general', 'table');
    const types = (next: StatementsSettings) => next.notes[0]!.blocks.map(block => block.type);
    expect(types(settings)).toEqual(['text', 'table']);
    expect(types(moveBlock(settings, 'general', 1, -1))).toEqual(['table', 'text']);
    expect(types(moveBlock(settings, 'general', 0, 1))).toEqual(['table', 'text']);
    expect(types(moveBlock(settings, 'general', 0, -1))).toEqual(['text', 'table']);
    expect(types(moveBlock(settings, 'general', 1, 1))).toEqual(['text', 'table']);
    // the given settings are left alone
    expect(types(settings)).toEqual(['text', 'table']);
  });

  it('sets the note an item refers to, and leaves the field out for none', () => {
    const settings = settingsFixture();
    const pointed = setNoteKey(settings, 'balanceSheet', 'cash', 'general');
    expect(item(pointed, 'cash').noteKey).toBe('general');
    expect(item(settings, 'cash')).not.toHaveProperty('noteKey');
    expect(item(setNoteKey(pointed, 'balanceSheet', 'cash', null), 'cash')).not.toHaveProperty(
      'noteKey',
    );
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

describe('prior-year figures', () => {
  it('lists the rows that have a figure, then the four rows of the movement', () => {
    const groups = overridableRows(settingsFixture());
    expect(groups.map(group => group.group)).toEqual([
      'balanceSheet',
      'profitAndLoss',
      'retainedEarnings',
    ]);
    expect(groups[0]!.rows.map(row => [row.key, row.kind])).toEqual([
      ['cash', 'item'],
      ['customers', 'item'],
      ['debtors', 'item'],
      ['debtors.government', 'noteRow'],
      ['debtors.supplierAdvances', 'noteRow'],
      ['currentAssets', 'subtotal'],
      ['suppliers', 'item'],
      ['retainedEarnings', 'item'],
    ]);
    expect(groups[2]!.rows).toEqual([
      {
        key: 'retainedEarningsMovement.opening',
        label: 'יתרת עודפים ליום 1 בינואר',
        kind: 'movement',
      },
      { key: 'retainedEarningsMovement.profit', label: 'רווח נקי לשנה', kind: 'movement' },
      { key: 'retainedEarningsMovement.dividend', label: 'דיבידנד שחולק בשנה', kind: 'movement' },
      {
        key: 'retainedEarningsMovement.closing',
        label: 'יתרת עודפים ליום 31 בדצמבר',
        kind: 'movement',
      },
    ]);
    // no movement, no movement rows
    expect(
      overridableRows({ ...settingsFixture(), retainedEarnings: null }).map(group => group.group),
    ).toEqual(['balanceSheet', 'profitAndLoss']);
  });

  it('sets an amount with no remark, keeps the remark of a row that has one', () => {
    const settings = settingsFixture();
    const typed = setPriorOverrideAmount(settings, 'cash', 16_000);
    expect(typed.priorOverrides['cash']).toEqual({ amount: 16_000 });
    expect(
      setPriorOverrideAmount(settings, 'debtors.government', 900).priorOverrides[
        'debtors.government'
      ],
    ).toEqual({ amount: 900, remark: 'reclassified' });
    expect(settings.priorOverrides).not.toHaveProperty('cash');
  });

  it('sets a remark only on a row that has an amount, and leaves an empty one out', () => {
    const settings = settingsFixture();
    expect(setPriorOverrideRemark(settings, 'cash', 'x')).toBe(settings);
    expect(
      setPriorOverrideRemark(settings, 'debtors.government', '').priorOverrides[
        'debtors.government'
      ],
    ).toEqual({ amount: 1200 });
    expect(
      setPriorOverrideRemark(settings, 'debtors.government', 'As signed').priorOverrides[
        'debtors.government'
      ],
    ).toEqual({ amount: 1200, remark: 'As signed' });
  });

  it('removes an override, and names the ones whose row is gone', () => {
    const settings = settingsFixture();
    expect(removePriorOverride(settings, 'debtors.government').priorOverrides).toEqual({});
    expect(removePriorOverride(settings, 'cash')).toBe(settings);
    expect(orphanOverrides(settings)).toEqual([]);
    const stale = {
      ...settings,
      retainedEarnings: null,
      priorOverrides: {
        gone: { amount: 1, remark: '' },
        'retainedEarningsMovement.opening': { amount: 2, remark: '' },
        cash: { amount: 3, remark: '' },
      },
    };
    expect(orphanOverrides(stale)).toEqual(['gone', 'retainedEarningsMovement.opening']);
  });

  it('reads a typed amount, and nothing from text that is not one', () => {
    expect(parseAmount('1500')).toBe(1500);
    expect(parseAmount(' 1,234,567.89 ')).toBe(1_234_567.89);
    expect(parseAmount('-250')).toBe(-250);
    expect(parseAmount('\u2212250')).toBe(-250);
    expect(parseAmount('.5')).toBe(0.5);
    expect(parseAmount('12.')).toBe(12);
    for (const text of ['', ' ', '-', '.', '1e5', '(100)', '12a', '1.2.3', 'Infinity']) {
      expect(parseAmount(text), text).toBeNull();
    }
  });

  it('reads a comma only between groups of three digits', () => {
    expect(parseAmount('1,500')).toBe(1500);
    expect(parseAmount('-12,345.5')).toBe(-12_345.5);
    expect(parseAmount('999,999,999')).toBe(999_999_999);
    // a decimal comma, a slip of the hand or a group of the wrong size is never guessed at
    for (const text of ['1,5', '1,00', '1,50', '12,34', '1,2345', '1234,567', ',500', '1,', '1,,500', '1,500,5', '1.5,000', '0,5']) {
      expect(parseAmount(text), text).toBeNull();
    }
  });
});

describe('template nodes and flags', () => {
  it('shows each node by its path from the top of the template', () => {
    const options = nodeOptions(BALANCE_SHEET_NODES);
    expect(options.find(option => option.id === 'bs-customers')).toEqual({
      id: 'bs-customers',
      path: 'נכסים שוטפים > לקוחות',
      isHeading: true,
      accountCount: 1,
      isEmpty: false,
    });
    expect(options.find(option => option.id === 'acc-globex')).toEqual({
      id: 'acc-globex',
      path: 'נכסים שוטפים > לקוחות > גלובקס מדיה',
      isHeading: false,
      accountCount: null,
      isEmpty: false,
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
    expect(flags.empty.size).toBe(0);
    expect(flags.missingDividendNodes).toEqual([]);
    expect(countFlags(flags)).toEqual({ unlinked: 2, missing: 1 });
  });

  /*
   * A heading with sort-code headings under it, beside an empty heading that carries the same
   * Hebrew label and another name in the dynamic report.
   */
  const FIXED_ASSET_NODES: TemplateNode[] = [
    { id: 'fixed-net', parent: '0', label: 'רכוש קבוע, נטו', isHeading: true },
    {
      id: 'fixed-empty',
      parent: 'fixed-net',
      label: 'רכוש קבוע, נטו',
      name: 'Fixed Assets, Net',
      isHeading: true,
    },
    { id: '200', parent: 'fixed-net', label: '200 — רכוש', isHeading: true },
    { id: 'computers', parent: '200', label: 'מחשבים', isHeading: false },
    { id: 'equipment', parent: '200', label: 'ציוד', isHeading: false },
    { id: '210', parent: 'fixed-net', label: '210 — פחת נצבר', isHeading: true },
    { id: 'depreciation', parent: '210', label: 'Accumulated Depreciation', isHeading: false },
  ];

  it('counts the accounts under a heading at any depth, and none under an empty one', () => {
    expect(Object.fromEntries(accountCounts(FIXED_ASSET_NODES))).toEqual({
      'fixed-net': 3,
      'fixed-empty': 0,
      '200': 2,
      '210': 1,
    });
    const options = nodeOptions(FIXED_ASSET_NODES);
    expect(options.find(option => option.id === 'fixed-net')).toEqual({
      id: 'fixed-net',
      path: 'רכוש קבוע, נטו',
      isHeading: true,
      accountCount: 3,
      isEmpty: false,
    });
    // the look-alike: told apart by its name in the dynamic report and by holding no accounts
    expect(options.find(option => option.id === 'fixed-empty')).toEqual({
      id: 'fixed-empty',
      path: 'רכוש קבוע, נטו > רכוש קבוע, נטו',
      isHeading: true,
      name: 'Fixed Assets, Net',
      accountCount: 0,
      isEmpty: true,
    });
  });

  it('flags a row linked to a heading that has no accounts under it', () => {
    const linkedTo = (nodeIds: string[]) =>
      findFlags(setLinks(settingsFixture(), 'balanceSheet', 'cash', nodeIds), {
        balanceSheet: FIXED_ASSET_NODES,
        profitAndLoss: null,
      }).empty.get('cash');
    expect(linkedTo(['fixed-empty'])).toEqual(['fixed-empty']);
    expect(linkedTo(['fixed-net'])).toBeUndefined();
    expect(linkedTo(['computers', 'equipment', 'depreciation'])).toBeUndefined();
    // a link the template no longer has is missing, not empty
    expect(linkedTo(['gone'])).toBeUndefined();
  });

  it('does not call a heading empty when a rule sends accounts to it or to one under it', () => {
    const nodes: TemplateNode[] = [
      { id: 'advances', parent: '0', label: 'מקדמות', isHeading: true },
      { id: 'advances-suppliers', parent: 'advances', label: 'מקדמות לספקים', isHeading: true },
      { id: 'unused', parent: '0', label: 'אחר', isHeading: true },
      { id: 'suppliers', parent: '0', label: 'ספקים', isHeading: true, sendsTo: 'advances-suppliers' },
      { id: 'supplier', parent: 'suppliers', label: 'ספק', isHeading: false },
    ];
    expect([...emptyHeadings(nodes)]).toEqual(['unused']);
    expect(nodeOptions(nodes).find(option => option.id === 'advances')).toMatchObject({
      accountCount: 0,
      isEmpty: false,
    });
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

/** The fixture's government note row, sending its other side to the advances row by its net. */
function mapNoteRowForTest(settings: StatementsSettings): StatementsSettings {
  return setSplitBy(
    setSplitBySignTo(settings, 'balanceSheet', 'debtors.government', 'debtors.supplierAdvances'),
    'balanceSheet',
    'debtors.government',
    'net',
  );
}

describe('wording and print options', () => {
  it('keeps a caption only while it has text, and drops the part when none is left', () => {
    const settings = settingsFixture();
    const one = setTitle(settings, 'note', 'באור');
    expect(one.titles).toEqual({ note: 'באור' });
    expect(setTitle(one, 'currency', 'אלפי ש"ח').titles).toEqual({
      note: 'באור',
      currency: 'אלפי ש"ח',
    });
    expect(setTitle(one, 'note', '   ')).not.toHaveProperty('titles');
    expect(settings).not.toHaveProperty('titles');
  });

  it('tells the standard line under each statement from no line', () => {
    const settings = settingsFixture();
    expect(printsIntegralNotesLine(settings)).toBe(true);
    const own = setIntegralNotesLine(settings, 'שורה בדויה.');
    expect(own.texts).toEqual({ integralNotesLine: 'שורה בדויה.' });
    expect(printsIntegralNotesLine(own)).toBe(true);
    const off = setIntegralNotesLine(own, false);
    expect(off.texts).toEqual({ integralNotesLine: '' });
    expect(printsIntegralNotesLine(off)).toBe(false);
    // the standard line again: nothing is written
    expect(setIntegralNotesLine(off, null)).not.toHaveProperty('texts');
    expect(setIntegralNotesLine(own, '  ')).not.toHaveProperty('texts');
  });

  it('writes the zero text only where it is not the dash', () => {
    const settings = settingsFixture();
    const zero = setZeroText(settings, 'statements', '0');
    expect(zero.zeroText).toEqual({ statements: '0' });
    expect(setZeroText(zero, 'notes', '0').zeroText).toEqual({ statements: '0', notes: '0' });
    expect(setZeroText(zero, 'statements', '-')).not.toHaveProperty('zeroText');
  });

  it('writes the dividend brackets and the auditor line only off their defaults', () => {
    const settings = settingsFixture();
    const plain = setDividendInBrackets(settings, false);
    expect(plain.retainedEarnings?.dividendInBrackets).toBe(false);
    expect(setDividendInBrackets(plain, true).retainedEarnings).not.toHaveProperty(
      'dividendInBrackets',
    );
    // no movement, nothing to set
    const without = { ...settings, retainedEarnings: null };
    expect(setDividendInBrackets(without, false).retainedEarnings).toBeNull();

    const signed = setAuditorSignatureLine(settings, true);
    expect(signed.auditorReport.signatureLine).toBe(true);
    expect(setAuditorSignatureLine(signed, false).auditorReport).not.toHaveProperty(
      'signatureLine',
    );
  });

  it('decides by the net only on a row that sends its other side somewhere', () => {
    const settings = settingsFixture();
    const rowOf = (from: typeof settings, key: string) =>
      from.statements.balanceSheet.find(row => row.key === key);
    const net = setSplitBy(settings, 'balanceSheet', 'suppliers', 'net');
    expect(rowOf(net, 'suppliers')).toMatchObject({ splitBy: 'net' });
    expect(rowOf(setSplitBy(net, 'balanceSheet', 'suppliers', 'account'), 'suppliers')).not.toHaveProperty(
      'splitBy',
    );
    // cash sends nothing
    expect(rowOf(setSplitBy(settings, 'balanceSheet', 'cash', 'net'), 'cash')).not.toHaveProperty(
      'splitBy',
    );
    // and a row that stops sending forgets how it decided
    const stopped = rowOf(setSplitBySignTo(net, 'balanceSheet', 'suppliers', null), 'suppliers');
    expect(stopped).not.toHaveProperty('splitBy');
    expect(stopped).not.toHaveProperty('splitBySignTo');
    // another target keeps it
    expect(
      rowOf(setSplitBySignTo(net, 'balanceSheet', 'suppliers', 'cash'), 'suppliers'),
    ).toMatchObject({ splitBySignTo: 'cash', splitBy: 'net' });
  });

  it('marks the total row of a table and groups its columns', () => {
    const table: StatementTableBlock = {
      type: 'table',
      columns: ['', 'עלות', 'פחת'],
      rows: [['מחשבים', '9,000', '3,000']],
    };
    expect(setTableTotalRow(table, true)).toMatchObject({ totalRow: true });
    expect(setTableTotalRow(setTableTotalRow(table, true), false)).toEqual(table);

    const first = addHeaderGroup(table);
    expect(first.headerGroups).toEqual([{ label: '', span: 3 }]);
    expect(headerGroupsSpan(first)).toBe(3);
    // all the columns are covered: one more is one too many, for the person to fix
    expect(headerGroupsSpan(addHeaderGroup(first))).toBe(4);
    const narrowed = setHeaderGroups(table, [{ label: '', span: 1 }]);
    expect(addHeaderGroup(narrowed).headerGroups).toEqual([
      { label: '', span: 1 },
      { label: '', span: 2 },
    ]);
    expect(setHeaderGroups(first, [])).toEqual(table);
    expect(headerGroupsSpan(table)).toBe(0);
  });
});

describe('keys that are never given twice', () => {
  it('counts up from the highest key ever taken, never into a gap', () => {
    expect(unusedKey([], 'note')).toBe('note1');
    expect(unusedKey(['note1', 'note4'], 'note')).toBe('note5');
    // other prefixes and keys that only start alike do not count
    expect(unusedKey(['cash.row3', 'cash.row12x', 'cashier.row9', 'note7'], 'cash.row')).toBe(
      'cash.row4',
    );
  });

  it('names the rows, the notes and the rows of the prior-year overrides', () => {
    const settings = settingsFixture();
    settings.priorOverrides = { 'gone.row2': { amount: 1 } };
    const keys = namedKeys(settings);
    for (const key of ['cash', 'debtors.government', 'netProfit', 'general', 'gone.row2']) {
      expect(keys.has(key), key).toBe(true);
    }
  });

  it('gives a new note row a key that no row, override or reserved key has', () => {
    const settings = settingsFixture();
    settings.priorOverrides = { 'cash.row2': { amount: 1 } };
    const added = addNoteRow(settings, 'balanceSheet', 'cash', 'שורה', ['cash.row5']);
    expect(added.statements.balanceSheet[1]).toMatchObject({
      noteRows: [{ key: 'cash.row6', label: 'שורה', nodeIds: [] }],
    });
    // removed and added again in the same draft: the key of the removed row is the caller's to
    // reserve, as the editor does
    const removed = removeNoteRow(added, 'balanceSheet', 'cash', 'cash.row6');
    expect(
      addNoteRow(removed, 'balanceSheet', 'cash', 'שורה', ['cash.row5', 'cash.row6']).statements
        .balanceSheet[1],
    ).toMatchObject({ noteRows: [{ key: 'cash.row7' }] });
    expect(addNote(settings, 'ביאור', ['note3']).notes.at(-1)!.key).toBe('note4');
  });
});

describe('what the structure dialog may apply', () => {
  const parsed = (change: (settings: Record<string, any>) => void) => {
    const settings = JSON.parse(JSON.stringify(settingsFixture())) as Record<string, any>;
    change(settings);
    return parseStructure(JSON.stringify(settings));
  };

  it('fills in prior-year overrides that were left out', () => {
    const result = parsed(settings => {
      delete settings['priorOverrides'];
    });
    expect(result.problem).toBeNull();
    expect(result.settings!.priorOverrides).toEqual({});
    // and the editor's own readers take them
    expect(overridableRows(result.settings!).length).toBeGreaterThan(0);
    expect(orphanOverrides(result.settings!)).toEqual([]);
  });

  it('refuses shapes the forms cannot show', () => {
    const broken: [string, (settings: Record<string, any>) => void][] = [
      ['a table without columns', s => delete s['notes'][2].blocks[0].columns],
      ['a table whose rows are not lists', s => (s['notes'][2].blocks[0].rows = ['x'])],
      ['a table cell that is a number', s => (s['notes'][2].blocks[0].rows = [[1, 2]])],
      ['a text without a body', s => delete s['notes'][0].blocks[0].body],
      ['a block of no known type', s => (s['notes'][0].blocks[0] = { type: 'chart' })],
      ['a block that is not an object', s => (s['notes'][0].blocks[0] = 'text')],
      ['a note without a title', s => delete s['notes'][0].title],
      ['a row without a label', s => delete s['statements'].balanceSheet[1].label],
      ['a note row without a key', s => delete s['statements'].balanceSheet[3].noteRows[0].key],
      ['a term that is not an object', s => (s['statements'].balanceSheet[4].terms = ['cash'])],
      ['overrides that are a list', s => (s['priorOverrides'] = [])],
      ['an override without an amount', s => (s['priorOverrides'] = { cash: { remark: 'x' } })],
      ['titles that are not texts', s => (s['titles'] = { note: 5 })],
      ['header groups that are not groups', s => (s['notes'][2].blocks[0].headerGroups = ['x'])],
      ['a signatory that is a text', s => (s['approval'].signatories = ['x'])],
    ];
    for (const [name, change] of broken) {
      expect(parsed(change), name).toEqual({ settings: null, problem: 'shape' });
    }
    // while the whole fixture, and what the forms add, passes
    expect(parsed(() => undefined).problem).toBeNull();
    expect(
      parsed(s => {
        s['titles'] = { note: 'באור' };
        s['texts'] = { integralNotesLine: '' };
        s['zeroText'] = { notes: '0' };
        s['notes'][2].blocks[0].headerGroups = [{ label: '', span: 2 }];
        s['notes'][2].blocks[0].totalRow = true;
      }).problem,
    ).toBeNull();
  });

  it('tells a block that holds something from an empty one', () => {
    expect(blockHasContent({ type: 'text', body: '  ' })).toBe(false);
    expect(blockHasContent({ type: 'text', body: 'x' })).toBe(true);
    expect(blockHasContent({ type: 'table', columns: [''], rows: [] })).toBe(false);
    expect(blockHasContent({ type: 'table', columns: ['סוג'], rows: [] })).toBe(true);
    expect(blockHasContent({ type: 'table', columns: [''], rows: [['']] })).toBe(true);
    expect(blockHasContent({ type: 'breakdown', itemKey: '' })).toBe(false);
    expect(blockHasContent({ type: 'breakdown', itemKey: 'debtors' })).toBe(true);
  });
});
