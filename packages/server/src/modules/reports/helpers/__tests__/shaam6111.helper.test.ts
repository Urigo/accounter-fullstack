import { describe, expect, it } from 'vitest';
import { generateReport, parseReport } from '@accounter/shaam6111-generator';
import type { Shaam6111Data } from '../../../../__generated__/types.js';
import { ClassificationTimeline } from '../../../financial-entities/helpers/classification-history.helper.js';
import {
  buildBalanceSheetEntries,
  buildProfitAndLossEntries,
  buildTaxAdjustmentEntries,
  fileEntries,
  netAmountsByFinancialEntity,
  retainedProfitFromProfitAndLoss,
} from '../shaam6111-computation.helper.js';
import {
  ACCOUNTER_SOFTWARE_REGISTRATION_NUMBER,
  convertLocalReportDataToShaam6111ReportData,
  cumulativeNetByYearlyClassification,
  hasReportBalance,
  headerFromSettings,
  irsCodesByEntity,
  reportPlacementProblem,
  RETAINED_EARNINGS_CODE,
  reportIrsCodesAt,
  shaam6111MappingIssues,
  taxAdjustmentIssues,
  taxAdjustmentWithOverrides,
  unplacedReportBalances,
  validateShaam6111Report,
} from '../shaam6111.helper.js';

function entry(debit: string, credit: string, amount: number) {
  return {
    debit_entity1: debit,
    debit_local_amount1: String(amount),
    credit_entity1: credit,
    credit_local_amount1: String(amount),
    debit_entity2: null,
    debit_local_amount2: null,
    credit_entity2: null,
    credit_local_amount2: null,
  };
}

const IRS_CODES = new Map<string, number>([
  ['bank', 7110],
  ['customer', 7310],
  ['accrued-expenses', 9420],
  ['share-capital', 9910],
  ['revenue', 1040],
  ['salaries', 3511],
  ['gifts', 3625],
  ['current-taxes', 5610],
  ['bank-fees', 5010],
]);

const LEDGER = [
  entry('bank', 'share-capital', 5000),
  entry('customer', 'revenue', 5000),
  entry('salaries', 'bank', 3000),
  entry('gifts', 'bank', 200),
  entry('current-taxes', 'accrued-expenses', 400),
  // financing expenses: 6666 subtracts 5000 (rule 3.1) on both the server and the generator side
  entry('bank-fees', 'bank', 100),
];

function buildReport(): Shaam6111Data {
  const net = netAmountsByFinancialEntity(LEDGER);
  const profitAndLoss = buildProfitAndLossEntries(net, IRS_CODES);
  const balanceSheet = buildBalanceSheetEntries(
    net,
    IRS_CODES,
    retainedProfitFromProfitAndLoss(profitAndLoss),
  );
  const taxAdjustment = buildTaxAdjustmentEntries({
    profitBeforeTax: 1700,
    researchAndDevelopmentAddBack: 0,
    researchAndDevelopmentForTax: 0,
    fines: 0,
    untaxableGifts: 200,
    businessTripsExcessExpenses: 0,
    salaryExcessExpenses: 0,
    reserves: 0,
    nontaxableLinkage: 0,
    taxableIncome: 1900,
    hasPreferredTaxRate: false,
  });
  return {
    id: 'test',
    individualOrCompany: 'COMPANY',
    profitAndLoss,
    taxAdjustment,
    balanceSheet,
    header: {
      taxFileNumber: '516123452',
      taxYear: '2025',
      idNumber: '516123452',
      vatFileNumber: '516123452',
      withholdingTaxFileNumber: '937000008',
      industryCode: '6201',
      businessDescription: 'פיתוח תוכנה',
      businessType: 'SERVICE',
      reportingMethod: 'ACCRUAL',
      accountingMethod: 'DOUBLE_ENTRY',
      accountingSystem: 'COMPUTERIZED',
      includesProfitLoss: true,
      includesTaxAdjustment: true,
      includesBalanceSheet: true,
      profitLossEntryCount: fileEntries(profitAndLoss, 'profitAndLoss').length,
      taxAdjustmentEntryCount: fileEntries(taxAdjustment, 'taxAdjustment').length,
      balanceSheetEntryCount: fileEntries(balanceSheet, 'balanceSheet').length,
      softwareRegistrationNumber: '99999999',
      isPartnership: false,
      ifrsImplementationYear: '9999',
      ifrsReportingOption: 'NONE',
      currencyType: 'SHEKELS',
      amountsInThousands: false,
      auditOpinionType: 'UNQUALIFIED',
    },
  };
}

describe('SHAAM 6111 report validation', () => {
  it('produces a report that passes the SHAAM rules for a balanced set of books', () => {
    const report = buildReport();
    const { isValid, issues } = validateShaam6111Report(report);
    expect(issues).toEqual([]);
    expect(isValid).toBe(true);
  });

  it('generates a file whose lines round-trip', () => {
    const fileData = convertLocalReportDataToShaam6111ReportData(buildReport());
    const parsed = parseReport(generateReport(fileData, true), false);
    expect(parsed.profitAndLoss).toEqual(fileData.profitAndLoss);
    expect(parsed.taxAdjustment).toEqual(fileData.taxAdjustment);
    expect(parsed.balanceSheet).toEqual(fileData.balanceSheet);
    expect(parsed.profitAndLoss.find(e => e.code === 5000)?.amount).toBe(100);
    expect(parsed.profitAndLoss.find(e => e.code === 6666)?.amount).toBe(1700);
    expect(parsed.taxAdjustment.find(e => e.code === 500)?.amount).toBe(1900);
    expect(parsed.taxAdjustment.find(e => e.code === 190)?.amount).toBe(200);
  });

  it('reports an unbalanced balance sheet and diagnostics as blocking issues', () => {
    const report = buildReport();
    const unbalanced = {
      ...report,
      balanceSheet: report.balanceSheet!.map(e => (e.code === 9999 ? { ...e, amount: 1 } : e)),
    };
    const { isValid, issues } = validateShaam6111Report(unbalanced, [
      { severity: 'WARNING', message: 'unmapped', path: 'mapping' },
    ]);
    expect(isValid).toBe(false);
    expect(issues.some(issue => issue.severity === 'ERROR' && /8888/.test(issue.message))).toBe(
      true,
    );
    expect(issues.at(-1)).toEqual({ severity: 'WARNING', message: 'unmapped', path: 'mapping' });
  });

  it('does not block the file on warnings alone', () => {
    const { isValid } = validateShaam6111Report(buildReport(), [
      { severity: 'WARNING', message: 'check the withholding file number' },
    ]);
    expect(isValid).toBe(true);
  });
});

describe('irsCodesByEntity', () => {
  const OWNER = 'owner-a';
  const OTHER_OWNER = 'owner-b';
  // `${owner}:${sortCode}` → default IRS code, as built from the sort codes in the read scope
  const DEFAULTS = new Map([
    [`${OWNER}:100`, 7110],
    [`${OTHER_OWNER}:200`, 7310],
  ]);

  it("prefers the entity's own IRS code, then its owner's sort-code default", () => {
    const codes = irsCodesByEntity(
      [
        { id: 'own-code', irs_code: 7120, sort_code: 100, owner_id: OWNER },
        { id: 'default', irs_code: null, sort_code: 100, owner_id: OWNER },
      ],
      DEFAULTS,
    );
    expect(codes.get('own-code')).toBe(7120);
    expect(codes.get('default')).toBe(7110);
  });

  it("never takes another business's default for the same sort-code key", () => {
    const codes = irsCodesByEntity(
      [{ id: 'unmapped', irs_code: null, sort_code: 200, owner_id: OWNER }],
      DEFAULTS,
    );
    // owner-a's sort code 200 has no default: the entity stays unmapped (and gets flagged)
    expect(codes.has('unmapped')).toBe(false);
  });
});

describe('cumulativeNetByYearlyClassification', () => {
  // A supplier owed 100 in 2023 on 9210 (suppliers in Israel), paid 130 in 2024 when it was on 9220
  // (suppliers abroad), and moved in 2025 to a profit and loss line (3540). Its balance is one
  // debit of 30: the company paid it ahead.
  const ledgerByYear = new Map([
    [2023, [entry('expenses', 'supplier', 100)]],
    [2024, [entry('supplier', 'bank', 130)]],
  ]);
  const codesByYear = new Map<number, Map<string, number>>([
    [2023, new Map([['supplier', 9210]])],
    [2024, new Map([['supplier', 9220]])],
    [2025, new Map([['supplier', 3540]])],
  ]);
  const irsCodesAt = (year: number) => codesByYear.get(year) ?? new Map<string, number>();

  it("keeps an entity's balance whole on its last balance sheet line when the report year's line is not one", () => {
    const { net, irsCodes } = cumulativeNetByYearlyClassification(
      ledgerByYear,
      irsCodesAt(2025),
      irsCodesAt,
    );
    expect([...net].filter(([key]) => key.startsWith('supplier:'))).toEqual([['supplier:9220', -30]]);
    expect(irsCodes.get('supplier:9220')).toBe(9220);

    // so the balance sheet places the one balance by its sign: an advance to suppliers, not a
    // supplier owed 100 beside an advance of 130
    const entries = buildBalanceSheetEntries(net, irsCodes, 0);
    expect(entries.find(e => e.code === 7410)?.amount).toBe(30);
    expect(entries.some(e => [9210, 9220].includes(e.code) && e.amount !== 0)).toBe(false);
  });
});

describe('6111 header from stored settings', () => {
  const sharedFacts = {
    adminBusiness: {
      industry_code: '6201',
      business_type: 'SERVICE',
      reporting_method: 'CASH',
      accounting_method: 'DOUBLE_ENTRY',
      accounting_system: 'COMPUTERIZED',
    },
    localCurrency: 'ILS',
    declarations1214: { appliesAccountingStandards: false, partnerInPartnership: false },
  };

  it('reports every unset fact, and fills the conventional ones with their defaults', () => {
    const { header, issues } = headerFromSettings({});
    expect(header.industryCode).toBe('');
    expect(header.businessType).toBeUndefined();
    expect(header.auditOpinionType).toBeUndefined();
    expect(header.reportingMethod).toBe('ACCRUAL');
    expect(header.softwareRegistrationNumber).toBe(ACCOUNTER_SOFTWARE_REGISTRATION_NUMBER);
    expect(header.currencyType).toBe('SHEKELS');
    expect(header.ifrsReportingOption).toBe('NONE');
    expect(issues.map(issue => [issue.path, issue.severity])).toEqual([
      ['header.industryCode', 'WARNING'],
      ['header.businessType', 'WARNING'],
      // the year's own fact, without which the form is wrong
      ['header.auditOpinionType', 'ERROR'],
      ['header', 'WARNING'],
      ['header.ifrsReportingOption', 'WARNING'],
    ]);
  });

  it('takes shared facts from their homes, with no issues once all are set', () => {
    const { header, issues } = headerFromSettings(
      { auditOpinionType: 'UNQUALIFIED', amountsInThousands: false },
      sharedFacts,
    );
    expect(issues).toEqual([]);
    expect(header.industryCode).toBe('6201');
    expect(header.businessType).toBe('SERVICE');
    expect(header.reportingMethod).toBe('CASH');
    expect(header.isPartnership).toBe(false);
    expect(header.ifrsImplementationYear).toBe('9999');
  });

  it('refuses amounts in thousands, which the report does not scale', () => {
    const { header, issues } = headerFromSettings(
      { auditOpinionType: 'UNQUALIFIED', amountsInThousands: true },
      sharedFacts,
    );
    expect(header.amountsInThousands).toBe(true);
    expect(issues.map(issue => [issue.path, issue.severity])).toEqual([
      ['header.amountsInThousands', 'ERROR'],
    ]);
  });

  it('reports dollars only for books kept in dollars', () => {
    expect(headerFromSettings({}, { localCurrency: 'USD' }).header.currencyType).toBe('DOLLARS');
    expect(headerFromSettings({}, { localCurrency: 'ILS' }).header.currencyType).toBe('SHEKELS');
  });

  it("uses the IFRS option and year only when the 1214 declares accounting standards (882)", () => {
    const settings = {
      auditOpinionType: 'UNQUALIFIED',
      ifrsReportingOption: 'OPTION_1',
      ifrsImplementationYear: '2020',
    };
    const notApplied = headerFromSettings(settings, sharedFacts).header;
    expect(notApplied.ifrsReportingOption).toBe('NONE');
    expect(notApplied.ifrsImplementationYear).toBe('9999');

    const applied = headerFromSettings(settings, {
      ...sharedFacts,
      declarations1214: { appliesAccountingStandards: true },
    });
    expect(applied.header.ifrsReportingOption).toBe('OPTION_1');
    expect(applied.header.ifrsImplementationYear).toBe('2020');
    expect(applied.issues).toEqual([]);

    const missing = headerFromSettings(
      { auditOpinionType: 'UNQUALIFIED' },
      { ...sharedFacts, declarations1214: { appliesAccountingStandards: true } },
    );
    expect(missing.issues.map(issue => [issue.path, issue.severity])).toEqual([
      ['header.ifrsReportingOption', 'ERROR'],
    ]);
  });

  it('reports partnership details only when the 1214 declares a partner (876)', () => {
    const settings = {
      auditOpinionType: 'UNQUALIFIED',
      partnershipCount: 2,
      partnershipProfitShare: 30,
    };
    const notPartner = headerFromSettings(settings, sharedFacts).header;
    expect(notPartner.isPartnership).toBe(false);
    expect(notPartner.partnershipCount).toBeUndefined();

    const partner = headerFromSettings(settings, {
      ...sharedFacts,
      declarations1214: { appliesAccountingStandards: false, partnerInPartnership: true },
    }).header;
    expect(partner.isPartnership).toBe(true);
    expect(partner.partnershipCount).toBe(2);
    expect(partner.partnershipProfitShare).toBe(30);
  });

  it('fails SHAAM validation without a business type or industry code', () => {
    const report = buildReport();
    const { isValid } = validateShaam6111Report({
      ...report,
      header: { ...report.header, businessType: undefined, industryCode: '' },
    });
    expect(isValid).toBe(false);
  });
});

describe('manual tax-adjustment amounts', () => {
  const inputs = {
    profitBeforeTax: 1000,
    researchAndDevelopmentAddBack: 0,
    researchAndDevelopmentForTax: 0,
    fines: 0,
    untaxableGifts: 0,
    businessTripsExcessExpenses: 0,
    salaryExcessExpenses: 0,
    reserves: 0,
    nontaxableLinkage: 0,
    taxableIncome: 1000,
    hasPreferredTaxRate: false,
  };

  it('keeps the computed amount next to every line the manual amounts changed', () => {
    const entries = taxAdjustmentWithOverrides(inputs, { '480': 300 });
    const byCode = (code: number) => entries.find(entry => entry.code === code);
    expect(byCode(480)).toMatchObject({ amount: 300, computedAmount: 0 });
    expect(byCode(500)).toMatchObject({ amount: 700, computedAmount: 1000 });
    expect(byCode(100)?.computedAmount).toBeUndefined();
  });

  it('blocks the file when manual amounts move taxable income away from the tax computation', () => {
    const overrides = { '480': 300 };
    const issues = taxAdjustmentIssues(taxAdjustmentWithOverrides(inputs, overrides), overrides);
    expect(issues.map(issue => [issue.severity, issue.path])).toEqual([
      ['ERROR', 'taxAdjustment.500'],
    ]);
    expect(issues[0].message).toContain('are computed on 1,000');
    // form 1214 takes no amount from the tax computation: the message must not name it
    expect(issues[0].message).not.toContain('1214');
  });

  it('accepts manual amounts that leave taxable income where the tax computation has it', () => {
    // 181 and 200 cancel out: 370, 400 and 500 stay as computed
    const overrides = { '181': 40, '200': 40 };
    const issues = taxAdjustmentIssues(taxAdjustmentWithOverrides(inputs, overrides), overrides);
    expect(issues).toEqual([]);
  });

  it('notes that tax depreciation follows book depreciation unless 130 is set by hand', () => {
    const withDepreciation = { ...inputs, depreciation: 50 };
    expect(
      taxAdjustmentIssues(taxAdjustmentWithOverrides(withDepreciation, {}), {}).map(
        issue => issue.path,
      ),
    ).toEqual(['taxAdjustment.130']);

    const overrides = { '130': 70 };
    const issues = taxAdjustmentIssues(
      taxAdjustmentWithOverrides(withDepreciation, overrides),
      overrides,
    );
    // 130 by hand: no note, but taxable income (400, 500) moves off the tax computation
    expect(issues.map(issue => issue.path)).toEqual(['taxAdjustment.400', 'taxAdjustment.500']);
  });

  it('moves the preferred-rate income (510) with the taxable income the manual amounts change', () => {
    const preferredRate = { ...inputs, hasPreferredTaxRate: true };
    const byCode = (entries: ReturnType<typeof taxAdjustmentWithOverrides>, code: number) =>
      entries.find(entry => entry.code === code)?.amount;

    // without manual amounts all the income is at the preferred rate: 510 = 500
    const computed = taxAdjustmentWithOverrides(preferredRate, {});
    expect(byCode(computed, 510)).toBe(byCode(computed, 500));

    // 160 (severance reserve) adds 200 to taxable income
    const manual = taxAdjustmentWithOverrides(preferredRate, { '160': 200 });
    expect(byCode(manual, 500)).toBe(1200);
    expect(byCode(manual, 510)).toBe(1200);

    // a manual 510 stays as typed, and 510 never goes below zero
    expect(byCode(taxAdjustmentWithOverrides(preferredRate, { '160': 200, '510': 900 }), 510)).toBe(
      900,
    );
    expect(byCode(taxAdjustmentWithOverrides(preferredRate, { '480': 5000 }), 510)).toBe(0);
    // with one tax rate there is no preferred-rate income to report
    expect(byCode(taxAdjustmentWithOverrides(inputs, { '160': 200 }), 510)).toBe(0);
  });

  it('has nothing to say without manual amounts or depreciation', () => {
    expect(taxAdjustmentIssues(taxAdjustmentWithOverrides(inputs, {}), {})).toEqual([]);
  });
});

describe('reportIrsCodesAt', () => {
  const entity = (id: string, irsCode: number | null, sortCode: number | null) =>
    ({ id, irs_code: irsCode, sort_code: sortCode, owner_id: 'owner-a' }) as never;
  const sortCode = (key: number, defaultIrsCode: number | null) => ({
    owner_id: 'owner-a',
    key,
    name: `Sort code ${key}`,
    default_irs_code: defaultIrsCode,
    tax_treatment: null,
  });
  const SORT_CODES = [sortCode(100, 7110), sortCode(200, null)];
  const ENTITIES = [
    entity('default', null, 100),
    entity('own-code', 7120, 200),
    entity('unmapped', null, 200),
    entity('dividends', null, 200),
    entity('own-dividends', 9990, null),
  ];

  it('uses the sort code default of the entity owner when it has no IRS code of its own', () => {
    const codes = reportIrsCodesAt({
      financialEntities: ENTITIES,
      sortCodes: SORT_CODES,
      classificationTimeline: new ClassificationTimeline(),
    })(2025);
    expect(codes.get('default')).toBe(7110);
    expect(codes.get('own-code')).toBe(7120);
    expect(codes.has('unmapped')).toBe(false);
    expect(codes.has('dividends')).toBe(false);
  });

  it('places the dividend category in retained earnings when it has no IRS code', () => {
    const at = (dividendTaxCategoryId: string) =>
      reportIrsCodesAt({
        financialEntities: ENTITIES,
        sortCodes: SORT_CODES,
        classificationTimeline: new ClassificationTimeline(),
        dividendTaxCategoryId,
      })(2025);
    expect(at('dividends').get('dividends')).toBe(RETAINED_EARNINGS_CODE);
    // its own IRS code wins
    expect(at('own-dividends').get('own-dividends')).toBe(9990);
  });

  it('resolves the code an entity had in the year asked for', () => {
    // "unmapped" had its own IRS code up to 2024, and none from 2025 on
    const timeline = new ClassificationTimeline([
      {
        financial_entity_id: 'unmapped',
        field: 'IRS_CODE',
        until_year: 2024,
        int_value: 7130,
        bool_value: null,
      },
    ]);
    const at = reportIrsCodesAt({
      financialEntities: ENTITIES,
      sortCodes: SORT_CODES,
      classificationTimeline: timeline,
    });
    expect(at(2024).get('unmapped')).toBe(7130);
    expect(at(2025).has('unmapped')).toBe(false);
  });
});

describe('hasReportBalance', () => {
  it('counts a balance that rounds to a whole shekel', () => {
    expect(hasReportBalance(0)).toBe(false);
    expect(hasReportBalance(0.4)).toBe(false);
    expect(hasReportBalance(-0.4)).toBe(false);
    expect(hasReportBalance(0.5)).toBe(true);
    expect(hasReportBalance(-100)).toBe(true);
  });
});

describe('unplacedReportBalances', () => {
  it('returns the entities with a balance up to year end that the report cannot place', () => {
    const cumulative = new Map([
      ['placed', 500],
      ['no-code', -300],
      ['no-code-zero', 0.2],
      ['summary-code', 40],
      ['not-a-code', 10],
    ]);
    const irsCodes = new Map([
      ['placed', 1010],
      ['summary-code', 1000],
      ['not-a-code', 100],
    ]);
    expect(
      unplacedReportBalances(
        { yearNetByEntity: new Map(), cumulativeNetByEntity: cumulative },
        irsCodes,
      ),
    ).toEqual(
      new Map([
        ['no-code', { amount: -300, yearAmount: 0, problem: 'NO_IRS_CODE' }],
        ['summary-code', { amount: 40, yearAmount: 0, problem: 'NOT_A_REPORT_LINE' }],
        ['not-a-code', { amount: 10, yearAmount: 0, problem: 'NOT_A_REPORT_LINE' }],
      ]),
    );
  });

  it('also returns an entity whose year postings bring it back to zero by year end', () => {
    // opening balance -1,000, +1,000 in the year: nothing at year end, 1,000 in the year
    const yearNetByEntity = new Map([
      ['year-only', 1000],
      ['year-only-bad-code', -250],
      ['year-only-placed', 700],
      ['year-rounds-to-zero', 0.3],
    ]);
    const cumulativeNetByEntity = new Map([
      ['year-only', 0],
      ['year-only-bad-code', 0.1],
      ['year-only-placed', 0],
      ['year-rounds-to-zero', 0],
    ]);
    const irsCodes = new Map([
      ['year-only-bad-code', 6666],
      ['year-only-placed', 1010],
    ]);
    expect(unplacedReportBalances({ yearNetByEntity, cumulativeNetByEntity }, irsCodes)).toEqual(
      new Map([
        ['year-only', { amount: 0, yearAmount: 1000, problem: 'NO_IRS_CODE' }],
        ['year-only-bad-code', { amount: 0.1, yearAmount: -250, problem: 'NOT_A_REPORT_LINE' }],
      ]),
    );
  });
});

describe('shaam6111MappingIssues', () => {
  const entities = new Map([
    ['acme', { name: 'Acme Widgets', sort_code: 900 }],
    ['globex', { name: 'Globex Supplies', sort_code: 900 }],
    ['initech', { name: 'Initech Services', sort_code: null }],
    ['umbrella', { name: 'Umbrella Rentals', sort_code: 700 }],
    ['hooli', { name: 'Hooli Hosting', sort_code: 700 }],
  ]);
  const sortCodeNames = new Map([[900, 'Suppliers']]);

  it('keeps the year end message when every unplaced entity has a closing balance', () => {
    const issues = shaam6111MappingIssues(
      {
        yearNetByEntity: new Map([['acme', 200]]),
        cumulativeNetByEntity: new Map([['acme', -1500]]),
      },
      entities,
      new Map(),
      sortCodeNames,
    );
    expect(issues).toEqual([
      {
        severity: 'WARNING',
        path: 'mapping',
        message:
          '1 entity in sort code 900 (Suppliers) with a balance of -1,500 (credit − debit, up to year end) have no IRS code and are left out of the report: Acme Widgets',
      },
    ]);
  });

  it("warns on an entity without an IRS code whose year nets an opening balance to zero", () => {
    // Globex opened the year at -1,000 and had +1,000 in it: zero at year end
    const issues = shaam6111MappingIssues(
      {
        yearNetByEntity: new Map([['globex', 1000]]),
        cumulativeNetByEntity: new Map([['globex', 0]]),
      },
      entities,
      new Map(),
      sortCodeNames,
    );
    expect(issues).toEqual([
      {
        severity: 'WARNING',
        path: 'mapping',
        message:
          "1 entity in sort code 900 (Suppliers) with 1,000 in the year (credit − debit) and no balance at year end have no IRS code, so the year's amounts are left out of the profit and loss: Globex Supplies",
      },
    ]);
  });

  it('warns on an entity with a non-line IRS code whose year nets to zero', () => {
    const issues = shaam6111MappingIssues(
      {
        yearNetByEntity: new Map([
          ['umbrella', -400],
          ['hooli', 30],
        ]),
        cumulativeNetByEntity: new Map([
          ['umbrella', 0],
          ['hooli', 30],
        ]),
      },
      entities,
      new Map([
        ['umbrella', 6666],
        ['hooli', 100],
      ]),
      sortCodeNames,
    );
    expect(issues.map(issue => issue.message)).toEqual([
      'Entities mapped to an IRS code that is not a 6111 P&L or balance sheet line (or is a total, which is always computed) are left out of the report: Hooli Hosting (100)',
      "Entities with amounts in the year (credit − debit) and no balance at year end, mapped to an IRS code that is not a 6111 P&L or balance sheet line (or is a total, which is always computed), are left out of the year's profit and loss: Umbrella Rentals (6666): -400",
    ]);
  });

  it('reports year-only and year end balances separately, per sort code', () => {
    const issues = shaam6111MappingIssues(
      {
        yearNetByEntity: new Map([
          ['acme', 100],
          ['globex', 1000],
          ['initech', -50],
        ]),
        cumulativeNetByEntity: new Map([
          ['acme', 600],
          ['globex', 0],
          ['initech', 0],
        ]),
      },
      entities,
      new Map(),
      sortCodeNames,
    );
    expect(issues.map(issue => issue.message)).toEqual([
      '1 entity in sort code 900 (Suppliers) with a balance of 600 (credit − debit, up to year end) have no IRS code and are left out of the report: Acme Widgets',
      "1 entity without a sort code with -50 in the year (credit − debit) and no balance at year end have no IRS code, so the year's amounts are left out of the profit and loss: Initech Services",
      "1 entity in sort code 900 (Suppliers) with 1,000 in the year (credit − debit) and no balance at year end have no IRS code, so the year's amounts are left out of the profit and loss: Globex Supplies",
    ]);
  });

  it('raises nothing when the year and the year end both round to zero', () => {
    expect(
      shaam6111MappingIssues(
        {
          yearNetByEntity: new Map([['acme', 0.4]]),
          cumulativeNetByEntity: new Map([['acme', -0.2]]),
        },
        entities,
        new Map(),
        sortCodeNames,
      ),
    ).toEqual([]);
  });
});

describe('reportPlacementProblem', () => {
  it('places a profit and loss or balance sheet line, and nothing else', () => {
    expect(reportPlacementProblem(1010)).toBeNull();
    expect(reportPlacementProblem(7110)).toBeNull();
    expect(reportPlacementProblem(undefined)).toBe('NO_IRS_CODE');
    expect(reportPlacementProblem(6666)).toBe('NOT_A_REPORT_LINE');
    expect(reportPlacementProblem(100)).toBe('NOT_A_REPORT_LINE');
  });
});
