import { describe, expect, it } from 'vitest';
import { differsFromFinal, parseStoredModel } from '../final-model.helper.js';
import { settingsForAnotherYear, validateStatementsSettings } from '../settings.helper.js';
import { buildStatements, type StatementsInput } from '../statements-builder.helper.js';
import { computeStatements } from '../statements-computation.helper.js';
import type { ModelRow, StatementsModel } from '../statements-model.helper.js';
import { figureOf, wholeAgorot, wholeShekels } from '../statements-text.helper.js';
import {
  account,
  ACCOUNTS,
  BALANCE_SHEET_NODES,
  ENTRIES,
  heading,
  input,
  itemOf,
  settings,
  sumsOf,
  YEAR,
  type Entry,
} from './statements-fixture.js';

/*
 * What the first run on real books showed, on the invented company of `statements-fixture.ts`:
 * sums with fractions of an agora, a row that moves by its net, prior-year figures as they were
 * filed, tables with no rows, and the furniture of the printed page.
 */

const extra = (year: number, debit: string, credit: string, amount: number): Entry => ({
  year,
  debit,
  credit,
  amount,
});

const checkOf = (model: StatementsModel, key: string) => {
  const check = model.checks.find(candidate => candidate.key === key);
  if (!check) {
    throw new Error(`No check ${key}`);
  }
  return check;
};

const rowsOf = (model: StatementsModel): ModelRow[] => [
  ...model.balanceSheet.rows,
  ...model.profitAndLoss.rows,
  ...(model.retainedEarnings?.rows ?? []),
  ...model.notes.flatMap(note =>
    note.blocks.flatMap(block => (block.type === 'breakdown' ? [...block.rows, block.total] : [])),
  ),
];

const rowOf = (model: StatementsModel, key: string): ModelRow => {
  const row = rowsOf(model).find(candidate => candidate.key === key);
  if (!row) {
    throw new Error(`Row ${key} is not printed`);
  }
  return row;
};

const texts = (model: StatementsModel, key: string): [string | null, string | null] => [
  rowOf(model, key).current?.text ?? null,
  rowOf(model, key).prior?.text ?? null,
];

const BOOKS_CHECKS = [
  'all-placed',
  'balance-sheet-equal',
  'retained-earnings',
  'profit-equals-ledger',
  'note-totals',
] as const;

describe('sums with fractions of an agora', () => {
  /*
   * Forty customers invoiced in a foreign currency: each is owed 100.004 after conversion, and the
   * revenue account holds what they add up to. Forty employees are owed 50.003 each, against the
   * expense. Rounded per account, the customers lose 16 agorot and the employees 12, and the
   * revenue and the expense keep theirs: the two sides of the balance sheet would differ.
   */
  const COUNT = 40;
  const customers = Array.from({ length: COUNT }, (_, index) => `customer${index}`);
  const employees = Array.from({ length: COUNT }, (_, index) => `employee${index}`);
  const period = (owed: number, payable: number): Record<string, number> => {
    const sums: Record<string, number> = {};
    let revenue = 0;
    let expense = 0;
    for (const id of customers) {
      sums[id] = -owed;
      revenue += owed;
    }
    for (const id of employees) {
      sums[id] = payable;
      expense -= payable;
    }
    return { ...sums, revenue, expense };
  };
  const subAgora = (overrides: Partial<StatementsInput> = {}): StatementsInput =>
    input({
      templates: {
        balanceSheet: {
          name: 'Balance sheet',
          nodes: [
            ...BALANCE_SHEET_NODES,
            ...customers.map(id => account(id, 'bs-customers')),
            ...employees.map(id => account(id, 'bs-employees')),
          ],
        },
        profitAndLoss: input().templates.profitAndLoss,
      },
      accounts: new Map([
        ...ACCOUNTS,
        ...customers.map(id => [id, { name: `Customer ${id}`, sortCode: 200 }] as const),
        ...employees.map(id => [id, { name: `Employee ${id}`, sortCode: 520 }] as const),
      ]),
      sums: {
        beforePriorYear: {},
        priorYear: period(70.0031, 20.0042),
        year: period(100.004, 50.003),
      },
      ...overrides,
    });

  it('would not balance if each account were rounded on its own', () => {
    const { sums } = subAgora();
    const rounded = (year: Record<string, number>) =>
      Object.values(year).reduce((total, sum) => total + wholeAgorot(sum * 100), 0);
    expect(Math.abs(rounded(sums.year))).toBeGreaterThanOrEqual(1);
    expect(Math.abs(rounded(sums.priorYear))).toBeGreaterThanOrEqual(1);
  });

  it('passes every check of the books, in both years', () => {
    const model = buildStatements(subAgora());
    for (const key of BOOKS_CHECKS) {
      expect(checkOf(model, key), key).toMatchObject({ status: 'PASS', details: [] });
    }
  });

  it('rounds each printed figure once, from the sum of its accounts', () => {
    const model = buildStatements(subAgora());
    // 40 x 170.0071 = 6,800.284, and 40 x 70.0031 = 2,800.124
    expect(rowOf(model, 'customers')).toMatchObject({
      current: { exact: 6800.28, shown: 6800, text: '6,800' },
      prior: { exact: 2800.12, shown: 2800, text: '2,800' },
    });
    // 40 x 70.0072 = 2,800.288, and 40 x 20.0042 = 800.168
    expect(rowOf(model, 'creditors.employees')).toMatchObject({
      current: { exact: 2800.29 },
      prior: { exact: 800.17 },
    });
    // the two totals print the same figure, to the agora
    expect(rowOf(model, 'totalAssets').current).toEqual(
      rowOf(model, 'totalLiabilitiesAndEquity').current,
    );
    expect(rowOf(model, 'totalAssets').prior).toEqual(
      rowOf(model, 'totalLiabilitiesAndEquity').prior,
    );
    // every exact amount is whole agorot
    for (const row of rowsOf(model)) {
      for (const figure of [row.current, row.prior]) {
        if (figure) {
          expect(Math.abs(figure.exact * 100 - Math.round(figure.exact * 100))).toBeLessThan(1e-6);
        }
      }
    }
  });

  it('says that the ledger itself does not balance, with the amount', () => {
    const { sums } = subAgora();
    // a record whose credit was lost: 12.34 on one side only
    const model = buildStatements(
      subAgora({ sums: { ...sums, year: { ...sums.year, bank: -12.34 } } }),
    );
    expect(checkOf(model, 'balance-sheet-equal')).toEqual({
      key: 'balance-sheet-equal',
      status: 'FAIL',
      message:
        'The ledger itself does not balance: up to the end of 2025 its debits and its credits differ by 12.34, so the balance sheet cannot balance.',
      details: [
        'In the ledger up to the end of 2025 the debits and the credits of all the accounts differ by 12.34, so the ledger itself does not balance.',
        'In 2025 the debit side items of the balance sheet add up to 6,812.62 and the credit side items to 6,800.28, a difference of 12.34.',
      ],
    });
    // the prior year's books balance, and are not named
    expect(checkOf(model, 'all-placed').status).toBe('PASS');
  });

  it('names an unbalanced ledger in the year it starts, and in the years after it', () => {
    const { sums } = subAgora();
    const model = buildStatements(
      subAgora({ sums: { ...sums, priorYear: { ...sums.priorYear, bank: -5 } } }),
    );
    const check = checkOf(model, 'balance-sheet-equal');
    expect(check.message).toBe(
      'The ledger itself does not balance: up to the end of 2025 its debits and its credits differ by 5.00, so the balance sheet cannot balance.',
    );
    expect(check.details.filter(detail => detail.startsWith('In the ledger'))).toEqual([
      'In the ledger up to the end of 2025 the debits and the credits of all the accounts differ by 5.00, so the ledger itself does not balance.',
      'In the ledger up to the end of 2024 the debits and the credits of all the accounts differ by 5.00, so the ledger itself does not balance.',
    ]);
  });

  it('does not fail for a ledger that is off by less than a shekel, and says what it is off by', () => {
    const { sums } = subAgora();
    const off = (shekels: number) =>
      buildStatements(
        subAgora({
          sums: { ...sums, year: { ...sums.year, bank: -shekels } },
        }),
      );
    // under half an agora is nothing
    expect(checkOf(off(0.004), 'balance-sheet-equal')).toMatchObject({
      status: 'PASS',
      details: [],
    });
    // the totals still print the same figure: 6,800 on both sides
    expect(checkOf(off(0.006), 'balance-sheet-equal')).toMatchObject({
      status: 'PASS',
      details: [
        'In the ledger up to the end of 2025 the debits and the credits of all the accounts differ by 0.01, which is under one shekel and fails nothing by itself.',
      ],
    });
  });

  it('compares the result with the ledger, and the movement with the balance sheet, unrounded', () => {
    const model = buildStatements(subAgora());
    // 40 x 100.004 less 40 x 50.003 = 2,000.04
    expect(rowOf(model, 'netProfit').current?.exact).toBe(2000.04);
    expect(rowOf(model, 'retainedEarningsMovement.closing').current).toEqual(
      rowOf(model, 'retained').current,
    );
    expect(checkOf(model, 'profit-equals-ledger').message).toBe(
      "The result of 2025 equals the year's sum of all the profit and loss accounts of the ledger.",
    );
  });

  it('does not list an account with under half an agora as unplaced', () => {
    const { sums } = subAgora();
    const model = buildStatements(
      subAgora({
        sums: { ...sums, year: { ...sums.year, dust: 0.002, bank: -0.002 } },
        accounts: new Map([...ACCOUNTS, ['dust', { name: 'Dust', sortCode: 550 }]]),
      }),
    );
    expect(checkOf(model, 'all-placed').details).toEqual([]);
  });

  it('note-totals: accounts of under half an agora each that add up to a difference', () => {
    const changed = settings();
    // the employees heading is no longer a note row: its accounts fall to the item itself
    itemOf(changed, 'balanceSheet', 'creditors').noteRows = [
      { key: 'creditors.government', label: 'מוסדות', nodeIds: ['bs-government'] },
    ];
    const dust = Array.from({ length: 300 }, (_, index) => `dust${index}`);
    const year: Record<string, number> = { bank: 0 };
    for (const id of dust) {
      year[id] = 0.004;
      year['bank']! -= 0.004;
    }
    const model = buildStatements(
      input({
        settings: changed,
        templates: {
          balanceSheet: {
            name: 'Balance sheet',
            nodes: [...BALANCE_SHEET_NODES, ...dust.map(id => account(id, 'bs-employees'))],
          },
          profitAndLoss: input().templates.profitAndLoss,
        },
        sums: { beforePriorYear: {}, priorYear: {}, year },
      }),
    );
    expect(checkOf(model, 'note-totals')).toMatchObject({
      status: 'FAIL',
      details: [
        'The note rows of "זכאים" add up to 1.20 less than the item in 2025, in accounts of under half an agora each that sit under none of its note rows.',
      ],
    });
  });

  it('rounds half an agora, and half a shekel, away from zero', () => {
    expect(wholeAgorot(0.5)).toBe(1);
    expect(wholeAgorot(-0.5)).toBe(-1);
    expect(wholeAgorot(0.49)).toBe(0);
    expect(wholeAgorot(-0.49)).toBe(0);
    // what a sum of floats makes of 1,234.565
    expect(wholeAgorot(123_456.499_999_999_9)).toBe(123_457);
    expect(wholeAgorot(123_456.499)).toBe(123_456);
    // half a shekel is 50 agorot: 49.6 is under it, and is not rounded up to it first
    expect(wholeShekels(49.6)).toBe(0);
    expect(wholeShekels(-49.6)).toBe(0);
    expect(wholeShekels(50)).toBe(1);
    expect(wholeShekels(-50)).toBe(-1);
    // what a sum of floats makes of 100.50
    expect(wholeShekels(10_049.999_999_999_9)).toBe(101);
    expect(figureOf(-0.2)).toEqual({ exact: 0, shown: 0, text: '-' });
    expect(Object.is(figureOf(-0.2).exact, 0)).toBe(true);
  });
});

describe('a row that moves by its net', () => {
  /** The suppliers row, deciding on the net of its two suppliers. */
  const netted = (splitBy?: 'account' | 'net') => {
    const changed = settings();
    const suppliers = itemOf(changed, 'balanceSheet', 'suppliers');
    if (splitBy) {
      suppliers.splitBy = splitBy;
    }
    return changed;
  };
  /*
   * Supplier B is paid 1,000 ahead in 2024 and bills 2,000 more in 2025:
   *   end of 2024: A 800.30 Cr, B 1,150.00 Dr: net 349.70 Dr
   *   end of 2025: A 399.70 Dr, B 1,850.20 Cr: net 1,450.50 Cr
   */
  const priorFlips = sumsOf([
    ...ENTRIES,
    extra(2024, 'supplierB', 'bank', 1000),
    extra(2025, 'expense', 'supplierB', 2000),
  ]);
  /*
   * Supplier A is paid 2,000 more in 2025:
   *   end of 2024: A 800.30 Cr, B 150.00 Dr: net 650.30 Cr
   *   end of 2025: A 2,399.70 Dr, B 850.20 Cr: net 1,549.50 Dr
   */
  const currentFlips = sumsOf([...ENTRIES, extra(2025, 'supplierA', 'bank', 2000)]);

  it('moves each account on its own by default, and with splitBy account', () => {
    for (const changed of [netted(), netted('account')]) {
      const model = buildStatements(input({ settings: changed, sums: priorFlips }));
      expect(texts(model, 'suppliers')).toEqual(['1,850', '800']);
      expect(texts(model, 'debtors.advances')).toEqual(['400', '1,150']);
    }
  });

  it('moves the whole row in the year its net is on the other side: the prior year', () => {
    const model = buildStatements(input({ settings: netted('net'), sums: priorFlips }));
    // 2025 stays whole, netted; 2024 moves whole
    expect(rowOf(model, 'suppliers')).toMatchObject({
      // beside retained earnings of 1,950.50 that print 1,951, under a total of 4,851
      current: { exact: 1450.5, text: '1,450' },
      prior: { exact: 0, text: '-' },
    });
    expect(rowOf(model, 'debtors.advances')).toMatchObject({
      current: { exact: 0, text: '-' },
      prior: { exact: 349.7, text: '350' },
    });
    for (const key of BOOKS_CHECKS) {
      expect(checkOf(model, key).status, key).toBe('PASS');
    }
  });

  it('moves the whole row in the year its net is on the other side: the current year', () => {
    const model = buildStatements(input({ settings: netted('net'), sums: currentFlips }));
    expect(rowOf(model, 'suppliers')).toMatchObject({
      current: { exact: 0, text: '-' },
      prior: { exact: 650.3, text: '650' },
    });
    expect(rowOf(model, 'debtors.advances')).toMatchObject({
      current: { exact: 1549.5, text: '1,550' },
      prior: { exact: 0, text: '-' },
    });
    expect(checkOf(model, 'balance-sheet-equal').status).toBe('PASS');
  });

  it('moves nothing when the net is on the row own side in both years', () => {
    const model = buildStatements(input({ settings: netted('net') }));
    // 850.20 - 399.70, and 800.30 - 150.00
    expect(rowOf(model, 'suppliers')).toMatchObject({
      current: { exact: 450.5 },
      prior: { exact: 650.3 },
    });
    expect(model.balanceSheet.rows.map(row => row.key)).not.toContain('debtors');
  });

  it('leaves a net of under half an agora where it is: it has no side', () => {
    const computation = computeStatements(
      input({
        settings: netted('net'),
        sums: {
          beforePriorYear: {},
          priorYear: {},
          year: { supplierA: 100.004, supplierB: -100.008, bank: 0.004 },
        },
      }),
    );
    const { accounts } = computation.current.balanceSheet!;
    expect(accounts.get('suppliers')!.map(({ accountId }) => accountId)).toEqual([
      'supplierA',
      'supplierB',
    ]);
    expect(accounts.get('debtors.advances')).toEqual([]);
  });

  it('works for a note row as it does for an item', () => {
    const changed = settings();
    const creditors = itemOf(changed, 'balanceSheet', 'creditors');
    creditors.noteRows![0] = {
      ...creditors.noteRows![0]!,
      splitBySignTo: 'debtors.advances',
      splitBy: 'net',
    };
    delete itemOf(changed, 'balanceSheet', 'suppliers').splitBySignTo;
    expect(validateStatementsSettings(changed).errors).toEqual([]);
    // the employees were paid 1,000 ahead in 2025: 700.00 Cr becomes 300.00 Dr
    const model = buildStatements(
      input({
        settings: changed,
        sums: sumsOf([...ENTRIES, extra(2025, 'payroll', 'bank', 1000)]),
      }),
    );
    expect(texts(model, 'debtors.advances')).toEqual(['300', '-']);
    expect(texts(model, 'creditors')).toEqual(['350', '400']);
    expect(checkOf(model, 'balance-sheet-equal').status).toBe('PASS');
    expect(checkOf(model, 'note-totals').status).toBe('PASS');
  });

  it('is accepted only on a row that names where its balances move to', () => {
    expect(validateStatementsSettings(netted('net')).errors).toEqual([]);
    const alone = netted('net');
    delete itemOf(alone, 'balanceSheet', 'suppliers').splitBySignTo;
    alone.statements.balanceSheet
      .flatMap(row => (row.kind === 'item' ? (row.noteRows ?? []) : []))
      .find(noteRow => noteRow.key === 'creditors.employees')!.splitBy = 'account';
    expect(validateStatementsSettings(alone).errors).toEqual([
      'The row "suppliers" says how its balances of the other sign are decided (splitBy) and names no row to move them to (splitBySignTo).',
      'The row "creditors.employees" says how its balances of the other sign are decided (splitBy) and names no row to move them to (splitBySignTo).',
    ]);
    const unknown = netted();
    (itemOf(unknown, 'balanceSheet', 'suppliers') as { splitBy?: string }).splitBy = 'year';
    expect(validateStatementsSettings(unknown).errors[0]).toContain(
      'The financial statements settings are not valid at "statements.balanceSheet.',
    );
  });
});

describe('a prior-year figure as it was filed', () => {
  const final = buildStatements(input({ year: YEAR - 1, sums: sumsOf(ENTRIES, YEAR - 1) }));

  it('prints an override with no remark as any other figure: no marker, no footnote', () => {
    const changed = settings();
    changed.priorOverrides = { customers: { amount: 2001.4 } };
    expect(validateStatementsSettings(changed).errors).toEqual([]);
    const model = buildStatements(input({ settings: changed, priorFinal: final }));
    expect(rowOf(model, 'customers').prior).toEqual({ exact: 2001.4, shown: 2001, text: '2,001' });
    expect(rowOf(model, 'customers').footnote).toBeNull();
    expect(model.footnotes).toEqual([]);
    // the check still says that the figure is an override
    expect(checkOf(model, 'prior-year')).toMatchObject({
      status: 'INFO',
      details: [
        '"לקוחות" prints a prior-year figure of 2,001.40 that the settings override, with no remark.',
      ],
    });
  });

  it('numbers the footnotes over the overrides that have a remark', () => {
    const changed = settings();
    changed.priorOverrides = {
      cash: { amount: 1150 },
      customers: { amount: 2000.4, remark: 'סווג מחדש' },
      // a blank remark is none
      suppliers: { amount: 800.3, remark: '  ' },
      netProfit: { amount: 800.1, remark: 'הוצג מחדש' },
    };
    const model = buildStatements(input({ settings: changed, priorFinal: final }));
    expect(model.footnotes).toEqual([
      { marker: '1', text: 'סווג מחדש' },
      { marker: '2', text: 'הוצג מחדש' },
    ]);
    expect(
      rowsOf(model)
        .filter(row => row.footnote !== null)
        .map(row => [row.key, row.footnote]),
    ).toEqual([
      ['customers', '1'],
      ['netProfit', '2'],
    ]);
  });

  it('keeps the consistency checks of the prior column', () => {
    const changed = settings();
    // 2,000.40 was printed: the totals above no longer add up
    changed.priorOverrides = { customers: { amount: 5000 } };
    const model = buildStatements(input({ settings: changed, priorFinal: final }));
    expect(checkOf(model, 'prior-year').status).toBe('FAIL');
    expect(checkOf(model, 'prior-year').details[0]).toContain(
      'is not the sum of its printed rows',
    );
  });
});

describe('a typed table with no rows', () => {
  const withEmptyTable = () => {
    const changed = settings();
    // the income tax note: a text, then a header with nothing under it
    changed.notes[4]!.blocks = [
      { type: 'text', body: 'שיעור המס בשנת {{year}} הוא 23%.' },
      { type: 'table', columns: ['שנה', 'שיעור'], rows: [] },
    ];
    return changed;
  };

  it('is left out of the note, which still prints', () => {
    const model = buildStatements(input({ settings: withEmptyTable() }));
    const note = model.notes.find(candidate => candidate.key === 'incomeTax')!;
    expect(note.blocks).toEqual([{ type: 'text', paragraphs: ['שיעור המס בשנת 2025 הוא 23%.'] }]);
  });

  it('fails notes-reviewed, naming the note', () => {
    const model = buildStatements(input({ settings: withEmptyTable() }));
    expect(checkOf(model, 'notes-reviewed')).toEqual({
      key: 'notes-reviewed',
      status: 'FAIL',
      message: 'Some notes and texts of the statements are not ready to print.',
      details: [
        'The note "מיסים על הכנסה" has a table with no rows, which is left out of the document.',
      ],
    });
  });

  it('leaves a note that held nothing else with its title alone, as a note with no blocks', () => {
    const changed = settings();
    changed.notes[4]!.blocks = [{ type: 'table', columns: ['שנה', 'שיעור'], rows: [] }];
    const model = buildStatements(input({ settings: changed }));
    expect(model.notes.find(note => note.key === 'incomeTax')).toEqual({
      key: 'incomeTax',
      number: 4,
      title: 'מיסים על הכנסה',
      blocks: [],
    });
    expect(checkOf(model, 'notes-reviewed').status).toBe('FAIL');
  });
});

describe('the furniture of the printed page', () => {
  it('prints the line that says the notes are part of the statements', () => {
    expect(buildStatements(input()).integralNotesLine).toBe(
      'הביאורים המצורפים מהווים חלק בלתי נפרד מהדוחות הכספיים.',
    );
    const worded = settings();
    worded.texts = { integralNotesLine: ' הבאורים לדוחות הכספיים מהווים חלק בלתי נפרד מהם. ' };
    expect(validateStatementsSettings(worded).errors).toEqual([]);
    expect(buildStatements(input({ settings: worded })).integralNotesLine).toBe(
      'הבאורים לדוחות הכספיים מהווים חלק בלתי נפרד מהם.',
    );
  });

  it('prints no such line when the settings empty it, or when no note prints', () => {
    const off = settings();
    off.texts = { integralNotesLine: '' };
    expect(buildStatements(input({ settings: off })).integralNotesLine).toBeNull();
    const noNotes = settings();
    noNotes.notes = [];
    for (const row of noNotes.statements.balanceSheet) {
      if (row.kind === 'item') {
        delete row.noteKey;
      }
    }
    delete itemOf(noNotes, 'profitAndLoss', 'incomeTax').noteKey;
    expect(buildStatements(input({ settings: noNotes })).integralNotesLine).toBeNull();
  });

  it('takes the captions the settings give, in the titles and in the contents', () => {
    const changed = settings();
    changed.titles = {
      balanceSheet: 'דוחות על המצב הכספי',
      profitAndLoss: 'דוחות על הרווח והפסד',
      note: 'באור',
      currency: 'שקלים חדשים',
    };
    expect(validateStatementsSettings(changed).errors).toEqual([]);
    const model = buildStatements(input({ settings: changed }));
    expect(model.titles).toEqual({
      document: 'דוחות כספיים',
      balanceSheet: 'דוחות על המצב הכספי',
      profitAndLoss: 'דוחות על הרווח והפסד',
      notes: 'ביאורים לדוחות הכספיים',
      contents: 'תוכן העניינים',
      note: 'באור',
      currency: 'שקלים חדשים',
    });
    expect(model.contents).toEqual([
      { key: 'auditorReport', title: 'דוח רואה החשבון המבקר' },
      { key: 'balanceSheet', title: 'דוחות על המצב הכספי' },
      { key: 'profitAndLoss', title: 'דוחות על הרווח והפסד' },
      { key: 'notes', title: 'ביאורים לדוחות הכספיים' },
    ]);
  });

  it('overrides every caption, and keeps the default of a blank one', () => {
    const changed = settings();
    changed.titles = {
      document: 'דוחות כספיים שנתיים',
      notes: 'באורים לדוחות הכספיים',
      contents: 'תוכן',
      note: ' ',
    };
    const model = buildStatements(input({ settings: changed, currency: 'USD' }));
    expect(model.titles).toMatchObject({
      document: 'דוחות כספיים שנתיים',
      notes: 'באורים לדוחות הכספיים',
      contents: 'תוכן',
      note: 'ביאור',
      currency: 'USD',
    });
    expect(model.contents.at(-1)).toEqual({ key: 'notes', title: 'באורים לדוחות הכספיים' });
    const unknown = settings() as unknown as { titles: Record<string, string> };
    unknown.titles = { cover: 'שער' };
    expect(validateStatementsSettings(unknown).errors).toHaveLength(1);
  });

  it("lists the auditor's report in the contents when it has a text, under its own title", () => {
    const changed = settings();
    changed.auditorReport.title = 'דוח רואה החשבון המבקר לבעלי המניות';
    const model = buildStatements(input({ settings: changed }));
    expect(model.contents[0]).toEqual({
      key: 'auditorReport',
      title: 'דוח רואה החשבון המבקר לבעלי המניות',
    });
    changed.auditorReport.body = ' \n ';
    const without = buildStatements(input({ settings: changed }));
    expect(without.auditorReport).toBeNull();
    expect(without.contents.map(section => section.key)).toEqual([
      'balanceSheet',
      'profitAndLoss',
      'notes',
    ]);
  });

  it("prints a line for the auditor's signature when the settings ask for it", () => {
    expect(buildStatements(input()).auditorReport?.signatureLine).toBe(false);
    const changed = settings();
    changed.auditorReport.signatureLine = true;
    expect(validateStatementsSettings(changed).errors).toEqual([]);
    expect(buildStatements(input({ settings: changed })).auditorReport).toMatchObject({
      signerName: 'Example & Co',
      signatureLine: true,
    });
  });

  it('marks the last row of a table as its total, and prints a second header level', () => {
    const changed = settings();
    changed.notes[4]!.blocks = [
      {
        type: 'table',
        columns: ['', '{{year}}', '{{priorYear}}', '{{year}}', '{{priorYear}}'],
        rows: [
          ['מחשבים', '33%', '33%', '1,000', '800'],
          ['סה"כ', '', '', '1,000', '800'],
        ],
        totalRow: true,
        headerGroups: [
          { label: '', span: 1 },
          { label: 'שיעור פחת', span: 2 },
          { label: 'עלות ליום {{periodEnd}}', span: 2 },
        ],
      },
    ];
    expect(validateStatementsSettings(changed).errors).toEqual([]);
    const model = buildStatements(input({ settings: changed }));
    expect(model.notes.find(note => note.key === 'incomeTax')!.blocks).toEqual([
      {
        type: 'table',
        columns: ['', '2025', '2024', '2025', '2024'],
        rows: [
          ['מחשבים', '33%', '33%', '1,000', '800'],
          ['סה"כ', '', '', '1,000', '800'],
        ],
        totalRow: true,
        headerGroups: [
          { label: '', span: 1 },
          { label: 'שיעור פחת', span: 2 },
          { label: 'עלות ליום 31 בדצמבר 2025', span: 2 },
        ],
      },
    ]);
  });

  it('refuses header groups that do not span the columns, and a total row of no rows', () => {
    const changed = settings();
    changed.notes[4]!.blocks = [
      {
        type: 'table',
        columns: ['א', 'ב', 'ג'],
        rows: [['1', '2', '3']],
        headerGroups: [
          { label: 'קבוצה', span: 2 },
          { label: 'אחרת', span: 2 },
        ],
      },
      { type: 'table', columns: ['א'], rows: [], totalRow: true },
    ];
    expect(validateStatementsSettings(changed).errors).toEqual([
      'The header groups of a table of the note "incomeTax" span 4 columns, and the table has 3.',
      'A table of the note "incomeTax" marks its last row as a total and has no rows.',
    ]);
    const zeroSpan = settings();
    zeroSpan.notes[4]!.blocks = [
      { type: 'table', columns: ['א'], rows: [], headerGroups: [{ label: 'x', span: 0 }] },
    ];
    expect(validateStatementsSettings(zeroSpan).settings).toBeNull();
  });

  it('prints zero as a dash unless the settings ask for the digit, in each place', () => {
    // supplier B was an advance in 2024 only; the capital row is shown at zero
    const sums = sumsOf([
      extra(2024, 'supplierB', 'bank', 150),
      extra(2024, 'bank', 'revenue', 150),
      extra(2025, 'expense', 'supplierB', 150),
    ]);
    const zeros = (zeroText?: { statements?: '0' | '-'; notes?: '0' | '-' }) => {
      const changed = settings();
      if (zeroText) {
        changed.zeroText = zeroText;
      }
      expect(validateStatementsSettings(changed).errors).toEqual([]);
      const model = buildStatements(input({ settings: changed, sums }));
      const [breakdown] = model.notes.find(note => note.key === 'debtors')!.blocks;
      if (breakdown?.type !== 'breakdown') {
        throw new Error('Expected a breakdown');
      }
      return {
        statement: model.balanceSheet.rows.find(row => row.key === 'debtors')!.current?.text,
        capital: model.balanceSheet.rows.find(row => row.key === 'capital')!.prior?.text,
        noteRow: breakdown.rows[0]!.current?.text,
        noteTotal: breakdown.total.current?.text,
      };
    };
    expect(zeros()).toEqual({ statement: '-', capital: '-', noteRow: '-', noteTotal: '-' });
    expect(zeros({ statements: '0' })).toEqual({
      statement: '0',
      capital: '0',
      noteRow: '-',
      noteTotal: '-',
    });
    expect(zeros({ notes: '0' })).toEqual({
      statement: '-',
      capital: '-',
      noteRow: '0',
      noteTotal: '0',
    });
    const bad = settings() as unknown as { zeroText: Record<string, string> };
    bad.zeroText = { statements: 'nil' };
    expect(validateStatementsSettings(bad).settings).toBeNull();
  });

  it('writes the zeros of a finalized prior year the way this year prints them', () => {
    const final = buildStatements(input({ year: YEAR - 1, sums: sumsOf(ENTRIES, YEAR - 1) }));
    const changed = settings();
    changed.zeroText = { statements: '0' };
    const model = buildStatements(input({ settings: changed, priorFinal: final }));
    // no dividend in 2024: the finalized copy has no such row, and the books give zero
    expect(texts(model, 'retainedEarningsMovement.dividend')).toEqual(['(500)', '0']);
    expect(rowOf(model, 'capital').prior?.text).toBe('1,000');
  });

  it('prints the dividend in brackets by default, and plain when the settings say so', () => {
    const model = buildStatements(input());
    expect(model.retainedEarnings?.dividendInBrackets).toBe(true);
    expect(rowOf(model, 'retainedEarningsMovement.dividend').current).toEqual({
      exact: -500,
      shown: -500,
      text: '(500)',
    });

    const changed = settings();
    changed.retainedEarnings!.dividendInBrackets = false;
    changed.retainedEarnings!.labels.dividend = 'בניכוי דיבידנד שחולק';
    expect(validateStatementsSettings(changed).errors).toEqual([]);
    const plain = buildStatements(input({ settings: changed }));
    expect(plain.retainedEarnings?.dividendInBrackets).toBe(false);
    expect(rowOf(plain, 'retainedEarningsMovement.dividend')).toMatchObject({
      label: 'בניכוי דיבידנד שחולק',
      current: { exact: 500, shown: 500, text: '500' },
      prior: { exact: 0, shown: 0, text: '-' },
    });
    // still a deduction: the movement ends where it did, and its printed column still adds up
    expect(rowOf(plain, 'retainedEarningsMovement.closing').current).toEqual(
      rowOf(model, 'retainedEarningsMovement.closing').current,
    );
    expect(checkOf(plain, 'retained-earnings').status).toBe('PASS');
    expect(checkOf(plain, 'shown-sums')).toEqual(checkOf(model, 'shown-sums'));
  });

  it('turns a dividend the finalized statements printed the other way', () => {
    const sums = sumsOf([...ENTRIES, extra(2024, 'dividend', 'bank', 100)]);
    const sumsOf2024 = sumsOf([...ENTRIES, extra(2024, 'dividend', 'bank', 100)], YEAR - 1);
    const final = buildStatements(input({ year: YEAR - 1, sums: sumsOf2024 }));
    expect(rowOf(final, 'retainedEarningsMovement.dividend').current?.text).toBe('(100)');
    const changed = settings();
    changed.retainedEarnings!.dividendInBrackets = false;
    const model = buildStatements(input({ settings: changed, sums, priorFinal: final }));
    expect(rowOf(model, 'retainedEarningsMovement.dividend').prior).toEqual({
      exact: 100,
      shown: 100,
      text: '100',
    });
    expect(checkOf(model, 'prior-year').status).toBe('PASS');
    // and the same way when both years print it alike
    const alike = buildStatements(input({ sums, priorFinal: final }));
    expect(rowOf(alike, 'retainedEarningsMovement.dividend').prior?.text).toBe('(100)');
  });
});

describe('the structure of a statement', () => {
  it('lets a subtotal print with no label, and nothing else', () => {
    const changed = settings();
    const subtotal = changed.statements.balanceSheet.find(row => row.key === 'currentAssets')!;
    subtotal.label = '';
    expect(validateStatementsSettings(changed).errors).toEqual([]);
    const model = buildStatements(input({ settings: changed }));
    expect(rowOf(model, 'currentAssets')).toMatchObject({
      kind: 'subtotal',
      label: '',
      current: { text: '4,851' },
    });

    for (const key of ['cash', 'currentAssetsHeading', 'totalAssets']) {
      const refused = settings();
      refused.statements.balanceSheet.find(row => row.key === key)!.label = '';
      expect(validateStatementsSettings(refused).errors, key).toEqual([
        expect.stringContaining('A label must not be empty'),
      ]);
    }
  });

  /** Fixed assets as a line of their own after the current assets, counted in the total only. */
  const standingAlone = () => {
    const changed = settings();
    changed.statements.balanceSheet = changed.statements.balanceSheet.filter(
      row => row.key !== 'fixedAssetsHeading' && row.key !== 'nonCurrentAssets',
    );
    const total = changed.statements.balanceSheet.find(row => row.key === 'totalAssets')!;
    if (total.kind !== 'total') {
      throw new Error('Expected a total');
    }
    total.terms = [
      { key: 'currentAssets', sign: 1 },
      { key: 'fixedAssets', sign: 1 },
    ];
    const fixedAssets = itemOf(changed, 'balanceSheet', 'fixedAssets');
    fixedAssets.nodeIds = ['bs-fixed'];
    delete fixedAssets.noteKey;
    changed.notes = changed.notes.filter(note => note.key !== 'fixedAssets');
    return changed;
  };

  it('lets an item sit outside every subtotal and feed the total alone', () => {
    const changed = standingAlone();
    expect(validateStatementsSettings(changed).errors).toEqual([]);
    const model = buildStatements(
      input({
        settings: changed,
        templates: {
          balanceSheet: {
            name: 'Balance sheet',
            nodes: [
              ...BALANCE_SHEET_NODES,
              heading('bs-fixed', 'bs-assets'),
              account('equipment', 'bs-fixed'),
            ],
          },
          profitAndLoss: input().templates.profitAndLoss,
        },
        sums: sumsOf([...ENTRIES, extra(2025, 'equipment', 'bank', 900)]),
        accounts: new Map([...ACCOUNTS, ['equipment', { name: 'Equipment', sortCode: 150 }]]),
      }),
    );
    const assets = model.balanceSheet.rows
      .slice(0, model.balanceSheet.rows.findIndex(row => row.key === 'totalAssets') + 1)
      .map(row => [row.key, row.current?.text ?? null, row.prior?.text ?? null]);
    expect(assets).toEqual([
      ['currentAssetsHeading', null, null],
      ['cash', '2,550', '1,150'],
      ['customers', '1,001', '2,000'],
      ['debtors', '400', '150'],
      ['currentAssets', '3,951', '3,300'],
      ['fixedAssets', '900', '-'],
      ['totalAssets', '4,851', '3,300'],
    ]);
    for (const key of [...BOOKS_CHECKS, 'links'] as const) {
      expect(checkOf(model, key).status, key).toBe('PASS');
    }
    // 3,951 + 900 prints as the total it is
    expect(checkOf(model, 'shown-sums').details.filter(d => d.includes('סה"כ נכסים"'))).toEqual(
      [],
    );
  });
});

describe('what a year copies, and what an earlier copy reads as', () => {
  it('copies the new settings to another year, apart from the overrides', () => {
    const changed = settings();
    changed.titles = { note: 'באור', currency: 'שקלים חדשים' };
    changed.texts = { integralNotesLine: 'הבאורים מהווים חלק בלתי נפרד מהדוחות.' };
    changed.zeroText = { statements: '0', notes: '-' };
    changed.retainedEarnings!.dividendInBrackets = false;
    changed.auditorReport.signatureLine = true;
    itemOf(changed, 'balanceSheet', 'suppliers').splitBy = 'net';
    changed.notes[4]!.blocks = [
      {
        type: 'table',
        columns: ['א', 'ב'],
        rows: [['1', '2']],
        totalRow: true,
        headerGroups: [{ label: 'קבוצה', span: 2 }],
      },
    ];
    changed.priorOverrides = { cash: { amount: 1 } };
    const copy = settingsForAnotherYear(changed);
    expect(validateStatementsSettings(copy).errors).toEqual([]);
    expect(copy).toMatchObject({
      titles: changed.titles,
      texts: changed.texts,
      zeroText: changed.zeroText,
      retainedEarnings: { dividendInBrackets: false },
      auditorReport: { signatureLine: true, date: null },
      priorOverrides: {},
    });
    expect(itemOf(copy, 'balanceSheet', 'suppliers').splitBy).toBe('net');
    expect(copy.notes[4]!.blocks).toEqual(changed.notes[4]!.blocks);
  });

  it('reads a copy that was stored before these fields existed', () => {
    const model = buildStatements(input());
    const earlier = JSON.parse(JSON.stringify(model)) as Record<string, unknown>;
    delete earlier['integralNotesLine'];
    delete (earlier['retainedEarnings'] as Record<string, unknown>)['dividendInBrackets'];
    delete (earlier['auditorReport'] as Record<string, unknown>)['signatureLine'];
    for (const note of earlier['notes'] as { blocks: Record<string, unknown>[] }[]) {
      for (const block of note.blocks) {
        delete block['totalRow'];
        delete block['headerGroups'];
      }
    }
    const read = parseStoredModel(earlier)!;
    expect(read.integralNotesLine).toBeNull();
    expect(read.retainedEarnings?.dividendInBrackets).toBe(true);
    expect(read.auditorReport?.signatureLine).toBe(false);
    expect(read.notes[3]!.blocks[1]).toMatchObject({ totalRow: false, headerGroups: [] });
    // the page now prints a line that copy did not have
    expect(differsFromFinal(model, read)).toBe(true);
    expect(differsFromFinal(model, parseStoredModel(JSON.parse(JSON.stringify(model)))!)).toBe(
      false,
    );
  });
});
