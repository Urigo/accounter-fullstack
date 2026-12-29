import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { byTestId, cleanup, render } from '../../tax-form-print-kit/__tests__/render-helper.js';
import { Form973EditingContext, type Form973Editing } from '../editing-context.js';
import { Form973Sheet } from '../form-sheet.js';
import {
  D_COLUMNS,
  D_CROSSED,
  pfeAreaACells,
  PTE_ROWS,
  sheetData,
  type ReportOptions,
} from './fixtures.js';

vi.mock('relay-runtime', async importOriginal => ({
  ...(await importOriginal<typeof import('relay-runtime')>()),
  readInlineData: (_fragment: unknown, key: unknown) => key,
}));

afterEach(cleanup);

// invented figures
const TECH_CELLS: NonNullable<ReportOptions['cells']> = {
  ...pfeAreaACells(),
  'B.r10.yMinus4': { numberValue: 10_000_000 },
  'B.r10.avg': { numberValue: 12_000_000 },
  'B.r11.avg': { numberValue: 1_080_000 },
  'B.r12.avg': { numberValue: 9, computedNumberValue: 9 },
  'B.r13.year': { numberValue: 12.25 },
  'B.r15.year': {
    numberValue: null,
    textValue: 'מעל 200',
    source: 'OVERRIDE',
    computedNumberValue: 35.5,
  },
  'C.f18.software': { textValue: '☑' },
  'C.f18.patent': { textValue: '☐' },
  'C.f18.software.description': { textValue: 'מערכת בדיקה' },
  'D.r20.israelQualifying': { numberValue: 700_000 },
  'D.r20.totalQualifying': { numberValue: 700_000 },
  'D.r26.totalQualifying': { numberValue: 700_000 },
  'D.r25.totalQualifying': { numberValue: 700_000 },
  'D.r27.total': { numberValue: 87.5 },
};

const options = (over: Partial<ReportOptions> = {}): ReportOptions => ({
  cells: TECH_CELLS,
  rows: PTE_ROWS,
  tech: {
    assets: [
      {
        id: 'asset-1',
        kind: 'SOFTWARE',
        description: 'מערכת בדיקה',
        fromYear: 2020,
        toYear: null,
        productGroup: null,
      },
    ],
  },
  ...over,
});

const renderSheet = (opts: ReportOptions, editing: Form973Editing | null = null) =>
  render(
    <MemoryRouter>
      <Form973EditingContext.Provider value={editing}>
        <Form973Sheet data={sheetData(opts)} />
      </Form973EditingContext.Provider>
    </MemoryRouter>,
  );

const text = (el: HTMLElement, id: string) => byTestId(el, id).textContent;
const crossed = (el: HTMLElement, cellId: string) =>
  byTestId(el, `cell-${cellId}`).getAttribute('data-crossed') === 'true';

describe('Part B on the sheet', () => {
  it('prints the years Y-4 to Y and the average as the report names them', async () => {
    const el = await renderSheet(options());
    expect(text(el, 'part-b-head-yMinus4')).toBe('שנת המס פחות 4');
    expect(text(el, 'part-b-head-year')).toBe('שנת המס');
    expect(byTestId(el, 'part-b-head-yMinus4').parentElement!.textContent).toContain('2020');
    expect(text(el, 'part-b-head-avg')).toBe('ממוצע');
  });

  it('prints figures as the form does: shekels, one decimal for headcounts and percents', async () => {
    const el = await renderSheet(options());
    expect(text(el, 'cell-B.r10.avg')).toBe('12,000,000');
    expect(text(el, 'cell-B.r12.avg')).toBe('9.0%');
    expect(text(el, 'cell-B.r13.year')).toBe('12.3');
  });

  it('prints the text a rate cell holds in place of a number', async () => {
    const el = await renderSheet(options());
    expect(text(el, 'cell-B.r15.year')).toBe('מעל 200');
  });

  it('crosses out the cells the paper form has no cell for, by the report’s open columns', async () => {
    const el = await renderSheet(options());
    // row 11: the tax year; row 12: every year; row 14: everything but the tax year
    expect(crossed(el, 'B.r11.year')).toBe(true);
    expect(crossed(el, 'B.r12.yMinus4')).toBe(true);
    expect(crossed(el, 'B.r12.year')).toBe(true);
    expect(crossed(el, 'B.r13.avg')).toBe(true);
    expect(crossed(el, 'B.r14.avg')).toBe(true);
    expect(crossed(el, 'B.r16.yMinus4')).toBe(true);
    expect(crossed(el, 'B.r10.yMinus4')).toBe(false);
    expect(crossed(el, 'B.r12.avg')).toBe(false);
    expect(crossed(el, 'B.r14.year')).toBe(false);
  });

  it('lets a person override an open cell on screen, and nothing on a crossed one', async () => {
    const editing: Form973Editing = {
      overrides: [],
      saving: false,
      saveOverrides: async () => true,
    };
    const el = await renderSheet(options(), editing);
    expect(
      byTestId(el, 'cell-B.r10.avg').querySelector('[data-testid="cell-edit"]'),
    ).not.toBeNull();
    expect(byTestId(el, 'cell-B.r11.year').querySelector('[data-testid="cell-edit"]')).toBeNull();
  });
});

describe('the eligibility verdict', () => {
  it('shows the verdict in Hebrew with each test and the ones that made it eligible', async () => {
    const el = await renderSheet(options());
    const panel = byTestId(el, 'eligibility-panel');
    expect(panel.getAttribute('data-status')).toBe('ELIGIBLE');
    expect(text(el, 'eligibility-verdict')).toBe('זכאי');
    expect(panel.className).toContain('print:hidden');
    expect(byTestId(el, 'eligibility-test-RD_RATIO').getAttribute('data-made-eligible')).toBe(
      'true',
    );
    expect(
      byTestId(el, 'eligibility-test-VENTURE_CAPITAL').getAttribute('data-made-eligible'),
    ).toBe('true');
    expect(
      byTestId(el, 'eligibility-test-RD_EMPLOYEES').getAttribute('data-made-eligible'),
    ).toBeNull();
    expect(text(el, 'eligibility-test-RD_RATIO')).toContain('מתקיים');
    expect(text(el, 'eligibility-test-RD_EMPLOYEES')).toContain('לא מתקיים');
    expect(text(el, 'eligibility-test-REVENUE_GROWTH')).toContain('לא ידוע');
    expect(text(el, 'eligibility-test-RD_EMPLOYEES')).toContain('R&D employees are 10.0%');
  });

  it.each([
    ['NOT_ELIGIBLE', 'לא זכאי'],
    ['UNDETERMINED', 'לא ניתן לקבוע'],
  ])('words %s', async (status, label) => {
    const el = await renderSheet(
      options({ tech: { eligibility: { status, eligibleBy: [], tests: [] } } }),
    );
    expect(text(el, 'eligibility-verdict')).toBe(label);
  });
});

describe('Part C on the sheet', () => {
  it('ticks the boxes of the assets and prints their descriptions', async () => {
    const el = await renderSheet(options());
    const software = byTestId(el, 'part-c-software');
    expect(software.textContent).toContain('☑');
    expect(software.textContent).toContain('תוכנת מחשב');
    expect(text(el, 'value-C.f18.software.description')).toBe('מערכת בדיקה');
    expect(byTestId(el, 'part-c-patent').textContent).toContain('☐');
  });

  it('lists the active assets on screen and links to where they are edited', async () => {
    const el = await renderSheet(options());
    expect(text(el, 'part-c-assets')).toContain('מערכת בדיקה');
    expect(text(el, 'part-c-assets')).toContain('Software, 2020 on');
    expect(byTestId(el, 'part-c-assets').className).toContain('print:hidden');
    expect(byTestId(el, 'part-c-assets-link').getAttribute('href')).toBe(
      '/businesses/owner-1?tab=admin',
    );
  });

  it('says so when no asset is active', async () => {
    const el = await renderSheet(options({ tech: {} }));
    expect(text(el, 'part-c-assets')).toContain('No benefited intangible asset is active in 2024');
  });
});

describe('Part D on the sheet', () => {
  it('has the six-column grid for rows 20 to 26', async () => {
    const el = await renderSheet(options());
    for (const row of [20, 21, 22, 23, 24, 26]) {
      for (const column of D_COLUMNS) {
        expect(crossed(el, `D.r${row}.${column}`)).toBe(false);
      }
    }
    expect(text(el, 'cell-D.r20.israelQualifying')).toBe('700,000');
  });

  it('crosses out the non-qualifying cells of row 25 and nothing else in it', async () => {
    const el = await renderSheet(options());
    for (const id of D_CROSSED.filter(item => item.startsWith('D.r25'))) {
      expect(crossed(el, id)).toBe(true);
    }
    for (const column of ['israelQualifying', 'abroadQualifying', 'totalQualifying']) {
      expect(crossed(el, `D.r25.${column}`)).toBe(false);
    }
  });

  it('merges row 27 into one cell over the total columns, the Israel and abroad cells crossed', async () => {
    const el = await renderSheet(options());
    expect(crossed(el, 'D.r27.israel')).toBe(true);
    expect(crossed(el, 'D.r27.abroad')).toBe(true);
    const ratio = byTestId(el, 'cell-D.r27.total');
    expect(ratio.getAttribute('colspan')).toBe('2');
    expect(ratio.textContent).toBe('87.50%');
    // label + 2 + 2 + 2 columns
    const row = byTestId(el, 'part-d-row-27');
    expect(
      [...row.children].reduce((sum, td) => sum + Number(td.getAttribute('colspan') ?? 1), 0),
    ).toBe(7);
  });

  it('does not offer the total columns for override, but the other cells and the ratio', async () => {
    const editing: Form973Editing = {
      overrides: [],
      saving: false,
      saveOverrides: async () => true,
    };
    const el = await renderSheet(options(), editing);
    const editable = (id: string) =>
      byTestId(el, `cell-${id}`).querySelector('[data-testid="cell-edit"]') !== null;
    expect(editable('D.r20.israelQualifying')).toBe(true);
    expect(editable('D.r22.abroadNonQualifying')).toBe(true);
    expect(editable('D.r27.total')).toBe(true);
    expect(editable('D.r20.totalQualifying')).toBe(false);
    expect(editable('D.r26.totalNonQualifying')).toBe(false);
    expect(editable('D.r25.totalQualifying')).toBe(false);
  });
});

describe('the pages', () => {
  it('puts A to E on the first page, and F and the declaration on the second', async () => {
    const el = await renderSheet(options());
    const first = byTestId(el, 'form-973-sheet-1');
    const second = byTestId(el, 'form-973-sheet-2');
    expect(first.querySelector('[data-testid="part-b-row-10"]')).not.toBeNull();
    expect(first.querySelector('[data-testid="part-c"]')).not.toBeNull();
    expect(first.querySelector('[data-testid="part-d-row-20"]')).not.toBeNull();
    expect(first.querySelector('[data-testid="part-e-row-31"]')).not.toBeNull();
    expect(first.querySelector('[data-testid="footnote-1"]')).not.toBeNull();
    expect(second.querySelector('[data-testid="part-d-row-20"]')).toBeNull();
    expect(second.querySelector('[data-testid="part-e-row-31"]')).toBeNull();
    expect(second.querySelector('[data-testid="part-f-row-36"]')).not.toBeNull();
    expect(second.querySelector('[data-testid="declaration-text"]')).not.toBeNull();
    expect(second.className).toContain('print:break-before-page');
  });

  it('prints a part the report does not compute as an empty box, next to the computed ones', async () => {
    const el = await renderSheet(options({ tech: { partBStatus: 'NOT_YET_COMPUTED' } }));
    expect(byTestId(el, 'manual-part-B')).toBeTruthy();
    expect(
      byTestId(el, 'form-973-sheet-1').querySelector('[data-testid="part-b-row-10"]'),
    ).toBeNull();
    expect(byTestId(el, 'part-c')).toBeTruthy();
  });

  it('keeps the preferred enterprise’s pages as they were: no part B to D, E on the first page', async () => {
    const el = await renderSheet({ cells: pfeAreaACells() });
    expect(
      byTestId(el, 'form-973-sheet-1').querySelector('[data-testid="part-e-row-31"]'),
    ).not.toBeNull();
    expect(el.querySelector('[data-testid="part-c"]')).toBeNull();
    expect(el.querySelector('[data-testid="eligibility-panel"]')).toBeNull();
  });
});
