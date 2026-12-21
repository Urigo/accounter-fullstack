import { describe, expect, it } from 'vitest';
import { generateReport, parseReport } from '@accounter/shaam6111-generator';
import type { Shaam6111Data } from '../../../../__generated__/types.js';
import {
  buildBalanceSheetEntries,
  buildProfitAndLossEntries,
  buildTaxAdjustmentEntries,
  fileEntries,
  netAmountsByFinancialEntity,
  retainedProfitFromProfitAndLoss,
} from '../shaam6111-computation.helper.js';
import {
  convertLocalReportDataToShaam6111ReportData,
  hasReportBalance,
  irsCodesByEntity,
  RETAINED_EARNINGS_CODE,
  resolveReportIrsCodes,
  unmappedReportBalances,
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

describe('resolveReportIrsCodes', () => {
  const SORT_CODES = [
    { owner_id: 'owner-a', key: 100, default_irs_code: 7110 },
    { owner_id: 'owner-a', key: 200, default_irs_code: null },
  ];

  it('uses the sort code default of the entity owner when it has no IRS code of its own', () => {
    const codes = resolveReportIrsCodes(
      [
        { id: 'default', irs_code: null, sort_code: 100, owner_id: 'owner-a' },
        { id: 'own-code', irs_code: 7120, sort_code: 200, owner_id: 'owner-a' },
        { id: 'unmapped', irs_code: null, sort_code: 200, owner_id: 'owner-a' },
      ],
      SORT_CODES,
    );
    expect(codes.get('default')).toBe(7110);
    expect(codes.get('own-code')).toBe(7120);
    expect(codes.has('unmapped')).toBe(false);
  });

  it('places the dividend category in retained earnings when it has no IRS code', () => {
    const entities = [
      { id: 'dividends', irs_code: null, sort_code: 200, owner_id: 'owner-a' },
      { id: 'own-dividends', irs_code: 9990, sort_code: null, owner_id: 'owner-a' },
    ];
    expect(
      resolveReportIrsCodes(entities, SORT_CODES, { dividendTaxCategoryId: 'dividends' }).get(
        'dividends',
      ),
    ).toBe(RETAINED_EARNINGS_CODE);
    // its own IRS code wins
    expect(
      resolveReportIrsCodes(entities, SORT_CODES, { dividendTaxCategoryId: 'own-dividends' }).get(
        'own-dividends',
      ),
    ).toBe(9990);
    expect(resolveReportIrsCodes(entities, SORT_CODES).has('dividends')).toBe(false);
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

describe('unmappedReportBalances', () => {
  it('returns the entities with a balance up to year end and no IRS code', () => {
    const cumulative = new Map([
      ['mapped', 500],
      ['unmapped', -300],
      ['unmapped-zero', 0.2],
    ]);
    expect(unmappedReportBalances(cumulative, new Map([['mapped', 1000]]))).toEqual(
      new Map([['unmapped', -300]]),
    );
  });
});
