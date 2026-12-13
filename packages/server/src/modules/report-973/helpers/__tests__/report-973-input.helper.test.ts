import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { profitLossByYears } from '../../../reports/helpers/profit-and-loss.helper.js';
import type { AnnualTaxData } from '../../../reports/helpers/annual-tax-data.helper.js';
import { taxIncentivesForYear } from '../../../tax-incentives/helpers/tax-incentives.helper.js';
import type { TaxIncentiveRegimeProto } from '../../../tax-incentives/types.js';
import { mapReport973ProfileRow } from '../report-973-profile.helper.js';
import {
  assembleReport973,
  buildPartBInput,
  buildReport973Input,
  partBBooksOf,
  REPORT_973_LOAD_RULES,
  sortReport973Issues,
  type Report973Data,
  type Report973PartBBooks,
  type Report973Result,
  type Report973SalaryRow,
} from '../report-973-input.helper.js';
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
  competitiveness: { status: 'LOADED', met: true },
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

/** A books outcome whose P&L has the given revenue and R&D by year (`null`: not covered). */
const booksWith = (
  figures: Record<number, { revenue: number; rdExpenses: number } | null>,
  salaryExpenseSortCode: number | null,
): Report973Data['books'] => ({
  status: 'LOADED',
  taxableIncomeAmount: 1_000_000,
  specialTaxableIncomeAmount: 0,
  partB: { years: figures, salaryExpenseSortCode },
});

const fullBooks = (salaryExpenseSortCode: number | null = 940) =>
  booksWith(
    Object.fromEntries(
      YEARS.map((year, index) => [
        year,
        { revenue: 1_000_000 * (index + 1), rdExpenses: 100_000 * (index + 1) },
      ]),
    ),
    salaryExpenseSortCode,
  );

const techData = (over: DataOverrides = {}) =>
  data({
    regimes: [PTE_REGIME],
    competitiveness: { status: 'NOT_NEEDED' },
    books: fullBooks(),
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
      books: booksWith(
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

  it('has no revenue or R&D when the books were skipped or failed', () => {
    for (const books of [
      { status: 'SKIPPED' } as const,
      { status: 'FAILED', reason: 'x' } as const,
    ]) {
      const input = partB({ books, salaryRows: workerSalaries(2024, 'w1', true) });
      expect(input.years[2024]).toMatchObject({ revenue: null, rdExpenses: null });
      expect(input.salaryInRd).toBeNull();
      // the payroll still gives the headcount and the flagged R&D employees
      expect(input.years[2024]?.headcount).toBe(1);
      expect(input.rdEmployees).toBe(1);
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

  it('only reads the flags of the tax year', () => {
    const input = partB({
      salaryRows: [...workerSalaries(2023, 'w1', true), ...workerSalaries(2024, 'w1', null)],
      books: fullBooks(930),
    });
    expect(input.rdEmployeesBasis).toBe('ALL_SALARY_IN_RD');
  });

  it('counts every employee as R&D when no flag is stated and the salary is booked to R&D', () => {
    const input = partB({
      salaryRows: [...workerSalaries(2024, 'w1', null), ...workerSalaries(2024, 'w2', null, 50)],
      books: fullBooks(930),
    });
    expect(input.salaryInRd).toBe(true);
    expect(input.rdEmployees).toBeCloseTo(1.5);
    expect(input.rdEmployeesBasis).toBe('ALL_SALARY_IN_RD');
  });

  it('cannot tell the R&D employees when no flag is stated and the salary is not R&D', () => {
    for (const sortCode of [940, null]) {
      const input = partB({
        salaryRows: workerSalaries(2024, 'w1', null),
        books: fullBooks(sortCode),
      });
      expect(input.salaryInRd).toBe(sortCode === null ? null : false);
      expect(input.rdEmployees).toBeNull();
      expect(input.rdEmployeesBasis).toBe('UNSTATED');
    }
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
      ['revenue', 800],
      ['rd', 930],
      ['admin', 940],
      ['bank', 100],
    ].map(([id, sortCode]) => [id, { id, sort_code: sortCode }]),
  );
  const record = (invoiceDate: string, credit: string, debit: string, amount: number) =>
    ({
      invoice_date: invoiceDate,
      credit_entity1: credit,
      credit_local_amount1: String(amount),
      debit_entity1: debit,
      debit_local_amount1: String(amount),
    }) as never;

  const booksData = (ledgerRecords: never[], carried: number[] = []) => {
    const financialEntitiesById = ENTITIES as unknown as AnnualTaxData['financialEntitiesById'];
    const ledgerByYear: AnnualTaxData['ledgerByYear'] = new Map();
    for (const found of ledgerRecords as { invoice_date: string }[]) {
      const ledgerYear = Number(found.invoice_date.slice(0, 4));
      ledgerByYear.set(ledgerYear, [...(ledgerByYear.get(ledgerYear) ?? []), found as never]);
    }
    // the annual data holds the P&L of Y-2 to Y only
    const profitLossByYear = new Map(
      [...profitLossByYears(ledgerRecords, financialEntitiesById, carried)].map(([y, found]) => [
        y,
        found.amounts,
      ]),
    );
    return { ledgerRecords, ledgerByYear, financialEntitiesById, profitLossByYear };
  };

  it('takes revenue and R&D of each year from the P&L, with R&D as a positive amount', () => {
    const books = partBBooksOf(
      booksData(
        [
          record('2020-03-01', 'revenue', 'bank', 1_000),
          record('2020-04-01', 'bank', 'rd', 300),
          record('2024-03-01', 'revenue', 'bank', 5_000),
          record('2024-04-01', 'bank', 'rd', 700),
          // management expenses are not R&D
          record('2024-05-01', 'bank', 'admin', 900),
        ] as never[],
        [2022, 2023, 2024],
      ),
      2024,
      'rd',
    );
    expect(books.years[2020]).toEqual({ revenue: 1_000, rdExpenses: 300 });
    expect(books.years[2024]).toEqual({ revenue: 5_000, rdExpenses: 700 });
    expect(books.salaryExpenseSortCode).toBe(930);
  });

  it('covers every year from the first ledger record, and not the years before it', () => {
    const books = partBBooksOf(
      booksData([record('2022-03-01', 'revenue', 'bank', 1_000)] as never[], [2022, 2023, 2024]),
      2024,
      null,
    );
    expect(books.years[2020]).toBeNull();
    expect(books.years[2021]).toBeNull();
    expect(books.years[2022]).toEqual({ revenue: 1_000, rdExpenses: 0 });
    // covered, with nothing in it: a real 0
    expect(books.years[2023]).toEqual({ revenue: 0, rdExpenses: 0 });
    expect(books.years[2024]).toEqual({ revenue: 0, rdExpenses: 0 });
    expect(books.salaryExpenseSortCode).toBeNull();
  });

  it('covers a year that holds only balance-sheet records', () => {
    const books = partBBooksOf(
      booksData([record('2021-03-01', 'bank', 'bank', 50)] as never[], [2022, 2023, 2024]),
      2024,
      null,
    );
    expect(books.years[2020]).toBeNull();
    expect(books.years[2021]).toEqual({ revenue: 0, rdExpenses: 0 });
  });

  it('covers no year without ledger records', () => {
    const books = partBBooksOf(booksData([], [2022, 2023, 2024]), 2024, null);
    expect(Object.values(books.years).every(found => found === null)).toBe(true);
  });

  it('reads the sort code of the salary expense category, null when it is unknown', () => {
    const empty = booksData([], []);
    expect(partBBooksOf(empty, 2024, 'admin').salaryExpenseSortCode).toBe(940);
    expect(partBBooksOf(empty, 2024, 'nonexistent').salaryExpenseSortCode).toBeNull();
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
      techData({ salaryRows: workerSalaries(2024, 'w1', null), books: fullBooks(930) }),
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
        books: fullBooks(930),
      }),
    );
    expect(ids(result)).toContain('973.partB.rdSalaryMismatch');
  });

  it('leaves the cells of uncovered years blank with a missing-year warning', () => {
    const result = assembleReport973(
      techData({
        books: booksWith({ 2020: null, 2021: null, 2022: null, 2023: null, 2024: null }, null),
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

  it('computes a technological enterprise as far as stage 1 goes', () => {
    const result = assembleReport973(
      data({
        regimes: [regime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE' })],
        competitiveness: { status: 'NOT_NEEDED' },
      }),
    );
    expect(result.required).toBe(true);
    expect(result.regimeCodes).toEqual(['PTE']);
    expect(ruleIds(result)).toContain('973.partF.technologyRowsPending');
    expect(result.form.applicableParts.parts.B).toBe('AVAILABLE');
    expect(result.form.applicableParts.partFRows[35]).toBe('NOT_YET_COMPUTED');
    // the 901א test is a preferred-enterprise question: it is not loaded for a PTE
    expect(cell(result, 'A.f5.direct')?.value).toBe('☐');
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
    expect(ruleIds(result)).toContain('973.partF.technologyRowsPending');
    expect(ruleIds(result)).not.toContain('973.partF.reconciliationSkipped');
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
