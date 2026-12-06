import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DevelopmentArea,
  Report901aForm908Status,
  Report901aRowKind,
} from '../../../../../gql/graphql.js';
import { Form901aSheet } from '../form-sheet.js';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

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
    marketName: 'Israel',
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
    markOnForm: null,
  },
];

const marketRow = (code: string, name: string, revenue: number, share: number, mark: boolean): Row => ({
  id: code,
  kind: Report901aRowKind.Market,
  marketCode: code,
  marketName: name,
  revenue: { raw: revenue },
  sharePercent: share,
  markOnForm: mark,
});

function sheetData(markets: Row[], overrides: { form908Status?: Report901aForm908Status } = {}) {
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
      developmentArea: DevelopmentArea.AreaA,
    },
    rows: [fixedRows[0], ...markets, fixedRows[1]],
    total: { raw: 4_000_000 },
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
    const el = await render(sheetData([marketRow('USA', 'United States', 2_000_000, 50, true)]));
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
        marketRow('USA', 'United States', 2_000_000, 50, true),
        marketRow('DEU', 'Germany', 600_000, 15, false),
      ]),
    );

    expect(rowCells(el, 'il')).toContain('ישראל');
    expect(rowCells(el, 'il')).toContain('1,000,000');
    expect(rowCells(el, 'il')).toContain('25.00%');
    expect(rowCells(el, 'USA')).toContain('☑');
    expect(rowCells(el, 'USA')).toContain('United States');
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
      marketRow(code, `Market ${code}`, 100_000 - i, 10, false),
    );
    const el = await render(sheetData(markets));

    for (const code of ['A', 'B', 'C', 'D', 'E', 'F']) {
      expect(rowCells(el, code)).toContain(`Market ${code}`);
    }
    // Israel, 6 markets, other markets, total
    expect(el.querySelectorAll('[data-testid^="market-row-"]')).toHaveLength(9);
    expect(rowCells(el, 'other')).toContain('6');
    expect(rowCells(el, 'total')).toContain('7');
  });
});
