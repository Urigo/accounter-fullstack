import { describe, expect, it } from 'vitest';
import { differsFromFinal, parseStoredReport1322 } from '../final-model.helper.js';
import { buildForms1322 } from '../form-1322.helper.js';
import { CellOverrides } from '../report-1322-cells.helper.js';
import type { Report1322Model } from '../report-1322.helper.js';
import { compareWithTaxReport } from '../tax-report-comparison.helper.js';
import { typedCells } from './typed-cells.js';

/** A made-up year with one sale: bought for 1,000 + 10, sold for 1,584 less 24 */
function model(typed: Record<string, string> = {}): Report1322Model {
  const forms = buildForms1322({
    sales: [
      {
        id: 'sale',
        security: 'Made-up fund',
        date: '2025-03-10',
        turnover: 1584,
        taxWithheld: true,
        foreignIssuer: false,
        account: { bank: 12, branch: 600, account: 100_000 },
        lots: [
          {
            id: 'sale:1',
            quantity: 100,
            purchaseDate: '2024-02-01',
            cost: 1000,
            purchaseCommission: 10,
            indexRatio: 1.05,
            consideration: 1584,
            saleCommission: 24,
          },
        ],
      },
    ],
    rules: { withholding: 'BY_SALE', foreignAsset: 'BY_ISSUER' },
    overrides: new CellOverrides(typedCells(typed)),
    turnover: { firstHalf: 1584, secondHalf: 0 },
  });
  return {
    version: 1,
    ownerId: 'owner',
    year: 2025,
    company: { name: 'Forms Example Ltd', taxFileNumber: '515000000' },
    settings: { withholdingRule: 'BY_SALE', foreignAssetRule: 'BY_ISSUER' },
    taxRate: 23,
    forms,
    salesTotal: 1584,
    annualTurnover: 1584,
    nonTraded: { saleCount: 0, turnover: 0, result: 0 },
    lossesCarriedForward: 0,
    changedCells: [{ cellId: 'row:sale:1:loss', value: '5' }],
    checks: [{ key: 'turnover', status: 'PASS', message: 'Made-up message', details: [] }],
  };
}

const stored = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown;

describe('parseStoredReport1322', () => {
  it('reads back what was stored', () => {
    const typed = model({ 'row:sale:1:loss': '5', 'sale:sale:foreignAsset': 'true' });
    expect(typed.forms[0]!.rows[0]).toMatchObject({
      overridden: ['loss'],
      saleOverridden: ['foreignAsset'],
    });
    expect(parseStoredReport1322(stored(typed))).toEqual(typed);
  });

  it('refuses a copy it does not know how to read', () => {
    expect(parseStoredReport1322(stored({ ...model(), version: 2 }))).toBeNull();
    expect(parseStoredReport1322(stored({ ...model(), forms: undefined }))).toBeNull();
    expect(parseStoredReport1322(null)).toBeNull();
  });
});

describe('differsFromFinal', () => {
  it('sees a change of what is printed', () => {
    expect(differsFromFinal(model(), model())).toBe(false);
    expect(differsFromFinal(model({ 'form:LOCAL-WITHHELD:63': '7' }), model())).toBe(true);
    expect(differsFromFinal({ ...model(), taxRate: 24 }, model())).toBe(true);
  });

  it('ignores the checks, and a typed value equal to the computed one', () => {
    expect(differsFromFinal({ ...model(), checks: [] }, model())).toBe(false);
    const same = model({ 'row:sale:1:consideration': '1560', 'sale:sale:withheld': 'true' });
    expect(differsFromFinal(same, model())).toBe(false);
  });
});

describe('compareWithTaxReport', () => {
  it('goes from the tax report to the forms through the commissions and the inflation', () => {
    // the ledger books 1,584 - 1,000; the forms 1,560 - 1,010 × 1.05
    expect(compareWithTaxReport(model(), 584.4)).toEqual({
      taxReportResult: 584,
      nonTraded: 0,
      commissions: 34,
      inflation: 51,
      formsResult: 499,
      difference: 0,
    });
  });

  it('leaves a typed result and an unbooked sale unexplained', () => {
    expect(compareWithTaxReport(model({ 'row:sale:1:consideration': '1660' }), 584)).toMatchObject({
      formsResult: 599,
      difference: 100,
    });
    expect(compareWithTaxReport(model(), 0)).toMatchObject({ taxReportResult: 0, difference: 584 });
  });

  it('takes out the sales the forms leave out as not traded', () => {
    const nonTraded = { saleCount: 1, turnover: 900, result: -100 };
    expect(compareWithTaxReport({ ...model(), nonTraded }, 484)).toMatchObject({
      nonTraded: -100,
      formsResult: 499,
      difference: 0,
    });
  });

  it('leaves a line with no gain yet out of both results', () => {
    const [form] = model().forms;
    const rows = form!.rows.map(row => ({ ...row, indexRatio: null, realGain: null }));
    expect(
      compareWithTaxReport({ ...model(), forms: [{ ...form!, rows }] }, 584),
    ).toMatchObject({ inflation: 0, formsResult: 0 });
  });

  it('is all zeros for a year without sales', () => {
    expect(compareWithTaxReport({ ...model(), forms: [] }, 0)).toEqual({
      taxReportResult: 0,
      nonTraded: 0,
      commissions: 0,
      inflation: 0,
      formsResult: 0,
      difference: 0,
    });
  });
});
