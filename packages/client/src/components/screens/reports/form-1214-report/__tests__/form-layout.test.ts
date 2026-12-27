import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  FORM_1214_AMOUNT_PARTS,
  FORM_1214_FOOTNOTES,
  form1214ChoiceText,
  form1214Lines,
  form1214Text,
  type Form1214Line,
} from '../form-layout.js';

/** The record 1000 rows of the generator's layout of a year: code -> the values an enum takes. */
function layout(year: number): Map<string, string> {
  // vitest runs from the repo root
  const csv = readFileSync(
    join(process.cwd(), `packages/opcn1214-generator/documentation/layout/${year}/codes.csv`),
    'utf8',
  );
  return new Map(
    csv
      .split('\n')
      .slice(1)
      .map(row => row.split(','))
      .filter(cells => cells[0] === '1000')
      .map(cells => [cells[1], cells[5] === 'enum' ? cells[6] : '']),
  );
}

/** `1..6;9` as the list of values. */
function enumValues(spec: string): string[] {
  return spec.split(';').flatMap(part => {
    const range = /^(\d+)\.\.(\d+)$/.exec(part);
    if (!range) {
      return [part];
    }
    const from = Number(range[1]);
    return Array.from({ length: Number(range[2]) - from + 1 }, (_, index) => String(from + index));
  });
}

const allLines: Form1214Line[] = FORM_1214_AMOUNT_PARTS.flatMap(part =>
  part.groups.flatMap(group => group.lines),
);

describe('the printed form 1214 as the page lays it out', () => {
  it('has parts ו to יח in the order of the form, then the transmitter box', () => {
    expect(FORM_1214_AMOUNT_PARTS.map(part => part.letter ?? part.title)).toEqual([
      'ו',
      'ז',
      'ח',
      'ט',
      'י',
      'יא',
      'יב',
      'יג',
      'יד',
      'טו',
      'טז',
      'יז',
      'יח',
      'לשימוש המשדר',
    ]);
  });

  it('gives every code one line', () => {
    const codes = allLines.map(line => line.code);
    expect(codes.filter((code, index) => codes.indexOf(code) !== index)).toEqual([]);
  });

  it.each([2024, 2025])('only has lines the file of %i takes', year => {
    const known = layout(year);
    expect(form1214Lines(year).filter(line => !known.has(line.code))).toEqual([]);
  });

  it('offers exactly the values the file takes for a coded line', () => {
    const known = layout(2025);
    const mismatches = allLines
      .filter(line => line.kind === 'choice' && known.get(line.code))
      .map(line => ({
        code: line.code,
        form: (line.choices ?? []).map(choice => choice.value).sort(),
        file: enumValues(known.get(line.code)!).sort(),
      }))
      .filter(entry => entry.form.join() !== entry.file.join());
    expect(mismatches).toEqual([]);
  });

  it('leaves the lines the file takes from 2025 out of an earlier year', () => {
    const codes = (year: number): string[] => form1214Lines(year).map(line => line.code);
    expect(codes(2025)).toContain('166');
    expect(codes(2024)).not.toContain('166');
    expect(codes(2024)).toContain('020');
  });

  it('words every value of a coded line', () => {
    const choiceLines = allLines.filter(line => line.kind === 'choice');
    expect(choiceLines.length).toBeGreaterThan(5);
    for (const line of choiceLines) {
      expect(line.choices?.length, `code ${line.code}`).toBeGreaterThan(0);
    }
    const line162 = allLines.find(line => line.code === '162')!;
    expect(form1214ChoiceText(line162, '1')).toBe('1 - קבוצה רב לאומית סעיף 85א');
    expect(form1214ChoiceText(line162, '9')).toBe('9 - אין');
    // a stored value the form does not list is shown as it is
    expect(form1214ChoiceText(line162, '5')).toBe('5');
  });

  it('only refers to footnotes the form prints', () => {
    const numbers = new Set(FORM_1214_FOOTNOTES.map(note => note.number));
    const referenced = allLines.flatMap(line => line.footnotes ?? []);
    expect(referenced.filter(number => !numbers.has(number))).toEqual([]);
  });

  it('fills the tax year into the wording', () => {
    expect(form1214Text('{previousYear} / {year} / {nextYear}', 2025)).toBe('2024 / 2025 / 2026');
  });
});
