import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fragmentKey } from '../../../../../relay/testing.js';
import {
  BALANCE_SHEET_LAYOUT,
  layoutLines,
  PROFIT_AND_LOSS_LAYOUT,
  TAX_ADJUSTMENT_LAYOUT,
} from '../../shaam-6111-report/form-layout.js';
import { byTestId, cleanup, render } from '../../tax-form-print-kit/__tests__/render-helper.js';
import { FORM_6111_PAGES } from '../form-pages.js';
import { Shaam6111Sheets } from '../shaam-6111-sheets.js';

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));

afterEach(cleanup);

/**
 * The generator is loaded by path at run time, so the client package gets no dependency on it for
 * the sake of its tests; `Generator` is the part of it they use.
 */
const PACKAGE = resolve(import.meta.dirname, '../../../../../../../shaam6111-generator');

type Entry = { code: number; amount: number };
type Content = {
  header: { key: string; label: string; value: string | null }[];
  profitAndLoss: Entry[];
  taxAdjustment: Entry[];
  balanceSheet: Entry[];
};
type Generator = {
  generateReport: (data: object, validate: boolean) => string;
  encodeReportFile: (report: string) => Uint8Array;
  readReportFile: (bytes: Uint8Array) => Content;
};

const HASH = 'ab12cd34ef567890'.repeat(4);

/** Invented: every line of the form with an amount of its own, some of them negative or 0 */
const entries = (layout: Parameters<typeof layoutLines>[0]): Entry[] =>
  layoutLines(layout).map(({ code }, index) => ({
    code,
    amount: index % 7 === 6 ? 0 : (index % 5 === 4 ? -1 : 1) * (code * 1013 + index),
  }));

const HEADER = {
  taxFileNumber: '514000009',
  taxYear: '2025',
  idNumber: '514000017',
  vatFileNumber: '514000025',
  withholdingTaxFileNumber: '937000008',
  industryCode: '6201',
  businessDescription: 'פיתוח תוכנה Software',
  businessType: 3,
  reportingMethod: 2,
  accountingMethod: 2,
  accountingSystem: 2,
  isPartnership: 2,
  includesProfitLoss: 1,
  includesTaxAdjustment: 1,
  includesBalanceSheet: 1,
  profitLossEntryCount: 9,
  taxAdjustmentEntryCount: 8,
  balanceSheetEntryCount: 7,
  ifrsReportingOption: 9,
  currencyType: 1,
  auditOpinionType: 1,
  amountsInThousands: 2,
};

const FULL = {
  header: HEADER,
  profitAndLoss: entries(PROFIT_AND_LOSS_LAYOUT),
  taxAdjustment: entries(TAX_ADJUSTMENT_LAYOUT),
  balanceSheet: entries(BALANCE_SHEET_LAYOUT),
};

const REPORTS: Record<string, object> = {
  'every line of the form': FULL,
  'a partnership share, IFRS, dollar regulations and registered software': {
    ...FULL,
    header: {
      ...HEADER,
      businessType: 4,
      reportingMethod: 9,
      currencyType: 2,
      amountsInThousands: 1,
      accountingMethod: 1,
      accountingSystem: 1,
      isPartnership: 1,
      partnershipCount: 3,
      partnershipProfitShare: 3350,
      ifrsImplementationYear: '2012',
      ifrsReportingOption: 2,
      softwareRegistrationNumber: '12345678',
      auditOpinionType: 5,
    },
  },
  'few lines, no VAT file, and values and lines the form has no place for': {
    header: {
      ...HEADER,
      businessType: 99,
      vatFileNumber: undefined,
      includesBalanceSheet: 2,
      auditOpinionType: 9,
    },
    profitAndLoss: [
      { code: 1010, amount: 9_876_543_210 },
      { code: 1999, amount: 77 },
      { code: 6666, amount: -5 },
    ],
    taxAdjustment: [{ code: 500, amount: 0 }],
    balanceSheet: [],
  },
};

async function renderReport(
  report: object,
  signatories: { name: string; title: string }[] = [],
): Promise<{ text: string; sheets: HTMLElement }> {
  const generator = (await import(/* @vite-ignore */ `${PACKAGE}/src/index.ts`)) as Generator;
  const bytes = generator.encodeReportFile(generator.generateReport(report, false));
  const sheets = await render(
    <Shaam6111Sheets
      data={fragmentKey({
        id: 'report',
        year: 2025,
        companyName: 'חברת דוגמה Example בע"מ',
        signatories,
        file: {
          id: 'file',
          fileName: 'DKASPI.DAT',
          contentHash: HASH,
          generatedAt: '2026-03-31T09:30:00.000Z',
          content: generator.readReportFile(bytes),
        },
      })}
    />,
  );
  return { text: new TextDecoder('windows-1255').decode(bytes), sheets };
}

/** Position (from 1) and length of each header field, from the tax authority's specification */
const POSITIONS: Record<string, [position: number, length: number]> = {
  taxFileNumber: [1, 9],
  taxYear: [10, 4],
  idNumber: [14, 9],
  vatFileNumber: [23, 9],
  withholdingTaxFileNumber: [32, 9],
  industryCode: [41, 4],
  businessDescription: [45, 50],
  businessType: [95, 2],
  reportingMethod: [97, 2],
  accountingMethod: [99, 2],
  accountingSystem: [101, 2],
  isPartnership: [103, 1],
  includesProfitLoss: [104, 1],
  includesTaxAdjustment: [105, 1],
  includesBalanceSheet: [106, 1],
  profitLossEntryCount: [107, 3],
  taxAdjustmentEntryCount: [110, 3],
  balanceSheetEntryCount: [113, 3],
  ifrsImplementationYear: [116, 4],
  ifrsReportingOption: [120, 1],
  softwareRegistrationNumber: [121, 8],
  partnershipCount: [129, 3],
  partnershipProfitShare: [132, 6],
  currencyType: [138, 2],
  auditOpinionType: [140, 2],
  amountsInThousands: [142, 1],
};
/** Fields the form writes out; the others are answered by ticking a box */
const WRITTEN = new Set([
  'taxFileNumber',
  'taxYear',
  'idNumber',
  'vatFileNumber',
  'withholdingTaxFileNumber',
  'industryCode',
  'businessDescription',
]);
const SECTIONS = { profitAndLoss: 512, taxAdjustment: 3212, balanceSheet: 5912 };

const printedNumber = (text: string): number => Number(text.replaceAll(',', '').replace('−', '-'));

describe('Shaam6111Sheets: the numbers match the file', () => {
  it.each(Object.keys(REPORTS))('%s', async name => {
    const { text, sheets } = await renderReport(REPORTS[name]!);
    const printed = new Map<string, string>();
    for (const element of sheets.querySelectorAll<HTMLElement>('[data-file]')) {
      const place = element.dataset['file']!;
      expect(printed.has(place), `${place} is printed once`).toBe(false);
      printed.set(place, element.textContent.trim());
    }
    const ticked = new Map<string, string[]>();
    for (const box of sheets.querySelectorAll<HTMLElement>('[data-file-option]')) {
      const place = box.dataset['fileOption']!;
      const options = ticked.get(place) ?? [];
      if (box.textContent === '☑') {
        options.push(box.dataset['option']!);
      }
      ticked.set(place, options);
    }

    for (const [key, [position, length]] of Object.entries(POSITIONS)) {
      const raw = text.slice(position - 1, position - 1 + length).trim();
      const place = `header:${key}`;
      const boxes = ticked.get(place);
      const value = printed.get(place);
      if (boxes && boxes.length > 0) {
        expect(boxes.map(Number), place).toEqual([Number(raw)]);
        expect(value ?? '', `${place} is not also written`).toBe('');
      } else if (WRITTEN.has(key)) {
        expect(value, place).toBe(/^0+$/.test(raw) ? '' : raw);
      } else if (/^9+$/.test(raw) && length > 2) {
        // all nines: the file's "none"
        expect(value, place).toBe('');
      } else if (key === 'ifrsReportingOption' && raw === '9') {
        expect(value, place).toBe('');
      } else if (boxes && value === undefined) {
        // the only unticked boxes: "no" for a part that is not attached, or for thousands
        expect(key, place).toMatch(/^includes|^amountsInThousands$/);
        expect(raw, place).toBe('2');
      } else {
        const scale = key === 'partnershipProfitShare' ? 100 : 1;
        expect(printedNumber(value!), place).toBe(Number(raw) / scale);
      }
    }

    let lines = 0;
    const places = new Set<string>();
    for (const [section, start] of Object.entries(SECTIONS)) {
      for (let index = 0; index < 150; index++) {
        const at = start + index * 18;
        const entry = text.slice(at, at + 18);
        if (/^0+$/.test(entry)) {
          continue;
        }
        const place = `${section}:${Number(entry.slice(0, 5))}`;
        expect(printed.has(place), `${place} is printed`).toBe(true);
        expect(printed.get(place), place).not.toBe('');
        expect(printedNumber(printed.get(place)!), place).toBe(Number(entry.slice(5)));
        places.add(place);
        lines += 1;
      }
    }
    expect(lines).toBeGreaterThan(3);
    // a line the file does not carry is printed empty
    for (const [place, value] of printed) {
      if (!place.startsWith('header:') && !places.has(place)) {
        expect(value, `${place} is not in the file`).toBe('');
      }
    }
  });
});

describe('Shaam6111Sheets', () => {
  it('has the ten pages of the form, each with the lines the paper form has there', () => {
    const ends = FORM_6111_PAGES.map(page => {
      const codes = layoutLines(page.blocks).map(line => line.code);
      return [codes[0], codes.at(-1)];
    });
    expect(ends).toEqual([
      [1010, 1300],
      [2005, 3080],
      [3085, 5000],
      [5110, 5800],
      [100, 600],
      [7110, 7600],
      [7711, 8000],
      [8710, 8888],
      [9110, 9000],
      [9605, 9999],
    ]);
  });

  it('identifies the file and has a place to sign on every page', async () => {
    const { sheets } = await renderReport(FULL);
    for (let page = 1; page <= 10; page++) {
      const sheet = byTestId(sheets, `shaam-6111-page-${page}`);
      expect(byTestId(sheet, 'file-id').textContent).toBe(HASH.slice(0, 12));
      expect(byTestId(sheet, 'signatures').textContent).toContain('חתימה');
    }
    expect(byTestId(sheets, 'shaam-6111-not-on-form').textContent).toContain(HASH.slice(0, 12));
  });

  it('names who signs for the company at the end of each part, and leaves the preparer blank', async () => {
    const { sheets } = await renderReport(FULL, [
      { name: 'ישראל ישראלי', title: 'דירקטור' },
      { name: 'Dana Example', title: '' },
    ]);
    for (const page of [4, 5, 10]) {
      const sheet = byTestId(sheets, `shaam-6111-page-${page}`);
      const rows = [...sheet.querySelectorAll('[data-testid="taxpayer-signature"]')];
      expect(rows.map(row => row.textContent.includes('חברת דוגמה Example בע"מ'))).toEqual([
        true,
        true,
      ]);
      expect(rows[0]!.textContent).toContain('חתימה (ישראל ישראלי, דירקטור)');
      expect(rows[1]!.textContent).toContain('חתימה (Dana Example)');
      expect(byTestId(sheet, 'preparer-signature').textContent).toContain('שם המסייע');
    }
  });

  it('lists what the file carries and the form has no place for', async () => {
    const { sheets } = await renderReport(
      REPORTS['few lines, no VAT file, and values and lines the form has no place for']!,
    );
    const extra = byTestId(sheets, 'not-on-form').textContent;
    expect(extra).toContain('חלק א, שדה 1999');
    expect(extra).toContain('סוג עסק99');
    // not under the dollar regulations, so the form's currency boxes do not apply
    expect(extra).toContain('דיווח מטבע1');
  });
});
