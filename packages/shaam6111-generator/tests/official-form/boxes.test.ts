/**
 * Every box is where the official form asks for its value. The boxes are looked up from the words
 * the blank PDF itself prints (a code beside an amount, a label over a field, an answer beside a
 * tick box), so a box that was measured wrong, or swapped with another, fails here. What a filled
 * form shows cannot tell: a value in the wrong box still reads back as itself.
 */
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import type { FormBox } from '@accounter/tax-form-pdf';
import { readText } from '@accounter/tax-form-pdf/read-back';
import {
  BALANCE_SHEET_CODE_NAMES,
  PROFIT_LOSS_CODE_NAMES,
  TAX_ADJUSTMENT_CODE_NAMES,
} from '../../src/code-names.js';
import { AMOUNT_ROWS } from '../../src/official-form/amount-rows.js';
import { form6111Boxes, type FieldBox } from '../../src/official-form/boxes.js';
import { official6111Years } from '../../src/official-form/index.js';
import { printedLines, type PrintedLine } from './printed-lines.js';
import { officialForm } from './templates.js';

interface Printed {
  page: number;
  /** In reading order, as `squeeze` leaves it */
  text: string;
  x0: number;
  x1: number;
  baseline: number;
}

const HEBREW = /[א-ת]/;
/** Without spaces, and with one kind of quote */
const squeeze = (text: string): string => text.replaceAll(/\s/g, '').replaceAll(/[“”״]/g, '"');

const FILE_CODES = [
  PROFIT_LOSS_CODE_NAMES,
  TAX_ADJUSTMENT_CODE_NAMES,
  BALANCE_SHEET_CODE_NAMES,
].flatMap(names => Object.keys(names).map(Number));

/** A field's box, by words of the label over it */
const FIELD_LABELS: Readonly<Record<string, string>> = {
  businessDescription: 'תיאור העיסוק המדווח',
  taxFileNumber: 'מספר תיק',
  idNumber: 'מספר זהות בעל העסק',
  vatFileNumber: 'תיק מדווח למע"מ',
  withholdingTaxFileNumber: 'מספר תיק ניכויים',
};
const COMPANY_LABELS: Readonly<Record<string, string>> = {
  registeredName: 'השם הרשום',
  businessAddress: 'הכתובת העיקרית של העסק',
  booksAddress: 'כתובת בה מוחזקת מערכת החשבונות',
};
const PREPARER_LABELS: Readonly<Record<string, string>> = {
  name: 'שם',
  profession: 'מקצוע',
  licensedDealerNumber: 'מספר עוסק מורשה',
};

/** Fields on a line of page 1: the words right of the line */
const AFTER_WORDS: Readonly<Record<string, string>> = {
  softwareRegistrationNumber: 'כן, מספר תעודת רישום',
  partnershipCount: 'כן, מספר השותפים',
  partnershipProfitShare: '%',
  ifrsImplementationYear: 'כן, החל משנת המס',
  ifrsReportingOption: 'דווח בחלופה',
};

/** The words left of each tick box, by the answer's number in the file */
const ANSWERS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  businessType: {
    1: '1 - תעשייתי',
    2: '2 - מסחרי',
    3: '3 - נותני שירותים',
    4: '99 - הדיווח כולל יותר מעסק אחד',
    99: '99 - הדיווח כולל יותר מעסק אחד',
  },
  reportingMethod: { 1: '1 - מזומן', 2: '2 - מצטבר', 9: '9 - לפי תקנות דולריות' },
  currencyType: { 1: 'הסכומים בשקלים', 2: 'הסכומים בדולרים' },
  amountsInThousands: { 1: 'הסכום באלפי שקלים / דולרים' },
  accountingMethod: { 1: '1 - חד-צידית', 2: '2 - כפולה' },
  accountingSystem: { 1: '1 - ידני', 2: '2 - ממוחשב' },
  includesProfitLoss: { 1: 'דו"ח רווח והפסד' },
  includesTaxAdjustment: { 1: 'דו"ח התאמה למס' },
  includesBalanceSheet: { 1: 'מאזן' },
  auditOpinionType: {
    1: 'נוסח אחיד )בלתי',
    2: 'בנוסח אחיד עם',
    3: 'בנוסח אחיד עם',
    4: 'הסתייגות',
    5: 'שלילית',
    6: 'המנעות',
    9: 'אין חוות דעת',
  },
};

/**
 * How far the marks between the cells are printed from equal cells, in points. The form is not even:
 * most rows are within the first number, and these are the rest. A cell is 11.3 points wide
 */
const CELL_TOLERANCE = 0.85;
const UNEVEN_COLUMNS = { shifted: 1.75, narrow: 1.6 } as const;
const UNEVEN_ROWS: Readonly<Record<number, number>> = { 5200: 3.2, 7400: 2.7 };
/** The line of 3050 is divided into groups of three cells only */
const MARKS: Readonly<Record<number, readonly number[]>> = { 3050: [1, 4, 7, 10] };
/** Rows of page 2 whose first two cells are printed as one */
const FIRST_CELLS_JOINED = { from: 2000, to: 2095 };
const NO_RIGHT_LINE: ReadonlySet<number> = new Set([2500, 5210, 370]);
/** The squares are letters of a font of symbols */
const SQUARE = /^[o❏❑□]$/;
const COLUMN_OF = new Map(
  AMOUNT_ROWS.flatMap(({ column, rows }) => rows.map(([code]) => [code, column] as const)),
);

const isVertical = ({ x0, x1, top, bottom }: PrintedLine): boolean =>
  x1 - x0 < 0.1 && bottom - top > 2;

/** The vertical lines in a box: the nearest side of a cell, and how far from it the line is */
function cellMarks(lines: readonly PrintedLine[], box: FieldBox): { side: number; off: number }[] {
  const pitch = (box.x1 - box.x0) / (box.cells ?? 1);
  return lines
    .filter(
      line =>
        isVertical(line) &&
        line.page === box.page &&
        line.bottom > box.top + 1 &&
        line.top < box.bottom - 1 &&
        line.x0 > box.x0 - 1.8 &&
        line.x0 < box.x1 + 1.8,
    )
    .map(({ x0 }) => {
      const side = Math.round((x0 - box.x0) / pitch);
      return { side, off: Math.abs(x0 - box.x0 - side * pitch) };
    });
}

const middle = ({ x0, x1 }: { x0: number; x1: number }): number => (x0 + x1) / 2;
const sorted = (keys: Iterable<string>): string[] => [...keys].sort();

describe.each(official6111Years())('the boxes of %i, by what the official form prints', year => {
  const boxes = form6111Boxes(year)!;
  const loaded = officialForm(year).then(async template =>
    (await readText(pdfjs, template)).map(({ page, text, x, width, baseline }): Printed => ({
      page,
      text: squeeze(HEBREW.test(text) ? [...text].reverse().join('') : text),
      x0: x,
      x1: x + width,
      baseline,
    })),
  );

  /** The words printed over the box, from right to left */
  const labelOver = (printed: readonly Printed[], box: FormBox): string =>
    printed
      .filter(
        ({ page, x0, x1, baseline }) =>
          page === box.page &&
          baseline > box.top - 6 &&
          baseline < box.top + 1.5 &&
          middle({ x0, x1 }) > box.x0 &&
          middle({ x0, x1 }) < box.x1,
      )
      .sort((a, b) => b.x0 - a.x0)
      .map(({ text }) => text)
      .join('');

  /** The words of a box's row that end before `x`, from right to left */
  const wordsLeftOf = (printed: readonly Printed[], box: FormBox, x: number): string =>
    printed
      .filter(
        piece =>
          piece.page === box.page &&
          piece.baseline > box.top + 2 &&
          piece.baseline < box.bottom + 3 &&
          piece.x1 < x,
      )
      .sort((a, b) => b.x0 - a.x0)
      .map(({ text }) => text)
      .join('');

  it('the 13 cells of every amount box are between the printed marks', async () => {
    const lines = await printedLines(await officialForm(year));
    const wrong: string[] = [];
    for (const [code, box] of boxes.codes) {
      expect(box.cells, String(code)).toBe(13);
      const column = COLUMN_OF.get(code)!;
      const tolerance =
        UNEVEN_ROWS[code] ?? (column === 'standard' ? CELL_TOLERANCE : UNEVEN_COLUMNS[column]);
      const marks = cellMarks(lines, box);
      const farthest = Math.max(
        ...marks.filter(({ side }) => side > 0 && side < 13).map(({ off }) => off),
      );
      const isJoined = code >= FIRST_CELLS_JOINED.from && code <= FIRST_CELLS_JOINED.to;
      const expected =
        MARKS[code] ?? Array.from({ length: 12 }, (_, index) => index + 1).slice(isJoined ? 1 : 0);
      const seen = new Set(marks.map(({ side }) => side));
      const missing = [0, ...expected].filter(side => !seen.has(side));
      const extra = [...seen].filter(side => ![0, 13, ...expected].includes(side));
      if (farthest > tolerance || missing.length > 0 || extra.length > 0) {
        wrong.push(`${code}: ${farthest.toFixed(1)} off, no ${missing}, unexpected ${extra}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('every side of an amount box is on a printed border', async () => {
    const lines = await printedLines(await officialForm(year));
    const wrong: string[] = [];
    for (const [code, box] of boxes.codes) {
      const inPage = lines.filter(({ page }) => page === box.page);
      const isNear = (values: readonly number[], side: number, tolerance: number) =>
        values.some(value => Math.abs(value - side) <= tolerance);
      const beside = inPage.filter(
        line => isVertical(line) && line.bottom > box.top + 1 && line.top < box.bottom - 1,
      );
      const across = inPage.filter(
        ({ x0, x1 }) => Math.min(x1, box.x1) - Math.max(x0, box.x0) > 10,
      );
      // a border between two rows is a line, or only where the marks between the cells end
      const markEnds = inPage
        .filter(line => isVertical(line) && line.x0 > box.x0 + 20 && line.x0 < box.x1 - 20)
        .map(({ bottom }) => bottom);
      const borders = [...across.map(({ top }) => top), ...markEnds];
      const verticals = beside.map(({ x0 }) => x0);
      const off = [
        isNear(verticals, box.x0, 1.6) ? '' : 'left',
        // three boxes have no line at their end: the next column's is the same
        isNear(verticals, box.x1, UNEVEN_ROWS[code] ?? 1.8) || NO_RIGHT_LINE.has(code)
          ? ''
          : 'right',
        isNear(borders, box.top, 1.3) ? '' : 'top',
        isNear(borders, box.bottom, 1.3) ? '' : 'bottom',
      ].filter(Boolean);
      if (off.length > 0) {
        wrong.push(`${code}: ${off}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('the cells of the numbers on page 1 and at the top of the pages are the printed ones', async () => {
    const lines = await printedLines(await officialForm(year));
    const numbers = [
      ...Object.values(boxes.fields).filter(({ cells }) => cells !== undefined),
      ...boxes.pageFileNumbers,
    ];
    expect(numbers).toHaveLength(14);
    for (const box of numbers) {
      const marks = cellMarks(lines, box);
      expect(new Set(marks.map(({ side }) => side)).size).toBe(box.cells! + 1);
      expect(Math.max(...marks.map(({ off }) => off))).toBeLessThan(0.3);
    }
  });

  it('every tick box is on its printed square, and every square has one', async () => {
    const squares = (await loaded).filter(({ page, text }) => page === 1 && SQUARE.test(text));
    const places = new Set(
      [
        ...Object.values(boxes.ticks).flatMap(answers => Object.values(answers)),
        ...[boxes.softwareRegistration, boxes.partnership, boxes.ifrs].flatMap(({ no, yes }) => [
          no,
          yes,
        ]),
      ].map(place => JSON.stringify(place)),
    );
    expect(places.size).toBe(squares.length);
    for (const place of places) {
      const { x0, x1, bottom } = JSON.parse(place) as FormBox;
      const on = squares.filter(
        square =>
          Math.abs(square.x0 - x0 - 0.7) < 0.3 &&
          Math.abs(square.baseline - bottom) < 0.5 &&
          Math.abs(square.x1 - x1) < 1.6,
      );
      expect(on, place).toHaveLength(1);
    }
  });

  it('has a box for every code of the file, and for no other', () => {
    expect(sorted([...boxes.codes.keys()].map(String))).toEqual(sorted(FILE_CODES.map(String)));
  });

  it('each amount box is left of its own code, in the row of the code', async () => {
    const printed = await loaded;
    const wrong: string[] = [];
    for (const [code, box] of boxes.codes) {
      const beside = printed.filter(
        ({ page, x0, x1, baseline }) =>
          page === box.page &&
          x1 > box.x1 &&
          x0 > box.x1 - 3 &&
          x0 < box.x1 + 12 &&
          baseline > box.top &&
          baseline < box.bottom,
      );
      const seen = beside.map(({ text }) => text).join('|');
      // the line of grants is numbered 2570, a misprint: that code is of royalties, on page 2.
      // 7810 is printed twice, one over the other
      const expected = { 5270: ['2570'], 7810: ['7810', '7810|7810', '77881100'] }[code] ?? [
        String(code),
      ];
      if (!expected.includes(seen)) {
        wrong.push(`${code}: the form prints "${seen}"`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('the box of 5270 is in the line of grants, and the box of 2570 in that of royalties', async () => {
    const printed = await loaded;
    const line = (code: number) => {
      const { page, top, bottom, x1 } = boxes.codes.get(code)!;
      return printed
        .filter(
          piece =>
            piece.page === page &&
            piece.x0 > x1 + 20 &&
            piece.baseline > top &&
            piece.baseline < bottom,
        )
        .sort((a, b) => b.x0 - a.x0)
        .map(({ text }) => text)
        .join('');
    };
    expect(line(5270)).toContain('הכנסות/מענקים');
    expect(line(2570)).toContain('תמלוגים');
  });

  it('every field, company detail and preparer detail is under its label', async () => {
    const printed = await loaded;
    const over = (group: object) =>
      Object.fromEntries(
        Object.entries(group as Record<string, FormBox>).map(([key, box]) => [
          key,
          labelOver(printed, box),
        ]),
      );
    const expected = (labels: Readonly<Record<string, string>>) =>
      Object.fromEntries(Object.entries(labels).map(([key, label]) => [key, squeeze(label)]));
    expect(over(boxes.company)).toEqual(expected(COMPANY_LABELS));
    expect(over(boxes.preparer)).toEqual(expected(PREPARER_LABELS));
    expect(over(boxes.fields)).toMatchObject(expected(FIELD_LABELS));
  });

  it('every other field is on the line after its words', async () => {
    const printed = await loaded;
    expect(sorted(Object.keys(boxes.fields))).toEqual(
      sorted([...Object.keys(FIELD_LABELS), ...Object.keys(AFTER_WORDS), 'industryCode']),
    );
    const industry = boxes.fields.industryCode!;
    const inRow = (box: FormBox) =>
      printed
        .filter(
          ({ page, x0, baseline }) =>
            page === box.page &&
            x0 > box.x1 - 2 &&
            baseline > box.top &&
            baseline < box.bottom + 1.5,
        )
        .sort((a, b) => b.x0 - a.x0)
        .map(({ text }) => text)
        .join('');
    expect(inRow(industry)).toMatch(/מספרענףכלכלישלהעסקהמדווח$/);
    for (const [key, words] of Object.entries(AFTER_WORDS)) {
      const box = boxes.fields[key as keyof typeof boxes.fields]!;
      expect(inRow(box).endsWith(squeeze(words)), `${key}: ${inRow(box)}`).toBe(true);
    }
    expect(inRow(boxes.shareAtLine600)).toMatch(/חלקי%$/);
  });

  it('every tick box is right of its answer', async () => {
    const printed = await loaded;
    expect(sorted(Object.keys(boxes.ticks))).toEqual(sorted(Object.keys(ANSWERS)));
    const words = printed.filter(({ text }) => !SQUARE.test(text));
    for (const [key, answers] of Object.entries(ANSWERS)) {
      const ticks = boxes.ticks[key as keyof typeof boxes.ticks]!;
      expect(sorted(Object.keys(ticks)), key).toEqual(sorted(Object.keys(answers)));
      for (const [value, answer] of Object.entries(answers)) {
        const box = ticks[value]!;
        const text = wordsLeftOf(words, box, box.x0 + 3);
        expect(text.startsWith(squeeze(answer)), `${key}=${value}: ${text}`).toBe(true);
      }
    }
    for (const { no, yes } of [boxes.softwareRegistration, boxes.partnership, boxes.ifrs]) {
      expect(wordsLeftOf(words, no, no.x0 + 3)).toMatch(/^לא/);
      expect(wordsLeftOf(words, yes, yes.x0 + 3)).toMatch(/^כן,/);
    }
    // the two emphases of the auditor's opinion start with the same words
    const { 2: goingConcern, 3: other } = boxes.ticks.auditOpinionType!;
    const under = ({ x0, bottom }: FormBox) =>
      words
        .filter(
          piece =>
            piece.page === 1 &&
            piece.x1 < x0 + 3 &&
            piece.x0 > 95 &&
            piece.baseline > bottom &&
            piece.baseline < bottom + 21,
        )
        .map(({ text }) => text)
        .join('');
    expect(under(goingConcern!)).toContain('להערת');
    expect(under(other!)).toContain('אחרת');
  });

  it('the names are over the words that ask for them, and the file number is on each page', async () => {
    const printed = await loaded;
    const under = (box: FormBox) =>
      printed
        .filter(
          ({ page, x0, x1, baseline }) =>
            page === box.page &&
            middle({ x0, x1 }) > box.x0 &&
            middle({ x0, x1 }) < box.x1 &&
            baseline > box.bottom &&
            baseline < box.bottom + 16,
        )
        .sort((a, b) => b.x0 - a.x0)
        .map(({ text }) => text)
        .join('');
    expect(boxes.taxpayerNames.map(under)).toEqual(['שםהנישום', 'שםהנישום', 'שםהנישום']);
    expect(boxes.preparerNames.map(under)).toEqual(['שםהמסייע', 'שםהמסייע', 'שםהמסייע']);
    expect(boxes.pageFileNumbers.map(({ page }) => page)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (const box of boxes.pageFileNumbers) {
      expect(labelOver(printed, box), `page ${box.page}`).toBe('מספרתיק');
    }
  });

  it('no two boxes overlap', () => {
    const all: [string, FormBox][] = [
      ...[...boxes.codes].map(([code, box]): [string, FormBox] => [String(code), box]),
      ...[boxes.fields, boxes.company, boxes.preparer].flatMap(group => Object.entries(group)),
      ...Object.entries(boxes.ticks).flatMap(([key, ticks]) =>
        Object.entries(ticks)
          .filter(([value]) => !(key === 'businessType' && value === '99'))
          .map(([value, box]): [string, FormBox] => [`${key}=${value}`, box]),
      ),
      ...boxes.pageFileNumbers.map((box): [string, FormBox] => [`page ${box.page}`, box]),
    ];
    const overlaps = all.flatMap(([name, a], index) =>
      all
        .slice(index + 1)
        .filter(
          ([, b]) =>
            a.page === b.page &&
            a.x1 > b.x0 + 0.5 &&
            b.x1 > a.x0 + 0.5 &&
            a.bottom > b.top + 0.5 &&
            b.bottom > a.top + 0.5,
        )
        .map(([other]) => `${name} and ${other}`),
    );
    expect(overlaps).toEqual([]);
  });
});
