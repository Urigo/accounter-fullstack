import { afterEach, describe, expect, it, vi } from 'vitest';
import { fragmentKey } from '../../../../../relay/testing.js';
import { byTestId, cleanup, render } from '../../tax-form-print-kit/__tests__/render-helper.js';
import { Form1214Sheets } from '../form-1214-sheets.js';
import { generatedFile, type GeneratedFile } from './file-fixture.js';

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));

afterEach(cleanup);

const HASH = 'ab12cd34ef567890'.repeat(4);

function renderSheets(
  file: GeneratedFile,
  signatories: { name: string; title: string }[] = [],
): Promise<HTMLElement> {
  return render(
    <Form1214Sheets
      data={fragmentKey({
        id: 'report',
        year: file.year,
        form6111TurnoverThreshold: 256_410,
        signatories,
        file: {
          id: 'file',
          fileName: '1214_514000009_2025.txt',
          contentHash: HASH,
          generatedAt: '2026-03-31T09:30:00.000Z',
          records: file.records,
        },
      })}
    />,
  );
}

const SCALE: Partial<Record<string, number>> = { amountX100: 100, rateX100: 100, percentX100: 100 };
const TEXTS = /^(text|hebrewText|id9|shareholderId|digits)$/;

/** A printed number back as a number: 1,234.5 or −1,234.5 */
const printedNumber = (text: string): number => Number(text.replaceAll(',', '').replace('−', '-'));

const isEmpty = (raw: string): boolean => raw.replaceAll(/[0 ]/g, '') === '';

/**
 * The text of every printed value, by its place in the file. Fails on a value printed twice, which
 * could differ from itself.
 */
function printedValues(sheets: HTMLElement): Map<string, string> {
  const printed = new Map<string, string>();
  for (const element of sheets.querySelectorAll<HTMLElement>('[data-file]')) {
    const place = element.dataset['file']!;
    expect(printed.has(place), `${place} is printed once`).toBe(false);
    printed.set(place, element.textContent.trim());
  }
  return printed;
}

/** The ticked boxes of every field printed as boxes, by the field's place in the file */
function tickedBoxes(sheets: HTMLElement): Map<string, string[]> {
  const ticked = new Map<string, string[]>();
  for (const box of sheets.querySelectorAll<HTMLElement>('[data-file-option]')) {
    const place = box.dataset['fileOption']!;
    const options = ticked.get(place) ?? [];
    if (box.textContent === '☑') {
      options.push(box.dataset['option']!);
    } else {
      expect(box.textContent).toBe('☐');
    }
    ticked.set(place, options);
  }
  return ticked;
}

/** Compares what is printed for a field with the raw characters the file holds for it */
function expectPrintedField(
  place: string,
  kind: string,
  raw: string,
  printed: string | undefined,
  ticked: string[] | undefined,
): void {
  if (isEmpty(raw)) {
    // a count of the closing record is a value also when it is zero
    const zeroCount = kind === 'count' && place.startsWith('9999') && printed === '0';
    expect(zeroCount ? '' : (printed ?? ''), place).toBe('');
    expect(ticked ?? [], place).toEqual([]);
    return;
  }
  const text = raw.trim();
  if (ticked && ticked.length > 0) {
    expect(ticked, place).toEqual([String(Number(text))]);
    return;
  }
  expect(printed, `${place} is printed`).toBeDefined();
  if (kind === 'flag') {
    expect(printed, place).toBe('✓');
  } else if (kind === 'yesNo') {
    expect(printed, place).toBe(Number(text) === 1 ? 'כן' : 'לא');
  } else if (kind === 'date') {
    expect(printed, place).toBe(text.split('/').map(Number).join('/'));
  } else if (TEXTS.test(kind)) {
    expect(printed, place).toBe(text);
  } else {
    expect(printedNumber(printed!), place).toBeCloseTo(Number(text) / (SCALE[kind] ?? 1), 6);
  }
}

describe('Form1214Sheets: the numbers match the file', () => {
  it.each(['main-full', 'main-2025', 'minimal', 'related-and-rd', 'foreign', 'capital-gains-max'])(
    '%s: every field and code of the file is printed, with the value its bytes hold',
    async name => {
      const file = await generatedFile(name);
      const sheets = await renderSheets(file, [{ name: 'ישראל ישראלי', title: 'דירקטור' }]);
      const printed = printedValues(sheets);
      const ticked = tickedBoxes(sheets);
      const places = new Set<string>();
      let compared = 0;

      const counts = new Map<string, number>();
      for (const line of file.lines) {
        const type = line.slice(4, 8);
        const index = counts.get(type) ?? 0;
        counts.set(type, index + 1);
        const def = file.layout[type]!;

        for (const { key, position, length, kind } of def.fields) {
          if (kind === 'filler') {
            continue;
          }
          const place = `${type}:${index}:${key}`;
          places.add(place);
          const raw = line.slice(position - 1, position - 1 + length);
          // a phone prefix is written with a leading zero more than it has
          const written = kind === 'phonePrefix' ? raw.replace(/^0(?=0\d)/, '') : raw;
          if (kind === 'phonePrefix' && !isEmpty(raw)) {
            expect(printed.get(place), place).toBe(written.trim());
          } else {
            expectPrintedField(place, kind, raw, printed.get(place), ticked.get(place));
          }
          compared += 1;
        }

        if (def.section?.kind === 'codeAmount') {
          let at = def.section.start - 1;
          while (!isEmpty(line.slice(at))) {
            const code = line.slice(at, at + 3);
            const { length, kind } = def.codes.find(candidate => candidate.code === code)!;
            const value = Number(line.slice(at + 3, at + 3 + length)) / (SCALE[kind] ?? 1);
            at += 3 + length;
            compared += 1;
            if (type === '1000' && code === '278') {
              // the form has a box for the bank and one for the branch
              const bank = byTestId(sheets, 'bank').textContent;
              const branch = byTestId(sheets, 'bank-branch').textContent;
              expect(branch).toHaveLength(3);
              expect(Number(`${bank}${branch}`)).toBe(value);
              continue;
            }
            const place = `${type}:${index}:#${code}`;
            places.add(place);
            expect(printed.has(place), `${place} is printed`).toBe(true);
            expect(printedNumber(printed.get(place)!), place).toBeCloseTo(value, 6);
          }
        }
      }

      // the countries of the foreign appendix, as the records name them
      for (const record of file.records) {
        for (const { country, income } of record.countries) {
          const place = `${record.recordType}:${record.recordIndex}:@${country}`;
          places.add(place);
          expect(printedNumber(printed.get(place)!), place).toBe(income);
        }
      }

      // and nothing is printed as if it were in the file that the file does not hold
      for (const [place, text] of printed) {
        if (!places.has(place)) {
          expect(text, `${place} is not in the file`).toBe('');
        }
      }
      expect(compared).toBeGreaterThan(100);
    },
  );
});

describe('Form1214Sheets', () => {
  it('identifies the file on every sheet', async () => {
    const sheets = await renderSheets(await generatedFile('capital-gains-max'));
    const pages = sheets.querySelectorAll('article');
    expect(pages.length).toBeGreaterThan(3);
    for (const page of pages) {
      expect(byTestId(page, 'file-id').textContent).toBe(HASH.slice(0, 12));
      expect(byTestId(page, 'file-identity').textContent).toContain('1214_514000009_2025.txt');
    }
  });

  it('prints who signs, with lines for the date and the signature', async () => {
    const sheets = await renderSheets(await generatedFile('main-2025'), [
      { name: 'ישראל ישראלי', title: 'דירקטור' },
      { name: 'שרה כהן', title: '' },
      { name: 'רות לוי', title: 'מנכ"לית' },
    ]);
    const names = [...sheets.querySelectorAll('[data-testid="signatory"]')].map(
      row => row.textContent,
    );
    expect(names).toHaveLength(3);
    expect(names[0]).toContain('ישראל ישראלי');
    expect(names[0]).toContain('שם מלא (דירקטור)');
    expect(names[0]).toContain('חתימה');
    // the form's page has room for two; the third signs under the declaration on the next sheet
    const more = byTestId(sheets, 'form-1214-continuation');
    expect(more.textContent).toContain('רות לוי');
    expect(more.textContent).toContain('הריני מצהיר/ה');
  });

  it('leaves blank lines to sign on when no signatory is set', async () => {
    const sheets = await renderSheets(await generatedFile('main-2025'));
    const rows = sheets.querySelectorAll('[data-testid="signatory"]');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.textContent.replaceAll(/\s/g, '')).toBe('תאריךשםמלאחתימה');
  });

  it('prints an empty line for a code the file leaves out', async () => {
    const sheets = await renderSheets(await generatedFile('main-2025'));
    expect(sheets.querySelector('[data-file="1000:0:#020"]')!.textContent).toBe('');
    // a 0 the file does carry is printed
    expect(sheets.querySelector('[data-file="1000:0:#094"]')!.textContent).toBe('0');
  });
});
