import { describe, expect, it } from 'vitest';
import { exampleBituachLeumiMonthly, examplePensionDeposits } from '../scripts/example-data.js';
import {
  bituachLeumiMonthlyTotals,
  generateBituachLeumiMonthlyFile,
  generatePensionDepositFile,
  PayrollFormValidationError,
  pensionDepositFileName,
  pensionDepositTotal,
  type PensionDepositEmployee,
  type PensionDepositFileData,
} from '../src/index.js';

const tagValues = (xml: string, tag: string) =>
  [...xml.matchAll(new RegExp(`<${tag}>([^<]*)</${tag}>`, 'g'))].map(match => match[1]);

function issuesOf(fn: () => unknown): string[] {
  try {
    fn();
  } catch (error) {
    if (error instanceof PayrollFormValidationError)
      return error.issues.map(issue => `${issue.path}: ${issue.message}`);
    throw error;
  }
  throw new Error('expected a PayrollFormValidationError');
}

describe('generatePensionDepositFile', () => {
  const xml = generatePensionDepositFile(examplePensionDeposits);

  it('writes a version 006 current report', () => {
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<MimshakMaasikim')).toBe(true);
    expect(tagValues(xml, 'SUG-MIMSHAK')).toEqual(['12']);
    expect(tagValues(xml, 'MISPAR-GIRSAT-XML')).toEqual(['006']);
    expect(tagValues(xml, 'TAARICH-BITZUA')).toEqual(['20260405103000']);
    expect(tagValues(xml, 'KOD-SVIVAT-AVODA')).toEqual(['1']);
    expect(tagValues(xml, 'MISPAR-HAKOVETZ')).toEqual(['202604051030005100000030001']);
    expect(tagValues(xml, 'KOD-SHOLECH')).toEqual(['5']);
  });

  it('writes one transfer per fund with its components and totals', () => {
    expect(tagValues(xml, 'KOD-MEZAHE-KUPA-H-P')).toEqual([
      '510000011000000000001234000000',
      '510000029000000000005678000000',
    ]);
    expect(tagValues(xml, 'SUG-KUPA')).toEqual(['2', '4']);
    expect(tagValues(xml, 'SUG-HAFRASHA')).toEqual(['2', '3', '1', '2', '3']);
    expect(tagValues(xml, 'SCHUM-HAFRASHA')).toEqual([
      '1200.00',
      '1300.00',
      '1666.00',
      '392.80',
      '1178.40',
    ]);
    expect(tagValues(xml, 'SCHUM-HAFKADA-KOLEL')).toEqual(['4166.00', '1571.20']);
    expect(tagValues(xml, 'SACH-HAFRASHA-BECHODESH-MASKORET')).toEqual(['4166.00', '1571.20']);
    expect(tagValues(xml, 'CHODESH-MASKORET')).toEqual(['2026-03-01', '2026-03-01']);
    expect(tagValues(xml, 'MISPAR-CHESHBON-MAASIK')).toEqual([
      '00000000000000123456',
      '00000000000000123456',
    ]);
    expect(pensionDepositTotal(examplePensionDeposits.deposits[0])).toBe(4166);
  });

  it('closes with the file totals', () => {
    expect(tagValues(xml, 'MISPAR-KUPOT-YATZRANIM-BAKOVETZ')).toEqual(['2']);
    expect(tagValues(xml, 'MISPAR-RESHUMOT')).toEqual(['5']);
    expect(tagValues(xml, 'MISPAR-AMITIM')).toEqual(['2']);
    expect(tagValues(xml, 'SACH-HAFRASHOT-BAKOVETZ')).toEqual(['5737.20']);
    expect(tagValues(xml, 'SACH-HAFKADOT-BAKOVETZ')).toEqual(['5737.20']);
  });

  it('keeps the XSD element order and writes absent nillable elements as nil', () => {
    const order = [
      'SUG-MEZAHE-OVED',
      'MISPAR-MEZAHE',
      'SHEM-PRATI',
      'SHEM-MISHPACHA',
      'TAARICH-LEIDA',
      'MISPAR-OVED-ETZEL-MAASIK',
      'SHEM-YISHUV',
      'E-MAIL',
      'MIN',
      'SEIF-ARBA-ESRE-LAOVED',
      'ChodeshMaskoretVestatusOved',
      'CHODESH-MASKORET',
      'SACHAR-MEDUVACH',
      'HAFKADA-ACHRONA',
      'PizulHafrashotOvedBeKupa',
      'SachHafrashaLeKupaBechodeshMaskoretOved',
      'SachHafrashaLeOvedBekupa',
    ];
    const employee = xml.slice(xml.indexOf('<PirteiOved>'), xml.indexOf('</PirteiOved>'));
    const positions = order.map(tag => employee.indexOf(`<${tag}`));
    expect(positions.every(position => position >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(xml).toContain('<MISPAR-OVED-ETZEL-MAASIK xsi:nil="true" />');
    expect(xml).toContain('xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"');
  });

  it('writes section 14 with the date it started or stopped to apply', () => {
    const [deposit] = examplePensionDeposits.deposits;
    const withSection14 = (
      section14: Pick<PensionDepositEmployee, 'section14' | 'section14Date'>,
    ): PensionDepositFileData => ({
      ...examplePensionDeposits,
      deposits: [{ ...deposit, employees: [{ ...deposit.employees[0], ...section14 }] }],
    });
    const written = (section14: Parameters<typeof withSection14>[0]): string[][] => {
      const file = generatePensionDepositFile(withSection14(section14));
      return [
        tagValues(file, 'SEIF-ARBA-ESRE-LAOVED'),
        tagValues(file, 'SEIF-ARBA-ESRE-TAHRIH-KNISA-LETOKEF'),
      ];
    };
    expect(written({ section14: 'from-start' })).toEqual([['1'], []]);
    expect(written({ section14: 'from-date', section14Date: '2025-09-01' })).toEqual([
      ['2'],
      ['2025-09-01'],
    ]);
    expect(written({ section14: 'not-signed' })).toEqual([['3'], []]);
    expect(written({ section14: 'no-longer', section14Date: '2025-09-01' })).toEqual([
      ['4'],
      ['2025-09-01'],
    ]);
    for (const section14 of ['from-date', 'no-longer'] as const) {
      expect(issuesOf(() => generatePensionDepositFile(withSection14({ section14 })))).toEqual([
        expect.stringContaining('deposits[0].employees[0].section14Date'),
      ]);
    }
  });

  it('escapes text', () => {
    const data: PensionDepositFileData = {
      ...examplePensionDeposits,
      employer: { ...examplePensionDeposits.employer, name: 'A & B <Ltd>' },
    };
    expect(generatePensionDepositFile(data)).toContain(
      '<SHEM-MAASIK>A &amp; B &lt;Ltd&gt;</SHEM-MAASIK>',
    );
  });

  it('names the file per Appendix ו', () => {
    expect(pensionDepositFileName(examplePensionDeposits)).toBe(
      '205000510000003EMPONG000006202604051030000001.TST',
    );
    expect(
      pensionDepositFileName({
        ...examplePensionDeposits,
        environment: 'production',
        recipient: { kind: 'clearing-house', idType: 'company', id: '510000003' },
      }),
    ).toBe('003000510000003EMPONG000006202604051030000001.DAT');
  });

  it('rejects bad codes, GUIDs and components', () => {
    const deposit = examplePensionDeposits.deposits[1];
    const employee = deposit.employees[0];
    const issues = issuesOf(() =>
      generatePensionDepositFile({
        ...examplePensionDeposits,
        deposits: [
          {
            ...deposit,
            fundCode: '123',
            recordId: 'not-a-guid',
            employees: [
              {
                ...employee,
                components: [
                  {
                    kind: 'severance',
                    amount: 10,
                    recordId: '3F2504E0-4F89-41D3-9A0C-0305E82C3399',
                  },
                  { kind: 'employee', amount: 1, recordId: '3F2504E0-4F89-41D3-9A0C-0305E82C3398' },
                  { kind: 'employee', amount: 1, recordId: 'x' },
                ],
              },
            ],
          },
        ],
      }),
    );
    expect(issues).toEqual([
      'deposits[0].fundCode: must be exactly 30 digits',
      'deposits[0].recordId: must be an upper-case GUID',
      'deposits[0].employees[0].components[0].kind: a training fund takes only employee and employer components',
      'deposits[0].employees[0].components[2].kind: employee appears twice for one salary month',
      'deposits[0].employees[0].components[2].recordId: must be an upper-case GUID',
    ]);
  });
});

describe('generateBituachLeumiMonthlyFile', () => {
  it('writes a CSV row per employee and a totals row', () => {
    const csv = generateBituachLeumiMonthlyFile(exampleBituachLeumiMonthly);
    const rows = csv.trimEnd().split('\r\n');
    expect(rows).toHaveLength(3);
    expect(rows[0].split(',').slice(0, 3)).toEqual(['חודש שכר', 'תיק ניכויים', 'מספר זהות']);
    expect(rows[1].split(',').slice(0, 5)).toEqual([
      '2026-03',
      '912345678',
      '000000018',
      'ישראלי',
      'דנה',
    ]);
    expect(rows[1]).toContain(',24199.45,7703,,1380.25,980.40,');
    expect(rows[2].startsWith('2026-03,,,"סה""כ"')).toBe(true);
    expect(bituachLeumiMonthlyTotals(exampleBituachLeumiMonthly)).toEqual({
      employees: 1,
      nationalInsuranceWages: 24_199.45,
      nationalInsurance: 1_380.25,
      healthInsurance: 980.4,
    });
  });

  it('rejects a duplicate employee and a bad month', () => {
    const employee = exampleBituachLeumiMonthly.employees[0];
    const issues = issuesOf(() =>
      generateBituachLeumiMonthlyFile({
        ...exampleBituachLeumiMonthly,
        month: '2026-13',
        employees: [employee, employee],
      }),
    );
    expect(issues).toEqual([
      'month: must be YYYY-MM',
      'employees[1].id: employee 000000018 appears twice',
    ]);
  });
});
