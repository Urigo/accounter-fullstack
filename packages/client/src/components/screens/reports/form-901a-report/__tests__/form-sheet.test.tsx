import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DevelopmentArea,
  Report901aForm908Status,
  Report901aRowKind,
} from '../../../../../gql/schema-types.js';
import { Form901aSheet } from '../form-sheet.js';

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

/** What the server sends as the Hebrew display name of the market with this (test) code */
const NAMES: Record<string, string> = {
  A: 'ארצות הברית',
  B: 'גרמניה',
  C: 'צרפת',
  D: 'שווייץ',
  E: 'הולנד',
  F: 'הרפובליקה הדומיניקנית',
  G: 'הממלכה המאוחדת',
  H: 'איטליה',
};

type SheetData = Parameters<typeof Form901aSheet>[0]['data'];

type Row = {
  id: string;
  kind: Report901aRowKind;
  marketCode: string | null;
  marketName: string | null;
  revenue: { raw: number };
  sharePercent: number;
  markOnForm: boolean | null;
};

const fixedRows: Row[] = [
  {
    id: 'il',
    kind: Report901aRowKind.Israel,
    marketCode: 'ISR',
    marketName: 'ישראל',
    revenue: { raw: 1_000_000 },
    sharePercent: 25,
    markOnForm: null,
  },
  {
    id: 'other',
    kind: Report901aRowKind.OtherMarkets,
    marketCode: null,
    marketName: null,
    revenue: { raw: 200_000 },
    sharePercent: 5,
    markOnForm: false,
  },
];

const marketRow = (
  code: string,
  name: string,
  revenue: number,
  share: number,
  mark: boolean | null,
): Row => ({
  id: code,
  kind: Report901aRowKind.Market,
  marketCode: code,
  marketName: name,
  revenue: { raw: revenue },
  sharePercent: share,
  markOnForm: mark,
});

function sheetData(
  markets: Row[],
  overrides: {
    form908Status?: Report901aForm908Status;
    developmentArea?: DevelopmentArea;
    total?: number;
    other?: Row;
  } = {},
) {
  return {
    id: 'report',
    year: 2024,
    header: {
      id: 'header',
      companyName: 'חברת בדיקה בע״מ',
      taxFileNumber: '514000000',
      address: 'הרצל 1, תל אביב',
      activityDomain: 'ייצור תוכנה',
      assessingOffice: 'תל אביב 3',
      form908Status: overrides.form908Status ?? Report901aForm908Status.Filed,
      form908FiledOn: '2024-06-30',
      developmentArea: overrides.developmentArea ?? DevelopmentArea.AreaA,
    },
    rows: [fixedRows[0], ...markets, overrides.other ?? fixedRows[1]],
    total: { raw: overrides.total ?? 4_000_000 },
  } as unknown as SheetData;
}

let root: Root | undefined;
let container: HTMLDivElement | undefined;

async function render(data: SheetData): Promise<HTMLElement> {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root!.render(<Form901aSheet data={data} />));
  return container;
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

const rowCells = (el: HTMLElement, id: string) =>
  el.querySelector(`[data-testid="market-row-${id}"]`)!.textContent;

describe('Form901aSheet', () => {
  it('prints the official form text, the company details and the filled year', async () => {
    const el = await render(sheetData([marketRow('USA', 'ארצות הברית', 2_000_000, 50, true)]));
    const text = el.textContent!;

    expect(el.querySelector('article')?.getAttribute('dir')).toBe('rtl');
    expect(text).toContain('הודעה שנתית למפעל מועדף שהוא מפעל תעשייתי');
    expect(text).toContain('פרטי החברה/המפעל');
    expect(text).toContain('חברת בדיקה בע״מ');
    expect(text).toContain('514000000');
    expect(text).toContain('הרצל 1, תל אביב');
    expect(text).toContain('ייצור תוכנה');
    expect(text).toContain('תל אביב 3');
    expect(text).toContain('הצהרה');
    expect(text).toContain('אישור רו״ח');
    expect(text).toContain('בדקתי את הדוח של חברת');
    expect(text).toContain('מנכ״ל');
    expect(text).toContain('מנהל כספים');
    // the year is in the title and in the CPA's approval
    expect(text.match(/2024/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it('ticks form 908 as filed, with its date, and the development area', async () => {
    const el = await render(sheetData([]));
    const text = el.textContent!;
    expect(text).toContain('☐ לא חייב');
    expect(text).toContain('☑ כן, מועד ההגשה');
    expect(text).toContain('30/6/2024');
    expect(text).toContain('☑ א');
    expect(text).toContain('☐ אחר');
  });

  it('ticks only the box of the development area, and both for a distributed enterprise', async () => {
    let el = await render(sheetData([], { developmentArea: DevelopmentArea.Other }));
    expect(el.textContent).toContain('☐ א');
    expect(el.textContent).toContain('☑ אחר');
    act(() => root!.unmount());
    el.remove();

    el = await render(sheetData([], { developmentArea: DevelopmentArea.Distributed }));
    expect(el.textContent).toContain('☑ א');
    expect(el.textContent).toContain('☑ אחר');
  });

  it('ticks "not obliged" for a form 908 that is not required, and neither box when missing', async () => {
    let el = await render(sheetData([], { form908Status: Report901aForm908Status.NotRequired }));
    expect(el.textContent).toContain('☑ לא חייב');
    expect(el.textContent).toContain('☐ כן, מועד ההגשה');
    act(() => root!.unmount());
    el.remove();

    el = await render(sheetData([], { form908Status: Report901aForm908Status.Missing }));
    expect(el.textContent).toContain('☐ לא חייב');
    expect(el.textContent).toContain('☐ כן, מועד ההגשה');
  });

  it('renders the 7 lines with up to 4 markets, blank free lines and the √ boxes', async () => {
    const el = await render(
      sheetData([
        marketRow('USA', 'ארצות הברית', 2_000_000, 50, true),
        marketRow('DEU', 'גרמניה', 600_000, 15, false),
      ]),
    );

    expect(rowCells(el, 'il')).toContain('ישראל');
    expect(rowCells(el, 'il')).toContain('1,000,000');
    expect(rowCells(el, 'il')).toContain('25.00%');
    expect(rowCells(el, 'USA')).toContain('☑');
    expect(rowCells(el, 'USA')).toContain('ארצות הברית');
    expect(rowCells(el, 'USA')).toContain('2,000,000');
    expect(rowCells(el, 'USA')).toContain('50.00%');
    expect(rowCells(el, 'DEU')).toContain('☐');
    expect(rowCells(el, 'blank-4')).toBe('4☐');
    expect(rowCells(el, 'blank-5')).toBe('5☐');
    expect(rowCells(el, 'other')).toContain('שווקים אחרים');
    expect(rowCells(el, 'other')).toContain('200,000');
    expect(rowCells(el, 'total')).toContain('סה״כ');
    expect(rowCells(el, 'total')).toContain('4,000,000');
    expect(rowCells(el, 'total')).toContain('100.00%');
    // Israel, 4 market lines, other markets, total
    expect(el.querySelectorAll('[data-testid^="market-row-"]')).toHaveLength(7);
  });

  it('renders every market when there are more than 4', async () => {
    const markets = ['A', 'B', 'C', 'D', 'E', 'F'].map((code, i) =>
      marketRow(code, NAMES[code], 100_000 - i, 10, false),
    );
    const el = await render(sheetData(markets));

    for (const code of ['A', 'B', 'C', 'D', 'E', 'F']) {
      expect(rowCells(el, code)).toContain(NAMES[code]);
    }
    // Israel, 6 markets, other markets, total
    expect(el.querySelectorAll('[data-testid^="market-row-"]')).toHaveLength(9);
    expect(rowCells(el, 'other')).toContain('6');
    expect(rowCells(el, 'total')).toContain('7');
  });

  it('shows extra markets as "+" lines with no row number', async () => {
    const markets = ['A', 'B', 'C', 'D', 'E', 'F'].map(code =>
      marketRow(code, NAMES[code], 100_000, 10, false),
    );
    const el = await render(sheetData(markets));

    const numberOf = (id: string) =>
      el.querySelector(`[data-testid="market-row-${id}"] td`)!.textContent;
    expect(numberOf('D')).toBe('5');
    expect(numberOf('E')).toBe('+');
    expect(numberOf('F')).toBe('+');
    expect(numberOf('other')).toBe('6');
  });

  it('prints compact rows only when there are more than 4 markets', async () => {
    const four = ['A', 'B', 'C', 'D'].map(code => marketRow(code, NAMES[code], 1, 10, false));
    let el = await render(sheetData(four));
    expect(el.querySelector('[data-testid="form-901a-sheet"]')?.getAttribute('data-compact')).toBe(
      'false',
    );
    expect(el.querySelector('[data-testid="market-row-il"]')?.className).not.toContain(
      'print:h-[6mm]',
    );
    act(() => root!.unmount());
    el.remove();

    const eight = [...'ABCDEFGH'].map(code => marketRow(code, NAMES[code], 1, 10, false));
    el = await render(sheetData(eight));
    expect(el.querySelector('[data-testid="form-901a-sheet"]')?.getAttribute('data-compact')).toBe(
      'true',
    );
    for (const id of ['il', 'A', 'H', 'other', 'total']) {
      expect(el.querySelector(`[data-testid="market-row-${id}"]`)?.className).toContain(
        'print:h-[6mm]',
      );
    }
  });

  it('marks an undecided box on screen only, and prints it as an empty box', async () => {
    const el = await render(
      sheetData(
        [
          marketRow('XXX', 'ארץ לא ידועה', 1, 10, null),
          marketRow('USA', 'ארצות הברית', 1, 10, false),
        ],
        {
          other: { ...fixedRows[1], markOnForm: null },
        },
      ),
    );
    const marks = el.querySelectorAll('[data-testid="undecided-mark"]');
    // the market of unknown population and the other-markets row, not the unticked market
    expect(marks).toHaveLength(2);
    for (const mark of marks) {
      expect(mark.className).toContain('print:hidden');
    }
    expect(rowCells(el, 'XXX')).toContain('☐');
    expect(rowCells(el, 'USA')).not.toContain('?');
  });

  it('shows a plain empty box on row 6 when the server says false, with no undecided marker', async () => {
    const el = await render(sheetData([marketRow('USA', 'ארצות הברית', 1, 10, false)]));
    expect(rowCells(el, 'other')).toContain('☐');
    expect(rowCells(el, 'other')).not.toContain('?');
    expect(el.querySelector('[data-testid="undecided-mark"]')).toBeNull();
  });

  it('leaves the total share blank when there is no revenue', async () => {
    const el = await render(sheetData([], { total: 0 }));
    expect(rowCells(el, 'total')).not.toContain('%');
    expect(rowCells(el, 'total')).toContain('0');
  });

  it('gives the "other" development area its blank line', async () => {
    const el = await render(sheetData([]));
    const other = [...el.querySelectorAll('span')].find(
      span => span.textContent?.includes('אחר') && !span.textContent.includes('אזור'),
    );
    expect(other?.querySelector('span.border-b')).not.toBeNull();
  });
});
