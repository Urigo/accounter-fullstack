import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  buildXlsx,
  roundAmount,
  xlsxFileName,
  xlsxSheet,
  type XlsxCellKind,
} from '../report-xlsx.helper.js';
import { writeAndRead } from './read-workbook.js';

type Row = { kind: XlsxCellKind; value: string | number | null };

function sheet(rows: Row[], name = 'Sheet') {
  return xlsxSheet<Row>({
    name,
    columns: [{ heading: 'Value', width: 10, kind: row => row.kind, value: row => row.value }],
    rows,
    isBold: row => row.value === 'Total',
  });
}

describe('xlsxSheet', () => {
  it('writes each kind of value as Excel stores it', async () => {
    const { Sheet } = await writeAndRead([
      sheet([
        { kind: 'text', value: '0042' },
        { kind: 'integer', value: 810 },
        { kind: 'number', value: 0.5 },
        { kind: 'amount', value: 0.1 + 0.2 },
        { kind: 'percent', value: 0.23 },
        // the serial number of 31 December 2024
        { kind: 'date', value: '2024-12-31' },
        { kind: 'amount', value: 0 },
        { kind: 'amount', value: null },
      ]),
    ]);
    expect(Sheet.map(row => row['Value'])).toEqual(['0042', 810, 0.5, 0.3, 0.23, 45_657, 0, null]);
  });

  it('writes text that looks like a formula as text', async () => {
    const file = await buildXlsx([sheet([{ kind: 'text', value: '=1+1' }])]);
    const files = unzipSync(file);
    expect(strFromU8(files['xl/worksheets/sheet1.xml'])).not.toContain('<f>');
    const { Sheet } = await writeAndRead([sheet([{ kind: 'text', value: '=1+1' }])]);
    expect(Sheet).toEqual([{ Value: '=1+1' }]);
  });

  it('stays within the limits of Excel', () => {
    const result = sheet([{ kind: 'text', value: 'x'.repeat(40_000) }], 'n'.repeat(40));
    expect(result.name).toHaveLength(31);
    expect(result.rows[0].cells[0]).toHaveLength(32_767);
  });

  it('shows the headings and the marked rows in bold, and keeps the headings on screen', async () => {
    const file = await buildXlsx([
      sheet([
        { kind: 'text', value: 'Row' },
        { kind: 'text', value: 'Total' },
      ]),
    ]);
    const files = unzipSync(file);
    const xml = strFromU8(files['xl/worksheets/sheet1.xml']);
    const styleOf = (cell: string) => new RegExp(`<c r="${cell}"[^>]* s="(\\d+)"`).exec(xml)?.[1];
    // the row has the plain style; the heading and the total have styles of their own
    expect(new Set([styleOf('A1'), styleOf('A2'), styleOf('A3')]).size).toBe(3);
    expect(strFromU8(files['xl/styles.xml'])).toContain('<b/>');
    expect(xml).toContain('state="frozen"');
  });
});

describe('buildXlsx', () => {
  it('leaves the main thread free while it writes', async () => {
    const rows = Array.from({ length: 30_000 }, (_, index): Row => ({
      kind: 'text',
      value: `Row ${index}`,
    }));
    const table = sheet(rows);
    let turns = 0;
    const timer = setInterval(() => (turns += 1), 5);
    await buildXlsx([table]);
    clearInterval(timer);
    // written on this thread, the timer would get no turn until the end
    expect(turns).toBeGreaterThan(3);
  });

  it('fails when the file cannot be written', async () => {
    const refusedName = sheet([{ kind: 'text', value: 'x' }], 'a/b');
    await expect(buildXlsx([refusedName])).rejects.toThrow('illegal characters');
  });
});

describe('roundAmount', () => {
  it('rounds to two decimals and never returns -0', () => {
    expect(roundAmount(1234.567)).toBe(1234.57);
    expect(roundAmount(-1234.567)).toBe(-1234.57);
    expect(Object.is(roundAmount(-0.001), 0)).toBe(true);
  });
});

describe('xlsxFileName', () => {
  it('keeps Hebrew and replaces what a file name cannot hold', () => {
    expect(xlsxFileName('מאזן: 2024/טיוטה', '2024-01-01')).toBe('מאזן-_2024-טיוטה_2024-01-01.xlsx');
  });
});
