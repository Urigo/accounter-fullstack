import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AnnualTaxData } from '../../../reports/helpers/annual-tax-data.helper.js';
import { taxIncentivesForYear } from '../../../tax-incentives/helpers/tax-incentives.helper.js';
import type { TaxIncentiveRegimeProto } from '../../../tax-incentives/types.js';
import { mapReport973ProfileRow } from '../report-973-profile.helper.js';
import {
  assembleReport973,
  buildReport973Input,
  gaapRndByYearOf,
  mapPartDCounterparty,
  partBBooksOf,
  REPORT_973_LOAD_RULES,
  sortReport973Issues,
  type Report973Data,
  type Report973PartBBooks,
  type Report973Result,
  type Report973SalaryRow,
} from '../report-973-input.helper.js';
import { PART_D_CROSSED_CELLS } from '../../domain/index.js';
import { mapCell, mapReport973Result } from '../report-973-gql.helper.js';
import type { Report973ProfileProto } from '../../types.js';

const OWNER = '00000000-0000-4000-8000-000000000001';
const YEAR = 2024;

const regime = (over: Partial<TaxIncentiveRegimeProto> = {}): TaxIncentiveRegimeProto => ({
  id: 'regime-1',
  ownerId: OWNER,
  regime: 'PREFERRED_ENTERPRISE',
  isIndustrial: true,
  developmentArea: 'AREA_A',
  areaAShare: null,
  fromYear: 2022,
  toYear: null,
  electionYear: null,
  form908FiledOn: null,
  noticeDate: null,
  taxRulingReference: null,
  approvalStatus: null,
  approvalAuthority: null,
  approvalDate: null,
  ...over,
});

const profile = (over: Partial<Report973ProfileProto> = {}): Report973ProfileProto => ({
  ...mapReport973ProfileRow(null, OWNER, YEAR),
  ...over,
});

/** One employee at 100% for every month of `year`, paid `monthly` base salary. */
const salaries = (year: number, monthly = 10_000, jobPercentage = 100): Report973SalaryRow[] =>
  Array.from({ length: 12 }, (_, index) => ({
    month: `${year}-${String(index + 1).padStart(2, '0')}`,
    job_percentage: jobPercentage,
    base_salary: monthly,
  }));

/** `regimes` stands in for `incentives`, which the tests derive from it as the loader does. */
type DataOverrides = Partial<Omit<Report973Data, 'incentives'>> & {
  regimes?: TaxIncentiveRegimeProto[];
};

const data = ({ regimes = [regime()], ...over }: DataOverrides = {}): Report973Data => ({
  year: over.year ?? YEAR,
  incentives: taxIncentivesForYear(regimes, over.year ?? YEAR),
  identity: {
    companyName: 'Example Ltd',
    fileNumber: '123456789',
    address: '1 Example St, Tel Aviv',
    assessingOffice: 'Tel Aviv 3',
    incorporationDate: '2015-03-01',
  },
  profile: profile({ regulation10: {} }),
  effectivePartEBaseline: null,
  salaryRows: [],
  vcInvestmentYear: null,
  books: { status: 'LOADED', taxableIncomeAmount: 1_000_000, specialTaxableIncomeAmount: 50_000 },
  partBBooks: { status: 'NOT_NEEDED' },
  competitiveness: { status: 'LOADED', met: true },
  assets: [],
  ...over,
});

const cell = (result: Report973Result, id: string) =>
  result.form.cells.find(found => found.id === id);
const ruleIds = (result: Report973Result) => result.issues.map(found => found.ruleId);

describe('buildReport973Input', () => {
  it('maps the identity, the area, the regimes and the profile blocks', () => {
    const input = buildReport973Input(
      data({
        regimes: [
          regime({
            developmentArea: 'DISTRIBUTED',
            areaAShare: 40,
            approvalStatus: 'RECEIVED',
            approvalAuthority: 'TAX_AUTHORITY',
          }),
        ],
        profile: profile({
          groupFigures: { groupRevenueBillions: 12 },
          competitiveEnterprise: { indirect: true, directOverride: false },
          regulation10: { applied: true },
          declaration: { signerName: 'Dana Example', signerRole: 'CFO', signedOn: '2025-03-31' },
        }),
      }),
    );
    expect(input.taxYear).toBe(YEAR);
    expect(input.regimes.map(family => family.code)).toEqual(['PFE']);
    expect(input.area).toEqual({ area: 'DISTRIBUTED', areaAShare: 40 });
    expect(input.partA.identity).toEqual({
      companyName: 'Example Ltd',
      fileNumber: '123456789',
      address: '1 Example St, Tel Aviv',
      assessingOffice: 'Tel Aviv 3',
      incorporationDate: '2015-03-01',
    });
    expect(input.partA.approval).toEqual({ status: 'RECEIVED', authority: 'TAX_AUTHORITY' });
    expect(input.partA.vcInvestmentYear).toBeNull();
    // the 901א result and the profile answers are passed as they are
    expect(input.partA.competitive).toEqual({
      direct901a: true,
      directOverride: false,
      indirect: true,
    });
    expect(input.partA.groupRevenueBillions).toBe(12);
    expect(input.partA.regulation10Applied).toBe(true);
    expect(input.declaration).toEqual({
      signerName: 'Dana Example',
      signerRole: 'CFO',
      signedOn: '2025-03-31',
    });
  });

  it('leaves everything the sources do not give unanswered', () => {
    const input = buildReport973Input(
      data({
        regimes: [],
        identity: {},
        competitiveness: { status: 'NOT_NEEDED' },
        books: { status: 'SKIPPED' },
      }),
    );
    expect(input.regimes).toEqual([]);
    expect(input.area).toEqual({ area: null, areaAShare: null });
    expect(input.partA.identity.companyName).toBeNull();
    expect(input.partA.approval).toEqual({ status: null, authority: null });
    expect(input.partA.competitive).toEqual({
      direct901a: null,
      directOverride: null,
      indirect: null,
    });
    expect(input.partA.regulation10Applied).toBeNull();
    // no books: the amounts are unknown (null), not zero
    expect(input.partF).toEqual({
      taxableIncomeAmount: null,
      specialTaxableIncomeAmount: null,
      statutoryRates: { areaA: null, other: null },
      technologyRates: { areaA: null, other: null },
      productionAttribution: null,
      marketingAttribution: null,
    });
  });

  it('reads the statutory rates of the active preferred regime by area, the special one first', () => {
    const preferred = buildReport973Input(data());
    expect(preferred.partF.statutoryRates).toEqual({ areaA: 7.5, other: 16 });
    const both = buildReport973Input(
      data({
        regimes: [regime(), regime({ id: 'regime-2', regime: 'SPECIAL_PREFERRED_ENTERPRISE' })],
      }),
    );
    expect(both.partF.statutoryRates).toEqual({ areaA: 5, other: 8 });
    // a technology regime alone has no preferred rate for row 36
    const technology = buildReport973Input(
      data({ regimes: [regime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE' })] }),
    );
    expect(technology.partF.statutoryRates).toEqual({ areaA: null, other: null });
  });

  it('builds Part E from the salaries of the two baseline years and the tax year', () => {
    const input = buildReport973Input(
      data({
        profile: profile({ groupFigures: { groupEmployees: 30, groupSalaries: 3_000_000 } }),
        // first benefit year 2022: the baseline years are 2020 and 2021
        salaryRows: [
          ...salaries(2020, 8000),
          ...salaries(2021, 9000, 50),
          ...salaries(2024, 10_000),
        ],
      }),
    );
    expect(input.partE[31]).toEqual({ baselineYear1: 1, baselineYear2: 0.5, taxYear: 1 });
    expect(input.partE[33]).toEqual({
      baselineYear1: 96_000,
      baselineYear2: 108_000,
      taxYear: 120_000,
    });
    // the group has no books: the tax year is the profile's, the baseline years are not known
    expect(input.partE[32]).toEqual({
      baselineYear1: null,
      baselineYear2: null,
      taxYear: { value: 30, source: 'INPUT' },
    });
    expect(input.partE[34]).toEqual({
      baselineYear1: null,
      baselineYear2: null,
      taxYear: { value: 3_000_000, source: 'INPUT' },
    });
  });

  it('prefers the profile baseline to the book years, and leaves a year without salaries null', () => {
    const input = buildReport973Input(
      data({
        salaryRows: [...salaries(2021), ...salaries(2024)],
        effectivePartEBaseline: {
          sourceYear: 2023,
          values: { israelEmployees: 4, groupEmployees: 9, groupSalaries: 800_000 },
        },
      }),
    );
    // 2020 has no salary records: null, not 0
    expect(input.partE[31]).toMatchObject({
      baselineYear1: null,
      baselineYear2: 1,
      baseline: { value: 4, source: 'INPUT' },
    });
    // no profile figure for the Israel salaries: the book years stand alone
    expect(input.partE[33]).not.toHaveProperty('baseline');
    expect(input.partE[32]).toMatchObject({ baseline: { value: 9, source: 'INPUT' } });
    expect(input.partE[34]).toMatchObject({ baseline: { value: 800_000, source: 'INPUT' } });
  });

  it('has no baseline years without a regime', () => {
    const input = buildReport973Input(data({ regimes: [], salaryRows: salaries(2024) }));
    expect(input.partE[31]).toEqual({ baselineYear1: null, baselineYear2: null, taxYear: 1 });
  });

  describe('Part E coverage', () => {
    /** The records of `year`'s first `months` months only, two employees each. */
    const firstMonths = (year: number, months: number): Report973SalaryRow[] =>
      salaries(year)
        .slice(0, months)
        .flatMap(row => [row, { ...row, base_salary: 7000 }]);

    it('counts the months of each year the records cover, over the same rows as the figures', () => {
      const input = buildReport973Input(
        data({ salaryRows: [...firstMonths(2020, 6), ...salaries(2021), ...firstMonths(2024, 11)] }),
      );
      // first benefit year 2022: the baseline years are 2020 and 2021
      expect(input.partECoverage).toEqual({
        baselineYear1: { year: 2020, monthsCovered: 6 },
        baselineYear2: { year: 2021, monthsCovered: 12 },
        taxYear: { year: 2024, monthsCovered: 11 },
      });
    });

    it('leaves the baseline slots out without a first benefit year', () => {
      const input = buildReport973Input(
        data({ regimes: [], salaryRows: [...salaries(2021), ...firstMonths(2024, 3)] }),
      );
      expect(input.partECoverage).toEqual({ taxYear: { year: 2024, monthsCovered: 3 } });
    });

    it('gives a year without records 0 months, not unknown', () => {
      const input = buildReport973Input(data({ salaryRows: salaries(2024) }));
      expect(input.partECoverage).toEqual({
        baselineYear1: { year: 2020, monthsCovered: 0 },
        baselineYear2: { year: 2021, monthsCovered: 0 },
        taxYear: { year: 2024, monthsCovered: 12 },
      });
    });

    it('passes no coverage when there are no salary rows', () => {
      const input = buildReport973Input(data({ salaryRows: [] }));
      expect(input).not.toHaveProperty('partECoverage');
    });

    it('warns once for a baseline year that is covered for 6 months', () => {
      const result = assembleReport973(
        data({ salaryRows: [...firstMonths(2020, 6), ...salaries(2021), ...salaries(2024)] }),
      );
      const partial = result.issues.filter(found => found.ruleId === '973.partE.partialYear');
      expect(partial).toHaveLength(1);
      expect(partial[0]).toMatchObject({ severity: 'WARNING', part: 'E' });
      expect(partial[0]?.message).toContain('2020');
    });

    it('does not warn for full years, for a year without records, or without salary rows', () => {
      const none = (salaryRows: Report973SalaryRow[]) =>
        ruleIds(assembleReport973(data({ salaryRows }))).filter(
          id => id === '973.partE.partialYear',
        );
      expect(none([...salaries(2020), ...salaries(2021), ...salaries(2024)])).toEqual([]);
      expect(none(salaries(2024))).toEqual([]);
      expect(none([])).toEqual([]);
    });

    describe('worker kinds', () => {
      const worker = (
        employeeId: string,
        year: number,
        over: Partial<Report973SalaryRow> = {},
      ): Report973SalaryRow[] =>
        salaries(year).map(row => ({ ...row, employee_id: employeeId, ...over }));
      const employee = (employeeId: string, year: number) =>
        worker(employeeId, year, { employment_type: 'ISRAELI_EMPLOYEE' });
      const consultant = (employeeId: string, year: number) =>
        worker(employeeId, year, { employment_type: 'CONSULTANT' });

      it('counts Israeli employees only in rows 31 and 33', () => {
        const input = buildReport973Input(
          data({
            salaryRows: [
              ...employee('a', 2024),
              ...consultant('b', 2024),
              ...worker('c', 2024, { employment_type: 'FOREIGN_CONTRACTOR' }),
            ],
          }),
        );
        expect(input.partE[31].taxYear).toBe(1);
        expect(input.partE[33].taxYear).toBe(120_000);
      });

      it('counts a row with no worker record as an Israeli employee, and reports it', () => {
        const input = buildReport973Input(
          data({ salaryRows: [...employee('a', 2024), ...worker('legacy', 2024, { employment_type: null })] }),
        );
        expect(input.partE[31].taxYear).toBe(2);
        expect(input.partECoverage?.taxYear).toMatchObject({
          monthsCovered: 12,
          excluded: { rows: 0, workers: 0, unclassifiedWorkers: 1 },
        });
      });

      it('passes the excluded rows and distinct workers of each year slot', () => {
        const input = buildReport973Input(
          data({
            salaryRows: [
              ...employee('a', 2020),
              ...consultant('b', 2020),
              ...consultant('c', 2020),
              ...employee('a', 2021),
              ...employee('a', 2024),
              ...consultant('b', 2024),
            ],
          }),
        );
        expect(input.partECoverage).toEqual({
          baselineYear1: { year: 2020, monthsCovered: 12, excluded: { rows: 24, workers: 2 } },
          baselineYear2: { year: 2021, monthsCovered: 12 },
          taxYear: { year: 2024, monthsCovered: 12, excluded: { rows: 12, workers: 1 } },
        });
      });

      it('computes coverage from the counted rows only', () => {
        const input = buildReport973Input(
          data({
            salaryRows: [...employee('a', 2024).slice(0, 5), ...consultant('b', 2024)],
          }),
        );
        expect(input.partECoverage?.taxYear).toMatchObject({ year: 2024, monthsCovered: 5 });
        const partial = assembleReport973(
          data({ salaryRows: [...employee('a', 2024).slice(0, 5), ...consultant('b', 2024)] }),
        ).issues.filter(found => found.ruleId === '973.partE.partialYear');
        expect(partial).toHaveLength(1);
        expect(partial[0]?.message).toContain('5 of 12 months of 2024');
      });

      it('counts distinct controlling shareholders among the counted rows', () => {
        const input = buildReport973Input(
          data({
            salaryRows: [
              ...worker('a', 2024, { employment_type: 'ISRAELI_EMPLOYEE', controlling_shareholder: true }),
              ...worker('b', 2024, { employment_type: 'ISRAELI_EMPLOYEE', controlling_shareholder: false }),
              // an excluded shareholder is not counted
              ...worker('c', 2024, { employment_type: 'CONSULTANT', controlling_shareholder: true }),
            ],
          }),
        );
        expect(input.partECoverage?.taxYear).toMatchObject({ controllingShareholders: 1 });
      });

      it('raises the warning and the information through the whole report', () => {
        const result = assembleReport973(
          data({
            salaryRows: [
              ...worker('a', 2024, { employment_type: 'ISRAELI_EMPLOYEE', controlling_shareholder: true }),
              ...consultant('b', 2024),
            ],
          }),
        );
        const excluded = result.issues.find(found => found.ruleId === '973.partE.workersExcluded');
        expect(excluded).toMatchObject({ severity: 'WARNING', part: 'E' });
        expect(excluded?.message).toContain('12 salary rows of 1 worker');
        const info = result.issues.find(
          found => found.ruleId === '973.partE.controllingShareholdersIncluded',
        );
        expect(info).toMatchObject({ severity: 'INFO', part: 'E' });
      });

      it('stays silent when the profile baseline supersedes the baseline years', () => {
        const result = assembleReport973(
          data({
            salaryRows: [...employee('a', 2020), ...consultant('b', 2020), ...employee('a', 2024)],
            effectivePartEBaseline: {
              sourceYear: 2023,
              values: { israelEmployees: 4, israelSalaries: 500_000 },
            },
          }),
        );
        const found = result.issues.filter(issue => issue.ruleId === '973.partE.workersExcluded');
        expect(found).toEqual([]);
      });
    });

    it('does not warn for a baseline year the profile baseline supersedes', () => {
      const result = assembleReport973(
        data({
          salaryRows: [...firstMonths(2020, 6), ...salaries(2021), ...salaries(2024)],
          effectivePartEBaseline: {
            sourceYear: 2023,
            values: { israelEmployees: 4, israelSalaries: 500_000 },
          },
        }),
      );
      expect(ruleIds(result)).not.toContain('973.partE.partialYear');
    });
  });

  it('turns the profile cell overrides into domain overrides', () => {
    const input = buildReport973Input(
      data({
        profile: profile({
          cellOverrides: [
            { cellId: 'F.r36.c7_5', value: 900_000 },
            { cellId: 'A.assessingOffice', value: 'Haifa' },
          ],
        }),
      }),
    );
    expect(input.overrides).toEqual({ 'F.r36.c7_5': 900_000, 'A.assessingOffice': 'Haifa' });
  });
});

// ---------------------------------------------------------------------------------------------
// Part B (invented figures)
// ---------------------------------------------------------------------------------------------

const PTE_REGIME = regime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE' });

/** Salary rows of one worker, every month of `year`, with the worker's R&D flag. */
const workerSalaries = (
  year: number,
  worker: string,
  rndEmployee: boolean | null,
  jobPercentage = 100,
): Report973SalaryRow[] =>
  salaries(year, 10_000, jobPercentage).map(row => ({
    ...row,
    employee_id: worker,
    employment_type: 'ISRAELI_EMPLOYEE',
    rnd_employee: rndEmployee,
  }));

const YEARS = [2020, 2021, 2022, 2023, 2024];

const RD_SALARY: Report973PartBBooks['salary'] = { inRd: 'ALL', source: 'LEDGER' };
const NON_RD_SALARY: Report973PartBBooks['salary'] = { inRd: 'NONE', source: 'LEDGER' };

/** A Part B books outcome whose P&L has the given revenue and R&D by year (`null`: not covered). */
const booksWith = (
  figures: Record<number, { revenue: number; rdExpenses: number } | null>,
  salary: Report973PartBBooks['salary'],
  workerNames: Record<string, string> = {},
): Report973Data['partBBooks'] => ({
  status: 'LOADED',
  books: { years: figures, salary, workerNames },
});

const fullBooks = (
  salary: Report973PartBBooks['salary'] = NON_RD_SALARY,
  workerNames: Record<string, string> = {},
) =>
  booksWith(
    Object.fromEntries(
      YEARS.map((year, index) => [
        year,
        { revenue: 1_000_000 * (index + 1), rdExpenses: 100_000 * (index + 1) },
      ]),
    ),
    salary,
    workerNames,
  );

const techData = (over: DataOverrides = {}) =>
  data({
    regimes: [PTE_REGIME],
    competitiveness: { status: 'NOT_NEEDED' },
    partBBooks: fullBooks(),
    ...over,
  });

describe('buildPartBInput', () => {
  const partB = (over: DataOverrides = {}) => {
    const built = buildReport973Input(techData(over)).partB;
    if (!built) {
      throw new Error('no Part B input');
    }
    return built;
  };

  it('is not built for a company without a technological regime', () => {
    expect(buildReport973Input(data()).partB).toBeNull();
  });

  it('takes revenue and R&D of Y-4 to Y from the books, and the first year of activity from the identity', () => {
    const input = partB();
    expect(input.years[2020]).toMatchObject({ revenue: 1_000_000, rdExpenses: 100_000 });
    expect(input.years[2024]).toMatchObject({ revenue: 5_000_000, rdExpenses: 500_000 });
    expect(input.firstActivityYear).toBe(2015);
    expect(partB({ identity: {} }).firstActivityYear).toBeNull();
  });

  it('leaves a year the books do not cover null, never 0', () => {
    const input = partB({
      partBBooks: booksWith(
        {
          2020: null,
          2021: null,
          2022: { revenue: 0, rdExpenses: 0 },
          2023: { revenue: 10, rdExpenses: 1 },
          2024: { revenue: 20, rdExpenses: 2 },
        },
        null,
      ),
    });
    expect(input.years[2020]).toMatchObject({ revenue: null, rdExpenses: null });
    // a covered year with nothing in it is a real 0
    expect(input.years[2022]).toMatchObject({ revenue: 0, rdExpenses: 0 });
  });

  it('has no revenue or R&D when Part B books could not be read', () => {
    const input = partB({
      partBBooks: { status: 'FAILED', reason: 'x' },
      salaryRows: workerSalaries(2024, 'w1', true),
    });
    expect(input.years[2024]).toMatchObject({ revenue: null, rdExpenses: null });
    expect(input.salaryInRd).toBeNull();
    // the payroll still gives the headcount and the flagged R&D employees
    expect(input.years[2024]?.headcount).toBe(1);
    expect(input.rdEmployees).toBe(1);
  });

  it('does not depend on the tax computation: skipped or failed books leave Part B whole', () => {
    for (const books of [
      { status: 'SKIPPED' } as const,
      { status: 'FAILED', reason: 'x' } as const,
    ]) {
      const input = partB({ books });
      expect(input.years[2024]).toMatchObject({ revenue: 5_000_000, rdExpenses: 500_000 });
      expect(input.salaryInRd).toBe(false);
    }
  });

  it('takes the weighted headcount of the Israeli employees of each year, null without records', () => {
    const input = partB({
      salaryRows: [
        ...workerSalaries(2022, 'w1', null),
        ...workerSalaries(2022, 'w2', null, 50),
        ...workerSalaries(2024, 'w1', null),
        // a consultant is not counted, like in Part E row 31
        ...workerSalaries(2024, 'c1', null).map(row => ({ ...row, employment_type: 'CONSULTANT' })),
      ],
    });
    expect(input.years[2022]?.headcount).toBeCloseTo(1.5);
    expect(input.years[2024]?.headcount).toBe(1);
    expect(input.years[2021]?.headcount).toBeNull();
    expect(input.years[2023]?.headcount).toBeNull();
  });

  it('uses the same headcount as Part E row 31', () => {
    const rows = [...workerSalaries(2022, 'w1', null), ...workerSalaries(2024, 'w1', true)];
    const result = assembleReport973(techData({ salaryRows: rows }));
    expect(cell(result, 'E.r31.year')?.value).toBe(1);
    expect(cell(result, 'B.r13.year')?.value).toBe(1);
  });

  it('counts the weighted headcount of the flagged workers as the R&D employees', () => {
    const input = partB({
      salaryRows: [
        ...workerSalaries(2024, 'w1', true),
        ...workerSalaries(2024, 'w2', true, 50),
        ...workerSalaries(2024, 'w3', false),
        // a worker whose flag is not stated next to stated ones is not an R&D employee
        ...workerSalaries(2024, 'w4', null),
      ],
    });
    expect(input.years[2024]?.headcount).toBeCloseTo(3.5);
    expect(input.rdEmployees).toBeCloseTo(1.5);
    expect(input.rdEmployeesBasis).toBe('FLAGGED');
  });

  it('counts 0 R&D employees when workers state the flag and none is R&D', () => {
    const input = partB({ salaryRows: workerSalaries(2024, 'w1', false) });
    expect(input.rdEmployees).toBe(0);
    expect(input.rdEmployeesBasis).toBe('FLAGGED');
  });

  it('reads the flags of the workers of the tax year only', () => {
    // a flag is a property of the worker: w1 is flagged in the rows of 2023, w2 (of 2024) is not
    // stated, and no worker of 2024 states it, so 2024 is derived from the salary booking
    const input = partB({
      salaryRows: [...workerSalaries(2023, 'w1', true), ...workerSalaries(2024, 'w2', null)],
      partBBooks: fullBooks(RD_SALARY),
    });
    expect(input.rdEmployeesBasis).toBe('ALL_SALARY_IN_RD');
    expect(input.rdEmployeesUnflagged).toBeUndefined();
  });

  it('counts every employee as R&D when no flag is stated and the salary is booked to R&D', () => {
    const input = partB({
      salaryRows: [...workerSalaries(2024, 'w1', null), ...workerSalaries(2024, 'w2', null, 50)],
      partBBooks: fullBooks(RD_SALARY),
    });
    expect(input.salaryInRd).toBe(true);
    expect(input.rdEmployees).toBeCloseTo(1.5);
    expect(input.rdEmployeesBasis).toBe('ALL_SALARY_IN_RD');
  });

  it('cannot tell the R&D employees when no flag is stated and the salary is not wholly R&D', () => {
    const cases = [
      [NON_RD_SALARY, false, 'LEDGER'],
      [{ inRd: 'NONE', source: 'SETTING' } as const, false, 'SETTING'],
      [{ inRd: 'PARTIAL', source: 'LEDGER' } as const, null, 'MIXED'],
      [null, null, undefined],
    ] as const;
    for (const [salary, salaryInRd, salaryBasis] of cases) {
      const input = partB({
        salaryRows: workerSalaries(2024, 'w1', null),
        partBBooks: fullBooks(salary),
      });
      expect(input.salaryInRd).toBe(salaryInRd);
      expect(input.salaryBasis).toBe(salaryBasis);
      expect(input.rdEmployees).toBeNull();
      expect(input.rdEmployeesBasis).toBe('UNSTATED');
    }
  });

  it('does not derive from a split salary, and does not take it as all R&D', () => {
    const input = partB({
      salaryRows: workerSalaries(2024, 'w1', null),
      partBBooks: fullBooks({ inRd: 'PARTIAL', source: 'LEDGER' }),
    });
    expect(input.salaryInRd).toBeNull();
    expect(input.rdEmployeesBasis).toBe('UNSTATED');
  });

  it('passes on the source of an all-R&D salary, ledger or setting', () => {
    for (const source of ['LEDGER', 'SETTING'] as const) {
      const input = partB({
        salaryRows: workerSalaries(2024, 'w1', null),
        partBBooks: fullBooks({ inRd: 'ALL', source }),
      });
      expect(input.salaryBasis).toBe(source);
      expect(input.rdEmployeesBasis).toBe('ALL_SALARY_IN_RD');
    }
  });

  it('names the workers whose flag is not stated next to stated ones', () => {
    const input = partB({
      salaryRows: [
        ...workerSalaries(2024, 'w1', true),
        ...workerSalaries(2024, 'w2', null),
        ...workerSalaries(2024, 'w3', null),
      ],
      partBBooks: fullBooks(NON_RD_SALARY, { w2: 'Dana Example', w1: 'Ron Example' }),
    });
    expect(input.rdEmployeesBasis).toBe('FLAGGED');
    // w3 has no known name: counted, not named
    expect(input.rdEmployeesUnflagged).toEqual({ workers: 2, names: ['Dana Example'] });
  });

  it('does not report a worker whose only row is a settlement-only payslip', () => {
    const settlementOnly = workerSalaries(2024, 'w3', null).map(row => ({
      ...row,
      base_salary: 0,
    }));
    const input = partB({
      salaryRows: [...workerSalaries(2024, 'w1', true), ...settlementOnly],
    });
    expect(input.rdEmployeesBasis).toBe('FLAGGED');
    expect(input.rdEmployeesUnflagged).toBeUndefined();
  });

  it('reports no unstated workers when every worker states the flag', () => {
    const input = partB({
      salaryRows: [...workerSalaries(2024, 'w1', true), ...workerSalaries(2024, 'w2', false)],
    });
    expect(input.rdEmployeesUnflagged).toBeUndefined();
  });

  it('marks a year of incorporation after 1 January, and a year with fewer than 12 salary months', () => {
    const input = partB({
      identity: { incorporationDate: '2022-06-15' },
      salaryRows: [
        ...workerSalaries(2022, 'w1', null).slice(5),
        ...workerSalaries(2023, 'w1', null),
        ...workerSalaries(2024, 'w1', null).slice(0, 11),
      ],
    });
    expect(input.years[2022]?.partial).toEqual({ incorporatedOn: '2022-06-15', salaryMonths: 7 });
    expect(input.years[2023]?.partial).toBeUndefined();
    // not the year the payroll starts in: a short year there is not "part of a year"
    expect(input.years[2024]?.partial).toBeUndefined();
    // no salary records at all is a missing year, not a partial one
    expect(input.years[2021]?.partial).toBeUndefined();
  });

  it('does not mark a year-round company that hired in March after its first payroll year', () => {
    const input = partB({
      identity: { incorporationDate: '2015-03-01' },
      salaryRows: [
        ...workerSalaries(2022, 'w1', null),
        ...workerSalaries(2023, 'w1', null),
        ...workerSalaries(2024, 'w1', null).slice(2),
      ],
    });
    expect(input.years[2022]?.partial).toBeUndefined();
    expect(input.years[2024]?.partial).toBeUndefined();
    // but the year the payroll starts in is marked
    const started = partB({
      identity: { incorporationDate: '2015-03-01' },
      salaryRows: workerSalaries(2024, 'w1', null).slice(2),
    });
    expect(started.years[2024]?.partial).toEqual({ salaryMonths: 10 });
  });

  it('does not mark a company incorporated on 1 January', () => {
    const input = partB({
      identity: { incorporationDate: '2022-01-01' },
      salaryRows: workerSalaries(2022, 'w1', null),
    });
    expect(input.years[2022]?.partial).toBeUndefined();
  });

  it('leaves the R&D employees to the missing-year warning when the tax year has no salaries', () => {
    const input = partB({ salaryRows: workerSalaries(2023, 'w1', true) });
    expect(input.rdEmployees).toBeNull();
    expect(input.rdEmployeesBasis).toBeUndefined();
  });
});

describe('partBBooksOf', () => {
  const ENTITIES = new Map(
    [
      ['revenue', 800, 'tax_category'],
      ['rd', 930, 'tax_category'],
      ['rd2', 925, 'tax_category'],
      ['admin', 940, 'tax_category'],
      ['salaryRd', 930, 'tax_category'],
      ['salaryAdmin', 940, 'tax_category'],
      ['pension', 940, 'tax_category'],
      ['fee', 992, 'tax_category'],
      ['exchange', 990, 'tax_category'],
      ['bank', 100, 'business'],
      ['worker', 100, 'business'],
      // a business that happens to carry an expense sort code is still not a tax category
      ['supplier', 930, 'business'],
    ].map(([id, sortCode, type]) => [
      id,
      { id, sort_code: sortCode, type, name: `name of ${id}` },
    ]),
  );
  const record = (
    invoiceDate: string,
    credit: string,
    debit: string,
    amount: number,
    chargeId = 'c-other',
  ) =>
    ({
      charge_id: chargeId,
      invoice_date: invoiceDate,
      credit_entity1: credit,
      credit_local_amount1: String(amount),
      debit_entity1: debit,
      debit_local_amount1: String(amount),
    }) as never;

  const ledgerOf = (ledgerRecords: never[]) => {
    const financialEntitiesById = ENTITIES as unknown as AnnualTaxData['financialEntitiesById'];
    const ledgerByYear: AnnualTaxData['ledgerByYear'] = new Map();
    for (const found of ledgerRecords as { invoice_date: string }[]) {
      const ledgerYear = Number(found.invoice_date.slice(0, 4));
      ledgerByYear.set(ledgerYear, [...(ledgerByYear.get(ledgerYear) ?? []), found as never]);
    }
    return { ledgerRecords, ledgerByYear, financialEntitiesById };
  };

  describe('gaapRndByYearOf', () => {
    it("gives the profit and loss report's R&D line per year as a positive expense", () => {
      const ledger = ledgerOf([
        record('2022-12-31', 'bank', 'rd', 100),
        record('2023-02-01', 'bank', 'rd2', 40),
        record('2023-03-01', 'rd', 'bank', 10),
        // not R&D: revenue and an administrative expense
        record('2023-04-01', 'revenue', 'bank', 500),
        record('2023-05-01', 'bank', 'admin', 70),
        // a year outside the ones asked for
        record('2021-01-01', 'bank', 'rd', 5),
      ]);
      expect(gaapRndByYearOf(ledger, [2022, 2023, 2024])).toEqual({ 2022: 100, 2023: 30, 2024: 0 });
    });
  });

  const SALARIES = {
    salaryExpensesTaxCategoryId: 'salaryAdmin',
    zkufotExpensesTaxCategoryId: null,
    socialSecurityExpensesTaxCategoryId: null,
    trainingFundExpensesTaxCategoryId: null,
    pensionExpensesTaxCategoryId: 'pension',
    compensationFundExpensesTaxCategoryId: null,
    recoveryReserveExpensesTaxCategoryId: null,
  };
  const GENERAL = {
    exchangeRateTaxCategoryId: 'exchange',
    feeTaxCategoryId: 'fee',
    generalFeeTaxCategoryId: 'fee',
  };
  const options = (over: Partial<Parameters<typeof partBBooksOf>[2]> = {}) => ({
    initialAccounterYear: null,
    salaries: SALARIES,
    generalTaxCategories: GENERAL,
    salaryRows: [] as Report973SalaryRow[],
    ...over,
  });

  it('takes revenue and R&D of each year from the P&L, with R&D as a positive amount', () => {
    const books = partBBooksOf(
      ledgerOf([
        record('2020-03-01', 'revenue', 'bank', 1_000),
        record('2020-04-01', 'bank', 'rd', 300),
        record('2024-03-01', 'revenue', 'bank', 5_000),
        record('2024-04-01', 'bank', 'rd', 700),
        // management expenses are not R&D
        record('2024-05-01', 'bank', 'admin', 900),
      ] as never[]),
      2024,
      options(),
    );
    expect(books.years[2020]).toEqual({ revenue: 1_000, rdExpenses: 300 });
    expect(books.years[2024]).toEqual({ revenue: 5_000, rdExpenses: 700 });
  });

  it('starts coverage at the initial accounter year, not at the first ledger record', () => {
    // an opening-balance charge sits in the year before the initial accounter year
    const books = partBBooksOf(
      ledgerOf([
        record('2021-12-31', 'bank', 'bank', 50),
        record('2022-03-01', 'revenue', 'bank', 1_000),
      ] as never[]),
      2024,
      options({ initialAccounterYear: 2022 }),
    );
    expect(books.years[2020]).toBeNull();
    expect(books.years[2021]).toBeNull();
    expect(books.years[2022]).toEqual({ revenue: 1_000, rdExpenses: 0 });
    // covered, with nothing in it: a real 0
    expect(books.years[2023]).toEqual({ revenue: 0, rdExpenses: 0 });
    expect(books.years[2024]).toEqual({ revenue: 0, rdExpenses: 0 });
  });

  it('covers the initial accounter year even when it has no records, and years before it never', () => {
    const books = partBBooksOf(ledgerOf([]), 2024, options({ initialAccounterYear: 2023 }));
    expect(books.years[2022]).toBeNull();
    expect(books.years[2023]).toEqual({ revenue: 0, rdExpenses: 0 });
    expect(books.years[2024]).toEqual({ revenue: 0, rdExpenses: 0 });
  });

  it('without an initial accounter year, starts at the first year with a profit-and-loss record', () => {
    const books = partBBooksOf(
      ledgerOf([
        // balance-sheet only: an opening balance is not the start of the books
        record('2021-12-31', 'bank', 'bank', 50),
        record('2022-03-01', 'revenue', 'bank', 1_000),
      ] as never[]),
      2024,
      options(),
    );
    expect(books.years[2020]).toBeNull();
    expect(books.years[2021]).toBeNull();
    expect(books.years[2022]).toEqual({ revenue: 1_000, rdExpenses: 0 });
    expect(books.years[2023]).toEqual({ revenue: 0, rdExpenses: 0 });
  });

  it('covers no year with neither an initial accounter year nor a profit-and-loss record', () => {
    for (const records of [[], [record('2021-03-01', 'bank', 'bank', 50)]]) {
      const books = partBBooksOf(ledgerOf(records as never[]), 2024, options());
      expect(Object.values(books.years).every(found => found === null)).toBe(true);
    }
  });

  describe('how the salary is booked', () => {
    const rows = (...chargeIds: (string | null)[]): Report973SalaryRow[] =>
      chargeIds.map((charge_id, index) => ({
        month: `2024-${String(index + 1).padStart(2, '0')}`,
        employee_id: 'worker',
        charge_id,
      }));
    const salaryOf = (records: unknown[], salaryRows: Report973SalaryRow[], over = {}) =>
      partBBooksOf(ledgerOf(records as never[]), 2024, options({ salaryRows, ...over })).salary;

    it('is ALL when every gross-salary line of the salary charges is under R&D sort codes', () => {
      const salary = salaryOf(
        [
          record('2024-01-31', 'worker', 'salaryRd', 100, 'c1'),
          record('2024-02-29', 'worker', 'rd2', 100, 'c2'),
          // the employer contribution is its own category and is left out
          record('2024-01-31', 'worker', 'pension', 10, 'c1'),
          // another charge is not a salary charge
          record('2024-03-31', 'bank', 'admin', 500, 'c-other'),
        ],
        rows('c1', 'c2'),
      );
      expect(salary).toEqual({ inRd: 'ALL', source: 'LEDGER' });
    });

    it('is NONE when no line is, whatever the setting says today', () => {
      // the setting points at an R&D category, but the year was booked elsewhere
      const salary = salaryOf(
        [record('2024-01-31', 'worker', 'salaryAdmin', 100, 'c1')],
        rows('c1'),
        { salaries: { ...SALARIES, salaryExpensesTaxCategoryId: 'salaryRd' } },
      );
      expect(salary).toEqual({ inRd: 'NONE', source: 'LEDGER' });
    });

    it('is PARTIAL when the lines are split between R&D and other sort codes', () => {
      const salary = salaryOf(
        [
          record('2024-01-31', 'worker', 'salaryRd', 100, 'c1'),
          record('2024-02-29', 'worker', 'salaryAdmin', 100, 'c2'),
        ],
        rows('c1', 'c2'),
      );
      expect(salary).toEqual({ inRd: 'PARTIAL', source: 'LEDGER' });
    });

    it('counts only debits to tax categories with an operating expense sort code', () => {
      // an unknown entity and a business with an R&D sort code are not salary lines: no line at
      // all, so the setting stands in
      const salary = salaryOf(
        [
          record('2024-01-31', 'bank', 'unknown', 100, 'c1'),
          record('2024-01-31', 'bank', 'supplier', 100, 'c1'),
        ],
        rows('c1'),
      );
      expect(salary).toEqual({ inRd: 'NONE', source: 'SETTING' });
    });

    // one real salary charge: the gross-salary line, the employer contribution, the payments to the
    // worker and the fund (debits of businesses, credit the bank), a fee and an exchange-rate line
    const realCharge = (grossCategory: string, chargeId = 'c1') => [
      record('2024-01-31', 'worker', grossCategory, 100, chargeId),
      record('2024-01-31', 'worker', 'pension', 10, chargeId),
      record('2024-01-31', 'bank', 'worker', 70, chargeId),
      record('2024-01-31', 'bank', 'bank', 10, chargeId),
      record('2024-01-31', 'bank', 'fee', 1, chargeId),
      record('2024-01-31', 'bank', 'exchange', 2, chargeId),
    ];

    it('stays ALL for a realistic charge booked to an R&D category', () => {
      expect(salaryOf(realCharge('salaryRd'), rows('c1'))).toEqual({
        inRd: 'ALL',
        source: 'LEDGER',
      });
    });

    it('stays NONE for a realistic charge booked to a G&A category', () => {
      expect(salaryOf(realCharge('salaryAdmin'), rows('c1'))).toEqual({
        inRd: 'NONE',
        source: 'LEDGER',
      });
    });

    it('stays ALL when a negative correction hits the same R&D category', () => {
      const salary = salaryOf(
        [...realCharge('salaryRd'), record('2024-02-29', 'worker', 'salaryRd', -50, 'c1')],
        rows('c1'),
      );
      expect(salary).toEqual({ inRd: 'ALL', source: 'LEDGER' });
    });

    it('cannot say when the admin context could not be read', () => {
      const records = realCharge('salaryRd');
      expect(salaryOf(records, rows('c1'), { salaries: null })).toBeNull();
      expect(salaryOf(records, rows('c1'), { generalTaxCategories: null })).toBeNull();
    });

    it('reads only the salary charges of the tax year', () => {
      const salary = salaryOf(
        [
          record('2023-01-31', 'worker', 'salaryRd', 100, 'c-2023'),
          record('2024-01-31', 'worker', 'salaryAdmin', 100, 'c1'),
        ],
        [
          { month: '2023-01', charge_id: 'c-2023' },
          { month: '2024-01', charge_id: 'c1' },
        ],
      );
      expect(salary).toEqual({ inRd: 'NONE', source: 'LEDGER' });
    });

    it('falls back to the salary expense category of the settings without a ledger', () => {
      expect(salaryOf([], rows('c1'))).toEqual({ inRd: 'NONE', source: 'SETTING' });
      expect(salaryOf([], rows(null))).toEqual({ inRd: 'NONE', source: 'SETTING' });
      expect(
        salaryOf([], rows('c1'), { salaries: { ...SALARIES, salaryExpensesTaxCategoryId: 'salaryRd' } }),
      ).toEqual({ inRd: 'ALL', source: 'SETTING' });
    });

    it('cannot say when there is no ledger and no usable setting', () => {
      expect(salaryOf([], rows('c1'), { salaries: null })).toBeNull();
      expect(
        salaryOf([], rows('c1'), { salaries: { ...SALARIES, salaryExpensesTaxCategoryId: null } }),
      ).toBeNull();
      expect(
        salaryOf([], rows('c1'), {
          salaries: { ...SALARIES, salaryExpensesTaxCategoryId: 'nonexistent' },
        }),
      ).toBeNull();
    });
  });

  it('names the workers of the salary rows that the books know', () => {
    const books = partBBooksOf(
      ledgerOf([]),
      2024,
      options({
        salaryRows: [
          { month: '2024-01', employee_id: 'worker' },
          { month: '2024-01', employee_id: 'stranger' },
        ],
      }),
    );
    expect(books.workerNames).toEqual({ worker: 'name of worker' });
  });
});

describe('Part B in the report', () => {
  const ids = (result: Report973Result) => ruleIds(result);

  it('builds the part with its cells and eligibility for a technological enterprise', () => {
    const result = assembleReport973(techData({ salaryRows: workerSalaries(2024, 'w1', true) }));
    expect(result.form.applicableParts.parts.B).toBe('AVAILABLE');
    expect(cell(result, 'B.r10.yMinus4')?.value).toBe(1_000_000);
    expect(cell(result, 'B.r11.yMinus1')?.value).toBe(400_000);
    expect(cell(result, 'B.r14.year')?.value).toBe(1);
    expect(result.form.partB?.eligibility.status).toBeDefined();
  });

  it('is not built for a preferred enterprise', () => {
    const result = assembleReport973(data());
    expect(result.form.parts.B).toEqual([]);
    expect(result.form.partB).toBeNull();
  });

  it('informs when every employee is counted as R&D, and does not warn about a mismatch', () => {
    const result = assembleReport973(
      techData({ salaryRows: workerSalaries(2024, 'w1', null), partBBooks: fullBooks(RD_SALARY) }),
    );
    expect(ids(result)).toContain('973.partB.rdEmployeesDerived');
    expect(ids(result)).not.toContain('973.partB.rdSalaryMismatch');
    expect(cell(result, 'B.r14.year')?.value).toBe(1);
  });

  it('warns once when the R&D employees cannot be told', () => {
    const result = assembleReport973(techData({ salaryRows: workerSalaries(2024, 'w1', null) }));
    expect(ids(result).filter(id => id === '973.partB.rdEmployeesUnstated')).toHaveLength(1);
    expect(cell(result, 'B.r14.year')?.value).toBeNull();
  });

  it('warns about R&D employees when the salary is not booked to R&D', () => {
    const result = assembleReport973(techData({ salaryRows: workerSalaries(2024, 'w1', true) }));
    expect(ids(result)).toContain('973.partB.rdSalaryMismatch');
  });

  it('warns when the whole salary is booked to R&D but a worker is flagged as not R&D', () => {
    const result = assembleReport973(
      techData({
        salaryRows: [...workerSalaries(2024, 'w1', true), ...workerSalaries(2024, 'w2', false)],
        partBBooks: fullBooks(RD_SALARY),
      }),
    );
    expect(ids(result)).toContain('973.partB.rdSalaryMismatch');
  });

  it('warns about workers whose flag is not stated next to stated ones, naming them', () => {
    const result = assembleReport973(
      techData({
        salaryRows: [...workerSalaries(2024, 'w1', true), ...workerSalaries(2024, 'w2', null)],
        partBBooks: fullBooks(NON_RD_SALARY, { w2: 'Dana Example' }),
      }),
    );
    const found = result.issues.filter(issue => issue.ruleId === '973.partB.rdEmployeesPartlyStated');
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toContain('Dana Example');
    expect(found[0]!.severity).toBe('WARNING');
  });

  it('says a split salary expense cannot be read as R&D, and does not judge it', () => {
    const result = assembleReport973(
      techData({
        salaryRows: workerSalaries(2024, 'w1', null),
        partBBooks: fullBooks({ inRd: 'PARTIAL', source: 'LEDGER' }),
      }),
    );
    expect(ids(result)).toContain('973.partB.rdEmployeesUnstated');
    expect(ids(result)).not.toContain('973.partB.rdSalaryMismatch');
    expect(cell(result, 'B.r14.year')?.value).toBeNull();
  });

  it('informs about a year that may cover only part of the year', () => {
    const result = assembleReport973(
      techData({
        identity: { incorporationDate: '2022-06-15' },
        salaryRows: workerSalaries(2022, 'w1', null).slice(5),
      }),
    );
    const found = result.issues.filter(issue => issue.ruleId === '973.partB.partialYear');
    expect(found).toHaveLength(1);
    expect(found[0]!.severity).toBe('INFO');
    expect(found[0]!.message).toContain('2022');
  });

  it('keeps Part B whole when the tax computation was skipped or failed', () => {
    for (const books of [
      { status: 'SKIPPED' } as const,
      { status: 'FAILED', reason: 'x' } as const,
    ]) {
      const result = assembleReport973(techData({ books }));
      expect(cell(result, 'B.r10.yMinus4')?.value).toBe(1_000_000);
      expect(ids(result)).not.toContain('973.partB.booksFailed');
      expect(cell(result, 'B.r11.yMinus1')?.value).toBe(400_000);
    }
  });

  it('reports Part B books that could not be read, once, with blank cells', () => {
    const result = assembleReport973(
      techData({ partBBooks: { status: 'FAILED', reason: 'the ledger could not be read' } }),
    );
    const found = result.issues.filter(issue => issue.ruleId === '973.partB.booksFailed');
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ severity: 'WARNING', part: 'B' });
    expect(found[0]!.message).toContain('the ledger could not be read');
    expect(cell(result, 'B.r10.yMinus4')?.value).toBeNull();
  });

  it('leaves the cells of uncovered years blank with a missing-year warning', () => {
    const result = assembleReport973(
      techData({
        partBBooks: booksWith({ 2020: null, 2021: null, 2022: null, 2023: null, 2024: null }, null),
      }),
    );
    expect(cell(result, 'B.r10.yMinus4')?.value).toBeNull();
    expect(ids(result)).toContain('973.partB.missingYear');
  });

  it('feeds field 4 of the admin business into the eligibility facts', () => {
    const result = assembleReport973(techData({ vcInvestmentYear: 2021 }));
    expect(result.form.partB?.eligibility.tests.VENTURE_CAPITAL.status).toBe('HOLDS');
    const without = assembleReport973(techData());
    expect(without.form.partB?.eligibility.tests.VENTURE_CAPITAL.status).toBe('FAILS');
  });

  it('maps Part B to GraphQL: the grid, every open cell and the eligibility tests', () => {
    const result = assembleReport973(techData({ salaryRows: workerSalaries(2024, 'w1', true) }));
    const report = mapReport973Result(result, { ownerId: OWNER, year: YEAR });
    const partB = report.partB!;
    expect(partB.rows.map(row => row.row)).toEqual([10, 11, 12, 13, 14, 15, 16, 17]);
    expect(partB.rows.find(row => row.row === 11)?.formColumns).toEqual([
      'Y_MINUS_4',
      'Y_MINUS_3',
      'Y_MINUS_2',
      'Y_MINUS_1',
      'AVG',
    ]);
    expect(partB.rows.find(row => row.row === 10)?.cellIds).toEqual([
      'B.r10.yMinus4',
      'B.r10.yMinus3',
      'B.r10.yMinus2',
      'B.r10.yMinus1',
      'B.r10.year',
      'B.r10.avg',
    ]);
    // every listed cell id is a cell of the part
    const cellIds = new Set(partB.cells.map(found => found.cellId));
    expect(partB.rows.flatMap(row => row.cellIds).every(id => cellIds.has(id))).toBe(true);
    expect(partB.columns.map(column => column.year)).toEqual([2020, 2021, 2022, 2023, 2024, null]);
    expect(partB.cells).toHaveLength(
      partB.rows.reduce((total, row) => total + row.formColumns.length, 0),
    );
    expect(partB.cells.every(found => found.part === 'B')).toBe(true);
    expect(partB.eligibility.tests.map(test => test.test)).toEqual([
      'RD_RATIO',
      'RD_EMPLOYEES',
      'VENTURE_CAPITAL',
      'REVENUE_GROWTH',
      'HEADCOUNT_GROWTH',
      'INNOVATION_AUTHORITY_APPROVAL',
    ]);
    expect(new Set([partB.id, ...partB.cells.map(found => found.id)]).size).toBe(
      partB.cells.length + 1,
    );
  });

  it('maps no Part B for a company without a technological regime', () => {
    const report = mapReport973Result(assembleReport973(data()), { ownerId: OWNER, year: YEAR });
    expect(report.partB).toBeNull();
  });
});

describe('assembleReport973', () => {
  it('fills a preferred enterprise in Area A: row 36 at 7.5%, row 38 at the corporate rate', () => {
    const result = assembleReport973(data({ salaryRows: salaries(2024) }));
    expect(result.required).toBe(true);
    expect(result.regimeCodes).toEqual(['PFE']);
    expect(result.form.version).toBe('2021-10');
    expect(cell(result, 'F.r36.c7_5')).toMatchObject({ value: 1_000_000, source: 'COMPUTED' });
    expect(cell(result, 'F.r38.corp')).toMatchObject({ value: 50_000 });
    expect(result.form.partF?.grandTotal).toBe(1_050_000);
    expect(result.reconciliation).toMatchObject({ expected: 1_050_000, withinTolerance: true });
    // field 2 ticks Area A only; field 5 is the 901א answer
    expect(cell(result, 'A.f2.areaA')?.value).toBe('☑');
    expect(cell(result, 'A.f2.other')?.value).toBe('☐');
    expect(cell(result, 'A.f5.direct')?.value).toBe('☑');
    expect(ruleIds(result)).toContain('973.partF.defaultAssumesAllPreferred');
    expect(result.issues.every(found => found.severity !== 'ERROR')).toBe(true);
  });

  it('splits a distributed preferred enterprise by its Area A share', () => {
    const result = assembleReport973(
      data({ regimes: [regime({ developmentArea: 'DISTRIBUTED', areaAShare: 40 })] }),
    );
    expect(cell(result, 'F.r36.c7_5')?.value).toBe(400_000);
    expect(cell(result, 'F.r36.c16')?.value).toBe(600_000);
    expect(cell(result, 'A.f2.areaA')?.value).toBe('☑');
    expect(cell(result, 'A.f2.other')?.value).toBe('☑');
    expect(result.reconciliation?.withinTolerance).toBe(true);
  });

  it('computes a technological enterprise: no nexus ratio without Part D, so no row 35', () => {
    const result = assembleReport973(
      data({
        regimes: [regime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE' })],
        competitiveness: { status: 'NOT_NEEDED' },
      }),
    );
    expect(result.required).toBe(true);
    expect(result.regimeCodes).toEqual(['PTE']);
    expect(ruleIds(result)).toContain('973.partF.noNexusRatio');
    expect(cell(result, 'F.r35.c7_5')?.value ?? null).toBeNull();
    expect(result.form.applicableParts.parts.B).toBe('AVAILABLE');
    expect(result.form.applicableParts.partFRows[35]).toBe('AVAILABLE');
    // the 901א test is a preferred-enterprise question: it is not loaded for a PTE
    expect(cell(result, 'A.f5.direct')?.value).toBe('☐');
  });

  it('builds Part C from the assets active in the year for a technological enterprise', () => {
    const asset = {
      id: 'asset-1',
      kind: 'SOFTWARE' as const,
      description: 'Example platform',
      developmentStartDate: '2019-06-01',
      fromYear: 2022,
      toYear: null,
      productGroup: null,
      openingQualifyingRd: 0,
      openingTotalRd: 0,
      openingAsOfYear: null,
    };
    const technology = [regime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE' })];
    const result = assembleReport973(
      data({
        regimes: technology,
        competitiveness: { status: 'NOT_NEEDED' },
        assets: [asset, { ...asset, id: 'asset-2', fromYear: 2018, toYear: 2020 }],
      }),
    );
    expect(cell(result, 'C.f18.software')?.value).toBe('☑');
    expect(cell(result, 'C.f18.software.description')?.value).toBe('Example platform');
    expect(result.form.activeAssets.map(found => found.id)).toEqual(['asset-1']);
    expect(ruleIds(result).filter(id => id.startsWith('973.partC.'))).toEqual([]);

    const none = assembleReport973(
      data({ regimes: technology, competitiveness: { status: 'NOT_NEEDED' } }),
    );
    expect(ruleIds(none)).toContain('973.partC.noAsset');
  });

  it('reports a failed asset load as an issue, not as "no asset"', () => {
    const result = assembleReport973(
      data({
        regimes: [regime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE' })],
        competitiveness: { status: 'NOT_NEEDED' },
        assetsLoad: { status: 'FAILED', reason: 'see the server log' },
      }),
    );
    expect(ruleIds(result)).toContain('973.assets.unavailable');
    expect(ruleIds(result)).not.toContain('973.partC.noAsset');
    expect(
      result.issues.find(found => found.ruleId === '973.assets.unavailable'),
    ).toMatchObject({ severity: 'WARNING', part: 'C' });
  });

  describe('Part F technological default', () => {
    const asset = {
      id: 'asset-1',
      kind: 'SOFTWARE' as const,
      description: 'Example platform',
      developmentStartDate: '2022-01-01',
      fromYear: 2022,
      toYear: null,
      productGroup: null,
      openingQualifyingRd: 0,
      openingTotalRd: 0,
      openingAsOfYear: null,
    };
    // 2 of 5 R&D shekels qualify: ratio = min(1, 1.3 × 400 / 1000) = 52%
    const line = (amount: number, counterpartyId: string | null) => ({
      chargeId: `charge-${amount}`,
      taxCategoryId: 'tc-dev',
      taxCategoryName: 'Development',
      sortCode: 920,
      counterpartyId,
      date: '2023-05-01',
      amount,
    });
    const loaded = {
      status: 'LOADED' as const,
      lines: [line(400, null), line(600, 'related-abroad')],
      counterparties: [
        {
          id: 'related-abroad',
          name: 'Example Parent Inc',
          country: 'USA',
          relation: 'PARENT' as const,
          rndRole: null,
        },
      ],
      gaapRndByYear: { 2022: 0, 2023: 1000, 2024: 0 },
      foreignDevelopmentTaxCategoryId: null,
    } satisfies Report973Data['partD'];
    const technologyData = (over: DataOverrides = {}) =>
      data({
        regimes: [regime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE' })],
        competitiveness: { status: 'NOT_NEEDED' },
        assets: [asset],
        partD: loaded,
        ...over,
      });

    it('passes the technological rates and this year profile attributions to the domain', () => {
      const plain = buildReport973Input(
        technologyData({
          profile: profile({
            partFInputs: { productionAttribution: 200_000, marketingAttribution: 50_000 },
          }),
        }),
      );
      expect(plain.partF).toMatchObject({
        technologyRates: { areaA: 7.5, other: 12 },
        productionAttribution: 200_000,
        marketingAttribution: 50_000,
      });
      const special = buildReport973Input(
        technologyData({
          regimes: [
            regime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE' }),
            regime({ id: 'regime-2', regime: 'SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE' }),
          ],
        }),
      );
      expect(special.partF.technologyRates).toEqual({ areaA: 6, other: 6 });
      expect(special.partF).toMatchObject({ productionAttribution: null, marketingAttribution: null });
    });

    it('places row 35 by the nexus ratio of Part D, and the rest in row 38', () => {
      const result = assembleReport973(technologyData());
      // taxable income 1,000,000 × the ratio of Part D
      const ratio = result.form.partD?.nexusRatio ?? Number.NaN;
      expect(ratio).toBeCloseTo(0.52, 6);
      expect(cell(result, 'F.r35.c7_5')?.value).toBe(Math.round(1_000_000 * ratio));
      expect(cell(result, 'F.r38.corp')?.value).toBe(
        1_000_000 - Math.round(1_000_000 * ratio) + 50_000,
      );
      expect(ruleIds(result)).toContain('973.partF.technologyDefaultPlaced');
      expect(ruleIds(result)).not.toContain('973.partF.noNexusRatio');
      expect(result.reconciliation).toMatchObject({ skipped: false, withinTolerance: true });
    });

    it('subtracts the production and marketing attributions before the ratio', () => {
      const result = assembleReport973(
        technologyData({
          profile: profile({
            partFInputs: { productionAttribution: 200_000, marketingAttribution: 50_000 },
          }),
        }),
      );
      expect(cell(result, 'F.r36.corp')?.value).toBe(200_000);
      expect(cell(result, 'F.r37.corp')?.value).toBe(50_000);
      expect(cell(result, 'F.r35.c7_5')?.value).toBe(Math.round(750_000 * 0.52));
      expect(result.form.partF?.grandTotal).toBe(1_050_000);
      expect(result.reconciliation).toMatchObject({ skipped: false, withinTolerance: true });
    });

    it('follows an override of the Part D ratio (row 27)', () => {
      const result = assembleReport973(
        technologyData({
          profile: profile({ cellOverrides: [{ cellId: 'D.r27.total', value: 80 }] }),
        }),
      );
      expect(cell(result, 'F.r35.c7_5')?.value).toBe(800_000);
      expect(cell(result, 'F.r38.corp')?.value).toBe(250_000);
      expect(result.reconciliation).toMatchObject({ skipped: false, withinTolerance: true });
    });

    it('has no row 35 without a nexus ratio, keeps P and warns, skipping the reconciliation', () => {
      const result = assembleReport973(
        technologyData({
          partD: { status: 'NOT_NEEDED' },
          profile: profile({ partFInputs: { productionAttribution: 200_000 } }),
        }),
      );
      expect(cell(result, 'F.r35.c7_5')?.value ?? null).toBeNull();
      expect(cell(result, 'F.r36.corp')?.value).toBe(200_000);
      expect(cell(result, 'F.r38.corp')?.value).toBe(50_000);
      expect(ruleIds(result)).toEqual(
        expect.arrayContaining(['973.partF.noNexusRatio', '973.partF.reconciliationSkipped']),
      );
      expect(ruleIds(result)).not.toContain('973.partF.totalMismatch');
    });

    it('places no default in a loss year', () => {
      const result = assembleReport973(
        technologyData({
          books: { status: 'LOADED', taxableIncomeAmount: -90_000, specialTaxableIncomeAmount: 50_000 },
        }),
      );
      expect(cell(result, 'F.r35.c7_5')?.value ?? null).toBeNull();
      expect(cell(result, 'F.r38.corp')?.value).toBe(50_000);
      expect(ruleIds(result)).toContain('973.partF.lossYear');
    });
  });

  describe('Part D', () => {
    const technology = [regime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE' })];
    const asset = {
      id: 'asset-1',
      kind: 'SOFTWARE' as const,
      description: 'Example platform',
      developmentStartDate: '2022-01-01',
      fromYear: 2022,
      toYear: null,
      productGroup: null,
      openingQualifyingRd: 0,
      openingTotalRd: 0,
      openingAsOfYear: null,
    };
    const line = {
      chargeId: 'charge-1',
      taxCategoryId: 'tc-dev',
      taxCategoryName: 'Development',
      sortCode: 920,
      counterpartyId: null,
      date: '2023-05-01',
      amount: 1000,
    };
    const loaded = (lines = [line]) =>
      ({
        status: 'LOADED' as const,
        lines,
        counterparties: [],
        gaapRndByYear: { 2022: 0, 2023: 1000, 2024: 0 },
        foreignDevelopmentTaxCategoryId: null,
      }) satisfies Report973Data['partD'];
    const base = () => ({
      regimes: technology,
      competitiveness: { status: 'NOT_NEEDED' } as const,
      assets: [asset],
    });

    it('computes the nexus ratio from the loaded lines', () => {
      const result = assembleReport973(data({ ...base(), partD: loaded() }));
      expect(result.form.partD).toMatchObject({ qualifyingRd: 1000, totalRd: 1000, nexusRatio: 1 });
      expect(ruleIds(result).filter(id => id.startsWith('973.partD.'))).not.toContain(
        '973.partD.notComputed',
      );
    });

    it('hands the profile settings, acquisitions and overrides to Part D', () => {
      const CATEGORY = '00000000-0000-4000-8000-0000000000d1';
      const input = buildReport973Input(
        data({
          ...base(),
          partD: loaded(),
          profile: profile({
            partDInputs: {
              unrelatedAbroadQualifying: false,
              knowledgeAcquisitions: [
                { amount: 500, year: 2023, location: 'ISRAEL', qualifying: true },
              ],
            },
            rndClassificationOverrides: [
              { chargeId: 'charge-1', taxCategoryId: CATEGORY, row: 22 },
              { chargeId: 'charge-2', taxCategoryId: CATEGORY, row: 30 },
            ],
          }),
        }),
      );
      expect(input.partD).toMatchObject({
        unrelatedAbroadQualifying: false,
        knowledgeAcquisitions: [{ amount: 500 }],
        classificationOverrides: [{ chargeId: 'charge-1', taxCategoryId: CATEGORY, row: 22 }],
      });
      expect(input.partD?.lines).toHaveLength(1);
    });

    it('reads the cumulative Part D profile, and the foreign tax category of the admin context', () => {
      const input = buildReport973Input(
        data({
          ...base(),
          partD: { ...loaded(), foreignDevelopmentTaxCategoryId: 'tc-foreign' },
          // the tax year's own profile has nothing: the cumulative one decides
          partDProfile: {
            partDInputs: {
              unrelatedAbroadQualifying: false,
              knowledgeAcquisitions: [
                { amount: 70, year: 2023, location: 'ABROAD', qualifying: false },
              ],
              toolsInIsraelTaxCategoryIds: ['tc-tools'],
            },
            unrelatedAbroadQualifyingYear: 2023,
            knowledgeAcquisitionsYear: 2023,
            toolsInIsraelTaxCategoryIdsYear: 2023,
            rndClassificationOverrides: [
              { chargeId: 'charge-9', taxCategoryId: 'tc-dev', qualifying: false, year: 2023 },
            ],
          },
        }),
      );
      expect(input.partD).toMatchObject({
        foreignDevelopmentTaxCategoryId: 'tc-foreign',
        unrelatedAbroadQualifying: false,
        toolsInIsraelTaxCategoryIds: ['tc-tools'],
        knowledgeAcquisitions: [{ amount: 70, year: 2023 }],
        classificationOverrides: [{ chargeId: 'charge-9', year: 2023 }],
      });
    });

    it('leaves out a stored acquisition that has no year', () => {
      const input = buildReport973Input(
        data({
          ...base(),
          partD: loaded(),
          profile: profile({
            partDInputs: {
              knowledgeAcquisitions: [
                { amount: 1, location: 'ISRAEL', qualifying: true } as never,
                { amount: 2, year: 2023, location: 'ISRAEL', qualifying: true },
              ],
            },
          }),
        }),
      );
      expect(input.partD?.knowledgeAcquisitions).toHaveLength(1);
    });

    it('does not compute Part D without the lines, and says why only when they failed', () => {
      const skipped = assembleReport973(data({ ...base(), partD: { status: 'NOT_NEEDED' } }));
      expect(skipped.form.partD).toMatchObject({ nexusRatio: null });
      expect(ruleIds(skipped)).toContain('973.partD.notComputed');
      expect(ruleIds(skipped)).not.toContain('973.partD.unavailable');

      const failed = assembleReport973(
        data({ ...base(), partD: { status: 'FAILED', reason: 'see the server log' } }),
      );
      expect(ruleIds(failed)).toContain('973.partD.unavailable');
      expect(failed.issues.find(found => found.ruleId === '973.partD.unavailable')).toMatchObject({
        severity: 'WARNING',
        part: 'D',
      });
    });

    it('raises nothing more about Part D when the assets could not be read', () => {
      const result = assembleReport973(
        data({
          ...base(),
          assets: [],
          assetsLoad: { status: 'FAILED', reason: 'see the server log' },
          partD: loaded(),
        }),
      );
      expect(ruleIds(result)).toContain('973.assets.unavailable');
      expect(ruleIds(result)).not.toContain('973.partD.notComputed');
      expect(ruleIds(result)).not.toContain('973.partC.noAsset');
    });

    it('has no Part D for a preferred enterprise', () => {
      const result = assembleReport973(data({ partD: { status: 'NOT_NEEDED' } }));
      expect(result.form.parts.D).toEqual([]);
      expect(ruleIds(result).filter(id => id.startsWith('973.partD.'))).toEqual([]);
    });

    it('maps a business to what Part D reads of it', () => {
      expect(
        mapPartDCounterparty({
          id: 'b1',
          name: 'Acme Labs Ltd',
          rnd_role: 'SUBCONTRACTOR',
          related_party_relation: 'SISTER_COMPANY',
          country: 'USA',
        }),
      ).toEqual({
        id: 'b1',
        name: 'Acme Labs Ltd',
        rndRole: 'SUBCONTRACTOR',
        relation: 'SISTER_COMPANY',
        country: 'USA',
      });
    });
  });

  it('gives a preferred enterprise no Part C cells and no Part C issue', () => {
    const result = assembleReport973(data());
    expect(result.form.parts.C).toEqual([]);
    expect(ruleIds(result).filter(id => id.startsWith('973.partC.'))).toEqual([]);
  });

  it('is not required without a form 973 regime, but still builds the form', () => {
    const result = assembleReport973(
      data({ regimes: [regime({ regime: 'APPROVED_ENTERPRISE' })] }),
    );
    expect(result.required).toBe(false);
    expect(result.regimeCodes).toEqual([]);
    expect(ruleIds(result)).toContain('973.regime.noneActive');
    expect(result.form.cells.length).toBeGreaterThan(0);
  });

  it('takes the venture capital year from the admin business, from that tax year on', () => {
    const recorded = (vcInvestmentYear: number | null, year = YEAR) =>
      buildReport973Input(data({ vcInvestmentYear, year })).partA.vcInvestmentYear;
    expect(recorded(null)).toBeNull();
    expect(recorded(2019)).toBe(2019);
    expect(recorded(YEAR)).toBe(YEAR);
    // the investment was not made yet in an earlier tax year
    expect(recorded(2019, 2018)).toBeNull();
    const result = assembleReport973(data({ vcInvestmentYear: 2019 }));
    expect(cell(result, 'A.f4.status')?.value).toBe('כן');
    expect(cell(result, 'A.f4.year')).toMatchObject({ value: 2019, source: 'COMPUTED' });
  });

  it('lets a cell override of field 4 take precedence over the admin business', () => {
    expect(buildReport973Input(data()).partA.vcInvestmentYear).toBeNull();
    const withOverride = data({
      vcInvestmentYear: 2015,
      profile: profile({ cellOverrides: [{ cellId: 'A.f4.year', value: 2019 }] }),
    });
    expect(buildReport973Input(withOverride).partA.vcInvestmentYear).toBe(2019);
    const result = assembleReport973(withOverride);
    expect(cell(result, 'A.f4.status')?.value).toBe('כן');
    expect(cell(result, 'A.f4.year')).toMatchObject({ value: 2019, source: 'OVERRIDE' });
  });

  it('skips the reconciliation, with an INFO issue, when the row 36 default is withheld', () => {
    const result = assembleReport973(
      data({
        books: { status: 'LOADED', taxableIncomeAmount: -200_000, specialTaxableIncomeAmount: 0 },
      }),
    );
    expect(result.reconciliation?.skipped).toBe(true);
    expect(ruleIds(result)).toContain('973.partF.reconciliationSkipped');
    expect(ruleIds(result)).not.toContain('973.partF.totalMismatch');
  });

  it('places no row 36 default in a loss year', () => {
    const result = assembleReport973(
      data({
        books: { status: 'LOADED', taxableIncomeAmount: -200_000, specialTaxableIncomeAmount: 0 },
      }),
    );
    expect(ruleIds(result)).toContain('973.partF.lossYear');
    expect(cell(result, 'F.r36.c7_5')?.value ?? null).toBeNull();
  });

  it('falls back to the profile baseline when the books have no salaries for the baseline years', () => {
    const result = assembleReport973(
      data({
        salaryRows: salaries(2024),
        effectivePartEBaseline: {
          sourceYear: 2023,
          values: { israelEmployees: 0.5, israelSalaries: 60_000, groupEmployees: 2, groupSalaries: 90_000 },
        },
        profile: profile({ groupFigures: { groupEmployees: 3, groupSalaries: 150_000 } }),
      }),
    );
    expect(cell(result, 'E.r31.baseline')).toMatchObject({ value: 0.5, source: 'INPUT' });
    expect(cell(result, 'E.r31.year')).toMatchObject({ value: 1, source: 'COMPUTED' });
    expect(cell(result, 'E.r31.changeAmount')?.value).toBe(0.5);
    expect(cell(result, 'E.r31.changeRate')?.value).toBe(100);
    expect(cell(result, 'E.r33.baseline')?.value).toBe(60_000);
    expect(cell(result, 'E.r33.changeAmount')?.value).toBe(60_000);
    expect(ruleIds(result)).not.toContain('973.partE.valueMissing');
  });

  it('warns about a Part E input no source gives', () => {
    const result = assembleReport973(data({ salaryRows: salaries(2024) }));
    expect(ruleIds(result)).toContain('973.partE.valueMissing');
    expect(cell(result, 'E.r31.baseline')?.value ?? null).toBeNull();
  });

  it('applies the profile overrides and keeps the computed value', () => {
    const result = assembleReport973(
      data({
        profile: profile({
          cellOverrides: [
            { cellId: 'F.r36.c7_5', value: 900_000 },
            { cellId: 'F.r38.corp', value: 150_000 },
            { cellId: 'A.assessingOffice', value: 'Haifa' },
            { cellId: 'A.nothere', value: 1 },
          ],
        }),
      }),
    );
    expect(cell(result, 'F.r36.c7_5')).toMatchObject({
      value: 900_000,
      source: 'OVERRIDE',
      computedValue: 1_000_000,
    });
    expect(cell(result, 'A.assessingOffice')).toMatchObject({ value: 'Haifa', source: 'OVERRIDE' });
    expect(ruleIds(result)).toContain('973.override.unknownCell');
    expect(result.reconciliation).toMatchObject({ difference: 0, withinTolerance: true });
  });

  it('reports that the books were skipped, without a reconciliation', () => {
    const result = assembleReport973(
      data({ books: { status: 'SKIPPED' } }),
    );
    expect(result.books).toBe('SKIPPED');
    expect(result.reconciliation).toBeNull();
    expect(result.issues.find(found => found.ruleId === '973.books.skipped')).toMatchObject({
      severity: 'WARNING',
      part: 'F',
    });
    // the report does not invent a total mismatch of its own
    expect(ruleIds(result)).not.toContain('973.partF.totalMismatch');
    expect(ruleIds(result)).not.toContain('973.partF.reconciliationSkipped');
    // no books, so no row 36 default
    expect(cell(result, 'F.r36.c7_5')?.value ?? null).toBeNull();
  });

  it('does not compare an override of row 36 with books it never read', () => {
    const result = assembleReport973(
      data({
        books: { status: 'SKIPPED' },
        profile: profile({ cellOverrides: [{ cellId: 'F.r36.c7_5', value: 900_000 }] }),
      }),
    );
    expect(result.reconciliation).toBeNull();
    expect(ruleIds(result)).not.toContain('973.partF.totalMismatch');
    expect(ruleIds(result)).not.toContain('973.partF.reconciliationSkipped');
    expect(cell(result, 'F.r36.c7_5')).toMatchObject({ value: 900_000, source: 'OVERRIDE' });
  });

  it('adds no reconciliation-skipped note for a technology regime without books', () => {
    const result = assembleReport973(
      data({
        regimes: [regime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE' })],
        books: { status: 'SKIPPED' },
      }),
    );
    expect(ruleIds(result).filter(id => id.startsWith('973.partF.'))).toEqual([]);
    expect(result.reconciliation).toBeNull();
  });

  it('reports a failed tax computation and a failed competitiveness test', () => {
    const result = assembleReport973(
      data({
        books: { status: 'FAILED', reason: 'No tax rate for year 2024' },
        competitiveness: { status: 'FAILED', reason: 'see the server log' },
      }),
    );
    expect(result.books).toBe('FAILED');
    expect(ruleIds(result)).toEqual(
      expect.arrayContaining(['973.books.failed', '973.competitiveness.unavailable']),
    );
    expect(result.issues.find(found => found.ruleId === '973.books.failed')?.message).toContain(
      'No tax rate for year 2024',
    );
  });

  it('lists errors before warnings before information', () => {
    const result = assembleReport973(
      data({
        regimes: [regime({ developmentArea: 'DISTRIBUTED', areaAShare: 40 })],
        books: { status: 'FAILED', reason: 'x' },
        profile: profile({
          cellOverrides: [{ cellId: 'F.r35.c7_5', value: 10 }],
        }),
      }),
    );
    const order = result.issues.map(found => found.severity);
    expect(order).toEqual([...order].toSorted((a, b) => 'EWI'.indexOf(a[0]!) - 'EWI'.indexOf(b[0]!)));
    expect(order).toContain('ERROR');
  });

  it('has no cells and an error for a year without a layout', () => {
    const result = assembleReport973(data({ year: 2010 }));
    expect(result.form.version).toBeNull();
    expect(result.form.cells).toEqual([]);
    expect(result.reconciliation).toBeNull();
    expect(ruleIds(result)).toContain('973.version.unknownYear');
  });
});

describe('sortReport973Issues', () => {
  it('is stable within a severity', () => {
    const issues = [
      { severity: 'INFO' as const, id: 1 },
      { severity: 'WARNING' as const, id: 2 },
      { severity: 'ERROR' as const, id: 3 },
      { severity: 'WARNING' as const, id: 4 },
    ];
    expect(sortReport973Issues(issues).map(found => found.id)).toEqual([3, 2, 4, 1]);
  });
});

describe('mapReport973Result', () => {
  const mapped = () => mapReport973Result(assembleReport973(data({ salaryRows: salaries(2024) })), { ownerId: OWNER, year: YEAR });

  it('derives every ID from the owner and the year', () => {
    const report = mapped();
    expect(report.id).toBe(`form-973:${OWNER}:${YEAR}`);
    expect(report.partA[0]).toMatchObject({
      id: `form-973:${OWNER}:${YEAR}:cell:A.taxYear`,
      cellId: 'A.taxYear',
    });
    const ids = [
      ...report.partA,
      ...report.partE.cells,
      ...report.partF.cells,
      ...report.declaration,
    ].map(found => found.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('carries the layout label, kind, options and footnote of a cell', () => {
    // an explicit "no approval" answer prints "לא"
    const answered = mapReport973Result(
      assembleReport973(
        data({ regimes: [regime({ approvalStatus: 'NONE' })], salaryRows: salaries(2024) }),
      ),
      { ownerId: OWNER, year: YEAR },
    );
    expect(answered.partA.find(found => found.cellId === 'A.f3.status')).toMatchObject({
      part: 'A',
      footnote: 3,
      kind: 'CHOICE',
      options: ['כן', 'הוגשה בקשה', 'לא'],
      textValue: 'לא',
      numberValue: null,
      source: 'COMPUTED',
    });
    // an unknown approval status is left blank, never printed as "לא", and warned about
    const report = mapped();
    const approval = report.partA.find(found => found.cellId === 'A.f3.status');
    expect(approval).toMatchObject({
      part: 'A',
      footnote: 3,
      kind: 'CHOICE',
      options: ['כן', 'הוגשה בקשה', 'לא'],
      textValue: null,
      numberValue: null,
    });
    expect(report.issues).toContainEqual(
      expect.objectContaining({ ruleId: '973.partA.approvalUnanswered', severity: 'WARNING' }),
    );
    const preferred = report.partF.cells.find(found => found.cellId === 'F.r36.c7_5');
    expect(preferred).toMatchObject({
      part: 'F',
      kind: 'NUMBER',
      numberValue: 1_000_000,
      textValue: null,
      computedNumberValue: 1_000_000,
    });
    expect(preferred?.label).toContain('7.5%');
  });

  it('maps the header, Part E rows, Part F totals and the reconciliation', () => {
    const report = mapped();
    expect(report.header).toMatchObject({
      companyName: 'Example Ltd',
      fileNumber: '123456789',
      incorporationDate: '01/03/2015',
    });
    expect(report.partE.rows.map(found => found.row)).toEqual([31, 32, 33, 34]);
    expect(report.partE.rows[0]).toMatchObject({ label: 'מספר עובדים בישראל', year: 1 });
    expect(report.partF.totals.find(found => found.column === 'C7_5')).toMatchObject({
      amount: 1_000_000,
      label: '7.5%',
    });
    expect(report.partF.totals.find(found => found.column === 'CORP')?.amount).toBe(50_000);
    expect(report.partF.grandTotal).toBe(1_050_000);
    expect(report.reconciliation).toMatchObject({
      booksTotal: 1_050_000,
      formTotal: 1_050_000,
      difference: 0,
      withinTolerance: true,
      skipped: false,
    });
    expect(report.booksStatus).toBe('LOADED');
    expect(report.applicableParts.find(found => found.part === 'B')?.status).toBe('NOT_APPLICABLE');
    expect(report.partFRows.find(found => found.row === 36)?.status).toBe('AVAILABLE');
  });

  it('maps Part D: cells, ratio, crossed cells and the classification with ids', () => {
    const mapped = mapReport973Result(
      assembleReport973(
        data({
          regimes: [regime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE' })],
          competitiveness: { status: 'NOT_NEEDED' },
          assets: [
            {
              id: 'asset-1',
              kind: 'SOFTWARE',
              description: 'Example platform',
              developmentStartDate: '2022-01-01',
              fromYear: 2022,
              toYear: null,
              productGroup: null,
              openingQualifyingRd: 0,
              openingTotalRd: 0,
              openingAsOfYear: null,
            },
          ],
          partD: {
            status: 'LOADED',
            lines: [
              {
                chargeId: 'charge-1',
                taxCategoryId: 'tc-dev',
                taxCategoryName: 'Development',
                sortCode: 920,
                counterpartyId: null,
                date: '2023-05-01',
                amount: 1000,
              },
            ],
            counterparties: [],
            gaapRndByYear: { 2022: 0, 2023: 1000, 2024: 0 },
            foreignDevelopmentTaxCategoryId: null,
          },
        }),
      ),
      { ownerId: OWNER, year: YEAR },
    );
    expect(mapped.partD.id).toBe(`form-973:${OWNER}:${YEAR}:part-d`);
    expect(mapped.partD.nexusRatio).toBe(1);
    expect(mapped.partD.crossedCellIds).toEqual(PART_D_CROSSED_CELLS);
    expect(mapped.partD.crossedCellIds).toContain('D.r27.israel');
    expect(mapped.partD.cells.find(found => found.cellId === 'D.r20.totalQualifying')).toMatchObject({
      numberValue: 1000,
    });
    expect(mapped.partD.classification).toMatchObject([
      { row: 20, location: 'ISRAEL', qualifying: true, source: 'DEFAULT', chargeIds: ['charge-1'] },
    ]);
    expect(mapped.partD.classification[0]?.id).toContain(`form-973:${OWNER}:${YEAR}:part-d-row:`);

    const preferred = mapReport973Result(assembleReport973(data()), { ownerId: OWNER, year: YEAR });
    expect(preferred.partD).toMatchObject({ cells: [], crossedCellIds: [], nexusRatio: null });
  });

  it('maps Part C: its cells and the active assets, with the owner', () => {
    const technology = mapReport973Result(
      assembleReport973(
        data({
          regimes: [regime({ regime: 'SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE' })],
          competitiveness: { status: 'NOT_NEEDED' },
          assets: [
            {
              id: 'asset-1',
              kind: 'PATENT',
              description: 'Example patent',
              developmentStartDate: '2019-06-01',
              fromYear: 2022,
              toYear: null,
              productGroup: 'Platform',
              openingQualifyingRd: 100,
              openingTotalRd: 150,
              openingAsOfYear: 2021,
            },
          ],
        }),
      ),
      { ownerId: OWNER, year: YEAR },
    );
    expect(technology.partC.id).toBe(`form-973:${OWNER}:${YEAR}:part-c`);
    expect(technology.partC.cells.map(found => found.cellId)).toHaveLength(8);
    expect(technology.partC.cells.find(found => found.cellId === 'C.f18.patent')).toMatchObject({
      part: 'C',
      kind: 'CHECKBOX',
      footnote: 18,
      textValue: '☑',
      source: 'COMPUTED',
    });
    expect(
      technology.partC.cells.find(found => found.cellId === 'C.f18.patent.description'),
    ).toMatchObject({ kind: 'TEXT', textValue: 'Platform: Example patent' });
    expect(technology.partC.activeAssets).toEqual([
      expect.objectContaining({
        id: 'asset-1',
        ownerId: OWNER,
        kind: 'PATENT',
        developmentStartDate: '2019-06-01',
        productGroup: 'Platform',
        openingQualifyingRd: 100,
        openingTotalRd: 150,
        openingAsOfYear: 2021,
      }),
    ]);
    expect(technology.applicableParts.find(found => found.part === 'C')?.status).toBe('AVAILABLE');

    const preferred = mapped();
    expect(preferred.partC).toMatchObject({ cells: [], activeAssets: [] });
    expect(preferred.applicableParts.find(found => found.part === 'C')?.status).toBe(
      'NOT_APPLICABLE',
    );
  });

  it('keys an issue by its rule, its path and its place among the same ones', () => {
    const report = mapped();
    const ids = report.issues.map(found => found.id);
    expect(new Set(ids).size).toBe(ids.length);
    const first = report.issues[0]!;
    expect(first.id).toMatch(
      new RegExp(`^form-973:${OWNER}:${YEAR}:issue:${first.ruleId.replaceAll('.', '\\.')}:.+:0$`),
    );
  });

  it('lists the allowed columns of each Part F row, from the regimes and the area', () => {
    const report = mapped();
    const row = (number: number) => report.partFRows.find(found => found.row === number);
    // a preferred enterprise in Area A: the 7.5% column of row 36, not the 16% one
    expect(row(36)?.allowedColumns).toContain('C7_5');
    expect(row(36)?.allowedColumns).not.toContain('C16');
    for (const found of report.partFRows) {
      expect(found.allowedColumns.every(column => column === column.toUpperCase())).toBe(true);
    }
    // every Part F total names the override key of its cell
    expect(report.partF.totals.find(found => found.column === 'C7_5')?.cellId).toBe('F.total.c7_5');
    expect(report.partF.totals.find(found => found.column === 'CORP')?.cellId).toBe('F.total.corp');
  });

  it('lists the paper matrix of every row in formColumns, whatever the company', () => {
    const rows = mapped().partFRows;
    expect(rows.map(found => [found.row, found.formColumns])).toEqual([
      [35, ['C6', 'C7_5', 'C12']],
      [36, ['C5', 'C7_5', 'C8', 'C16', 'CORP']],
      [37, ['CORP']],
      [38, ['CORP']],
    ]);
    // the company's columns are a subset: a preferred enterprise has no row 35, and no 16% in Area A
    for (const found of rows) {
      expect(found.allowedColumns.every(column => found.formColumns.includes(column))).toBe(true);
    }
    expect(rows.find(found => found.row === 35)?.allowedColumns).toEqual([]);
    expect(rows.find(found => found.row === 36)?.formColumns).toContain('C16');
  });

  it('emits every cell of the Part F matrix, blank ones with their label and a null value', () => {
    const report = mapped();
    const ids = report.partF.cells.map(found => found.cellId);
    const expected = [
      ...[35, 36, 37, 38].flatMap(row =>
        report.partFRows
          .find(found => found.row === row)!
          .formColumns.map(column => `F.r${row}.${column.toLowerCase()}`),
      ),
      ...['c5', 'c6', 'c7_5', 'c8', 'c12', 'c16', 'corp'].map(column => `F.total.${column}`),
    ];
    expect(ids).toEqual(expected);
    // a blank cell: nothing in it, computed, with the layout's label and kind
    const blank = report.partF.cells.find(found => found.cellId === 'F.r35.c6')!;
    expect(blank).toMatchObject({
      part: 'F',
      kind: 'NUMBER',
      numberValue: null,
      textValue: null,
      source: 'COMPUTED',
      computedNumberValue: null,
    });
    expect(blank.label.length).toBeGreaterThan(0);
    expect(blank.footnote).toBe(35);
    // a filled cell is not duplicated or blanked
    expect(report.partF.cells.filter(found => found.cellId === 'F.r36.c7_5')).toHaveLength(1);
    expect(report.partF.cells.find(found => found.cellId === 'F.r36.c7_5')?.numberValue).toBe(
      1_000_000,
    );
    // a total without a value is blank too
    expect(report.partF.cells.find(found => found.cellId === 'F.total.c5')).toMatchObject({
      numberValue: null,
      source: 'COMPUTED',
    });
  });

  it('keeps a value placed outside the matrix, and every blank cell when the books are skipped', () => {
    const outside = mapReport973Result(
      assembleReport973(
        data({
          profile: profile({ cellOverrides: [{ cellId: 'F.r37.c5', value: 10 }] }),
        }),
      ),
      { ownerId: OWNER, year: YEAR },
    );
    expect(outside.partF.cells.find(found => found.cellId === 'F.r37.c5')?.numberValue).toBe(10);
    const skipped = mapReport973Result(assembleReport973(data({ books: { status: 'SKIPPED' } })), {
      ownerId: OWNER,
      year: YEAR,
    });
    // 3 + 5 + 1 + 1 matrix cells and 7 totals, all blank
    expect(skipped.partF.cells).toHaveLength(17);
    expect(skipped.partF.cells.every(found => found.numberValue === null)).toBe(true);
  });

  it('computes a total: an override of it is dropped with an invalid-value issue', () => {
    const result = assembleReport973(
      data({ profile: profile({ cellOverrides: [{ cellId: 'F.total.corp', value: 5 }] }) }),
    );
    expect(cell(result, 'F.total.corp')).toMatchObject({ value: 50_000, source: 'COMPUTED' });
    const found = result.issues.find(item => item.ruleId === '973.override.invalidValue');
    expect(found?.path).toBe('F.total.corp');
  });

  it('has no grand total without books, unless a person placed something', () => {
    const skipped = mapReport973Result(
      assembleReport973(data({ books: { status: 'SKIPPED' } })),
      { ownerId: OWNER, year: YEAR },
    );
    expect(skipped.partF.grandTotal).toBeNull();
    expect(skipped.partF.totals).toEqual([]);
    const overridden = mapReport973Result(
      assembleReport973(
        data({
          books: { status: 'SKIPPED' },
          profile: profile({ cellOverrides: [{ cellId: 'F.r36.c7_5', value: 900_000 }] }),
        }),
      ),
      { ownerId: OWNER, year: YEAR },
    );
    expect(overridden.partF.grandTotal).toBe(900_000);
  });

  it('exposes the year the Part E baseline came from', () => {
    const none = mapped();
    expect(none.partE.effectiveBaselineSourceYear).toBeNull();
    const fromProfile = mapReport973Result(
      assembleReport973(
        data({
          salaryRows: salaries(2024),
          effectivePartEBaseline: { sourceYear: 2023, values: { israelEmployees: 4 } },
        }),
      ),
      { ownerId: OWNER, year: YEAR },
    );
    expect(fromProfile.partE.effectiveBaselineSourceYear).toBe(2023);
  });

  it('refuses a cell that has no layout definition', () => {
    const result = assembleReport973(data({ salaryRows: salaries(2024) }));
    const stray = { ...result.form.cells[0]!, id: 'Z.nothere', cellId: 'Z.nothere' };
    expect(() => mapCell(`form-973:${OWNER}:${YEAR}`, stray, new Map())).toThrow(
      /no layout definition/,
    );
  });

  it('returns empty parts for a year without a layout', () => {
    const report = mapReport973Result(assembleReport973(data({ year: 2010 })), {
      ownerId: OWNER,
      year: 2010,
    });
    expect(report.version).toBeNull();
    expect(report.partA).toEqual([]);
    expect(report.partE.rows).toEqual([]);
    expect(report.partF).toMatchObject({ cells: [], totals: [], grandTotal: null });
    expect(report.reconciliation).toBeNull();
  });
});

describe('REPORT_973_LOAD_RULES and docs/form-973/knowledge.md §5', () => {
  const doc = readFileSync(
    new URL('../../../../../../../docs/form-973/knowledge.md', import.meta.url),
    'utf8',
  );

  it('lists each loader rule once, with its severity and part', () => {
    const start = doc.indexOf('\n### Rule IDs');
    const end = doc.indexOf('\n## 6. ', start);
    expect(end).toBeGreaterThan(start);
    const section = doc.slice(start, end);
    const listed = [...section.matchAll(/^- `(973\.[A-Za-z.]+)` \((\w+), (\w+)\)/gm)].map(match => ({
      id: match[1],
      severity: match[2],
      part: match[3],
    }));
    const declared = Object.entries(REPORT_973_LOAD_RULES).map(([id, rule]) => ({
      id,
      severity: rule.severity,
      part: rule.part,
    }));
    expect(listed.toSorted((a, b) => a.id!.localeCompare(b.id!))).toEqual(
      declared.toSorted((a, b) => a.id.localeCompare(b.id)),
    );
  });
});
