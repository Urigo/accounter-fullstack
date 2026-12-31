import { describe, expect, it } from 'vitest';
import type { Injector } from 'graphql-modules';
import { generateReport, parseReport } from '@accounter/shaam6111-generator';
import type { Shaam6111Data } from '../../../../__generated__/types.js';
import { BusinessesProvider } from '../../../financial-entities/providers/businesses.provider.js';
import { ClientsProvider } from '../../../financial-entities/providers/clients.provider.js';
import { FinancialStatementsProvider } from '../../../financial-statements/providers/financial-statements.provider.js';
import { DynamicReportProvider } from '../../providers/dynamic-report.provider.js';
import type { DynamicReportNodeType } from '../dynamic-report.helper.js';
import { AnnualAuditProvider } from '../../../annual-audit/providers/annual-audit.provider.js';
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
  balanceSheetSideDifferences,
  balanceSheetTemplateIssues,
  bookDepreciationIssues,
  convertLocalReportDataToShaam6111ReportData,
  counterpartiesById,
  loadCounterparties,
  placementIssues,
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

  it.each([
    [0, '000000'],
    [33.33, '003333'],
    [50, '005000'],
  ])("writes a partner's share of %s percent to the file as %s", (share, digits) => {
    const partnership = headerFromSettings(
      { auditOpinionType: 'UNQUALIFIED', partnershipCount: 2, partnershipProfitShare: share },
      {
        ...sharedFacts,
        declarations1214: { appliesAccountingStandards: false, partnerInPartnership: true },
      },
    ).header;
    const report = buildReport();
    const file = generateReport(
      convertLocalReportDataToShaam6111ReportData({
        ...report,
        header: { ...report.header, ...partnership, businessType: 'SERVICE', industryCode: '6201' },
      }),
      true,
    );
    expect(file.substring(128, 137)).toBe(`002${digits}`);
    expect(parseReport(file, false).header.partnershipProfitShare).toBe(share);
  });

  it('writes no partnership details for a company that is not a partner, whatever is stored', () => {
    const { header } = headerFromSettings(
      { auditOpinionType: 'UNQUALIFIED', partnershipCount: 0, partnershipProfitShare: 0 },
      sharedFacts,
    );
    const report = buildReport();
    const file = generateReport(
      convertLocalReportDataToShaam6111ReportData({
        ...report,
        header: { ...report.header, ...header, businessType: 'SERVICE', industryCode: '6201' },
      }),
      true,
    );
    expect(file.substring(128, 137)).toBe('999999999');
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

  it('warns that a manual amount on 190 may hold the excess expenses line 110 now reports', () => {
    // fines 2000 and excess expenses 1500: 190 was 3500 before the excess moved to 110. A manual
    // 190 = 3300 with 160 = 200 was balanced then; now 110 adds the 1500 a second time
    const withExcess = { ...inputs, fines: 2000, salaryExcessExpenses: 1500, taxableIncome: 4500 };
    const overrides = { '190': 3300, '160': 200 };
    const entries = taxAdjustmentWithOverrides(withExcess, overrides);
    expect(entries.find(entry => entry.code === 110)?.amount).toBe(1500);
    expect(entries.find(entry => entry.code === 500)).toMatchObject({
      amount: 6000,
      computedAmount: 4500,
    });
    const issues = taxAdjustmentIssues(entries, overrides);
    expect(issues.map(issue => [issue.severity, issue.path])).toEqual([
      ['ERROR', 'taxAdjustment.400'],
      ['ERROR', 'taxAdjustment.500'],
      ['WARNING', 'taxAdjustment.190'],
      // the reminder to compare line 110 with form 1214, which every amount on 110 gets
      ['WARNING', 'taxAdjustment.110'],
    ]);
    expect(issues[2].message).toBe(
      'Line 190 has a manual amount, and the excess expenses of 1,500 are now reported on line 110 instead of inside line 190. If the manual amount of line 190 includes them, they are counted twice: enter line 190 again without the excess expenses.',
    );

    const pathsOf = (given: Record<string, number>) =>
      taxAdjustmentIssues(taxAdjustmentWithOverrides(withExcess, given), given).map(
        issue => issue.path,
      );
    // re-entered without the excess: taxable income is back on the tax computation, so nothing
    // is counted twice and the warning goes
    expect(pathsOf({ '190': 1800, '160': 200 })).toEqual(['taxAdjustment.110']);

    // no excess expenses, or a manual 110 of its own: nothing to warn about
    expect(
      taxAdjustmentIssues(taxAdjustmentWithOverrides(inputs, { '190': 0 }), { '190': 0 }),
    ).toEqual([]);
    expect(pathsOf({ '190': 2000, '110': 1500 })).toEqual(['taxAdjustment.110']);
  });

  it('accepts manual amounts that leave taxable income where the tax computation has it', () => {
    // 181 and 200 cancel out: 370, 400 and 500 stay as computed
    const overrides = { '181': 40, '200': 40 };
    const issues = taxAdjustmentIssues(taxAdjustmentWithOverrides(inputs, overrides), overrides);
    expect(issues).toEqual([]);
  });

  it('asks to compare excess expenses on line 110 with form 1214, computed or typed', () => {
    const warning = (amount: string) => ({
      severity: 'WARNING',
      path: 'taxAdjustment.110',
      message: `Line 110 reports excess expenses of ${amount}. Check that code 072 of form 1214 reports the same amount, and code 122 of form 1214 (form 1227).`,
    });
    const withExcess = { ...inputs, businessTripsExcessExpenses: 1500.4 };
    expect(taxAdjustmentIssues(taxAdjustmentWithOverrides(withExcess, {}), {})).toEqual([
      warning('1,500'),
    ]);
    // typed on a year whose books have none: 190 is lowered with it so that 500 stays put
    const overrides = { '110': 200, '190': -200 };
    expect(
      taxAdjustmentIssues(taxAdjustmentWithOverrides(inputs, overrides), overrides),
    ).toContainEqual(warning('200'));
    expect(taxAdjustmentIssues(taxAdjustmentWithOverrides(inputs, {}), {})).toEqual([]);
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
    // 130 by hand: no note, but taxable income (400, 500) moves off the tax computation, and a
    // warning says by how much
    expect(issues.map(issue => [issue.severity, issue.path])).toEqual([
      ['ERROR', 'taxAdjustment.400'],
      ['ERROR', 'taxAdjustment.500'],
      ['WARNING', 'taxAdjustment.130'],
    ]);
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

describe('counterpartiesById', () => {
  const businesses = [
    { id: 'local-supplier', country: 'ISR' },
    { id: 'foreign-customer', country: 'USA' },
    { id: 'no-country', country: null },
  ];

  it('says who is local and who is a customer', () => {
    const counterparties = counterpartiesById(businesses, ['foreign-customer'], 'ISR');
    expect(counterparties.get('local-supplier')).toEqual({ isLocal: true, isClient: false });
    expect(counterparties.get('foreign-customer')).toEqual({ isLocal: false, isClient: true });
  });

  it('knows nothing about a business with no country, or when the reporting business has none', () => {
    expect(counterpartiesById(businesses, [], 'ISR').has('no-country')).toBe(false);
    expect(counterpartiesById(businesses, [], null).size).toBe(0);
  });
});

describe('placementIssues', () => {
  const placement = (
    entityKey: string,
    code: number,
    line: number,
    flags: { isAssumed?: boolean; isNegative?: boolean } = {},
  ) => ({
    entityKey,
    code,
    line,
    isOnOtherSide: line < 9000 !== code < 9000,
    isAssumed: false,
    isNegative: false,
    ...flags,
  });
  const nameOf = (id: string) => `Name of ${id}`;

  it('says nothing when no line needs a word', () => {
    expect(
      placementIssues(
        [
          placement('supplier', 9220, 9220),
          placement('supplier-paid-ahead', 9220, 7410),
          placement('customer', 9370, 7320),
          placement('advances', 7410, 7410),
        ],
        nameOf,
      ),
    ).toEqual([]);
  });

  it('warns about the accounts placed without knowing the counterparty', () => {
    const issues = placementIssues(
      [placement('advances:9370', 9370, 7310, { isAssumed: true })],
      nameOf,
    );
    expect(issues).toHaveLength(1);
    expect(issues[0].severity).toBe('WARNING');
    expect(issues[0].message).toContain('reported as local customers (7310)');
    expect(issues[0].message).toContain('the admin settings name no country');
    expect(issues[0].message).toMatch(/: Name of advances$/);
  });

  it('warns that a business with no client record on 9370 was taken for a supplier', () => {
    const issues = placementIssues([placement('unknown-business', 9370, 7410)], nameOf);
    expect(issues).toHaveLength(1);
    expect(issues[0].severity).toBe('WARNING');
    expect(issues[0].message).toContain('no client record');
    expect(issues[0].message).toMatch(/: Name of unknown-business$/);
  });

  it('warns about an account left on advances to suppliers as a negative amount', () => {
    const issues = placementIssues(
      [placement('advances', 7410, 7410, { isNegative: true })],
      nameOf,
    );
    expect(issues).toHaveLength(1);
    expect(issues[0].severity).toBe('WARNING');
    expect(issues[0].message).toContain('stay on 7410 as a negative amount');
  });

  it('notes each supplier reported on the line of its country, with both lines', () => {
    const issues = placementIssues(
      [placement('supplier-a', 9220, 9210), placement('supplier-b', 9210, 9220)],
      nameOf,
    );
    expect(issues).toHaveLength(1);
    expect(issues[0].severity).toBe('INFO');
    expect(issues[0].message).toMatch(
      /: Name of supplier-a \(mapped to 9220, reported on 9210\), Name of supplier-b \(mapped to 9210, reported on 9220\)$/,
    );
  });
});

describe('balanceSheetSideDifferences', () => {
  type Rule = { side: 'debit' | 'credit'; branchId: string };
  const branch = (id: string, parent: string | number, oppositeSide?: Rule) =>
    ({
      id,
      parent,
      text: id,
      droppable: true,
      data: {
        nodeType: 'synthetic-branch',
        isOpen: true,
        ...(oppositeSide ? { oppositeSide } : {}),
      },
    }) satisfies DynamicReportNodeType;
  const leaf = (id: string, parent: string) =>
    ({
      id,
      parent,
      text: id,
      droppable: false,
      data: { nodeType: 'financial-entity', isOpen: false },
    }) satisfies DynamicReportNodeType;
  const placement = (entityKey: string, code: number, line: number) => ({
    entityKey,
    code,
    line,
    isOnOtherSide: line < 9000 !== code < 9000,
    isAssumed: false,
    isNegative: false,
  });
  const ids = (result: { byMove: { entityId: string }[] }) =>
    result.byMove.map(difference => difference.entityId);

  // debit positive, as the template shows them
  const balances: Record<string, number> = {
    'supplier-owed': -300,
    'supplier-paid-ahead': 150,
    'customer-on-advances': 40,
    vat: 40,
  };
  const balanceOf = (id: string) => balances[id];
  const placements = [
    placement('supplier-owed', 9220, 9220),
    placement('supplier-paid-ahead:9220', 9220, 7410),
    placement('vat', 9350, 7440),
    placement('not-in-template', 9220, 7410),
  ];
  const leaves = [
    leaf('supplier-owed', 'suppliers'),
    leaf('supplier-paid-ahead', 'suppliers'),
    leaf('vat', 'suppliers'),
  ];

  describe('without statement rows: what the form moves against what the template moves', () => {
    it('finds none when the template moves the same accounts form 6111 moves', () => {
      const template = [
        branch('advances', 0),
        branch('suppliers', 0, { side: 'debit', branchId: 'advances' }),
        ...leaves,
      ];
      // the VAT account moves in both too, and is one position with the state in form 6111 anyway
      expect(balanceSheetSideDifferences(placements, template, balanceOf)).toEqual({
        bySide: [],
        byMove: [],
      });
    });

    it('names the account form 6111 moves and the template keeps, with its lines', () => {
      const template = [branch('advances', 0), branch('suppliers', 0), ...leaves];
      expect(balanceSheetSideDifferences(placements, template, balanceOf)).toEqual({
        bySide: [],
        byMove: [{ entityId: 'supplier-paid-ahead', code: 9220, line: 7410 }],
      });
    });

    it('names the account the template moves and form 6111 keeps', () => {
      const template = [
        branch('other-side', 0),
        branch('suppliers', 0, { side: 'credit', branchId: 'other-side' }),
        ...leaves,
      ];
      expect(ids(balanceSheetSideDifferences(placements, template, balanceOf))).toEqual([
        'supplier-owed',
        'supplier-paid-ahead',
      ]);
    });
  });

  describe('with statement rows: the side each really shows', () => {
    const item = (
      key: string,
      side: 'debit' | 'credit',
      nodeIds: string[],
      splitBySignTo?: string,
    ) => ({ kind: 'item' as const, key, label: key, side, nodeIds, splitBySignTo });
    const rows = [
      item('customersRow', 'debit', ['customers']),
      item('advancesRow', 'debit', ['advances']),
      item('suppliersRow', 'credit', ['suppliers']),
    ];
    const template = [
      branch('customers', 0),
      branch('advances', 0),
      branch('suppliers', 0),
      leaf('customer-on-advances', 'customers'),
      ...leaves,
    ];

    it('accepts an account the form moves to the side the template already places it on', () => {
      // a customer mapped to advances from customers (9370) with a debit balance, placed under
      // customers: an asset in both, although only the form moved it
      const result = balanceSheetSideDifferences(
        [placement('customer-on-advances', 9370, 7310), placement('supplier-owed', 9220, 9220)],
        template,
        balanceOf,
        rows,
      );
      expect(result).toEqual({ bySide: [], byMove: [] });
    });

    it('names the account the statements show on the other side than the form', () => {
      const result = balanceSheetSideDifferences(placements, template, balanceOf, rows);
      expect(result).toEqual({
        bySide: [{ entityId: 'supplier-paid-ahead', code: 9220, line: 7410 }],
        byMove: [],
      });
    });

    it('follows a row that moves its balances of the other sign', () => {
      const splitting = [
        rows[0],
        rows[1],
        item('suppliersRow', 'credit', ['suppliers'], 'advancesRow'),
      ];
      expect(
        balanceSheetSideDifferences(placements, template, balanceOf, splitting).bySide,
      ).toEqual([]);
    });

    it('follows the rule of a template branch', () => {
      const withRule = template.map(node =>
        node.id === 'suppliers'
          ? branch('suppliers', 0, { side: 'debit', branchId: 'advances' })
          : node,
      );
      expect(balanceSheetSideDifferences(placements, withRule, balanceOf, rows).bySide).toEqual(
        [],
      );
    });

    it('compares an account no row counts by whether it moved', () => {
      // only the customers row is linked: the supplier paid ahead is under no row
      expect(balanceSheetSideDifferences(placements, template, balanceOf, [rows[0]])).toEqual({
        bySide: [],
        byMove: [{ entityId: 'supplier-paid-ahead', code: 9220, line: 7410 }],
      });
    });

    it('still reports what it would without rows when no row is linked to the template yet', () => {
      const unlinked = rows.map(row => ({ ...row, nodeIds: [] }));
      expect(balanceSheetSideDifferences(placements, template, balanceOf, unlinked)).toEqual(
        balanceSheetSideDifferences(placements, template, balanceOf),
      );
      const elsewhere = rows.map(row => ({ ...row, nodeIds: ['node-of-another-template'] }));
      expect(
        balanceSheetSideDifferences(placements, template, balanceOf, elsewhere).byMove,
      ).toEqual([{ entityId: 'supplier-paid-ahead', code: 9220, line: 7410 }]);
    });
  });
});

describe('balanceSheetTemplateIssues', () => {
  const TEMPLATE = JSON.stringify([
    { id: 'advances', parent: 'report', text: 'Advances', droppable: true, data: { nodeType: 'synthetic-branch', isOpen: true } },
    { id: 'suppliers', parent: 'report', text: 'Suppliers', droppable: true, data: { nodeType: 'synthetic-branch', isOpen: true } },
    { id: 'supplier-paid-ahead', parent: 'suppliers', text: 'Supplier', droppable: false, data: { nodeType: 'financial-entity', isOpen: false } },
  ]);
  const placements = [
    {
      entityKey: 'supplier-paid-ahead',
      code: 9220,
      line: 7410,
      isOnOtherSide: true,
      isAssumed: false,
      isNegative: false,
    },
  ];
  const net = new Map([['supplier-paid-ahead', -150]]);
  const nameOf = (id: string) => `Name of ${id}`;

  function injectorWith(options: {
    settings?: unknown;
    steps?: { stepId: string; evidence: string }[];
    templates?: Record<string, string>;
  }): { injector: Injector; asked: string[] } {
    const asked: string[] = [];
    const providers = new Map<unknown, unknown>([
      [
        FinancialStatementsProvider,
        {
          getByYear: async () =>
            options.settings === undefined ? undefined : { settings: options.settings },
        },
      ],
      [AnnualAuditProvider, { getStepStatuses: async () => options.steps ?? [] }],
      [
        DynamicReportProvider,
        {
          getTemplate: async ({ name }: { name: string }) => {
            asked.push(name);
            const template = options.templates?.[name];
            return template === undefined ? undefined : { name, template };
          },
        },
      ],
    ]);
    return { injector: { get: (token: unknown) => providers.get(token) } as Injector, asked };
  }
  const audit = (name: string) => [
    { stepId: '5', evidence: JSON.stringify({ balanceSheetTemplateName: name }) },
  ];
  const run = (injector: Injector) =>
    balanceSheetTemplateIssues(injector, 'owner', 2025, placements, net, nameOf);

  it('has nothing to say for a year with no template', async () => {
    expect(await run(injectorWith({}).injector)).toEqual([]);
  });

  it("compares against the annual audit's template when the statements settings name none", async () => {
    const { injector, asked } = injectorWith({
      steps: audit('Working'),
      templates: { Working: TEMPLATE },
    });
    const issues = await run(injector);
    expect(asked).toEqual(['Working']);
    expect(issues).toHaveLength(1);
    expect(issues[0].severity).toBe('WARNING');
    expect(issues[0].message).toContain('the dynamic report template "Working" shows them');
    expect(issues[0].message).toMatch(
      /: Name of supplier-paid-ahead \(mapped to 9220, reported on 7410\)$/,
    );
  });

  it('prefers the template the financial statements settings name, and reads the sides of their rows', async () => {
    const { injector, asked } = injectorWith({
      settings: {
        templates: { balanceSheet: 'Chosen', profitAndLoss: null },
        statements: {
          balanceSheet: [
            { kind: 'item', key: 'suppliersRow', label: 'Suppliers', side: 'credit', nodeIds: ['suppliers'] },
          ],
          profitAndLoss: [],
        },
      },
      steps: audit('Working'),
      templates: { Working: TEMPLATE, Chosen: TEMPLATE },
    });
    const issues = await run(injector);
    expect(asked).toEqual(['Chosen']);
    expect(issues).toHaveLength(1);
    expect(issues[0].message).toContain(
      'Form 6111 and the financial statements, built from the dynamic report template "Chosen"',
    );
  });

  it('warns, and does not throw, when the template cannot be read', async () => {
    const { injector } = injectorWith({
      steps: audit('Broken'),
      templates: { Broken: '{ not a template' },
    });
    const issues = await run(injector);
    expect(issues).toHaveLength(1);
    expect(issues[0].severity).toBe('WARNING');
    expect(issues[0].message).toContain('was not compared with the dynamic report template');
  });

  it('warns, and does not throw, when a provider fails', async () => {
    const injector = {
      get: () => ({
        getByYear: async () => {
          throw new Error('unreachable');
        },
      }),
    } as unknown as Injector;
    expect((await run(injector))[0].message).toContain('was not compared');
  });
});

describe('loadCounterparties', () => {
  it("reads every business, and only the reporting business's own client records", async () => {
    const providers = new Map<unknown, unknown>([
      [
        BusinessesProvider,
        {
          getAllBusinesses: async () => [
            { id: 'customer', country: 'USA' },
            { id: 'supplier', country: 'ISR' },
            { id: 'customer-of-another', country: 'ISR' },
          ],
        },
      ],
      [
        ClientsProvider,
        {
          getAllClients: async () => [
            { business_id: 'customer', owner_id: 'owner' },
            { business_id: 'customer-of-another', owner_id: 'another-owner' },
          ],
        },
      ],
    ]);
    const injector = { get: (token: unknown) => providers.get(token) } as Injector;
    const counterparties = await loadCounterparties(injector, 'owner', 'ISR');
    expect(Object.fromEntries(counterparties)).toEqual({
      customer: { isLocal: false, isClient: true },
      supplier: { isLocal: true, isClient: false },
      'customer-of-another': { isLocal: true, isClient: false },
    });
  });
});

describe('manual amounts on depreciation (120 / 130)', () => {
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
    depreciation: 465,
  };

  it('does not block the file for a manual 120 alone: 130 follows it', () => {
    const overrides = { '120': 420 };
    const entries = taxAdjustmentWithOverrides(inputs, overrides);
    const byCode = (code: number) => entries.find(entry => entry.code === code);

    expect(byCode(120)).toMatchObject({ amount: 420, computedAmount: 465 });
    expect(byCode(130)).toMatchObject({ amount: 420, computedAmount: 465 });
    expect(byCode(400)?.computedAmount).toBeUndefined();
    expect(byCode(500)?.computedAmount).toBeUndefined();
    expect(
      taxAdjustmentIssues(entries, overrides).filter(issue => issue.severity !== 'INFO'),
    ).toEqual([]);
  });

  it('warns by how much a manual 130 moved taxable income, against the effective 120', () => {
    const overrides = { '120': 420, '130': 400 };
    const issues = taxAdjustmentIssues(taxAdjustmentWithOverrides(inputs, overrides), overrides);

    const warning = issues.find(
      issue => issue.severity === 'WARNING' && issue.path === 'taxAdjustment.130',
    );
    expect(warning?.message).toContain('(130) to 400');
    expect(warning?.message).toContain('(120) is 420');
    expect(warning?.message).toContain('moves by 20');
    // the file is still blocked by the rule on 400 / 500
    expect(issues.some(issue => issue.severity === 'ERROR')).toBe(true);
  });

  it('has no warning for a manual 130 equal to line 120', () => {
    const overrides = { '130': 465 };
    const issues = taxAdjustmentIssues(taxAdjustmentWithOverrides(inputs, overrides), overrides);
    expect(issues.filter(issue => issue.severity !== 'INFO')).toEqual([]);
  });
});

describe('bookDepreciationIssues', () => {
  const report = (rnd: number, gnm: number, marketing: number) => ({
    rndDepreciationYearlyAmount: rnd,
    gnmDepreciationYearlyAmount: gnm,
    marketingDepreciationYearlyAmount: marketing,
    totalDepreciationYearlyAmount: rnd + gnm + marketing,
  });
  const ALL_SET = [
    ['rnd-depreciation', 'rnd'],
    ['gnm-depreciation', 'gnm'],
    ['marketing-depreciation', 'marketing'],
  ] as const;

  it('says nothing when the books and the depreciation report agree to the shekel', () => {
    expect(bookDepreciationIssues(420, report(300, 120, 0), ALL_SET)).toEqual([]);
    // each side rounds its own way: 420.4 against 420.6 is no difference to report
    expect(bookDepreciationIssues(420.4, report(300.6, 120, 0), ALL_SET)).toEqual([]);
    expect(bookDepreciationIssues(421, report(300, 120, 0), ALL_SET)).toHaveLength(1);
  });

  it('says the line takes the manual amount, next to the ledger figure, when 120 is set by hand', () => {
    const [mismatch, ...rest] = bookDepreciationIssues(465, report(300, 120, 0), ALL_SET, 420);
    expect(rest).toEqual([]);
    expect(mismatch.message).toContain('in the ledger for the year is 465');
    expect(mismatch.message).toContain('(120) takes the manual amount 420');
    expect(mismatch.message).toContain('shows 420 for the year');
    expect(mismatch.message).not.toContain('Book depreciation (120) is');

    // a manual 0, as for a year filed with the line empty
    const [zero] = bookDepreciationIssues(465, report(300, 120, 0), ALL_SET, 0);
    expect(zero.message).toContain('(120) takes the manual amount 0.');

    const [negative] = bookDepreciationIssues(-50, report(100, 0, 0), ALL_SET, 300);
    expect(negative.message).toContain('is negative (-50)');
    expect(negative.message).toContain('(120) takes the manual amount 300');
    expect(negative.message).not.toContain('reported as 0');

    // the ledger and the report agree: a manual amount alone is nothing to warn about here
    expect(bookDepreciationIssues(420, report(300, 120, 0), ALL_SET, 0)).toEqual([]);
  });

  it('never writes -0', () => {
    const [issue] = bookDepreciationIssues(-0.4, report(100, 0, 0), ALL_SET);
    expect(issue.message).toContain('for the year, 0.');
    expect(issue.message).not.toContain('-0');
  });

  it('warns that a negative depreciation report total is reported as 0, with no category set', () => {
    const none = [
      [null, 'rnd'],
      [null, 'gnm'],
      [null, 'marketing'],
    ] as const;
    const [issue, ...rest] = bookDepreciationIssues(null, report(-70, 0, 0), none);
    expect(rest).toEqual([]);
    expect(issue.message).toContain('is negative (-70)');
    expect(issue.message).toContain('reported as 0');
    // a manual amount is what the line shows then
    expect(bookDepreciationIssues(null, report(-70, 0, 0), none, 10)).toEqual([]);
  });

  it('says nothing for a business with no depreciation expense category', () => {
    expect(
      bookDepreciationIssues(null, report(300, 120, 0), [
        [null, 'rnd'],
        [null, 'gnm'],
        [null, 'marketing'],
      ]),
    ).toEqual([]);
  });

  it('names both figures when they differ', () => {
    const [issue, ...rest] = bookDepreciationIssues(465, report(300, 120, 0), ALL_SET);
    expect(rest).toEqual([]);
    expect(issue).toMatchObject({ severity: 'WARNING', path: 'taxAdjustment.120' });
    expect(issue.message).toContain('for the year, 465.');
    expect(issue.message).toContain('shows 420 for the year');
    expect(issue.message).toContain('booked to another account');
  });

  it('names a negative ledger total, which the form reports as 0', () => {
    const [issue, ...rest] = bookDepreciationIssues(-50, report(100, 0, 0), ALL_SET);
    expect(rest).toEqual([]);
    expect(issue.severity).toBe('WARNING');
    expect(issue.message).toContain('is negative (-50)');
    expect(issue.message).toContain('reported as 0');
    expect(issue.message).toContain('shows 100 for the year');
  });

  it('names the unset category of a type the depreciation report has an amount for', () => {
    const issues = bookDepreciationIssues(300, report(300, 0, 80), [
      ['rnd-depreciation', 'rnd'],
      [null, 'gnm'],
      [undefined, 'marketing'],
    ]);

    expect(issues.map(issue => issue.severity)).toEqual(['WARNING', 'WARNING']);
    expect(issues[0].message).toContain('shows 380 for the year');
    expect(issues[1].message).toContain('has 80 for the year');
    expect(issues[1].message).toContain('the marketing depreciation expenses tax category');
    // general and management is unset too, but the report has nothing for it
    expect(issues.some(issue => issue.message.includes('general and management'))).toBe(false);
  });
});
