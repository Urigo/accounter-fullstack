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
    // letters that a font draws closer together: the footer's boxes are as wide as their text
    footer: ['מתוך הקובץ', 'AVATAR_2025.DAT'],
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
    expect(filled.continued).toEqual([]);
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
    expect(placed.get('see:name')).toMatchObject({ text: SEE_CONTINUATION[0], box: { page: 1 } });
    expect(placed.get('name')).toMatchObject({ text: long, box: { page: 2 } });
    expect(placed.get('digits')).toMatchObject({ text: '1234567890', box: { page: 2 } });
    expect(filled.continued).toEqual([
      { ref: 'name', label: 'name', text: long },
      { ref: 'digits', label: 'digits', text: '1234567890' },
    ]);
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

  it.each([
    [22.6, 'המשך'],
    [8, '*'],
  ])('points to the continuation sheet from a box %d points wide too', async (width, pointer) => {
    const { filled, mismatches } = await fill([
      value('narrow', '123456789012', 100, { box: box(100, 100, 100 + width) }),
    ]);
    expect(mismatches).toEqual([]);
    const placed = new Map(filled.placed.map(entry => [entry.ref, entry]));
    expect(placed.get('see:narrow')).toMatchObject({ text: pointer, box: { page: 1 } });
    expect(placed.get('narrow')).toMatchObject({ text: '123456789012', box: { page: 2 } });
  });

  it('refuses a box with no room even for the pointer', async () => {
    await expect(fill([value('sliver', '123', 100, { box: box(100, 100, 103) })])).rejects.toThrow(
      'The box of sliver has no room for anything',
    );
  });

  it('leaves out characters nobody sees', async () => {
    const { filled, mismatches } = await fill([value('name', '\u200Fדנה\u200B דוגמה\uFEFF', 100)], {
      signatures: {
        title: 'הצהרה',
        declaration: 'הצהרה',
        blocks: [{ ref: 's', name: 'רון\u200B' }],
      },
    });
    expect(mismatches).toEqual([]);
    expect(filled.placed).toContainEqual(
      expect.objectContaining({ ref: 'name', text: 'דנה דוגמה' }),
    );
    expect(filled.placed).toContainEqual(expect.objectContaining({ ref: 's', text: 'רון' }));
  });

  it('refuses a character it cannot draw, naming the value and not its text', async () => {
    const list = { title: 'רשימה', values: [{ ref: 'listed', label: 'כתובת', text: 'רחוב 漢' }] };
    const blocks = [{ ref: 'signatory', name: 'דנה 漢' }];
    const signatures = { title: 'הצהרה', declaration: 'הצהרה', blocks };
    for (const [filling, ref, label] of [
      [fill([value('text', 'שלום 漢', 100)]), 'text', 'text'],
      [fill([], { sections: [list] }), 'listed', 'כתובת'],
      [fill([], { signatures }), 'signatory', 'הצהרה'],
    ] as const) {
      const error = await filling.then(
        () => undefined,
        (reason: unknown) => reason,
      );
      expect(error).toBeInstanceOf(UnprintableCharacterError);
      expect(error).toMatchObject({
        character: '漢',
        ref,
        label,
        message: 'The form cannot show the character U+6F22',
      });
    }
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
