/**
 * The form a person signs shows exactly what the transmission file carries. The expected text is
 * worked out here from the raw characters of the file, without the package's decoder, and the text
 * on the form is read from the finished PDF.
 */
import { readdirSync, readFileSync } from 'node:fs';
import iconv from 'iconv-lite';
import { PDFDocument } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { findMismatches, readText } from '@accounter/tax-form-pdf/read-back';
import { getLayout, type YearLayout } from '../../src/index.js';
import { BANK_BRANCH_CODE, form1214Boxes } from '../../src/official-form/boxes.js';
import { RELATION_TYPES } from '../../src/official-form/fill.js';
import {
  fillOfficial1214,
  loadTemplate,
  OFFICIAL_1214_TEMPLATES_DIRECTORY,
  official1214Template,
  official1214Years,
  TemplateUnavailableError,
  type PlacedValue,
  type Signatory1214,
} from '../../src/official-form/index.js';

const GOLDEN = new URL('../fixtures/golden/', import.meta.url);
/** Every golden single-report file */
const FILES = readdirSync(GOLDEN).filter(
  name => name.endsWith('.opcn') && !name.startsWith('batch'),
);

async function installedTemplate(year: number): Promise<Uint8Array | undefined> {
  try {
    return await loadTemplate(official1214Template(year)!, OFFICIAL_1214_TEMPLATES_DIRECTORY);
  } catch (error) {
    if (error instanceof TemplateUnavailableError) return undefined;
    throw error;
  }
}

const installed = new Map<number, Uint8Array | undefined>();
for (const year of official1214Years()) {
  installed.set(year, await installedTemplate(year));
}
const missing = [...installed].filter(([, bytes]) => !bytes).map(([year]) => year);
if (missing.length > 0) {
  console.warn(
    `Skipping the tests on the official form 1214 of ${missing.join(', ')}: the blank PDF is not installed. Run \`yarn workspace @accounter/opcn1214-generator fetch-templates\`.`,
  );
}

/** Pages of the official form's size with nothing on them, for a checkout without the forms */
async function blankPages(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  for (let page = 0; page < 3; page += 1) {
    pdf.addPage([595.275, 841.89]);
  }
  return pdf.save();
}

const golden = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(name, GOLDEN)));
const yearOf = (file: Uint8Array): number => {
  const line = iconv.decode(Buffer.from(file), 'windows-1255').split('\r\n')[0]!;
  const layoutField = getLayout(2025).records['1000'].fields.find(({ key }) => key === 'taxYear')!;
  return Number(line.slice(layoutField.position - 1, layoutField.position - 1 + 4));
};

const fill = (file: Uint8Array, template: Uint8Array, signatories: Signatory1214[] = []) =>
  fillOfficial1214({
    file,
    fileName: '1214_514000009.txt',
    fileId: 'ab12cd34ef56',
    template,
    signatories,
    creationDate: new Date('2026-05-31T00:00:00Z'),
  });

const SCALE: Partial<Record<string, number>> = { amountX100: 100, rateX100: 100, percentX100: 100 };
const TEXTS = new Set(['text', 'hebrewText', 'id9', 'shareholderId', 'digits']);
/** Not on the form: they describe the file, and the other records are there to see */
const ABOUT_THE_FILE = new Set([
  'taxYear',
  'hasForeignAppendix',
  'declarations.hasCapitalGainsAppendix',
  'meta.softwareName',
  'meta.saveDate',
  'serialNumber',
]);

const isEmpty = (raw: string): boolean => raw.replaceAll(/[0 ]/g, '') === '';
const oneLine = (raw: string): string => raw.replaceAll(/\s+/g, ' ').trim();
const amount = (text: string): number => Number(text.replaceAll(',', ''));

/** Compares every field and code of the file with what the form shows for it; returns how many */
function compareWithFile(file: Uint8Array, layout: YearLayout, placed: readonly PlacedValue[]) {
  const shown = new Map<string, PlacedValue>();
  for (const value of placed) {
    expect(shown.has(value.ref), `${value.ref} is shown once`).toBe(false);
    shown.set(value.ref, value);
  }
  const expected = new Set<string>();
  const textOf = (ref: string): string | undefined => {
    expected.add(ref);
    return shown.get(ref)?.text;
  };
  const counts = new Map<string, number>();
  let compared = 0;

  for (const line of iconv.decode(Buffer.from(file), 'windows-1255').split('\r\n')) {
    const type = line.slice(4, 8) as keyof YearLayout['records'];
    const def = layout.records[type];
    if (!def || type === '9999') continue;
    const index = counts.get(type) ?? 0;
    counts.set(type, index + 1);

    for (const { key, position, length, kind } of def.fields) {
      if (kind === 'filler' || ABOUT_THE_FILE.has(key)) continue;
      const ref = `${type}:${index}:${key}`;
      const raw = line.slice(position - 1, position - 1 + length);
      compared += 1;
      if (isEmpty(raw)) {
        // an amount of 0 may be shown as 0
        expect(textOf(ref) ?? '0', ref).toBe('0');
        continue;
      }
      const text = oneLine(raw);
      if (kind === 'date' && shown.has(`${ref}:day`)) {
        const parts = ['day', 'month', 'year'].map(part => textOf(`${ref}:${part}`));
        expect(parts.join('/'), ref).toBe(text);
        continue;
      }
      const onForm = textOf(ref);
      const ticks = form1214Boxes(layout.taxYear)!.ticks[key];
      const tick =
        type === '1000' ? ticks?.find(({ value }) => value === String(Number(text))) : undefined;
      if (tick) {
        expect(shown.get(ref), ref).toMatchObject({ text: 'X', box: tick.box });
      } else if (kind === 'flag' || kind === 'yesNo') {
        const yes = Number(text) === 1;
        const inTable = type === '1020' && index < 4;
        const words = inTable ? (yes ? 'V' : undefined) : yes ? 'כן' : 'לא';
        expect(onForm, ref).toBe(words);
      } else if (key === 'relationType') {
        expect(onForm, ref).toBe(RELATION_TYPES[text]);
      } else if (key === 'company.withholdingFileNumber') {
        // the form prints the 9 the number starts with
        expect(shown.get(ref)!.box.page === 1 ? `9${onForm}` : onForm, ref).toBe(text);
      } else if (kind === 'phonePrefix') {
        expect(onForm!.padStart(3, '0'), ref).toBe(text.padStart(3, '0'));
      } else if (TEXTS.has(kind) || kind === 'date') {
        expect(onForm, ref).toBe(text);
      } else {
        expect(onForm, `${ref} is shown`).toBeDefined();
        expect(amount(onForm!), ref).toBeCloseTo(Number(text) / (SCALE[kind] ?? 1), 6);
      }
    }

    if (def.section?.kind === 'codeAmount') {
      let at = def.section.start - 1;
      while (!isEmpty(line.slice(at))) {
        const code = line.slice(at, at + 3);
        const { length, kind } = def.codes.find(candidate => candidate.code === code)!;
        const value = Number(line.slice(at + 3, at + 3 + length)) / (SCALE[kind] ?? 1);
        at += 3 + length;
        compared += 1;
        const ref = `${type}:${index}:#${code}`;
        if (type === '1000' && code === BANK_BRANCH_CODE) {
          expect(textOf(`${ref}:branch`)).toHaveLength(3);
          expect(Number(`${textOf(`${ref}:bank`)}${textOf(`${ref}:branch`)}`)).toBe(value);
          continue;
        }
        const onForm = textOf(ref);
        expect(onForm, `${ref} is shown`).toBeDefined();
        // the rate of code 033 is in tenths when it has a decimal: 115 is 11.5%
        const printed = onForm === '11.5' && code === '033' ? 115 : amount(onForm!);
        expect(printed, ref).toBeCloseTo(value, 6);
      }
    }
    if (def.section?.kind === 'countryAmount') {
      // 16 characters each: a 1, the country (3) and its income (12)
      for (let at = def.section.start - 1; line[at] === '1'; at += 16) {
        const ref = `${type}:${index}:@${line.slice(at + 1, at + 4)}`;
        const onForm = textOf(ref);
        expect(onForm, `${ref} is shown`).toBeDefined();
        expect(amount(onForm!), ref).toBe(Number(line.slice(at + 4, at + 16)));
        compared += 1;
      }
    }
  }

  // and nothing on the form claims to be from the file that the file does not hold
  for (const ref of shown.keys()) {
    if (/^\d{4}:/.test(ref)) {
      expect(expected.has(ref), `${ref} is in the file`).toBe(true);
    }
  }
  return compared;
}

describe('fillOfficial1214: the form shows what the file carries', () => {
  it.each(FILES)('%s, on blank pages', async name => {
    const file = golden(name);
    const template = await blankPages();
    const filled = await fill(file, template);
    expect(compareWithFile(file, getLayout(yearOf(file)), filled.placed)).toBeGreaterThan(80);
    expect(await findMismatches(pdfjs, template, filled)).toEqual([]);
  });

  for (const name of FILES) {
    const file = golden(name);
    const template = installed.get(yearOf(file));
    it.skipIf(!template)(`${name}, on the official form`, async () => {
      const filled = await fill(file, template!, [{ name: 'דנה דוגמה', title: 'דירקטורית' }]);
      expect(await findMismatches(pdfjs, template!, filled)).toEqual([]);
    });
  }
});

describe('the boxes of the official form', () => {
  it.each(official1214Years())('%i: each is for a code of the year, and no two overlap', year => {
    const boxes = form1214Boxes(year)!;
    const known = new Set(getLayout(year).records['1000'].codes.map(({ code }) => code));
    for (const code of Object.keys(boxes.codes)) {
      expect(known.has(code), `the file of ${year} has the code ${code}`).toBe(true);
    }
    const all = [
      ...Object.entries(boxes.codes),
      ...Object.entries(boxes.fields),
      ...Object.entries(boxes.ticks).flatMap(([key, ticks]) =>
        ticks.map(({ value, box }) => [`${key}=${value}`, box] as const),
      ),
    ];
    for (const [index, [name, a]] of all.entries()) {
      for (const [other, b] of all.slice(index + 1)) {
        const apart =
          a.page !== b.page ||
          a.x1 <= b.x0 + 0.5 ||
          b.x1 <= a.x0 + 0.5 ||
          a.bottom <= b.top + 0.5 ||
          b.bottom <= a.top + 0.5;
        expect(apart, `${name} and ${other} overlap in ${year}`).toBe(true);
      }
    }
  });

  for (const year of official1214Years()) {
    const template = installed.get(year);
    it.skipIf(!template)(`${year}: each code is printed right next to its box`, async () => {
      const printed = await readText(pdfjs, template!);
      for (const [code, box] of Object.entries(form1214Boxes(year)!.codes)) {
        const beside = printed.filter(
          ({ page, text, x, baseline }) =>
            page === box.page &&
            text.replaceAll(/\s/g, '').startsWith(code) &&
            Math.abs(x - box.x1) < 12 &&
            baseline > box.top - 3 &&
            baseline < box.bottom + 3,
        );
        expect(beside.length, `${code} is printed beside its box`).toBeGreaterThan(0);
      }
    });
  }
});

describe('fillOfficial1214', () => {
  it('writes the first signatory on the form, and gives the others a place to sign', async () => {
    const file = golden('main-2025.opcn');
    const template = await blankPages();
    const one = await fill(file, template, [{ name: 'דנה דוגמה', title: 'דירקטורית' }]);
    expect(one.pages).toBe(3);
    const two = await fill(file, template, [
      { name: 'דנה דוגמה', title: 'דירקטורית' },
      { name: 'רון דוגמה', title: '' },
    ]);
    expect(two.pages).toBe(4);
    const signatories = two.placed.filter(({ ref }) => ref.startsWith('signatory:'));
    expect(signatories.map(({ text, box }) => [text, box.page])).toEqual([
      ['דנה דוגמה, דירקטורית', 1],
      ['רון דוגמה', 4],
    ]);
  });

  it('names the file on every page', async () => {
    const filled = await fill(golden('main-full.opcn'), await blankPages());
    const text = await readText(pdfjs, filled.pdf);
    for (let page = 1; page <= filled.pages; page += 1) {
      const footer = text.filter(piece => piece.page === page && piece.baseline > 825);
      expect(footer.map(piece => piece.text)).toEqual(
        expect.arrayContaining(['1214_514000009.txt', 'ab12cd34ef56']),
      );
    }
  });
});
