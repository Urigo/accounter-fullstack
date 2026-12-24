import { describe, expect, it, vi } from 'vitest';
import {
  buildForm973View,
  displayDateToIso,
  displayValue,
  form973FileName,
  formatCount,
  formatPartEValue,
  isCellEditable,
  isChecked,
  isChosen,
  isPartFCellCrossed,
  isPartFCellRegimeExcluded,
  overrideDraftFor,
  parseOverrideDraft,
  resolveForm973Year,
  selectableForm973Years,
  sourceNote,
  toOverrideInput,
  withoutOverride,
  withOverride,
  type CellView,
  type PartFColumn,
  type PartFRow,
} from '../helpers.js';
import {
  DISTRIBUTED_ROWS,
  PFE_AREA_A_ROWS,
  pfeAreaACells,
  PTE_ROWS,
  sheetData,
  type ReportOptions,
} from './fixtures.js';

vi.mock('relay-runtime', async importOriginal => ({
  ...(await importOriginal<typeof import('relay-runtime')>()),
  readInlineData: (_fragment: unknown, key: unknown) => key,
}));

const TODAY = new Date('2025-03-01T00:00:00Z');

describe('years', () => {
  it('lists the years from the latest back to 2017', () => {
    const years = selectableForm973Years(TODAY);
    expect(years[0]).toBe(2025);
    expect(years.at(-1)).toBe(2017);
    expect(years).toHaveLength(9);
  });

  it("starts at the business's first year, never before the form's", () => {
    expect(selectableForm973Years(TODAY, { firstYear: 2021 })).toEqual([
      2025, 2024, 2023, 2022, 2021,
    ]);
    expect(selectableForm973Years(TODAY, { firstYear: 2012 }).at(-1)).toBe(2017);
    expect(selectableForm973Years(TODAY, { firstYear: 2030 })).toEqual([2025]);
  });

  it('keeps the selected year listed', () => {
    expect(selectableForm973Years(TODAY, { firstYear: 2023, selectedYear: 2019 })).toContain(2019);
  });

  it('takes the year of the URL when the form covers it, otherwise the previous year', () => {
    expect(resolveForm973Year('2022', TODAY)).toBe(2022);
    expect(resolveForm973Year('2017', TODAY)).toBe(2017);
    expect(resolveForm973Year('2016', TODAY)).toBe(2024);
    expect(resolveForm973Year('2026', TODAY)).toBe(2024);
    expect(resolveForm973Year('abc', TODAY)).toBe(2024);
    expect(resolveForm973Year(null, TODAY)).toBe(2024);
  });

  it('names the PDF after the year', () => {
    expect(form973FileName(2024)).toBe('form-973-2024');
  });
});

describe('buildForm973View', () => {
  it('reads every cell by its layout ID, with its source and computed values', () => {
    const view = buildForm973View(
      sheetData({
        cells: {
          'F.r36.c7_5': {
            numberValue: 900,
            source: 'OVERRIDE',
            computedNumberValue: 1000,
          },
        },
      }),
    );
    const cell = view.cell('F.r36.c7_5');
    expect(cell).toMatchObject({
      cellId: 'F.r36.c7_5',
      kind: 'NUMBER',
      numberValue: 900,
      source: 'OVERRIDE',
      computedNumberValue: 1000,
      options: [],
    });
    expect(view.cell('A.f3.status').options).toEqual(['כן', 'הוגשה בקשה', 'לא']);
    expect(view.cell('A.f6.groupRevenue').unit).toBe('NIS_BILLIONS');
  });

  it('has every cell of the form’s matrix, blank ones too, with their kind and label', () => {
    const view = buildForm973View(sheetData());
    expect(view.cell('F.r36.corp')).toMatchObject({
      kind: 'NUMBER',
      label: 'row 36 corp',
      numberValue: null,
    });
    expect(view.cellIds.has('F.r36.corp')).toBe(true);
    expect(view.cellIds.has('F.total.c7_5')).toBe(true);
    expect(view.cell('E.r31.changeRate').kind).toBe('PERCENT');
    // a cell outside the matrix that holds a value is kept
    const kept = buildForm973View(sheetData({ cells: { 'F.r35.c5': { numberValue: 5 } } }));
    expect(kept.cell('F.r35.c5').numberValue).toBe(5);
    expect(view.cellIds.has('F.r35.c5')).toBe(false);
  });

  it('uses the server’s labels for Part E rows and Part F columns', () => {
    const view = buildForm973View(sheetData());
    expect(view.partERowLabel(33)).toBe('שכר עובדים בישראל');
    expect(view.partFColumnLabel('c7_5')).toBe('7.5%');
    expect(view.partFColumnLabel('corp')).toBe('מס חברות');
    // a report without them falls back to the layout's own
    const bare = buildForm973View({
      ...(sheetData() as unknown as Record<string, unknown>),
      partE: { id: 'e', effectiveBaselineSourceYear: null, rows: [], cells: [] },
      partF: { id: 'f', totals: [], cells: [] },
    } as unknown as ReturnType<typeof sheetData>);
    expect(bare.partERowLabel(31)).toBe('מספר עובדים בישראל');
    expect(bare.partFColumnLabel('c16')).toBe('16%');
  });

  it('attaches the findings whose path is a cell’s ID to that cell', () => {
    const issue = { id: 'i', ruleId: 'r', severity: 'ERROR', message: 'm', path: 'F.r36.c7_5' };
    const other = { id: 'j', ruleId: 'r2', severity: 'INFO', message: 'n', path: null };
    const view = buildForm973View(sheetData(), [issue, other]);
    expect(view.cell('F.r36.c7_5').issues).toEqual([issue]);
    expect(view.cell('F.r36.corp').issues).toEqual([]);
    // also a finding about an ID the report does not have
    expect(
      buildForm973View(sheetData({ version: null }), [issue]).cell('F.r36.c7_5').issues,
    ).toEqual([issue]);
  });

  it('gives a blank computed cell for an ID the report does not have', () => {
    const view = buildForm973View(sheetData({ version: null }));
    expect(view.cell('X.unknown')).toMatchObject({
      numberValue: null,
      textValue: null,
      source: 'COMPUTED',
    });
    expect(view.version).toBeNull();
  });

  it('reports the status of the parts and of the Part F rows', () => {
    const view = buildForm973View(sheetData({ laterParts: 'NOT_YET_COMPUTED', rows: PTE_ROWS }));
    expect(view.partStatus('A')).toBe('AVAILABLE');
    expect(view.partStatus('B')).toBe('NOT_YET_COMPUTED');
    expect(view.partFRowStatus(35)).toBe('AVAILABLE');
    expect(view.partFRowStatus(36)).toBe('AVAILABLE');
  });

  it('turns the server’s column enum into the cell ID’s token', () => {
    const view = buildForm973View(sheetData({ rows: DISTRIBUTED_ROWS }));
    expect(view.partFAllowedColumns(36)).toEqual(['c7_5', 'c16', 'corp']);
    expect(view.partFAllowedColumns(35)).toEqual([]);
  });

  it('knows where the Part E baseline comes from', () => {
    expect(buildForm973View(sheetData({ baselineSourceYear: 2021 })).partEBaselineSourceYear).toBe(
      2021,
    );
    expect(buildForm973View(sheetData()).partEBaselineSourceYear).toBeNull();
  });
});

describe('crossed-out Part F cells', () => {
  const COLUMNS: PartFColumn[] = ['c5', 'c6', 'c7_5', 'c8', 'c12', 'c16', 'corp'];
  const ROWS: PartFRow[] = [35, 36, 37, 38];

  /** The cells crossed out, per row, for a report built with these rows */
  function crossed(rows: ReportOptions['rows']): Record<number, string[]> {
    const view = buildForm973View(sheetData({ rows }));
    return Object.fromEntries(
      ROWS.map(row => [row, COLUMNS.filter(column => isPartFCellCrossed(view, row, column))]),
    );
  }

  it('crosses out only what the paper form crosses out, whatever the company', () => {
    expect(crossed(PFE_AREA_A_ROWS)).toEqual({
      35: ['c5', 'c8', 'c16', 'corp'],
      36: ['c6', 'c12'],
      37: ['c5', 'c6', 'c7_5', 'c8', 'c12', 'c16'],
      38: ['c5', 'c6', 'c7_5', 'c8', 'c12', 'c16'],
    });
    // the same for a distributed enterprise and for a technological one
    expect(crossed(DISTRIBUTED_ROWS)).toEqual(crossed(PFE_AREA_A_ROWS));
    expect(crossed(PTE_ROWS)).toEqual(crossed(PFE_AREA_A_ROWS));
  });

  it('follows the matrix the report sends for a row', () => {
    expect(
      crossed({
        ...PFE_AREA_A_ROWS,
        36: { status: 'AVAILABLE', allowed: ['CORP'], form: ['CORP'] },
      })[36],
    ).toEqual(['c5', 'c6', 'c7_5', 'c8', 'c12', 'c16']);
  });

  it('marks an open cell the company’s regime cannot fill, which is never one that is crossed', () => {
    const excluded = (rows: ReportOptions['rows']) => {
      const view = buildForm973View(sheetData({ rows }));
      return Object.fromEntries(
        ROWS.map(row => [
          row,
          COLUMNS.filter(column => isPartFCellRegimeExcluded(view, row, column)),
        ]),
      );
    };
    // area A: row 36 is open at 5%, 8% and 16% on the form, but only 7.5% and corporate are allowed
    expect(excluded(PFE_AREA_A_ROWS)).toEqual({
      35: ['c6', 'c7_5', 'c12'],
      36: ['c5', 'c8', 'c16'],
      37: ['corp'],
      38: [],
    });
    // a technological enterprise without SPTE: row 35 only at 7.5% and 12%
    expect(excluded(PTE_ROWS)[35]).toEqual(['c6']);
    expect(excluded(DISTRIBUTED_ROWS)[36]).toEqual(['c5', 'c8']);
  });

  it('crosses nothing when the report does not list the row', () => {
    const view = buildForm973View(sheetData());
    // a view of a report whose partFRows is empty
    const bare = buildForm973View({
      ...(sheetData() as unknown as Record<string, unknown>),
      partFRows: [],
    } as unknown as ReturnType<typeof sheetData>);
    expect(isPartFCellCrossed(bare, 36, 'c6')).toBe(false);
    expect(isPartFCellRegimeExcluded(bare, 36, 'c5')).toBe(false);
    expect(isPartFCellCrossed(view, 36, 'c6')).toBe(true);
  });
});

describe('values', () => {
  it('formats counts with up to two decimals and the rest as the form does', () => {
    expect(formatCount(1234.5)).toBe('1,234.5');
    expect(formatCount(8)).toBe('8');
    expect(formatPartEValue(31, 'year', 12.5)).toBe('12.5');
    expect(formatPartEValue(32, 'baseline', 100)).toBe('100');
    expect(formatPartEValue(33, 'year', 1_500_000.4)).toBe('1,500,000');
    expect(formatPartEValue(34, 'changeAmount', -2500)).toBe('−2,500');
    expect(formatPartEValue(31, 'changeRate', 56.25)).toBe('56.25%');
  });

  const cell = (over: Partial<CellView>): CellView => ({
    cellId: 'x',
    label: 'x',
    kind: 'TEXT',
    options: [],
    unit: null,
    numberValue: null,
    textValue: null,
    source: 'COMPUTED',
    computedNumberValue: null,
    computedTextValue: null,
    issues: [],
    ...over,
  });

  it('reads a checkbox and a choice, and leaves a cell with no value undecided', () => {
    expect(isChecked(cell({ textValue: '☑' }))).toBe(true);
    expect(isChecked(cell({ textValue: '☐' }))).toBe(false);
    expect(isChecked(cell({}))).toBeNull();
    expect(isChosen(cell({ textValue: 'כן' }), 'כן')).toBe(true);
    expect(isChosen(cell({ textValue: 'כן' }), 'לא')).toBe(false);
    expect(isChosen(cell({}), 'כן')).toBeNull();
  });

  it('describes a value the way the form shows it', () => {
    expect(displayValue(cell({ kind: 'NUMBER', numberValue: 1234.4 }))).toBe('1,234');
    expect(displayValue(cell({ kind: 'PERCENT', numberValue: 12.5 }))).toBe('12.50%');
    expect(displayValue(cell({ kind: 'NUMBER', unit: 'NIS_BILLIONS', numberValue: 10.5 }))).toBe(
      '10.5',
    );
    expect(displayValue(cell({ textValue: 'טקסט' }))).toBe('טקסט');
    expect(displayValue(cell({}))).toBe('none');
  });

  it('says where a value that is not computed came from', () => {
    expect(sourceNote(cell({}))).toBeNull();
    expect(sourceNote(cell({ source: 'INPUT' }))).toBe('From the form 973 profile');
    expect(
      sourceNote(
        cell({ kind: 'NUMBER', source: 'OVERRIDE', numberValue: 900, computedNumberValue: 1000 }),
      ),
    ).toBe('Overridden; computed value 1,000');
    expect(sourceNote(cell({ source: 'OVERRIDE', textValue: 'a' }))).toBe(
      'Overridden; computed value none',
    );
  });

  it('lets a person override every cell but the title’s year and the hand-signed ones', () => {
    expect(isCellEditable(cell({ cellId: 'F.r36.c7_5', kind: 'NUMBER' }))).toBe(true);
    expect(isCellEditable(cell({ cellId: 'A.taxYear', kind: 'NUMBER' }))).toBe(false);
    // a total is the sum of its column: always computed
    expect(isCellEditable(cell({ cellId: 'F.total.c7_5', kind: 'NUMBER' }))).toBe(false);
    // the declaration is edited in the profile editor only
    expect(isCellEditable(cell({ cellId: 'DECLARATION.name', kind: 'TEXT' }))).toBe(false);
    expect(isCellEditable(cell({ cellId: 'DECLARATION.date', kind: 'DATE' }))).toBe(false);
    expect(isCellEditable(cell({ cellId: 'DECLARATION.signature', kind: 'MANUAL' }))).toBe(false);
  });
});

describe('cell overrides', () => {
  it('replaces the override of a cell in place and adds a new one at the end', () => {
    const list = [
      { cellId: 'a', numberValue: 1, textValue: null },
      { cellId: 'b', numberValue: null, textValue: 'x' },
    ];
    expect(withOverride(list, { cellId: 'a', numberValue: 2 })).toEqual([
      { cellId: 'a', numberValue: 2 },
      { cellId: 'b', numberValue: null, textValue: 'x' },
    ]);
    expect(withOverride(list, { cellId: 'c', textValue: 'y' }).map(item => item.cellId)).toEqual([
      'a',
      'b',
      'c',
    ]);
    expect(withoutOverride(list, 'a').map(item => item.cellId)).toEqual(['b']);
    // the list in is not changed
    expect(list).toHaveLength(2);
  });

  it('sends only the member that is set', () => {
    expect(
      toOverrideInput([
        { cellId: 'a', numberValue: 0, textValue: null },
        { cellId: 'b', numberValue: null, textValue: 'true' },
        { cellId: 'c', textValue: '2024-01-31' },
      ]),
    ).toEqual([
      { cellId: 'a', numberValue: 0 },
      { cellId: 'b', textValue: 'true' },
      { cellId: 'c', textValue: '2024-01-31' },
    ]);
    expect(toOverrideInput([])).toEqual([]);
  });

  it('converts a printed date to the ISO date an override takes', () => {
    expect(displayDateToIso('30/06/2025')).toBe('2025-06-30');
    expect(displayDateToIso('1/2/2015')).toBe('2015-02-01');
    expect(displayDateToIso('soon')).toBe('soon');
  });

  it('starts the editor from the saved override, else from what the form shows', () => {
    const view = buildForm973View(
      sheetData({
        cells: {
          ...pfeAreaACells(),
          'A.f4.status': { textValue: 'לא' },
        },
      }),
    );
    expect(overrideDraftFor(view.cell('F.r36.c7_5'))).toBe('2000000');
    expect(overrideDraftFor(view.cell('F.r36.c5'))).toBe('');
    expect(overrideDraftFor(view.cell('DECLARATION.date'))).toBe('2025-06-30');
    expect(overrideDraftFor(view.cell('A.f2.areaA'))).toBe('true');
    expect(overrideDraftFor(view.cell('A.f2.other'))).toBe('false');
    expect(overrideDraftFor(view.cell('A.f4.status'))).toBe('לא');
    expect(overrideDraftFor(view.cell('F.r36.c7_5'), { cellId: 'x', numberValue: 5 })).toBe('5');
    expect(overrideDraftFor(view.cell('A.f4.status'), { cellId: 'x', textValue: 'כן' })).toBe('כן');
  });

  it('parses what is typed by the cell’s kind', () => {
    expect(parseOverrideDraft('NUMBER', '1,234.5')).toEqual({
      ok: true,
      value: { numberValue: 1234.5 },
    });
    expect(parseOverrideDraft('PERCENT', '12.5')).toEqual({
      ok: true,
      value: { numberValue: 12.5 },
    });
    expect(parseOverrideDraft('NUMBER', '0')).toEqual({ ok: true, value: { numberValue: 0 } });
    expect(parseOverrideDraft('NUMBER', '')).toMatchObject({ ok: false });
    expect(parseOverrideDraft('NUMBER', '12,5')).toMatchObject({ ok: false });
    expect(parseOverrideDraft('NUMBER', '1e3')).toMatchObject({ ok: false });
    expect(parseOverrideDraft('DATE', '2025-06-30')).toEqual({
      ok: true,
      value: { textValue: '2025-06-30' },
    });
    expect(parseOverrideDraft('DATE', '30/06/2025')).toMatchObject({ ok: false });
    expect(parseOverrideDraft('CHECKBOX', 'true')).toEqual({
      ok: true,
      value: { textValue: 'true' },
    });
    expect(parseOverrideDraft('CHECKBOX', 'maybe')).toMatchObject({ ok: false });
    expect(parseOverrideDraft('TEXT', '  שם ')).toEqual({ ok: true, value: { textValue: 'שם' } });
    expect(parseOverrideDraft('CHOICE', '')).toMatchObject({ ok: false });
    expect(parseOverrideDraft('MANUAL', 'x')).toMatchObject({ ok: false });
  });
});
