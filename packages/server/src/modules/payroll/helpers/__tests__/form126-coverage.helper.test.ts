import { describe, expect, it } from 'vitest';
import type { RecordedFormMonth } from '../form106-salary-records.helper.js';
import {
  describeMonths,
  form126Warnings,
  leftOutOfForm126Warning,
  missingForm126Details,
  type Form126CoverageEntry,
} from '../form126-coverage.helper.js';
import type { YearMonth } from '../month.helper.js';
import { formWorker, taxProfile } from './payroll-fixtures.js';

/** A made-up month of a salary record that Form 126 can take in full. */
function recorded(overrides: Partial<RecordedFormMonth> = {}): RecordedFormMonth {
  return {
    month: '2026-01',
    gross: 10_000,
    taxableSalary: 10_000,
    incomeTax: 500,
    nationalInsurance: 100,
    health: 350,
    nationalInsuranceEmployer: 500,
    pensionFundId: null,
    pensionWage: 10_000,
    pensionEmployee: 600,
    pensionEmployer: 650,
    severance: 833,
    trainingFundWage: 0,
    trainingFundEmployee: 0,
    trainingFundEmployer: 0,
    creditPoints: 2.25,
    creditPointsValue: 544.5,
    excess: { employerPension: 0, trainingFund: 0, severance: 0 },
    otherImputed: 0,
    oneOffPay: 0,
    ...overrides,
  };
}

function entry(overrides: Partial<Form126CoverageEntry> = {}): Form126CoverageEntry {
  return {
    worker: formWorker({ maritalStatus: 'SINGLE' }),
    payslips: [],
    recordedMonths: [recorded()],
    taxProfile: taxProfile(),
    disabilityRateOfMonth: () => 0,
    ...overrides,
  };
}

const warningsOf = (overrides: Partial<Form126CoverageEntry>, year = 2026) =>
  form126Warnings({ year, workers: [entry(overrides)] });

describe('describeMonths', () => {
  it('joins consecutive months into ranges, sorted and without duplicates', () => {
    expect(describeMonths(['2026-07', '2026-02', '2026-01', '2026-03', '2026-02'])).toBe(
      '2026-01 to 2026-03, 2026-07',
    );
    expect(describeMonths([])).toBe('');
  });
});

describe('missingForm126Details', () => {
  it('is empty for a worker with every detail of the employee record', () => {
    expect(missingForm126Details(formWorker())).toEqual([]);
  });

  it('names each detail that is missing or that the file refuses', () => {
    expect(
      missingForm126Details(
        formWorker({ nationalId: '123456789', gender: null, maritalStatus: null, birthDate: null }),
      ),
    ).toEqual(['a valid ID number', 'gender', 'marital status', 'birth date']);
    expect(
      missingForm126Details(formWorker({ firstName: null, lastName: null, name: 'Noa' })),
    ).toEqual(['last name']);
  });

  it('says which months the form leaves out and why', () => {
    const months: YearMonth[] = ['2026-01', '2026-02'];
    const warning = leftOutOfForm126Warning({
      worker: formWorker(),
      missing: ['gender', 'birth date'],
      months,
    });
    expect(warning).toContain('Noa Example is not in Form 126');
    expect(warning).toContain('2026-01 to 2026-02');
    expect(warning).toContain('gender; birth date');
  });
});

describe('form126Warnings', () => {
  it('has nothing to say when the records and the profile fill every field', () => {
    expect(warningsOf({})).toEqual([]);
  });

  it.each<[string, string, Partial<Form126CoverageEntry>]>([
    ['27', 'benefits in kind', { recordedMonths: [recorded({ otherImputed: 300 })] }],
    ['95', 'a disability insurance rate', { disabilityRateOfMonth: () => 1.5 }],
    ['95', 'no pension account on file', { disabilityRateOfMonth: () => null }],
    ['117', 'pay above the threshold', { recordedMonths: [recorded({ taxableSalary: 70_000 })] }],
    [
      '126 and 127',
      'a bonus in a month above the ceiling',
      { recordedMonths: [recorded({ taxableSalary: 55_000, oneOffPay: 20_000 })] },
    ],
    ['115', 'other income', { taxProfile: taxProfile({ hasOtherIncome: true }) }],
  ])('names field %s for %s, with the worker and the month', (field, _, overrides) => {
    const warnings = warningsOf(overrides);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(new RegExp(`^Fields? ${field} \\(`));
    expect(warnings[0]).toContain('Check: Noa Example (2026-01).');
  });

  it('names the fields a tax profile fills when there is none for the year', () => {
    const fields = warningsOf({ taxProfile: null }).map(
      warning => /^Fields? (.+?) \(/.exec(warning)?.[1],
    );
    expect(fields).toEqual(['115', '77 and 78', '122ה']);
  });

  it('names the convalescence reduction only in the years that had one', () => {
    const recordedMonths = [recorded({ month: '2025-01' })];
    expect(warningsOf({ recordedMonths }, 2025)).toEqual([
      expect.stringContaining('Fields 50 and 51ב'),
    ]);
  });

  it('names the married workers, whose spouse the file asks about', () => {
    const [warning, ...others] = warningsOf({ worker: formWorker({ maritalStatus: 'נשוי' }) });
    expect(warning).toMatch(/^Fields 19 to 21 \(.*Check: Noa Example\.$/);
    expect(others).toEqual([]);
  });

  it('names every worker of a field in one warning', () => {
    const second = entry({
      worker: formWorker({ name: 'Avi Sample', maritalStatus: 'SINGLE' }),
      recordedMonths: [
        recorded({ otherImputed: 50 }),
        recorded({ month: '2026-02', otherImputed: 50 }),
      ],
    });
    const warnings = form126Warnings({
      year: 2026,
      workers: [entry({ recordedMonths: [recorded({ otherImputed: 50 })] }), second],
    });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('Noa Example (2026-01); Avi Sample (2026-01 to 2026-02).');
  });
});
