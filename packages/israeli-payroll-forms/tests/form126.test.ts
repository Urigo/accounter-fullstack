import { describe, expect, it } from 'vitest';
import { exampleForm126 } from '../scripts/example-data.js';
import { checkLayout, readField } from '../src/files/fixed-width.js';
import {
  RECORD_10,
  RECORD_20,
  RECORD_30,
  RECORD_40,
  RECORD_50,
} from '../src/files/form126-layout.js';
import {
  encodeReportFile,
  FORM_126_RECORD_LENGTH,
  form126EmployeeTotal,
  generateForm126File,
  PayrollFormValidationError,
  type FieldSpec,
  type Form126Data,
} from '../src/index.js';

function records(file: string): string[] {
  expect(file.endsWith('\r\n')).toBe(true);
  return file.slice(0, -2).split('\r\n');
}

function field(record: string, layout: readonly FieldSpec[], number: string): string {
  const spec = layout.find(candidate => candidate.field === number);
  if (!spec) throw new Error(`no field ${number}`);
  return readField(record, spec);
}

describe('Form 126 layouts', () => {
  it.each([
    ['10', RECORD_10],
    ['20', RECORD_20],
    ['30', RECORD_30],
    ['40', RECORD_40],
    ['50', RECORD_50],
  ])('record %s covers positions 1-964 exactly once', (_, layout) => {
    expect(() => checkLayout(layout, 964)).not.toThrow();
  });

  it('places the fields the spec names at their positions', () => {
    const at = (layout: readonly FieldSpec[], number: string) => {
      const spec = layout.find(candidate => candidate.field === number)!;
      return [spec.start, spec.length];
    };
    expect(at(RECORD_20, '5')).toEqual([18, 9]);
    expect(at(RECORD_20, '39')).toEqual([306, 10]);
    expect(at(RECORD_20, '40ב')).toEqual([332, 9]);
    expect(at(RECORD_20, '116')).toEqual([728, 9]);
    expect(at(RECORD_20, '126')).toEqual([838, 8]);
    expect(at(RECORD_20, '133א1')).toEqual([878, 11]);
    expect(at(RECORD_30, '23')).toEqual([212, 5]);
    expect(at(RECORD_50, '15')).toEqual([119, 12]);
  });
});

describe('generateForm126File', () => {
  const file = generateForm126File(exampleForm126);
  const lines = records(file);

  it('writes 966-character records: 964 of data and CR LF', () => {
    expect(file.length % FORM_126_RECORD_LENGTH).toBe(0);
    expect(lines.every(line => line.length === 964)).toBe(true);
    expect(file.split('\r\n').length - 1).toBe(lines.length);
  });

  it('writes records 10, 20 (sorted by ID), 30, 40 and twelve 50s', () => {
    expect(lines.map(line => line.slice(11, 13))).toEqual([
      '10',
      '20',
      '20',
      '30',
      '40',
      ...Array(12).fill('50'),
    ]);
    expect(lines.every(line => line.startsWith('91234567800'))).toBe(true);
    expect(lines.every(line => line.slice(13, 17) === '2025')).toBe(true);
    expect(field(lines[1], RECORD_20, '5')).toBe('000000018');
    expect(field(lines[2], RECORD_20, '5')).toBe('000000026');
  });

  it('writes the employer record', () => {
    const [record] = lines;
    expect(field(record, RECORD_10, '7')).toBe('00002');
    expect(field(record, RECORD_10, '9')).toBe('EXAMPLE LTD       ');
    expect(field(record, RECORD_10, '11')).toBe('030000000');
    expect(field(record, RECORD_10, '13')).toBe('1');
    expect(field(record, RECORD_10, '15')).toBe(' 0001');
    expect(field(record, RECORD_10, '17')).toBe('61000');
    expect(field(record, RECORD_10, '10')).toBe(' '.repeat(43));
  });

  it('writes employee fields: names in logical order, numbers zero-padded, whole shekels', () => {
    const record = lines[1];
    expect(field(record, RECORD_20, '9')).toBe('ישראלי'.padEnd(20, ' '));
    expect(field(record, RECORD_20, '10')).toBe('דנה'.padEnd(15, ' '));
    expect(field(record, RECORD_20, '14')).toBe('2');
    expect(field(record, RECORD_20, '15')).toBe('20');
    expect(field(record, RECORD_20, '18')).toBe('19900412');
    expect(field(record, RECORD_20, '22')).toBe('01');
    expect(field(record, RECORD_20, '24')).toBe('040506070809101112    ');
    expect(field(record, RECORD_20, '25')).toBe('09');
    expect(field(record, RECORD_20, '28')).toBe('00002250');
    expect(field(record, RECORD_20, '39')).toBe('0000182250');
    expect(field(record, RECORD_20, '77')).toBe('0525');
    expect(field(record, RECORD_20, '116')).toBe('000014256');
    expect(field(record, RECORD_20, '124')).toBe('00008100');
    expect(field(record, RECORD_20, '125')).toBe('00005830');
    expect(field(lines[2], RECORD_20, '24')).toBe('N'.padEnd(22, ' '));
    expect(field(lines[2], RECORD_20, '25')).toBe('12');
    expect(field(lines[2], RECORD_20, '112ד')).toBe('000000102');
  });

  it('totals the employee records in record 30', () => {
    const record = lines[3];
    expect(field(record, RECORD_30, '12')).toBe('000000399450');
    expect(field(record, RECORD_30, '13')).toBe('000000042660');
    expect(field(record, RECORD_30, '14')).toBe('000002');
    expect(field(record, RECORD_30, '20')).toBe('000000017950');
    expect(field(record, RECORD_30, '21')).toBe('000000012950');
    expect(field(record, RECORD_30, '22')).toBe('44');
    expect(field(record, RECORD_30, '23')).toBe('בדיקה');
    expect(field(record, RECORD_30, '24א')).toBe(String(lines.length).padStart(6, '0'));
  });

  it('writes the summary and monthly records from the Form 102 months', () => {
    const summary = lines[4];
    expect(field(summary, RECORD_40, '11')).toBe('00000399450');
    expect(field(summary, RECORD_40, '22')).toBe('00000042660');
    expect(field(summary, RECORD_40, '24')).toBe('00000042660');
    expect(field(summary, RECORD_40, '30ד')).toBe('0000000000');
    expect(field(summary, RECORD_40, '29')).toBe('PAYROLL@EXAMPLE.COM'.padEnd(50, ' '));
    const january = lines[5];
    expect(field(january, RECORD_50, '6')).toBe('01');
    expect(field(january, RECORD_50, '7')).toBe('000001');
    expect(field(january, RECORD_50, '8')).toBe('000000018100');
    expect(field(january, RECORD_50, '9')).toBe('000000002367');
    expect(field(lines.at(-1)!, RECORD_50, '6')).toBe('12');
  });

  it('computes field 39 from fields 26-38 and 40א', () => {
    expect(
      form126EmployeeTotal({
        regularPayments: 100.4,
        overtime: 10.6,
        exemptPayments: 5,
        taxedSeveranceContribution: 1,
      }),
    ).toBe(100 + 11 + 5 + 1);
  });

  it('writes a negative amount with its sign first', () => {
    const data: Form126Data = {
      ...exampleForm126,
      employees: [
        {
          ...exampleForm126.employees[0],
          amounts: { ...exampleForm126.employees[0].amounts, overtime: -432 },
        },
      ],
    };
    const record = records(generateForm126File(data))[1];
    expect(field(record, RECORD_20, '29')).toBe('-0000432');
  });

  it('encodes to Windows-1255 or code page 862 one byte per character', () => {
    const bytes = encodeReportFile(file);
    expect(bytes.length).toBe(file.length);
    const nameStart = 43; // record 20 field 9, 0-based
    expect(bytes[FORM_126_RECORD_LENGTH + nameStart]).toBe(0xe9); // י
    expect(encodeReportFile('א', 'cp862')[0]).toBe(0x80);
    expect(() => encodeReportFile('€')).toThrow(/cannot be encoded/);
  });

  it('rejects missing months, a bad ID and a duplicate employee', () => {
    const data: Form126Data = {
      ...exampleForm126,
      employees: [
        exampleForm126.employees[0],
        { ...exampleForm126.employees[0] },
        { ...exampleForm126.employees[1], id: '123456789' },
      ],
      months: exampleForm126.months.slice(0, 11),
    };
    let error: PayrollFormValidationError | undefined;
    try {
      generateForm126File(data);
    } catch (caught) {
      error = caught as PayrollFormValidationError;
    }
    expect(error).toBeInstanceOf(PayrollFormValidationError);
    expect(error!.issues.map(issue => issue.path)).toEqual([
      'employees[1]',
      'employees[2].id',
      'months',
    ]);
    expect(error!.message).toContain('missing 12');
  });

  it('rejects an amount too wide for its field', () => {
    const data: Form126Data = {
      ...exampleForm126,
      employees: [{ ...exampleForm126.employees[0], amounts: { carBenefit: 123_456_789 } }],
    };
    expect(() => generateForm126File(data)).toThrow(/field 27 .* does not fit 8 digits/);
  });

  it('rejects characters the file cannot hold', () => {
    const data: Form126Data = {
      ...exampleForm126,
      employees: [{ ...exampleForm126.employees[0], lastName: 'Ωmega' }],
    };
    expect(() => generateForm126File(data)).toThrow(/characters the file cannot hold/);
  });
});
