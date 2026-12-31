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
  form126Allowances,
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
    expect(field(record, RECORD_10, '8')).toBe('0');
    expect(field(record, RECORD_10, '12')).toBe('0');
    expect(field(record, RECORD_10, '14')).toBe('המגודה בוחר'.padStart(19, ' '));
    expect(field(record, RECORD_10, '16')).toBe('ופי-ביבא לת'.padStart(20, ' '));
  });

  it('repeats the address of the business as the mailing address, unless there is another', () => {
    const [record] = lines;
    for (const [address, mailing] of [
      ['14', '18'],
      ['15', '19'],
      ['16', '20'],
      ['17', '21'],
    ]) {
      expect(field(record, RECORD_10, mailing)).toBe(field(record, RECORD_10, address));
    }
    const [other] = records(
      generateForm126File({
        ...exampleForm126,
        employer: {
          ...exampleForm126.employer,
          mailingAddress: { street: 'רחוב אחר', houseNumber: '7ב', city: 'חיפה' },
        },
      }),
    );
    expect(field(other, RECORD_10, '18')).toBe('רחא בוחר'.padStart(19, ' '));
    expect(field(other, RECORD_10, '19')).toBe('ב0007');
    expect(field(other, RECORD_10, '14')).toBe('המגודה בוחר'.padStart(19, ' '));
  });

  it.each([
    ['12', ' 0012'],
    ['12א', 'א0012'],
    ['12 b', 'B0012'],
    ['12-14', ' 0012'],
    ['12345', '     '],
    ['בניין 3', '     '],
  ])('writes the house number %s in its fixed places', (houseNumber, expected) => {
    const [record] = records(
      generateForm126File({
        ...exampleForm126,
        employer: { ...exampleForm126.employer, address: { street: 'רחוב', houseNumber } },
      }),
    );
    expect(field(record, RECORD_10, '15')).toBe(expected);
  });

  it('says which report the file is for Bituach Leumi', () => {
    const all = records(
      generateForm126File({
        ...exampleForm126,
        employer: { ...exampleForm126.employer, nationalInsuranceFileNumber: '91234567800' },
        nationalInsuranceReport: { period: '3', reportingContract: '1' },
      }),
    );
    expect(field(all[0], RECORD_10, '23א')).toBe('03');
    expect(field(all[0], RECORD_10, '23ב')).toBe('01');
    // positions 878-888 of every record
    expect(new Set(all.map(line => line.slice(877, 888)))).toEqual(new Set(['91234567800']));
  });

  it('writes employee fields: Hebrew in visual order at the right end, numbers zero-padded, whole shekels', () => {
    const record = lines[1];
    expect(field(record, RECORD_20, '9')).toBe('ילארשי'.padStart(20, ' '));
    expect(field(record, RECORD_20, '10')).toBe('הנד'.padStart(15, ' '));
    // the digits of a house number keep their order
    expect(field(record, RECORD_20, '11')).toBe('12 יוסינה תורדש'.padStart(20, ' '));
    expect(field(record, RECORD_20, '13')).toBe('31000');
    expect(field(record, RECORD_20, '14')).toBe('2');
    expect(field(record, RECORD_20, '15')).toBe('20');
    // married all year
    expect(field(record, RECORD_20, '16')).toBe('20250101');
    expect(field(record, RECORD_20, '17')).toBe('20');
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

  it('leaves blank the numbers that do not apply to every employee, and zeros the others', () => {
    const record = lines[1];
    for (const number of ['51', '51א', '51ב2', '99ב', '122', '122ג', '129', '136', '142']) {
      expect(field(record, RECORD_20, number), number).toMatch(/^ +$/);
    }
    for (const number of ['27', '45', '67', '92', '105', '109', '117', '133ב']) {
      expect(field(record, RECORD_20, number), number).toMatch(/^0+$/);
    }
  });

  it('answers every yes/no question with 1 or 2', () => {
    const questions = ['52', '53', '56', '63', '64', '65', '66', '69', '72', '117ג', '122ד'];
    const [, unanswered] = lines;
    expect(questions.map(number => field(unanswered, RECORD_20, number))).toEqual(
      questions.map(() => '2'),
    );
    const answered = records(
      generateForm126File({
        ...exampleForm126,
        employees: [
          {
            ...exampleForm126.employees[0],
            kibbutzMember: true,
            jointHousehold: false,
            creditFlags: {
              resident: true,
              womanHalfPoint: true,
              spouseHasIncome: true,
              singleParentFamily: true,
              childMaintenance: true,
              alimony: true,
              youngSpouse: true,
              academicDegree: true,
              disabledRelative: true,
            },
          },
        ],
      }),
    )[1];
    expect(questions.map(number => field(answered, RECORD_20, number))).toEqual([
      ...Array(10).fill('1'),
      '2', // no foreign worker's permit
    ]);
    expect(field(answered, RECORD_20, '71')).toBe('1');
    // the other way round: 1 is no
    expect(field(unanswered, RECORD_20, '71')).toBe('2');
  });

  it('counts the children by age in the group of the parent', () => {
    const counts = { bornInTaxYear: 1, age1To2: 2, age3: 3, age4To5: 4, age6To17: 5, age18: 6 };
    const group = (children: Form126Data['employees'][number]['children']) =>
      records(
        generateForm126File({
          ...exampleForm126,
          employees: [{ ...exampleForm126.employees[0], children }],
        }),
      )[1].slice(506, 538);
    const none = '00';
    expect(group({ marriedWomanOrAllowanceRecipient: counts })).toBe(
      `010203040506${none.repeat(5)}${none.repeat(5)}`,
    );
    // age 18 has no field in the other two groups
    expect(group({ otherParent: counts })).toBe(`${none.repeat(6)}0102030405${none.repeat(5)}`);
    expect(group({ soleParent: counts })).toBe(`${none.repeat(6)}${none.repeat(5)}0102030405`);
  });

  it('charges the deposits above the ceilings and the car as benefits, unless told otherwise', () => {
    const amounts = {
      carBenefit: 1000.4,
      disabilityInsuranceExcess: 20.4,
      pensionExcess: 300.4,
      trainingFundExcess: 4.4,
    };
    expect(form126Allowances(amounts)).toBe(1000 + 20 + 300 + 4);
    expect(form126Allowances({ ...amounts, allowances: 2500.6 })).toBe(2501);
    const all = records(
      generateForm126File({
        ...exampleForm126,
        employees: [
          { ...exampleForm126.employees[0], amounts },
          { ...exampleForm126.employees[1], amounts: { ...amounts, allowances: 2500.6 } },
        ],
      }),
    );
    // sorted by ID: the second employee comes first
    expect(field(all[1], RECORD_20, '40ב')).toBe('000002501');
    expect(field(all[2], RECORD_20, '40ב')).toBe('000001324');
    expect(field(all[4], RECORD_40, '27')).toBe('00000003825');
  });

  it('totals the employee records in record 30', () => {
    const record = lines[3];
    expect(field(record, RECORD_30, '12')).toBe('000000399450');
    expect(field(record, RECORD_30, '13')).toBe('000000042660');
    expect(field(record, RECORD_30, '14')).toBe('000002');
    expect(field(record, RECORD_30, '20')).toBe('000000017950');
    expect(field(record, RECORD_30, '21')).toBe('000000012950');
    expect(field(record, RECORD_30, '22')).toBe('44');
    expect(field(record, RECORD_30, '23')).toBe('הקידב');
    expect(field(record, RECORD_30, '24א')).toBe(String(lines.length).padStart(6, '0'));
  });

  it('writes the summary and monthly records from the Form 102 months', () => {
    const summary = lines[4];
    expect(field(summary, RECORD_40, '11')).toBe('00000399450');
    expect(field(summary, RECORD_40, '22')).toBe('00000042660');
    expect(field(summary, RECORD_40, '24')).toBe('00000042660');
    expect(field(summary, RECORD_40, '30ב')).toBe('000000399450');
    expect(field(summary, RECORD_40, '30ד')).toBe('0000000000');
    expect(field(summary, RECORD_40, '29')).toBe('PAYROLL@EXAMPLE.COM'.padEnd(50, ' '));
    const january = lines[5];
    expect(field(january, RECORD_50, '6')).toBe('01');
    expect(field(january, RECORD_50, '7')).toBe('000001');
    expect(field(january, RECORD_50, '8')).toBe('000000018100');
    expect(field(january, RECORD_50, '9')).toBe('000000002367');
    expect(field(lines.at(-1)!, RECORD_50, '6')).toBe('12');
  });

  it('totals the monthly records as they are written, rounded one by one', () => {
    const data: Form126Data = {
      ...exampleForm126,
      months: exampleForm126.months.map(month => ({
        ...month,
        totalWages: 100.4,
        taxWithheld: 10.4,
        nationalInsuranceAndHealth: 5.4,
        employerTax: 1.4,
      })),
    };
    const all = records(generateForm126File(data));
    const ofMonths = (number: string) =>
      all
        .filter(line => line.slice(11, 13) === '50')
        .reduce((total, line) => total + Number(field(line, RECORD_50, number)), 0);
    expect(ofMonths('8')).toBe(1200);
    for (const [number, total] of [
      ['11', ofMonths('15')],
      ['12', ofMonths('14')],
      ['19', ofMonths('8')],
      ['21', ofMonths('10')],
      ['22', ofMonths('9')],
    ] as const) {
      expect(Number(field(all[4], RECORD_40, number)), number).toBe(total);
    }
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

  it('encodes to code page 862, or Windows-1255, one byte per character', () => {
    const bytes = encodeReportFile(file);
    expect(bytes.length).toBe(file.length);
    const nameEnd = 63; // record 20 field 9 ends at position 63: the first letter of the name
    expect(bytes[FORM_126_RECORD_LENGTH + nameEnd - 1]).toBe(0x89); // י
    expect([...encodeReportFile('את')]).toEqual([0x80, 0x9a]);
    expect([...encodeReportFile('את', 'windows-1255')]).toEqual([0xe0, 0xfa]);
    expect(() => encodeReportFile('€')).toThrow(/cannot be encoded/);
  });

  it('cuts a long name at its end, not at its beginning', () => {
    const data: Form126Data = {
      ...exampleForm126,
      employees: [{ ...exampleForm126.employees[0], firstName: 'אבגדהוזחטיכלמנסעפ' }],
    };
    const record = records(generateForm126File(data))[1];
    expect(field(record, RECORD_20, '10')).toBe('סנמלכיטחזוהדגבא');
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
