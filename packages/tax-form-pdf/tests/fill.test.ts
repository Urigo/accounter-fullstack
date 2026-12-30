import { PDFDocument } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import {
  fillForm,
  SEE_CONTINUATION,
  UnprintableCharacterError,
  type FillFormInput,
  type FormValue,
} from '../src/index.js';
import { findMismatches, readText } from '../src/read-back.js';

async function blankForm(pages = 1): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  for (let page = 0; page < pages; page += 1) {
    pdf.addPage([595.28, 841.89]);
  }
  return pdf.save();
}

const box = (top: number, x0 = 100, x1 = 300) => ({ page: 1, x0, x1, top, bottom: top + 14 });

async function fill(
  values: FormValue[],
  continuation: Partial<FillFormInput['continuation']> = {},
) {
  const template = await blankForm();
  const filled = await fillForm({
    template,
    values,
    continuation: { title: 'דף המשך', sections: [], tooLongTitle: 'המשך', ...continuation },
    footer: ['מתוך הקובץ', 'report_2025.txt'],
    title: 'test',
    creationDate: new Date('2026-01-01T00:00:00Z'),
  });
  return { template, filled, mismatches: await findMismatches(pdfjs, template, filled) };
}

const value = (ref: string, text: string, top: number, more: Partial<FormValue> = {}) => ({
  ref,
  label: ref,
  text,
  box: box(top),
  ...more,
});

describe('fillForm', () => {
  it.each([
    ['Hebrew', 'חברה לדוגמה'],
    ['Hebrew with a quote and digits', 'חברה 24 בע"מ (לשעבר דוגמה)'],
    ['Hebrew with English inside', 'פיתוח SaaS ו-AI, גרסה 2.0'],
    ['English', 'Example Ltd. 2.0'],
    ['an email', 'office@example.com'],
    ['a negative amount', '-1,234,567'],
  ])('writes %s so that it reads back the same', async (_, text) => {
    const { mismatches, filled } = await fill([value('text', text, 100)]);
    expect(mismatches).toEqual([]);
    expect(filled.pages).toBe(1);
  });

  it('writes one digit in each cell, from the right', async () => {
    const { filled, mismatches } = await fill([value('digits', '1234', 100, { cells: 9 })]);
    expect(mismatches).toEqual([]);
    const digits = (await readText(pdfjs, filled.pdf)).filter(({ baseline }) => baseline < 200);
    expect(digits.map(({ text }) => text).join('')).toBe('1234');
    const pitch = 200 / 9;
    for (const [index, { x, width }] of digits.entries()) {
      expect(x + width / 2).toBeCloseTo(100 + (5 + index + 0.5) * pitch, 1);
    }
  });

  it('moves what does not fit to the continuation sheet, and says so in the box', async () => {
    const long = 'שם ארוך מאוד '.repeat(12).trim();
    const { filled, mismatches } = await fill([
      value('name', long, 100),
      value('digits', '1234567890', 140, { cells: 9 }),
    ]);
    expect(mismatches).toEqual([]);
    expect(filled.pages).toBe(2);
    const placed = new Map(filled.placed.map(entry => [entry.ref, entry]));
    expect(placed.get('see:name')).toMatchObject({ text: SEE_CONTINUATION, box: { page: 1 } });
    expect(placed.get('name')).toMatchObject({ text: long, box: { page: 2 } });
    expect(placed.get('digits')).toMatchObject({ text: '1234567890', box: { page: 2 } });
  });

  it('continues a long list on further pages, and adds places to sign', async () => {
    const values = Array.from({ length: 250 }, (_, index) => ({
      ref: `row:${index}`,
      label: `שדה ${index}`,
      text: String(index * 1000),
    }));
    const { filled, mismatches } = await fill([], {
      sections: [{ title: 'רשימה', values }],
      signatures: {
        title: 'הצהרה',
        declaration: 'הריני מצהיר/ה '.repeat(20).trim(),
        blocks: [{ ref: 'signatory', name: 'דנה דוגמה, מנכ"לית' }],
      },
    });
    expect(mismatches).toEqual([]);
    expect(filled.formPages).toBe(1);
    expect(filled.pages).toBe(4);
  });

  it('refuses a character it cannot draw instead of dropping it', async () => {
    await expect(fill([value('text', 'שלום 漢', 100)])).rejects.toThrow(UnprintableCharacterError);
  });
});

describe('findMismatches', () => {
  it('reports a value that is not the one expected', async () => {
    const { template, filled } = await fill([value('amount', '1,000', 100)]);
    const placed = filled.placed.map(entry =>
      entry.ref === 'amount' ? { ...entry, text: '1,001', lines: ['1,001'] } : entry,
    );
    expect(await findMismatches(pdfjs, template, { ...filled, placed })).toEqual([
      'amount: the form shows "1,000" instead of "1,001"',
    ]);
  });

  it('reports a value that is missing, and text that is in no box', async () => {
    const { template, filled } = await fill([value('amount', '1,000', 100)]);
    const moved = filled.placed.map(entry =>
      entry.ref === 'amount' ? { ...entry, box: box(400) } : entry,
    );
    const mismatches = await findMismatches(pdfjs, template, { ...filled, placed: moved });
    expect(mismatches).toHaveLength(2);
    expect(mismatches[0]).toBe('amount: the form shows "" instead of "1,000"');
    expect(mismatches[1]).toContain('"1,000"');
    expect(mismatches[1]).toContain('is in no box');
  });
});
