import type { Injector } from 'graphql-modules';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import {
  collectSecuritiesAnnualTurnover,
  type SecuritiesAnnualTurnover,
} from '../../../reports/helpers/securities-annual-turnover.helper.js';
import type { Report1214AmountProto } from '../../types.js';
import { computeMainFormAmounts } from '../report-1214-amounts.helper.js';
import {
  loadReport1214SecuritiesTurnover,
  securitiesTurnoverIssues,
} from '../report-1214-securities-turnover.helper.js';

vi.mock('../../../reports/helpers/securities-annual-turnover.helper.js', () => ({
  collectSecuritiesAnnualTurnover: vi.fn(),
}));

const YEAR = 2025;

const turnoverOf = (overrides: Partial<SecuritiesAnnualTurnover> = {}): SecuritiesAnnualTurnover => ({
  firstHalf: 7000,
  secondHalf: 6500,
  total: 13_500,
  saleCommissions: 50,
  saleCount: 4,
  nonTradedSales: [],
  nonTradedTotal: 0,
  unmarkedSaleCount: 0,
  unpricedSaleCount: 0,
  unmatchedCancellationCount: 0,
  yearEnded: true,
  staleAccountCount: 0,
  issues: [],
  sales: [],
  executionsById: new Map(),
  ...overrides,
});

const row = (source: Report1214AmountProto['source'], amount: number) => ({
  code: '029',
  amount,
  source,
  computedAmount: 13_500,
});

describe('code 029', () => {
  const compute = (securitiesTurnover?: SecuritiesAnnualTurnover | null) =>
    computeMainFormAmounts({
      year: YEAR,
      tax: null,
      profile: { rdInvestments: [] },
      securitiesTurnover,
    }).amounts;

  it('is the turnover of the year, before commissions', () => {
    expect(compute(turnoverOf())).toEqual({ '029': 13_500 });
  });

  it('is left out when there are no sales, or they were not read', () => {
    expect(compute(turnoverOf({ total: 0 }))).toEqual({});
    expect(compute(null)).toEqual({});
    expect(compute()).toEqual({});
  });
});

describe('securitiesTurnoverIssues', () => {
  it('is silent about a complete turnover the report uses', () => {
    expect(securitiesTurnoverIssues(YEAR, turnoverOf(), [row('COMPUTED', 13_500)])).toEqual([]);
    expect(securitiesTurnoverIssues(YEAR, turnoverOf(), [row('OVERRIDE', 13_500)])).toEqual([]);
    expect(securitiesTurnoverIssues(YEAR, null, [row('OVERRIDE', 5)])).toEqual([]);
  });

  it('notes an override that differs from the computed turnover', () => {
    expect(securitiesTurnoverIssues(YEAR, turnoverOf(), [row('OVERRIDE', 100)])).toEqual([
      expect.objectContaining({
        ruleId: 'accounter.amounts.securitiesTurnoverOverridden',
        severity: 'info',
        code: '029',
      }),
    ]);
  });

  it('does not hold an override against a year without sales, which may be at another bank', () => {
    const none = turnoverOf({ total: 0, firstHalf: 0, secondHalf: 0, saleCount: 0 });
    expect(securitiesTurnoverIssues(YEAR, none, [row('OVERRIDE', 100)])).toEqual([]);
  });

  it('warns about a computed amount of a year that has not ended', () => {
    const running = turnoverOf({ yearEnded: false });
    const incomplete = expect.objectContaining({
      ruleId: 'accounter.amounts.securitiesTurnoverIncomplete',
      severity: 'warning',
    });
    expect(securitiesTurnoverIssues(YEAR, running, [row('COMPUTED', 13_500)])).toEqual([
      incomplete,
    ]);
    expect(securitiesTurnoverIssues(YEAR, running, [row('OVERRIDE', 13_500)])).toEqual([]);
    expect(securitiesTurnoverIssues(YEAR, running, [])).toEqual([]);
  });

  it('warns about accounts not read to the end of the year, unless an amount is set by hand', () => {
    const stale = turnoverOf({ staleAccountCount: 1 });
    expect(securitiesTurnoverIssues(YEAR, stale, [row('COMPUTED', 13_500)])).toHaveLength(1);
    expect(securitiesTurnoverIssues(YEAR, stale, [])).toHaveLength(1);
    expect(securitiesTurnoverIssues(YEAR, stale, [row('OVERRIDE', 13_500)])).toEqual([]);
  });

  it('names the sales left out as not traded, unless an amount is set by hand', () => {
    const marked = turnoverOf({
      nonTradedSales: [{ id: 'sale' }] as SecuritiesAnnualTurnover['nonTradedSales'],
      nonTradedTotal: 900,
      unmarkedSaleCount: 2,
    });
    expect(securitiesTurnoverIssues(YEAR, marked, [row('COMPUTED', 13_500)])).toMatchObject([
      { severity: 'warning', message: expect.stringContaining('(sales: 1, amount: 900)') },
      { severity: 'warning', message: expect.stringContaining('(sales: 2)') },
    ]);
    expect(securitiesTurnoverIssues(YEAR, marked, [])).toHaveLength(2);
    expect(securitiesTurnoverIssues(YEAR, marked, [row('OVERRIDE', 13_500)])).toEqual([]);
  });

  it('warns about sales left out, even when no amount is left', () => {
    const issues = securitiesTurnoverIssues(
      YEAR,
      turnoverOf({ total: 0, unpricedSaleCount: 1, unmatchedCancellationCount: 2 }),
      [],
    );
    expect(issues.map(issue => [issue.ruleId, issue.severity])).toEqual([
      ['accounter.amounts.securitiesTurnoverIncomplete', 'warning'],
      ['accounter.amounts.securitiesTurnoverIncomplete', 'warning'],
    ]);
  });
});

describe('loadReport1214SecuritiesTurnover', () => {
  const injector = {
    get: () => ({ getBusinessPreference: async () => Currency.Ils }),
  } as unknown as Injector;

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(collectSecuritiesAnnualTurnover).mockResolvedValue(turnoverOf());
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.mocked(collectSecuritiesAnnualTurnover).mockReset();
  });

  it("reads the turnover in the owner's currency", async () => {
    expect(await loadReport1214SecuritiesTurnover(injector, 'owner', YEAR)).toEqual({
      turnover: turnoverOf(),
      issues: [],
    });
    expect(collectSecuritiesAnnualTurnover).toHaveBeenCalledWith(injector, {
      ownerId: 'owner',
      year: YEAR,
      localCurrency: Currency.Ils,
    });
  });

  it('reads nothing for a year without a form', async () => {
    expect(await loadReport1214SecuritiesTurnover(injector, 'owner', 1999)).toEqual({
      turnover: null,
      issues: [],
    });
    expect(collectSecuritiesAnnualTurnover).not.toHaveBeenCalled();
  });

  it('warns when the sales cannot be read, and lets the report go on', async () => {
    vi.mocked(collectSecuritiesAnnualTurnover).mockRejectedValue(new Error('mock failure'));
    const result = await loadReport1214SecuritiesTurnover(injector, 'owner', YEAR);
    expect(result.turnover).toBeNull();
    expect(result.issues).toEqual([
      expect.objectContaining({
        ruleId: 'accounter.amounts.securitiesTurnoverFailed',
        severity: 'warning',
        code: '029',
      }),
    ]);
    // the cause stays in the log
    expect(result.issues[0].message).not.toContain('mock failure');
  });
});
