import { describe, expect, it } from 'vitest';
import {
  indexStatementRows,
  settingsForAnotherYear,
  validateStatementsSettings,
  type StatementsSettings,
} from '../settings.helper.js';

/** Small, valid settings of a made-up company: two rows and a total per statement, one note. */
function validSettings(): StatementsSettings {
  return {
    version: 1,
    templates: { balanceSheet: null, profitAndLoss: null },
    statements: {
      balanceSheet: [
        { kind: 'heading', key: 'assetsHeading', label: 'Assets' },
        { kind: 'item', key: 'cash', label: 'Cash', side: 'debit', nodeIds: ['n1'] },
        {
          kind: 'item',
          key: 'debtors',
          label: 'Debtors',
          side: 'debit',
          nodeIds: [],
          noteKey: 'debtors',
          noteRows: [{ key: 'debtors.advances', label: 'Advances to suppliers', nodeIds: [] }],
        },
        {
          kind: 'total',
          key: 'totalAssets',
          label: 'Total assets',
          side: 'debit',
          terms: [
            { key: 'cash', sign: 1 },
            { key: 'debtors', sign: 1 },
          ],
        },
        {
          kind: 'item',
          key: 'suppliers',
          label: 'Suppliers',
          side: 'credit',
          nodeIds: [],
          splitBySignTo: 'debtors.advances',
        },
        { kind: 'item', key: 'retained', label: 'Retained earnings', side: 'credit', nodeIds: [] },
      ],
      profitAndLoss: [
        { kind: 'item', key: 'revenues', label: 'Revenues', side: 'credit', nodeIds: [] },
        { kind: 'item', key: 'expenses', label: 'Expenses', side: 'debit', nodeIds: [] },
        {
          kind: 'total',
          key: 'netProfit',
          label: 'Profit',
          labelWhenNegative: 'Loss',
          side: 'credit',
          terms: [
            { key: 'revenues', sign: 1 },
            { key: 'expenses', sign: -1 },
          ],
        },
      ],
    },
    retainedEarnings: {
      title: 'Retained earnings movement',
      balanceSheetKey: 'retained',
      profitKey: 'netProfit',
      dividendNodeIds: [],
      labels: { opening: 'Opening', profit: 'Profit', loss: 'Loss', dividend: 'Dividend', closing: 'Closing' },
    },
    notes: [
      {
        key: 'debtors',
        title: 'Debtors',
        reviewed: true,
        blocks: [
          { type: 'text', body: 'About {{company}}' },
          { type: 'breakdown', itemKey: 'debtors' },
          { type: 'table', columns: ['Asset', 'Rate'], rows: [['Computers', '33%']] },
        ],
      },
    ],
    comparatives: 'auto',
    company: { nameOverride: null },
    approval: { date: '2026-03-31', signatories: [{ name: 'Dana Example', title: 'Director' }] },
    auditorReport: { title: '', body: '', signerName: '', signerTitle: '', date: '2026-03-31' },
    priorOverrides: { cash: { amount: 1000, remark: 'As signed last year' } },
  };
}

/** The errors of valid settings after one change. */
function errorsAfter(change: (settings: StatementsSettings) => void): string[] {
  const settings = validSettings();
  change(settings);
  return validateStatementsSettings(settings).errors;
}

const balanceSheetRow = (settings: StatementsSettings, key: string) =>
  settings.statements.balanceSheet.find(row => row.key === key)!;

describe('validateStatementsSettings', () => {
  it('accepts valid settings and returns them', () => {
    const result = validateStatementsSettings(validSettings());
    expect(result.errors).toEqual([]);
    expect(result.settings).toEqual(validSettings());
  });

  it('survives a round trip through JSON, as the settings are stored', () => {
    const result = validateStatementsSettings(JSON.parse(JSON.stringify(validSettings())));
    expect(result.errors).toEqual([]);
  });

  it('names the place of a shape problem', () => {
    expect(
      errorsAfter(settings => {
        (settings.approval as { date: unknown }).date = '31/03/2026';
      }),
    ).toEqual([
      'The financial statements settings are not valid at "approval.date": Date must be in format yyyy-mm-dd',
    ]);
  });

  it('refuses a key the settings do not have, and a value that is not the settings at all', () => {
    const [unknownKey] = errorsAfter(settings => {
      (settings as Record<string, unknown>).extra = true;
    });
    expect(unknownKey).toMatch(/^The financial statements settings are not valid: .*extra/);
    expect(validateStatementsSettings(null).settings).toBeNull();
    expect(validateStatementsSettings('settings').errors).toHaveLength(1);
  });

  it('refuses an empty label', () => {
    const [error] = errorsAfter(settings => {
      balanceSheetRow(settings, 'cash').label = '  ';
    });
    expect(error).toBe(
      'The financial statements settings are not valid at "statements.balanceSheet.1.label": A label must not be empty',
    );
  });

  it('refuses a key used by two rows, in one statement or across the two', () => {
    expect(
      errorsAfter(settings => {
        // the total that added up "revenues" now points at nothing: reported once the key is fixed
        settings.statements.profitAndLoss[0]!.key = 'cash';
      }),
    ).toEqual([
      'The key "cash" is used by more than one row; every row and note row of the two statements needs a key of its own.',
    ]);
  });

  it('refuses a note row that takes the key of an item', () => {
    expect(
      errorsAfter(settings => {
        const debtors = balanceSheetRow(settings, 'debtors');
        if (debtors.kind === 'item') {
          debtors.noteRows!.push({ key: 'expenses', label: 'Other', nodeIds: [] });
        }
      }),
    ).toEqual([
      'The key "expenses" is used by more than one row; every row and note row of the two statements needs a key of its own.',
    ]);
  });

  it('refuses a key used by two notes', () => {
    expect(
      errorsAfter(settings => {
        settings.notes.push({ key: 'debtors', title: 'Again', reviewed: false, blocks: [] });
      }),
    ).toEqual([
      'The key "debtors" is used by more than one note; every note needs a key of its own.',
    ]);
  });

  it.each([
    ['a row that does not exist', 'missing'],
    ['a heading', 'assetsHeading'],
    ['a note row', 'debtors.advances'],
    ['a row of the other statement', 'revenues'],
  ])('refuses a total that adds up %s', (_, termKey) => {
    expect(
      errorsAfter(settings => {
        const total = balanceSheetRow(settings, 'totalAssets');
        if (total.kind === 'total') {
          total.terms.push({ key: termKey, sign: 1 });
        }
      }),
    ).toEqual([
      `The row "totalAssets" adds up "${termKey}", which is not an item, a subtotal or a total of the same statement.`,
    ]);
  });

  it('refuses sums that add themselves up, directly or through each other', () => {
    expect(
      errorsAfter(settings => {
        settings.statements.profitAndLoss.push(
          {
            kind: 'subtotal',
            key: 'first',
            label: 'First',
            side: 'credit',
            terms: [{ key: 'second', sign: 1 }],
          },
          {
            kind: 'subtotal',
            key: 'second',
            label: 'Second',
            side: 'credit',
            terms: [
              { key: 'first', sign: 1 },
              { key: 'netProfit', sign: 1 },
            ],
          },
        );
      }),
    ).toEqual([
      'The row "first" adds itself up, directly or through the rows it adds up.',
      'The row "second" adds itself up, directly or through the rows it adds up.',
    ]);
  });

  it.each([
    ['a row that does not exist', 'missing'],
    ['itself', 'suppliers'],
    ['a total', 'totalAssets'],
    ['a row of the other statement', 'expenses'],
  ])('refuses an item that splits by sign to %s', (_, target) => {
    expect(
      errorsAfter(settings => {
        const suppliers = balanceSheetRow(settings, 'suppliers');
        if (suppliers.kind === 'item') {
          suppliers.splitBySignTo = target;
        }
      }),
    ).toEqual([
      `The row "suppliers" moves the balances of the other sign to "${target}", which is not another item or note row of the same statement.`,
    ]);
  });

  it('checks the split of a note row too, and lets it name an item', () => {
    const withTarget = (target: string) =>
      errorsAfter(settings => {
        const debtors = balanceSheetRow(settings, 'debtors');
        if (debtors.kind === 'item') {
          debtors.noteRows![0]!.splitBySignTo = target;
        }
      });
    expect(withTarget('suppliers')).toEqual([]);
    expect(withTarget('revenues')).toEqual([
      'The row "debtors.advances" moves the balances of the other sign to "revenues", which is not another item or note row of the same statement.',
    ]);
  });

  it('refuses a split by sign to a row of the same side', () => {
    expect(
      errorsAfter(settings => {
        const suppliers = balanceSheetRow(settings, 'suppliers');
        if (suppliers.kind === 'item') {
          suppliers.splitBySignTo = 'retained';
        }
      }),
    ).toEqual([
      'The row "suppliers" moves the balances of the other sign to "retained", which is on the same side; the target must be a row of the other side.',
    ]);
    // a note row is on its item's side
    expect(
      errorsAfter(settings => {
        const debtors = balanceSheetRow(settings, 'debtors');
        if (debtors.kind === 'item') {
          debtors.noteRows![0]!.splitBySignTo = 'cash';
        }
      }),
    ).toEqual([
      'The row "debtors.advances" moves the balances of the other sign to "cash", which is on the same side; the target must be a row of the other side.',
    ]);
  });

  it('refuses a sum that adds a row up twice', () => {
    expect(
      errorsAfter(settings => {
        const total = balanceSheetRow(settings, 'totalAssets');
        if (total.kind === 'total') {
          total.terms.push({ key: 'cash', sign: 1 });
        }
      }),
    ).toEqual(['The row "totalAssets" adds up "cash" more than once.']);
  });

  it.each([
    ['a key every object has', 'constructor', 'This key is reserved; choose another one'],
    [
      'a key that does not start with a letter',
      '_cash',
      'A key must start with a letter and hold only letters, digits, dots, hyphens and underscores',
    ],
    [
      'a key with a space',
      'cash and banks',
      'A key must start with a letter and hold only letters, digits, dots, hyphens and underscores',
    ],
  ])('refuses %s', (_, badKey, message) => {
    expect(
      errorsAfter(settings => {
        balanceSheetRow(settings, 'cash').key = badKey;
      }),
    ).toEqual([
      `The financial statements settings are not valid at "statements.balanceSheet.1.key": ${message}`,
    ]);
  });

  it('refuses a prior-year override under a key every object has', () => {
    const raw = JSON.parse(JSON.stringify(validSettings())) as Record<string, unknown>;
    raw.priorOverrides = { constructor: { amount: 1, remark: '' } };
    expect(validateStatementsSettings(raw).errors).toEqual([
      'The prior-year override "constructor" does not name an item, a note row, a subtotal or a total of the statements.',
    ]);
  });

  it('refuses more rows than a statement can hold', () => {
    const raw = validSettings();
    raw.statements.profitAndLoss = Array.from({ length: 501 }, (_, index) => ({
      kind: 'heading' as const,
      key: `heading${index}`,
      label: 'Heading',
    }));
    expect(validateStatementsSettings(raw).settings).toBeNull();
  });

  it('refuses an item whose note does not exist', () => {
    expect(
      errorsAfter(settings => {
        const cash = balanceSheetRow(settings, 'cash');
        if (cash.kind === 'item') {
          cash.noteKey = 'cashNote';
        }
      }),
    ).toEqual(['The item "cash" points at the note "cashNote", which does not exist.']);
  });

  it.each([
    ['a row that does not exist', 'missing'],
    ['a total', 'totalAssets'],
    ['a note row', 'debtors.advances'],
  ])('refuses a breakdown of %s', (_, itemKey) => {
    expect(
      errorsAfter(settings => {
        settings.notes[0]!.blocks[1] = { type: 'breakdown', itemKey };
      }),
    ).toEqual([
      `The note "debtors" breaks down "${itemKey}", which is not an item of the statements.`,
    ]);
  });

  it('refuses a table row with more or fewer cells than columns', () => {
    expect(
      errorsAfter(settings => {
        settings.notes[0]!.blocks[2] = {
          type: 'table',
          columns: ['Asset', 'Rate'],
          rows: [['Computers']],
        };
      }),
    ).toEqual([
      'A table of the note "debtors" has a row whose number of cells differs from its 2 columns.',
    ]);
  });

  it.each([
    ['a row that does not exist', 'missing'],
    ['a total of the balance sheet', 'totalAssets'],
    ['an item of the profit and loss', 'revenues'],
  ])('refuses retained earnings held by %s', (_, balanceSheetKey) => {
    expect(
      errorsAfter(settings => {
        settings.retainedEarnings!.balanceSheetKey = balanceSheetKey;
      }),
    ).toEqual([
      `The retained earnings movement takes its balance from "${balanceSheetKey}", which is not an item of the balance sheet.`,
    ]);
  });

  it.each([
    ['a row that does not exist', 'missing'],
    ['a row of the balance sheet', 'cash'],
  ])("refuses the year's result taken from %s", (_, profitKey) => {
    expect(
      errorsAfter(settings => {
        settings.retainedEarnings!.profitKey = profitKey;
      }),
    ).toEqual([
      `The retained earnings movement takes the year's result from "${profitKey}", which is not an item, a subtotal or a total of the profit and loss.`,
    ]);
  });

  it('accepts an item as the year\'s result, and settings with no retained earnings movement', () => {
    expect(
      errorsAfter(settings => {
        settings.retainedEarnings!.profitKey = 'revenues';
      }),
    ).toEqual([]);
    expect(
      errorsAfter(settings => {
        settings.retainedEarnings = null;
      }),
    ).toEqual([]);
  });

  it('refuses a prior-year override of a row that has no figure', () => {
    expect(
      errorsAfter(settings => {
        settings.priorOverrides = {
          'debtors.advances': { amount: 200, remark: 'Reclassified' },
          netProfit: { amount: 5000, remark: 'As signed' },
          assetsHeading: { amount: 1, remark: '' },
          missing: { amount: 1, remark: '' },
        };
      }),
    ).toEqual([
      'The prior-year override "assetsHeading" does not name an item, a note row, a subtotal or a total of the statements.',
      'The prior-year override "missing" does not name an item, a note row, a subtotal or a total of the statements.',
    ]);
  });

  it('accepts prior-year overrides of the rows of the retained earnings movement', () => {
    const raw = validSettings();
    raw.priorOverrides = {
      'retainedEarningsMovement.opening': { amount: 100, remark: 'As signed' },
      'retainedEarningsMovement.profit': { amount: -20.5, remark: '' },
      'retainedEarningsMovement.dividend': { amount: 10, remark: '' },
      'retainedEarningsMovement.closing': { amount: 69.5, remark: '' },
    };
    expect(validateStatementsSettings(raw).errors).toEqual([]);

    // the dividend is the amount that was distributed: how it prints is not its sign to say
    raw.priorOverrides['retainedEarningsMovement.dividend'] = { amount: -10, remark: '' };
    expect(validateStatementsSettings(raw).errors).toEqual([
      'The prior-year override of the dividend (retainedEarningsMovement.dividend) is the amount that was distributed, so it cannot be negative: type it as a positive number, and it prints in brackets or as a plain figure as dividendInBrackets says.',
    ]);

    // a movement has these four rows and no other, and settings without one have none
    raw.priorOverrides = { 'retainedEarningsMovement.other': { amount: 1, remark: '' } };
    expect(validateStatementsSettings(raw).errors).toEqual([
      'The prior-year override "retainedEarningsMovement.other" does not name an item, a note row, a subtotal or a total of the statements.',
    ]);
    raw.priorOverrides = { 'retainedEarningsMovement.opening': { amount: 1, remark: '' } };
    raw.retainedEarnings = null;
    expect(validateStatementsSettings(raw).errors).toEqual([
      'The prior-year override "retainedEarningsMovement.opening" does not name an item, a note row, a subtotal or a total of the statements.',
    ]);
  });

  it('refuses a row or a note row whose key belongs to the retained earnings movement', () => {
    const raw = validSettings();
    raw.statements.balanceSheet[1]!.key = 'retainedEarningsMovement.opening';
    const item = raw.statements.balanceSheet[2]!;
    if (item.kind === 'item') {
      item.noteRows![0]!.key = 'retainedEarningsMovement.mine';
    }
    expect(validateStatementsSettings(raw).errors).toEqual(
      expect.arrayContaining([
        'The key "retainedEarningsMovement.opening" starts with "retainedEarningsMovement.", which is kept for the rows of the retained earnings movement; give the row another key.',
        'The key "retainedEarningsMovement.mine" starts with "retainedEarningsMovement.", which is kept for the rows of the retained earnings movement; give the row another key.',
      ]),
    );
  });

  it('refuses a prior-year override with an amount no statement could print', () => {
    for (const amount of [1e13 + 1, -1e14, Number.POSITIVE_INFINITY, Number.NaN]) {
      const raw = validSettings();
      raw.priorOverrides = { cash: { amount, remark: '' } };
      const { settings, errors } = validateStatementsSettings(raw);
      expect(settings, String(amount)).toBeNull();
      expect(errors[0]).toContain('priorOverrides.cash.amount');
    }
    const raw = validSettings();
    raw.priorOverrides = { cash: { amount: -1e13, remark: '' } };
    expect(validateStatementsSettings(raw).errors).toEqual([]);
  });

  it('reports every problem at once', () => {
    const errors = errorsAfter(settings => {
      settings.retainedEarnings!.profitKey = 'missing';
      settings.priorOverrides = { missing: { amount: 1, remark: '' } };
      settings.notes[0]!.blocks[1] = { type: 'breakdown', itemKey: 'missing' };
    });
    expect(errors).toHaveLength(3);
  });
});

describe('indexStatementRows', () => {
  it('finds rows and note rows of both statements by key', () => {
    const index = indexStatementRows(validSettings().statements);
    expect(index.get('debtors.advances')).toEqual({
      statement: 'balanceSheet',
      kind: 'noteRow',
      side: 'debit',
    });
    expect(index.get('netProfit')).toEqual({
      statement: 'profitAndLoss',
      kind: 'total',
      side: 'credit',
    });
    expect(index.get('assetsHeading')).toEqual({
      statement: 'balanceSheet',
      kind: 'heading',
      side: null,
    });
    expect(index.has('missing')).toBe(false);
  });
});

describe('settingsForAnotherYear', () => {
  it('keeps the layout and clears what belongs to one year', () => {
    const source = validSettings();
    source.templates = { balanceSheet: 'Balance 2024', profitAndLoss: 'Profit 2024' };
    const copy = settingsForAnotherYear(source);

    expect(copy.statements).toEqual(source.statements);
    expect(copy.retainedEarnings).toEqual(source.retainedEarnings);
    expect(copy.approval).toEqual({ date: null, signatories: source.approval.signatories });
    expect(copy.auditorReport).toEqual({ ...source.auditorReport, date: null });
    expect(copy.templates).toEqual({ balanceSheet: null, profitAndLoss: null });
    expect(copy.priorOverrides).toEqual({});
    expect(copy.notes).toEqual([{ ...source.notes[0], reviewed: false }]);
    expect(validateStatementsSettings(copy).errors).toEqual([]);
  });

  it('does not change, or share anything with, the settings it copies', () => {
    const source = validSettings();
    const copy = settingsForAnotherYear(source);
    copy.statements.balanceSheet.pop();
    copy.notes[0]!.blocks.pop();
    expect(source).toEqual(validSettings());
  });
});
