import { describe, expect, it } from 'vitest';
import { addNote, addNoteRow, moveNote, removeNote, updateNote } from '../settings-draft.js';
import { mergeSettings, settingText } from '../settings-merge.js';
import type { StatementNoteBlock, StatementsSettings } from '../settings-types.js';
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
