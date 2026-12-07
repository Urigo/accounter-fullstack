import { describe, expect, it } from 'vitest';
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
  overrideDraftFor,
  parseOverrideDraft,
  resolveForm973Year,
  selectableForm973Years,
  sourceNote,
  toOverrideInput,
  withOverride,
  withoutOverride,
  type CellView,
  type PartFColumn,
  type PartFRow,
} from '../helpers.js';
import {
  DISTRIBUTED_ROWS,
  PFE_AREA_A_ROWS,
  PTE_ROWS,
  pfeAreaACells,
  sheetData,
  type ReportOptions,
} from './fixtures.js';

const TODAY = new Date('2025-03-01T00:00:00Z');

describe('years', () => {
  it('lists the years from the latest back to 2017', () => {
    const years = selectableForm973Years(TODAY);
    expect(years[0]).toBe(2025);
    expect(years.at(-1)).toBe(2017);
    expect(years).toHaveLength(9);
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

  it('gives a Part F or Part E cell the report leaves out its kind and label, so it can be overridden', () => {
    const view = buildForm973View(sheetData());
    expect(view.cell('F.r36.corp')).toMatchObject({
      kind: 'NUMBER',
      label: 'הכנסה חייבת מועדפת לרבות המיוחסת לייצור: מס חברות',
      numberValue: null,
    });
    expect(view.cell('E.r31.changeRate').kind).toBe('PERCENT');
    expect(view.cell('E.r32.baseline')).toMatchObject({
      kind: 'NUMBER',
      label: 'row 32 baseline',
    });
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
    expect(view.partFRowStatus(35)).toBe('NOT_YET_COMPUTED');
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

  it('crosses out what the server does not allow in a row it computes', () => {
    expect(crossed(PFE_AREA_A_ROWS)).toEqual({
      // a row the company does not file is crossed out whole
      35: ['c5', 'c6', 'c7_5', 'c8', 'c12', 'c16', 'corp'],
      36: ['c5', 'c6', 'c8', 'c12', 'c16'],
      37: ['c5', 'c6', 'c7_5', 'c8', 'c12', 'c16', 'corp'],
      38: ['c5', 'c6', 'c7_5', 'c8', 'c12', 'c16'],
    });
    expect(crossed(DISTRIBUTED_ROWS)[36]).toEqual(['c5', 'c6', 'c8', 'c12']);
  });

  it('crosses out only what is not allowed in a row that is not computed yet', () => {
    const result = crossed(PTE_ROWS);
    expect(result[35]).toEqual(['c5', 'c8', 'c16', 'corp']);
    expect(result[37]).toEqual(['c5', 'c6', 'c7_5', 'c8', 'c12', 'c16']);
    expect(result[36]).toEqual(['c5', 'c6', 'c8', 'c12']);
  });

  it('crosses nothing when the report does not list the row', () => {
    const view = buildForm973View(sheetData());
    // a view of a report whose partFRows is empty
    const bare = buildForm973View({
      ...(sheetData() as unknown as Record<string, unknown>),
      partFRows: [],
    } as unknown as ReturnType<typeof sheetData>);
    expect(isPartFCellCrossed(bare, 36, 'c5')).toBe(false);
    expect(isPartFCellCrossed(view, 36, 'c5')).toBe(true);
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
    expect(parseOverrideDraft('PERCENT', '12.5')).toEqual({ ok: true, value: { numberValue: 12.5 } });
    expect(parseOverrideDraft('NUMBER', '0')).toEqual({ ok: true, value: { numberValue: 0 } });
    expect(parseOverrideDraft('NUMBER', '')).toMatchObject({ ok: false });
    expect(parseOverrideDraft('NUMBER', '12,5')).toMatchObject({ ok: false });
    expect(parseOverrideDraft('NUMBER', '1e3')).toMatchObject({ ok: false });
    expect(parseOverrideDraft('DATE', '2025-06-30')).toEqual({
      ok: true,
      value: { textValue: '2025-06-30' },
    });
    expect(parseOverrideDraft('DATE', '30/06/2025')).toMatchObject({ ok: false });
    expect(parseOverrideDraft('CHECKBOX', 'true')).toEqual({ ok: true, value: { textValue: 'true' } });
    expect(parseOverrideDraft('CHECKBOX', 'maybe')).toMatchObject({ ok: false });
    expect(parseOverrideDraft('TEXT', '  שם ')).toEqual({ ok: true, value: { textValue: 'שם' } });
    expect(parseOverrideDraft('CHOICE', '')).toMatchObject({ ok: false });
    expect(parseOverrideDraft('MANUAL', 'x')).toMatchObject({ ok: false });
  });
});
