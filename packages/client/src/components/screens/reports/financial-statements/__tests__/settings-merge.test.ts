import { describe, expect, it } from 'vitest';
import { addNote, addNoteRow, moveNote, removeNote, removeNoteRow, updateNote } from '../settings-draft.js';
import { mergeSettings, settingText } from '../settings-merge.js';
import { referenceProblems } from '../settings-references.js';
import type {
  StatementItemRow,
  StatementNoteBlock,
  StatementRow,
  StatementsSettings,
  StatementSumRow,
} from '../settings-types.js';
import { settingsFixture } from './fixtures.js';

const text = (body: string): StatementNoteBlock => ({ type: 'text', body });
const table = (rows: string[][]): StatementNoteBlock => ({
  type: 'table',
  columns: rows[0]!.map((_cell, at) => `Column ${at + 1}`),
  rows,
});

/** The fixture with the notes the tests change: `general`, `policies` and `loans` */
function base(): StatementsSettings {
  const settings = settingsFixture();
  // its note is not among these
  Object.assign(settings.statements.balanceSheet[3]!, { noteKey: 'general' });
  settings.notes = [
    { key: 'general', title: 'General', reviewed: true, blocks: [text('Founded'), text('Based')] },
    { key: 'policies', title: 'Policies', reviewed: false, blocks: [text('Cost')] },
    {
      key: 'loans',
      title: 'Loans',
      reviewed: false,
      blocks: [
        table([
          ['Bank', '10'],
          ['Owner', '20'],
        ]),
      ],
    },
  ];
  return settings;
}

const setBlocks = (settings: StatementsSettings, key: string, blocks: StatementNoteBlock[]) =>
  updateNote(settings, key, note => ({ ...note, blocks }));
const blocksOf = (settings: StatementsSettings, key: string) =>
  settings.notes.find(note => note.key === key)?.blocks;

describe('mergeSettings', () => {
  it('keeps what each side changed in different notes, rows and sections', () => {
    const mine = setBlocks(base(), 'general', [text('Founded in 2019'), text('Based')]);
    mine.auditorReport = { ...mine.auditorReport, signerName: 'An Auditor' };
    const theirs = setBlocks(base(), 'policies', [text('Fair value')]);
    theirs.statements.balanceSheet[1]!.label = 'Cash at bank';

    const { merged, conflicts } = mergeSettings(base(), mine, theirs);
    expect(conflicts).toEqual([]);
    expect(blocksOf(merged, 'general')).toEqual([text('Founded in 2019'), text('Based')]);
    expect(blocksOf(merged, 'policies')).toEqual([text('Fair value')]);
    expect(merged.statements.balanceSheet[1]!.label).toBe('Cash at bank');
    expect(merged.auditorReport.signerName).toBe('An Auditor');
  });

  it('is the other side as it stands when the draft changed nothing', () => {
    const theirs = setBlocks(base(), 'policies', [text('Fair value')]);
    const { merged, conflicts } = mergeSettings(base(), base(), theirs);
    expect(JSON.stringify(merged)).toBe(JSON.stringify(theirs));
    expect(conflicts).toEqual([]);
  });

  it('merges two paragraphs of one note, and two cells of one table', () => {
    let mine = setBlocks(base(), 'general', [text('Founded in 2019'), text('Based')]);
    mine = setBlocks(mine, 'loans', [table([['Bank', '11'], ['Owner', '20']])]);
    let theirs = setBlocks(base(), 'general', [text('Founded'), text('Based in Haifa')]);
    theirs = setBlocks(theirs, 'loans', [table([['Bank', '10'], ['Owner', '22']])]);
    const { merged, conflicts } = mergeSettings(base(), mine, theirs);
    expect(conflicts).toEqual([]);
    expect(blocksOf(merged, 'general')).toEqual([text('Founded in 2019'), text('Based in Haifa')]);
    expect(blocksOf(merged, 'loans')).toEqual([table([['Bank', '11'], ['Owner', '22']])]);
  });

  it('keeps the draft where both changed one text, and reports the other', () => {
    const mine = setBlocks(base(), 'policies', [text('My policy')]);
    const theirs = setBlocks(base(), 'policies', [text('Their policy')]);
    const { merged, conflicts } = mergeSettings(base(), mine, theirs);
    expect(blocksOf(merged, 'policies')).toEqual([text('My policy')]);
    expect(conflicts).toEqual([
      {
        path: ['notes', 'policies', 'blocks', '1', 'body'],
        kind: 'both-changed',
        other: 'Their policy',
      },
    ]);
  });

  it('never mixes two tables of different sizes: the draft’s stays whole, the other is reported', () => {
    const wide = table([['Bank', '10', 'a'], ['Owner', '20', 'b']]);
    const edited = table([['Bank', '11'], ['Owner', '20']]);
    const { merged, conflicts } = mergeSettings(
      base(),
      setBlocks(base(), 'loans', [edited]),
      setBlocks(base(), 'loans', [wide]),
    );
    expect(blocksOf(merged, 'loans')).toEqual([edited]);
    expect(conflicts.map(({ other }) => other)).toEqual([wide]);
    expect(settingText(conflicts[0]!.other)).toContain('Bank | 10 | a');
  });

  it('does not put a cell on another row when the rows were moved', () => {
    const rows = (...cells: string[][]) => setBlocks(base(), 'loans', [table(cells)]);
    const { merged, conflicts } = mergeSettings(
      rows(['Bank', ''], ['Owner', '']),
      rows(['Owner', ''], ['Bank', '']),
      rows(['Bank', '10'], ['Owner', '']),
    );
    expect(blocksOf(merged, 'loans')).toEqual([table([['Owner', ''], ['Bank', '']])]);
    expect(conflicts.map(({ other }) => other)).toEqual([[['Bank', '10'], ['Owner', '']]]);
  });

  it('keeps a note that one side removed and the other edited, whichever side it was', () => {
    const removed = removeNote(base(), 'policies');
    const edited = setBlocks(base(), 'policies', [text('Fair value')]);
    const here = mergeSettings(base(), removed, edited);
    expect(blocksOf(here.merged, 'policies')).toEqual([text('Fair value')]);
    expect(here.conflicts).toMatchObject([{ path: ['notes', 'policies'], kind: 'removed-here' }]);
    const there = mergeSettings(base(), edited, removed);
    expect(blocksOf(there.merged, 'policies')).toEqual([text('Fair value')]);
    expect(there.conflicts).toMatchObject([{ path: ['notes', 'policies'], kind: 'removed-there' }]);
    // removed by one and untouched by the other: gone
    expect(blocksOf(mergeSettings(base(), base(), removed).merged, 'policies')).toBeUndefined();
    expect(blocksOf(mergeSettings(base(), removed, base()).merged, 'policies')).toBeUndefined();
  });

  it('keeps both notes when each side added one under the same key, with their references', () => {
    const add = (title: string) => {
      const added = addNote(base(), title);
      const { key } = added.notes.at(-1)!;
      return { key, settings: added };
    };
    const mine = add('My note');
    const theirs = add('Their note');
    expect(mine.key).toBe(theirs.key);
    const row = mine.settings.statements.balanceSheet.find(item => item.kind === 'item')!;
    Object.assign(row, { noteKey: mine.key });

    const { merged, conflicts } = mergeSettings(base(), mine.settings, theirs.settings);
    expect(conflicts).toEqual([]);
    const titles = new Map(merged.notes.map(note => [note.title, note.key]));
    expect(titles.get('Their note')).toBe(theirs.key);
    expect(titles.get('My note')).toBeDefined();
    expect(titles.get('My note')).not.toBe(theirs.key);
    expect(merged.statements.balanceSheet.find(item => item.key === row.key)).toMatchObject({
      noteKey: titles.get('My note'),
    });
  });

  it('keeps both note rows that were added to one item', () => {
    const { merged } = mergeSettings(
      base(),
      addNoteRow(base(), 'balanceSheet', 'cash', 'My row'),
      addNoteRow(base(), 'balanceSheet', 'cash', 'Their row'),
    );
    const cash = merged.statements.balanceSheet.find(item => item.key === 'cash')!;
    const rows = cash.kind === 'item' ? (cash.noteRows ?? []) : [];
    expect(rows.map(({ label }) => label)).toEqual(
      expect.arrayContaining(['My row', 'Their row']),
    );
    expect(new Set(rows.map(({ key }) => key)).size).toBe(rows.length);
  });

  it('takes the links each side added and removed', () => {
    const linked = (nodeIds: string[]) => {
      const settings = base();
      Object.assign(settings.statements.balanceSheet[1]!, { nodeIds });
      return settings;
    };
    const { merged, conflicts } = mergeSettings(
      linked(['a', 'b']),
      linked(['a', 'b', 'mine']),
      linked(['b', 'theirs']),
    );
    expect(merged.statements.balanceSheet[1]).toMatchObject({ nodeIds: ['b', 'mine', 'theirs'] });
    expect(conflicts).toEqual([]);
  });

  it('follows the order of the side that moved a note, with what the other side changed', () => {
    const order = (settings: StatementsSettings) => settings.notes.map(note => note.key);
    const moved = moveNote(base(), 'loans', -1);
    const edited = setBlocks(base(), 'loans', [text('Repaid')]);
    for (const [mine, theirs] of [
      [moved, edited],
      [edited, moved],
    ] as const) {
      const { merged } = mergeSettings(base(), mine, theirs);
      expect(order(merged)).toEqual(['general', 'loans', 'policies']);
      expect(blocksOf(merged, 'loans')).toEqual([text('Repaid')]);
    }
  });

  it('does not call a note reviewed when nobody read it as it now is', () => {
    const unread = base();
    unread.notes[0]!.reviewed = false;
    // One side reviews the note as it was; the other changes its text
    const reviewed = base();
    const edited = setBlocks(unread, 'general', [text('Founded in 2019'), text('Based')]);
    expect(mergeSettings(unread, edited, reviewed).merged.notes[0]!.reviewed).toBe(false);
    expect(mergeSettings(unread, reviewed, edited).merged.notes[0]!.reviewed).toBe(false);
    expect(mergeSettings(unread, reviewed, unread).merged.notes[0]!.reviewed).toBe(true);
  });

  it('merges the prior-year amounts row by row', () => {
    const mine = base();
    mine.priorOverrides = { ...mine.priorOverrides, mineRow: { amount: 5 } };
    const theirs = base();
    theirs.priorOverrides = { ...theirs.priorOverrides, theirRow: { amount: 7, remark: 'Typed' } };
    const { merged } = mergeSettings(base(), mine, theirs);
    expect(merged.priorOverrides).toMatchObject({
      mineRow: { amount: 5 },
      theirRow: { amount: 7, remark: 'Typed' },
    });
  });
});

describe('blocks that one side added or removed', () => {
  const general = (...bodies: string[]) => setBlocks(base(), 'general', bodies.map(text));
  const bodies = (settings: StatementsSettings) =>
    blocksOf(settings, 'general')?.map(block => (block.type === 'text' ? block.body : block.type));

  it.each([
    ['at the end', ['Founded', 'Based', 'New'], ['Founded in 2019', 'Based', 'New']],
    ['at the start', ['New', 'Founded', 'Based'], ['New', 'Founded in 2019', 'Based']],
    ['between', ['Founded', 'New', 'Based'], ['Founded in 2019', 'New', 'Based']],
  ])('keeps a paragraph added %s beside one the other side edited', (_where, added, expected) => {
    const edited = general('Founded in 2019', 'Based');
    for (const [mine, theirs] of [
      [edited, general(...added)],
      [general(...added), edited],
    ] as const) {
      const { merged, conflicts } = mergeSettings(base(), mine, theirs);
      expect(bodies(merged)).toEqual(expected);
      expect(conflicts).toEqual([]);
    }
  });

  it('keeps a paragraph of each side, and one that both added once', () => {
    const { merged } = mergeSettings(
      base(),
      general('Founded', 'Based', 'Both', 'Mine'),
      general('Founded', 'Based', 'Both', 'Theirs'),
    );
    expect(bodies(merged)?.toSorted()).toEqual(['Based', 'Both', 'Founded', 'Mine', 'Theirs']);
  });

  it('keeps a paragraph that one side removed and the other edited, and reports it', () => {
    const { merged, conflicts } = mergeSettings(
      base(),
      general('Based'),
      general('Founded in 2019', 'Based'),
    );
    expect(bodies(merged)).toEqual(['Founded in 2019', 'Based']);
    expect(conflicts).toMatchObject([{ kind: 'removed-here' }]);
  });
});

describe('changes that depend on each other', () => {
  type Statement = 'balanceSheet' | 'profitAndLoss';
  const change = (edit: (settings: StatementsSettings) => void): StatementsSettings => {
    const settings = base();
    edit(settings);
    return settings;
  };
  const row = <T extends StatementRow>(settings: StatementsSettings, key: string): T =>
    Object.values(settings.statements)
      .flat()
      .find(candidate => candidate.key === key) as T;
  const addRow = (settings: StatementsSettings, statement: Statement, added: StatementRow) =>
    settings.statements[statement].push(added);
  /** Takes a row out of its statement and out of the sums, as a person does in the structure */
  const dropRow = (settings: StatementsSettings, key: string) => {
    for (const statement of ['balanceSheet', 'profitAndLoss'] as const) {
      settings.statements[statement] = settings.statements[statement]
        .filter(candidate => candidate.key !== key)
        .map(candidate =>
          'terms' in candidate
            ? { ...candidate, terms: candidate.terms.filter(term => term.key !== key) }
            : candidate,
        );
    }
  };

  it('starts from settings with no problems', () => {
    expect(referenceProblems(base())).toEqual([]);
  });

  it('keeps a note that one side removed and the other linked a row to', () => {
    const removed = removeNote(base(), 'policies');
    const linked = change(settings => {
      row<StatementItemRow>(settings, 'cash').noteKey = 'policies';
    });
    const here = mergeSettings(base(), removed, linked);
    expect(blocksOf(here.merged, 'policies')).toEqual([text('Cost')]);
    expect(here.conflicts).toMatchObject([{ path: ['notes', 'policies'], kind: 'used-there' }]);
    expect(referenceProblems(here.merged)).toEqual([]);
    const there = mergeSettings(base(), linked, removed);
    expect(there.conflicts).toMatchObject([{ path: ['notes', 'policies'], kind: 'used-here' }]);
    expect(referenceProblems(there.merged)).toEqual([]);
  });

  it('keeps an item that one side removed and the other put in a sum, in its old sums too', () => {
    const { merged, conflicts } = mergeSettings(
      base(),
      change(settings => dropRow(settings, 'customers')),
      change(settings =>
        addRow(settings, 'balanceSheet', {
          kind: 'total',
          key: 'allAssets',
          label: 'All assets',
          side: 'debit',
          terms: [{ key: 'customers', sign: 1 }],
        }),
      ),
    );
    expect(row(merged, 'customers')).toEqual(row(base(), 'customers'));
    expect(row<StatementSumRow>(merged, 'currentAssets').terms).toEqual(
      row<StatementSumRow>(base(), 'currentAssets').terms,
    );
    expect(conflicts).toMatchObject([
      { path: ['statements', 'balanceSheet', 'customers'], kind: 'used-there' },
    ]);
    expect(referenceProblems(merged)).toEqual([]);
  });

  it('keeps a note row that one side removed and the other sends balances to', () => {
    const removed = removeNoteRow(
      base(),
      'balanceSheet',
      'debtors',
      'debtors.supplierAdvances',
    );
    const pointed = change(settings => {
      row<StatementItemRow>(settings, 'retainedEarnings').splitBySignTo =
        'debtors.supplierAdvances';
    });
    const { merged, conflicts } = mergeSettings(base(), removed, pointed);
    expect(row<StatementItemRow>(merged, 'debtors').noteRows).toEqual(
      row<StatementItemRow>(base(), 'debtors').noteRows,
    );
    // the split that went with the row is back as well
    expect(row<StatementItemRow>(merged, 'suppliers').splitBySignTo).toBe(
      'debtors.supplierAdvances',
    );
    expect(conflicts).toMatchObject([{ kind: 'used-there' }]);
    expect(referenceProblems(merged)).toEqual([]);
  });

  it('brings back an item with its note rows when only a note row of it is still used', () => {
    const { merged } = mergeSettings(
      base(),
      change(settings => {
        const suppliers = row<StatementItemRow>(settings, 'suppliers');
        delete suppliers.splitBySignTo;
        delete settings.priorOverrides['debtors.government'];
        dropRow(settings, 'debtors');
      }),
      change(settings => {
        settings.priorOverrides['debtors.government'] = { amount: 5 };
      }),
    );
    expect(row(merged, 'debtors')).toEqual(row(base(), 'debtors'));
    expect(merged.priorOverrides['debtors.government']).toEqual({ amount: 5 });
    expect(referenceProblems(merged)).toEqual([]);
  });

  it('gives new keys to an item and its note rows when both sides added them under the same', () => {
    const adding = (label: string) =>
      change(settings =>
        addRow(settings, 'balanceSheet', {
          kind: 'item',
          key: 'loans1',
          label,
          side: 'credit',
          nodeIds: [],
          noteRows: [{ key: 'loans1.row1', label: 'Bank', nodeIds: [] }],
        }),
      );
    const { merged, conflicts } = mergeSettings(base(), adding('My loans'), adding('Their loans'));
    const labels = merged.statements.balanceSheet.map(({ label }) => label);
    expect(labels).toEqual(expect.arrayContaining(['My loans', 'Their loans']));
    expect(conflicts).toEqual([]);
    expect(referenceProblems(merged)).toEqual([]);
  });

  it('does not add up the terms of two subtotals that were added under one key', () => {
    const adding = (key: string) =>
      change(settings =>
        addRow(settings, 'balanceSheet', {
          kind: 'subtotal',
          key: 'part1',
          label: '',
          side: 'debit',
          terms: [{ key, sign: 1 }],
        }),
      );
    const { merged } = mergeSettings(base(), adding('cash'), adding('customers'));
    const terms = merged.statements.balanceSheet
      .filter(candidate => candidate.key.startsWith('part'))
      .map(candidate => ('terms' in candidate ? candidate.terms.map(({ key }) => key) : []));
    expect(terms.toSorted()).toEqual([['cash'], ['customers']]);
  });

  it('does not put an amount beside a name the other side gave the table row', () => {
    const mine = setBlocks(base(), 'loans', [table([['Bank', '11'], ['Owner', '20']])]);
    const theirs = setBlocks(base(), 'loans', [table([['Lender', '10'], ['Owner', '22']])]);
    const { merged, conflicts } = mergeSettings(base(), mine, theirs);
    expect(blocksOf(merged, 'loans')).toEqual([table([['Bank', '11'], ['Owner', '22']])]);
    expect(conflicts).toMatchObject([{ kind: 'both-changed', other: ['Lender', '10'] }]);
  });

  it('drops how a split is decided when the other side ended the split', () => {
    const ended = change(settings => {
      delete row<StatementItemRow>(settings, 'suppliers').splitBySignTo;
    });
    const decided = change(settings => {
      row<StatementItemRow>(settings, 'suppliers').splitBy = 'net';
    });
    for (const [mine, theirs] of [
      [ended, decided],
      [decided, ended],
    ] as const) {
      expect(referenceProblems(mergeSettings(base(), mine, theirs).merged)).toEqual([]);
    }
  });

  it('names two sums that add each other up as a problem', () => {
    const start = change(settings => {
      for (const key of ['first', 'second']) {
        addRow(settings, 'balanceSheet', {
          kind: 'subtotal',
          key,
          label: key,
          side: 'debit',
          terms: [{ key: 'cash', sign: 1 }],
        });
      }
    });
    const adding = (to: string, key: string) => {
      const settings = structuredClone(start);
      row<StatementSumRow>(settings, to).terms.push({ key, sign: 1 });
      return settings;
    };
    const { merged } = mergeSettings(start, adding('first', 'second'), adding('second', 'first'));
    expect(referenceProblems(merged)).toEqual([
      'The row "first" adds itself up, directly or through the rows it adds up.',
      'The row "second" adds itself up, directly or through the rows it adds up.',
    ]);
  });
});
