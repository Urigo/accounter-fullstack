import { describe, expect, it } from 'vitest';
import type { DynamicReportNodeType } from '../../../reports/helpers/dynamic-report.helper.js';
import { linkRowsToTemplate } from '../link-rows.helper.js';
import type {
  StatementItemRow,
  StatementNoteRow,
  StatementsSettings,
} from '../settings.helper.js';

const heading = (
  id: string | number,
  parent: string | number,
  text: string,
  hebrewText?: string,
): DynamicReportNodeType => ({
  id,
  parent,
  text,
  droppable: true,
  data: { nodeType: 'synthetic-branch', isOpen: true, ...(hebrewText ? { hebrewText } : {}) },
});

/** An account under a heading: never a link target, whatever its name. */
const account = (id: string, parent: string | number, text: string): DynamicReportNodeType => ({
  id,
  parent,
  text,
  droppable: false,
  data: { nodeType: 'financial-entity', isOpen: false },
});

const item = (
  key: string,
  label: string,
  noteRows?: StatementNoteRow[],
  nodeIds: string[] = [],
): StatementItemRow => ({
  kind: 'item',
  key,
  label,
  side: 'debit',
  nodeIds,
  ...(noteRows ? { noteRows } : {}),
});

const noteRow = (key: string, label: string, nodeIds: string[] = []): StatementNoteRow => ({
  key,
  label,
  nodeIds,
});

function settingsWith(
  balanceSheet: StatementsSettings['statements']['balanceSheet'],
  profitAndLoss: StatementsSettings['statements']['profitAndLoss'] = [],
): StatementsSettings {
  return {
    version: 1,
    templates: { balanceSheet: null, profitAndLoss: null },
    statements: { balanceSheet, profitAndLoss },
    retainedEarnings: null,
    notes: [],
    comparatives: 'auto',
    company: { nameOverride: null },
    approval: { date: null, signatories: [] },
    auditorReport: { title: '', body: '', signerName: '', signerTitle: '', date: null },
    priorOverrides: {},
  };
}

/** The node ids of every item and note row, by key. */
function links(settings: StatementsSettings): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const rows of Object.values(settings.statements)) {
    for (const row of rows) {
      if (row.kind === 'item') {
        result[row.key] = row.nodeIds;
        for (const child of row.noteRows ?? []) {
          result[child.key] = child.nodeIds;
        }
      }
    }
  }
  return result;
}

describe('linkRowsToTemplate', () => {
  it('links a row to the one heading with its label, by Hebrew text first', () => {
    const settings = settingsWith([
      { kind: 'heading', key: 'assetsHeading', label: 'נכסים שוטפים' },
      item('cash', 'מזומנים ושווי מזומנים'),
      item('customers', 'לקוחות'),
      item('deposits', 'פקדונות'),
    ]);
    const linked = linkRowsToTemplate(settings, {
      balanceSheet: [
        heading('root', 0, 'Current assets', 'נכסים שוטפים'),
        heading('h-cash', 'root', 'Cash', '  מזומנים   ושווי\tמזומנים '),
        heading(17, 'root', 'לקוחות'),
        // the Hebrew text is what counts when there is one
        heading('h-other', 'root', 'פקדונות', 'השקעות'),
        account('a-1', 'h-cash', 'לקוחות'),
      ],
    });
    expect(links(linked)).toEqual({ cash: ['h-cash'], customers: ['17'], deposits: [] });
  });

  it('leaves a row alone when several headings have its label, or none', () => {
    const settings = settingsWith([item('cash', 'מזומנים'), item('customers', 'לקוחות')]);
    const linked = linkRowsToTemplate(settings, {
      balanceSheet: [heading('a', 0, 'מזומנים'), heading('b', 0, 'מזומנים')],
    });
    expect(links(linked)).toEqual({ cash: [], customers: [] });
  });

  it('prefers, for a note row, the heading under its own item', () => {
    const settings = settingsWith(
      [],
      [
        item('research', 'הוצאות מחקר ופיתוח', [
          noteRow('research.depreciation', 'פחת'),
          noteRow('research.travel', 'נסיעות'),
        ]),
        item('general', 'הוצאות הנהלה וכלליות', [
          noteRow('general.depreciation', 'פחת'),
          noteRow('general.rent', 'שכר דירה'),
        ]),
      ],
    );
    const linked = linkRowsToTemplate(settings, {
      profitAndLoss: [
        heading('rnd', 0, 'הוצאות מחקר ופיתוח'),
        heading('rnd-dep', 'rnd', 'פחת'),
        heading('rnd-group', 'rnd', 'אחר'),
        // a descendant, not only a child
        heading('rnd-travel', 'rnd-group', 'נסיעות'),
        heading('ga', 0, 'הוצאות הנהלה וכלליות'),
        heading('ga-dep', 'ga', 'פחת'),
        heading('ga-rent', 'ga', 'שכר דירה'),
        heading('elsewhere', 0, 'נסיעות'),
      ],
    });
    expect(links(linked)).toEqual({
      research: ['rnd'],
      'research.depreciation': ['rnd-dep'],
      'research.travel': ['rnd-travel'],
      general: ['ga'],
      'general.depreciation': ['ga-dep'],
      'general.rent': ['ga-rent'],
    });
  });

  it('leaves a note row alone when several headings match and its item decides nothing', () => {
    const settings = settingsWith(
      [],
      [
        // not linked: no heading of the template has its label
        item('research', 'מחקר', [noteRow('research.depreciation', 'פחת')]),
        // linked, with two matches under it
        item('general', 'הנהלה', [noteRow('general.depreciation', 'פחת')]),
      ],
    );
    const linked = linkRowsToTemplate(settings, {
      profitAndLoss: [
        heading('ga', 0, 'הנהלה'),
        heading('ga-dep-1', 'ga', 'פחת'),
        heading('ga-dep-2', 'ga', 'פחת'),
      ],
    });
    expect(links(linked)).toEqual({
      research: [],
      'research.depreciation': [],
      general: ['ga'],
      'general.depreciation': [],
    });
  });

  it('links a note row to the only heading with its label, wherever it is', () => {
    const settings = settingsWith([item('debtors', 'חייבים', [noteRow('debtors.prepaid', 'הוצאות מראש')])]);
    const linked = linkRowsToTemplate(settings, {
      balanceSheet: [heading('other', 0, 'אחר'), heading('prepaid', 'other', 'הוצאות מראש')],
    });
    expect(links(linked)).toEqual({ debtors: [], 'debtors.prepaid': ['prepaid'] });
  });

  it('never touches a row that already has links', () => {
    const settings = settingsWith([
      item('cash', 'מזומנים', undefined, ['picked-by-hand']),
      item('debtors', 'חייבים', [noteRow('debtors.prepaid', 'הוצאות מראש', ['x', 'y'])], []),
    ]);
    const linked = linkRowsToTemplate(settings, {
      balanceSheet: [
        heading('h-cash', 0, 'מזומנים'),
        heading('h-debtors', 0, 'חייבים'),
        heading('h-prepaid', 'h-debtors', 'הוצאות מראש'),
      ],
    });
    expect(links(linked)).toEqual({
      cash: ['picked-by-hand'],
      debtors: ['h-debtors'],
      'debtors.prepaid': ['x', 'y'],
    });
  });

  it('gives one heading to one row at most', () => {
    const settings = settingsWith([
      // the heading named as this item is already linked to another row
      item('cash', 'מזומנים'),
      item('deposits', 'פקדונות', undefined, ['h-cash']),
      // two rows ask for the same heading: neither gets it
      item('debtors', 'חייבים', [noteRow('debtors.government', 'מוסדות')]),
      item('creditors', 'זכאים', [noteRow('creditors.government', 'מוסדות')]),
    ]);
    const linked = linkRowsToTemplate(settings, {
      balanceSheet: [heading('h-cash', 0, 'מזומנים'), heading('h-gov', 0, 'מוסדות')],
    });
    expect(links(linked)).toEqual({
      cash: [],
      deposits: ['h-cash'],
      debtors: [],
      'debtors.government': [],
      creditors: [],
      'creditors.government': [],
    });
  });

  it('keeps a heading for the note row under its item, not for a namesake elsewhere', () => {
    const settings = settingsWith([
      item('creditors', 'זכאים', [noteRow('creditors.government', 'מוסדות')]),
      item('debtors', 'חייבים', [noteRow('debtors.government', 'מוסדות')]),
    ]);
    const linked = linkRowsToTemplate(settings, {
      balanceSheet: [
        heading('h-debtors', 0, 'חייבים'),
        heading('h-gov', 'h-debtors', 'מוסדות'),
        heading('h-creditors', 0, 'זכאים'),
      ],
    });
    expect(links(linked)).toEqual({
      creditors: ['h-creditors'],
      'creditors.government': [],
      debtors: ['h-debtors'],
      'debtors.government': ['h-gov'],
    });
  });

  it('links each statement to its own template, and skips one that has none', () => {
    const settings = settingsWith([item('cash', 'מזומנים')], [item('revenues', 'הכנסות')]);
    const balanceSheet = [heading('bs-cash', 0, 'מזומנים'), heading('bs-rev', 0, 'הכנסות')];
    expect(links(linkRowsToTemplate(settings, { balanceSheet }))).toEqual({
      cash: ['bs-cash'],
      revenues: [],
    });
    expect(
      links(
        linkRowsToTemplate(settings, {
          balanceSheet,
          profitAndLoss: [heading('pl-rev', 0, 'הכנסות')],
        }),
      ),
    ).toEqual({ cash: ['bs-cash'], revenues: ['pl-rev'] });
    expect(links(linkRowsToTemplate(settings, { balanceSheet: null }))).toEqual({
      cash: [],
      revenues: [],
    });
  });

  it('returns new settings and leaves the given ones as they were', () => {
    const settings = settingsWith([item('cash', 'מזומנים')]);
    const linked = linkRowsToTemplate(settings, { balanceSheet: [heading('h', 0, 'מזומנים')] });
    expect(links(settings)).toEqual({ cash: [] });
    expect(links(linked)).toEqual({ cash: ['h'] });
  });

  it('ends on a template whose nodes point at each other', () => {
    const settings = settingsWith([item('debtors', 'חייבים', [noteRow('debtors.other', 'אחר')])]);
    const linked = linkRowsToTemplate(settings, {
      balanceSheet: [
        heading('h-debtors', 0, 'חייבים'),
        heading('loop-a', 'loop-b', 'אחר'),
        heading('loop-b', 'loop-a', 'אחר'),
      ],
    });
    expect(links(linked)).toEqual({ debtors: ['h-debtors'], 'debtors.other': [] });
  });

  it('finds a renamed row by one of its other names, when no heading has its label', () => {
    const settings = settingsWith(
      [],
      [item('financeIncome', 'הכנסות (הוצאות) מימון, נטו'), item('revenues', 'הכנסות')],
    );
    const otherNames = {
      profitAndLoss: { financeIncome: ['הכנסות מימון, נטו', 'הוצאות מימון, נטו'] },
    };
    const earlier = [heading('pl-finance', 0, 'Finance', 'הכנסות  מימון, נטו ')];
    expect(links(linkRowsToTemplate(settings, { profitAndLoss: earlier }))).toMatchObject({
      financeIncome: [],
    });
    const linked = linkRowsToTemplate(settings, { profitAndLoss: earlier }, otherNames);
    expect(links(linked)).toMatchObject({ financeIncome: ['pl-finance'] });
    // the other names are for linking only: the settings do not carry them
    expect(JSON.stringify(linked)).not.toContain('"הכנסות מימון, נטו"');
    expect(linked.statements.profitAndLoss[0]).toEqual({
      ...settings.statements.profitAndLoss[0],
      nodeIds: ['pl-finance'],
    });
  });

  it('prefers the heading with the row label to one with another of its names', () => {
    const settings = settingsWith([], [item('financeIncome', 'הכנסות (הוצאות) מימון, נטו')]);
    const otherNames = { profitAndLoss: { financeIncome: ['הכנסות מימון, נטו'] } };
    const linked = linkRowsToTemplate(
      settings,
      {
        profitAndLoss: [
          heading('old', 0, 'הכנסות מימון, נטו'),
          heading('new', 0, 'הכנסות (הוצאות) מימון, נטו'),
        ],
      },
      otherNames,
    );
    expect(links(linked)).toEqual({ financeIncome: ['new'] });
  });

  it('links no row when its other names match several headings, or one another row has', () => {
    const otherNames = {
      profitAndLoss: { financeIncome: ['הכנסות מימון, נטו', 'הוצאות מימון, נטו'] },
    };
    const several = linkRowsToTemplate(
      settingsWith([], [item('financeIncome', 'הכנסות (הוצאות) מימון, נטו')]),
      {
        profitAndLoss: [
          heading('income', 0, 'הכנסות מימון, נטו'),
          heading('expenses', 0, 'הוצאות מימון, נטו'),
        ],
      },
      otherNames,
    );
    expect(links(several)).toEqual({ financeIncome: [] });
    const taken = linkRowsToTemplate(
      settingsWith(
        [],
        [
          item('financeIncome', 'הכנסות (הוצאות) מימון, נטו'),
          item('finance', 'הכנסות מימון, נטו', undefined, ['income']),
        ],
      ),
      { profitAndLoss: [heading('income', 0, 'הכנסות מימון, נטו')] },
      otherNames,
    );
    expect(links(taken)).toEqual({ financeIncome: [], finance: ['income'] });
  });
});
