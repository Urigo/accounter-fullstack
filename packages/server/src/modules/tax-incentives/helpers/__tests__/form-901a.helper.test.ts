import { describe, expect, it } from 'vitest';
import type { Currency } from '../../../../shared/enums.js';
import type { AnnualRevenueRecord } from '../../../reports/helpers/annual-revenue.helper.js';
import type { TaxIncentiveRegimeProto } from '../../types.js';
import { marketOf, populationOf, populationThreshold } from '../form-901a-markets.js';
import {
  buildForm901aMarketsTable,
  compareIsraelRowTo6111,
  findLikelyMisclassifiedIsraeliCustomers,
  form901aGateIssues,
  form901aHeaderIssues,
  form908FiledOnOf,
  largestRemainderRound,
  sortIssuesBySeverity,
  type Form901aHeader,
  type Form901aMarketsTable,
} from '../form-901a.helper.js';
import { taxIncentivesForYear } from '../tax-incentives.helper.js';

let nextId = 0;
function record(overrides: Partial<AnnualRevenueRecord> = {}): AnnualRevenueRecord {
  nextId += 1;
  return {
    id: `record-${nextId}`,
    chargeId: `charge-${nextId}`,
    businessId: 'customer-1',
    country: 'USA',
    amountLocal: 0,
    amountOriginal: 0,
    currency: 'ILS' as Currency,
    date: '2024-06-01',
    description: null,
    reference: null,
    ...overrides,
  };
}

/** Revenue of one customer per country, in whole shekels, one record each. */
function revenueByCountry(amounts: Record<string, number>, overrides = {}) {
  return Object.entries(amounts).map(([country, amountLocal]) =>
    record({ businessId: `customer-${country}`, country, amountLocal, ...overrides }),
  );
}

const build = (records: AnnualRevenueRecord[], year = 2024) =>
  buildForm901aMarketsTable({ year, records, localCurrency: 'ILS' });

const rowOf = (table: Form901aMarketsTable, code: string | null) =>
  table.rows.find(row => row.countryCode === code);

const codes = (table: Form901aMarketsTable) => table.issues.map(issue => issue.code);

describe('marketOf', () => {
  it('is the identity for now', () => {
    expect(marketOf('USA')).toBe('USA');
    expect(marketOf('ISR')).toBe('ISR');
  });
});

describe('populationThreshold', () => {
  it('is 12M in 2011 and 14M in 2012', () => {
    expect(populationThreshold(2011)).toBe(12_000_000);
    expect(populationThreshold(2012)).toBe(14_000_000);
  });

  it('is 14M indexed 1.4% a year (compound, base 2012) from 2013', () => {
    expect(populationThreshold(2013)).toBe(14_196_000);
    expect(populationThreshold(2014)).toBe(Math.round(14_000_000 * 1.014 ** 2));
    expect(populationThreshold(2024)).toBe(Math.round(14_000_000 * 1.014 ** 12));
    expect(populationThreshold(2024)).toBeGreaterThan(16_500_000);
    expect(populationThreshold(2024)).toBeLessThan(16_600_000);
  });

  it('grows every year', () => {
    for (let year = 2013; year < 2040; year += 1) {
      expect(populationThreshold(year + 1)).toBeGreaterThan(populationThreshold(year));
    }
  });

  it('rejects years before the regime', () => {
    expect(() => populationThreshold(2010)).toThrow(RangeError);
    expect(() => populationThreshold(2020.5)).toThrow(RangeError);
  });
});

describe('largestRemainderRound', () => {
  it('rounds shares so they add up to exactly 100.00', () => {
    // plain rounding: 33.33 * 3 = 99.99
    const shares = largestRemainderRound([100 / 3, 100 / 3, 100 / 3], 100, 2);
    expect(shares.reduce((sum, share) => sum + share, 0)).toBeCloseTo(100, 10);
    expect(shares).toEqual([33.34, 33.33, 33.33]);
  });

  it('gives the missing unit to the largest dropped remainder, ties to the earlier value', () => {
    expect(largestRemainderRound([1.4, 1.4, 1.2], 4, 0)).toEqual([2, 1, 1]);
    expect(largestRemainderRound([0.6, 0.6, 0.8], 2, 0)).toEqual([1, 0, 1]);
  });

  it('keeps already exact values and handles float noise', () => {
    expect(largestRemainderRound([0.07 * 100, 93], 100, 2)).toEqual([7, 93]);
    expect(largestRemainderRound([25, 25, 50], 100, 2)).toEqual([25, 25, 50]);
  });

  it('handles negative values', () => {
    const result = largestRemainderRound([-0.5, 10.5], 10, 0);
    expect(result.reduce((sum, value) => sum + value, 0)).toBe(10);
  });
});

describe('buildForm901aMarketsTable rows', () => {
  it('always has an Israel row, even at 0, and always an other-markets row', () => {
    const table = build(revenueByCountry({ USA: 1000 }));
    expect(table.rows.map(row => row.kind)).toEqual(['ISRAEL', 'MARKET', 'OTHER_MARKETS']);
    expect(rowOf(table, 'ISR')).toMatchObject({ revenue: 0, sharePercent: 0 });
    expect(rowOf(table, 'USA')).toMatchObject({ revenue: 1000, sharePercent: 100 });
    expect(rowOf(table, null)).toMatchObject({ revenue: 0, sharePercent: 0 });
  });

  it('has the Israel row and nothing else at 0 when there is no revenue', () => {
    const table = build([]);
    expect(table.rows.map(row => [row.kind, row.revenue, row.sharePercent])).toEqual([
      ['ISRAEL', 0, 0],
      ['OTHER_MARKETS', 0, 0],
    ]);
    expect(table.total).toBe(0);
    expect(codes(table)).toContain('NO_REVENUE');
    expect(table.competitiveness.met).toBe(false);
  });

  it('puts Israel on its row whatever its share', () => {
    const table = build(revenueByCountry({ ISR: 2, USA: 98 }));
    expect(rowOf(table, 'ISR')).toMatchObject({ kind: 'ISRAEL', revenue: 2, sharePercent: 2 });
  });

  it('gives a market above 5% a row of its own, largest first, and sums the rest', () => {
    const table = build(revenueByCountry({ ISR: 300, DEU: 200, USA: 400, FRA: 50, NLD: 30, CAN: 20 }));
    expect(table.rows.map(row => row.countryCode)).toEqual(['ISR', 'USA', 'DEU', null]);
    const other = rowOf(table, null);
    expect(other).toMatchObject({ kind: 'OTHER_MARKETS', revenue: 100, sharePercent: 10 });
    expect(other?.population).toBeNull();
    expect(table.total).toBe(1000);
  });

  it('puts a market at exactly 5% in other markets, and one just above in its own row', () => {
    // 50 of 1000 is exactly 5%
    const atFive = build(revenueByCountry({ ISR: 500, USA: 450, FRA: 50 }));
    expect(atFive.rows.map(row => row.countryCode)).toEqual(['ISR', 'USA', null]);
    expect(rowOf(atFive, null)?.revenue).toBe(50);

    const above = build(revenueByCountry({ ISR: 500, USA: 449, FRA: 51 }));
    expect(above.rows.map(row => row.countryCode)).toEqual(['ISR', 'USA', 'FRA', null]);
  });

  it('compares the exact share, not the rounded one', () => {
    // FRA has 5.0001% of 10,000: it prints as 5.00% but is strictly above 5%
    const above = build([
      record({ businessId: 'a', country: 'ISR', amountLocal: 9499.99 }),
      record({ businessId: 'b', country: 'FRA', amountLocal: 500.01 }),
    ]);
    expect(rowOf(above, 'FRA')?.kind).toBe('MARKET');
    expect(rowOf(above, 'FRA')?.sharePercent).toBe(5);

    // 5% exactly
    const exact = build(revenueByCountry({ ISR: 9500, FRA: 500 }));
    expect(rowOf(exact, 'FRA')).toBeUndefined();
    expect(rowOf(exact, null)?.revenue).toBe(500);
  });

  it('works in agorot: exactly 5% with cents is still other markets', () => {
    const table = build([
      record({ businessId: 'a', country: 'USA', amountLocal: 190.0 }),
      record({ businessId: 'b', country: 'FRA', amountLocal: 10.0 }),
    ]);
    // 10 / 200 = 5%
    expect(table.rows.map(row => row.countryCode)).toEqual(['ISR', 'USA', null]);
  });

  it('returns more than 4 individual markets all, with an issue', () => {
    const table = build(revenueByCountry({ ISR: 100, USA: 200, DEU: 200, FRA: 200, GBR: 150, CAN: 150 }));
    const markets = table.rows.filter(row => row.kind === 'MARKET');
    expect(markets).toHaveLength(5);
    expect(codes(table)).toContain('TOO_MANY_MARKETS');
  });

  it('does not raise the issue for exactly 4 individual markets', () => {
    const table = build(revenueByCountry({ ISR: 100, USA: 300, DEU: 200, FRA: 200, GBR: 200 }));
    expect(table.rows.filter(row => row.kind === 'MARKET')).toHaveLength(4);
    expect(codes(table)).not.toContain('TOO_MANY_MARKETS');
  });

  it('sorts equal markets by code so the output is stable', () => {
    const table = build(revenueByCountry({ ISR: 100, GBR: 300, DEU: 300, FRA: 300 }));
    expect(table.rows.map(row => row.countryCode)).toEqual(['ISR', 'DEU', 'FRA', 'GBR', null]);
  });

  it('does not put any market in its own row when the total is not positive', () => {
    const table = build(revenueByCountry({ USA: -100 }));
    expect(table.rows.map(row => row.kind)).toEqual(['ISRAEL', 'OTHER_MARKETS']);
    expect(codes(table)).toContain('NO_REVENUE');
  });

  it('names markets from the given names, falling back to the code', () => {
    const table = buildForm901aMarketsTable({
      year: 2024,
      records: revenueByCountry({ ISR: 100, USA: 400, ZZZ: 400 }),
      localCurrency: 'ILS',
      marketNames: new Map([['USA', 'United States']]),
    });
    expect(rowOf(table, 'USA')?.countryName).toBe('United States');
    expect(rowOf(table, 'ZZZ')?.countryName).toBe('ZZZ');
    expect(rowOf(table, null)?.countryName).toBeNull();
  });
});

describe('buildForm901aMarketsTable rounding', () => {
  it('rounds revenue to whole shekels and shares to 2 decimals', () => {
    const table = build([
      record({ businessId: 'a', country: 'ISR', amountLocal: 100.4 }),
      record({ businessId: 'b', country: 'USA', amountLocal: 300.3 }),
    ]);
    // 400.7 rounds to 401: the missing shekel goes to the larger dropped remainder (100.4)
    expect(rowOf(table, 'ISR')?.revenue).toBe(101);
    expect(rowOf(table, 'USA')?.revenue).toBe(300);
    expect(table.total).toBe(401);
    expect(rowOf(table, 'USA')?.sharePercent).toBeCloseTo(74.94, 10);
    expect(rowOf(table, 'ISR')?.sharePercent).toBeCloseTo(25.06, 10);
  });

  it('makes the shares add up to exactly 100.00 (largest remainder)', () => {
    // three equal thirds: plain rounding would print 33.33 x 3 = 99.99
    const table = build(revenueByCountry({ ISR: 1, USA: 1, DEU: 1 }));
    const sum = table.rows.reduce((total, row) => total + row.sharePercent, 0);
    expect(sum).toBeCloseTo(100, 10);
    expect(table.rows.map(row => row.sharePercent).sort()).toEqual([0, 33.33, 33.33, 33.34]);
  });

  it('makes the revenues add up to the rounded total', () => {
    // 0.5 + 0.5 + 0.5 = 1.5: plain rounding gives 3 against a total of 2
    const table = build([
      record({ businessId: 'a', country: 'ISR', amountLocal: 0.5 }),
      record({ businessId: 'b', country: 'USA', amountLocal: 0.5 }),
      record({ businessId: 'c', country: 'FRA', amountLocal: 0.5 }),
    ]);
    const sum = table.rows.reduce((total, row) => total + row.revenue, 0) + table.unattributedRevenue;
    expect(sum).toBe(table.total);
  });

  it('adds up for many random splits', () => {
    let seed = 12345;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed / 2 ** 31;
    };
    for (let run = 0; run < 100; run += 1) {
      const amounts: Record<string, number> = {};
      for (const code of ['ISR', 'USA', 'DEU', 'FRA', 'GBR', 'CAN', 'JPN', 'IND']) {
        if (random() > 0.3) {
          amounts[code] = Math.round(random() * 1_000_000) / 100;
        }
      }
      const table = build(
        revenueByCountry(amounts).concat(
          random() > 0.5 ? [record({ businessId: null, country: null, amountLocal: random() * 100 })] : [],
        ),
      );
      const shareSum = table.rows.reduce((total, row) => total + row.sharePercent, 0);
      const revenueSum = table.rows.reduce((total, row) => total + row.revenue, 0);
      if (table.total > 0) {
        const unattributedShare = 100 - shareSum;
        expect(unattributedShare).toBeGreaterThanOrEqual(-1e-9);
        expect(revenueSum + table.unattributedRevenue).toBe(table.total);
      }
    }
  });
});

describe('buildForm901aMarketsTable unattributed revenue', () => {
  it('counts it in the total (the denominator) and returns it separately, as an error', () => {
    const table = build([
      ...revenueByCountry({ ISR: 500, USA: 300 }),
      record({ businessId: null, country: null, amountLocal: 200 }),
    ]);
    expect(table.total).toBe(1000);
    expect(table.unattributedRevenue).toBe(200);
    // shares are of the whole 1000: the rows add up to 80%, not 100%
    expect(rowOf(table, 'ISR')?.sharePercent).toBe(50);
    expect(rowOf(table, 'USA')?.sharePercent).toBe(30);
    expect(table.rows.reduce((sum, row) => sum + row.sharePercent, 0)).toBeCloseTo(80, 10);
    const issue = table.issues.find(item => item.code === 'UNATTRIBUTED_REVENUE');
    expect(issue?.severity).toBe('ERROR');
  });

  it('treats a record with a customer but no country as unattributed', () => {
    const table = build([record({ businessId: 'x', country: null, amountLocal: 100 })]);
    expect(table.unattributedRevenue).toBe(100);
    expect(table.total).toBe(100);
  });

  it('raises no issue when everything is attributed', () => {
    const table = build(revenueByCountry({ ISR: 500, USA: 500 }));
    expect(table.unattributedRevenue).toBe(0);
    expect(codes(table)).not.toContain('UNATTRIBUTED_REVENUE');
  });

  it('does not let unattributed revenue make a market exceed 5%', () => {
    // USA is 40 of 1000 = 4% of the total, although 40 of 800 attributed = 5%+
    const table = build([
      ...revenueByCountry({ ISR: 760, USA: 40 }),
      record({ businessId: null, country: null, amountLocal: 200 }),
    ]);
    expect(rowOf(table, 'USA')).toBeUndefined();
    expect(rowOf(table, null)?.revenue).toBe(40);
  });
});

describe('population threshold per market', () => {
  it('returns the population and whether it meets the threshold', () => {
    const table = build(revenueByCountry({ ISR: 100, USA: 500, SWE: 200, NLD: 200 }), 2024);
    expect(rowOf(table, 'USA')).toMatchObject({
      population: populationOf('USA')?.population,
      meetsPopulationThreshold: true,
    });
    expect(rowOf(table, 'SWE')).toMatchObject({ meetsPopulationThreshold: false });
    // NLD: 17.9M against 16.5M in 2024, but under the 2030 one
    expect(rowOf(table, 'NLD')?.meetsPopulationThreshold).toBe(true);
    expect(build(revenueByCountry({ ISR: 100, NLD: 900 }), 2036).rows[1].meetsPopulationThreshold).toBe(false);
  });

  it('applies the threshold of the year', () => {
    // a 13M market: a threshold in 2011 (12M) but not in 2012 (14M)
    expect(populationOf('USA')!.population).toBeGreaterThan(populationThreshold(2036));
    expect(populationThreshold(2011)).toBeLessThan(13_000_000);
    expect(populationThreshold(2012)).toBeGreaterThan(13_000_000);
  });

  it('marks on the form the markets BELOW the threshold, and not Israel or other markets', () => {
    const table = build(revenueByCountry({ ISR: 100, USA: 500, SWE: 400 }));
    expect(rowOf(table, 'USA')?.markOnForm).toBe(false);
    expect(rowOf(table, 'SWE')?.markOnForm).toBe(true);
    expect(rowOf(table, 'ISR')?.markOnForm).toBeNull();
    expect(rowOf(table, null)?.markOnForm).toBeNull();
  });

  it('gives null and an issue for an unknown population', () => {
    const table = build(revenueByCountry({ ISR: 100, ZZZ: 900 }));
    expect(rowOf(table, 'ZZZ')).toMatchObject({
      population: null,
      meetsPopulationThreshold: null,
      markOnForm: null,
    });
    const issue = table.issues.find(item => item.code === 'MARKET_POPULATION_UNKNOWN');
    expect(issue?.severity).toBe('WARNING');
    expect(issue?.message).toContain('ZZZ');
    expect(issue?.message).toContain('by hand');
  });

  it('does not raise a population issue for markets in other markets', () => {
    const table = build(revenueByCountry({ ISR: 500, USA: 480, ZZZ: 20 }));
    expect(codes(table)).not.toContain('MARKET_POPULATION_UNKNOWN');
  });

  it('exposes the threshold of the year', () => {
    expect(build([], 2013).populationThreshold).toBe(14_196_000);
  });
});

describe('competitiveness', () => {
  it('is met with 25% or more to a market that meets the threshold', () => {
    const table = build(revenueByCountry({ ISR: 750, USA: 250 }));
    expect(table.competitiveness).toMatchObject({
      met: true,
      marketCode: 'USA',
      share: 25,
      requiredSharePercent: 25,
    });
    expect(codes(table)).not.toContain('COMPETITIVENESS_NOT_MET');
  });

  it('is not met just below 25%', () => {
    const table = build(revenueByCountry({ ISR: 751, USA: 249 }));
    expect(table.competitiveness.met).toBe(false);
    expect(table.competitiveness).toMatchObject({ marketCode: 'USA', share: 24.9 });
    const issue = table.issues.find(item => item.code === 'COMPETITIVENESS_NOT_MET');
    expect(issue?.severity).toBe('WARNING');
  });

  it('is not met when the biggest market is below the population threshold', () => {
    // Sweden has 90% of the sales but 10.5M inhabitants; the US has 10%
    const table = build(revenueByCountry({ ISR: 0, SWE: 900, USA: 100 }));
    expect(table.competitiveness.met).toBe(false);
    expect(table.competitiveness.marketCode).toBe('USA');
    expect(table.competitiveness.share).toBe(10);
  });

  it('does not count Israel, whose population is below the threshold', () => {
    const table = build(revenueByCountry({ ISR: 1000 }));
    expect(table.competitiveness).toMatchObject({ met: false, marketCode: null, share: null });
  });

  it('picks the largest qualifying market', () => {
    const table = build(revenueByCountry({ ISR: 100, USA: 300, DEU: 600 }));
    expect(table.competitiveness).toMatchObject({ met: true, marketCode: 'DEU', share: 60 });
  });

  it('uses the market of the year: a market of 17M passes in 2024 and fails in 2036', () => {
    expect(build(revenueByCountry({ ISR: 100, NLD: 900 }), 2024).competitiveness.met).toBe(true);
    expect(build(revenueByCountry({ ISR: 100, NLD: 900 }), 2036).competitiveness.met).toBe(false);
  });

  it('says when an unknown market could satisfy the condition', () => {
    const table = build(revenueByCountry({ ISR: 500, ZZZ: 500 }));
    expect(table.competitiveness.met).toBe(false);
    const issue = table.issues.find(item => item.code === 'COMPETITIVENESS_NOT_MET');
    expect(issue?.message).toContain('ZZZ');
  });

  it('counts unattributed revenue in the denominator', () => {
    // 250 of the 900 attributed would pass (27.8%), but of the 1,100 in all it does not (22.7%)
    const table = build([
      ...revenueByCountry({ ISR: 650, USA: 250 }),
      record({ businessId: null, country: null, amountLocal: 200 }),
    ]);
    expect(table.competitiveness.met).toBe(false);
  });
});

describe('likely misclassified Israeli customers', () => {
  it('flags an Israeli customer invoiced in a foreign currency, one entry per customer', () => {
    const records = [
      record({ businessId: 'c1', country: 'ISR', currency: 'USD' as Currency, amountLocal: 3600 }),
      record({ businessId: 'c1', country: 'ISR', currency: 'EUR' as Currency, amountLocal: 400 }),
      record({ businessId: 'c1', country: 'ISR', currency: 'ILS' as Currency, amountLocal: 99 }),
      record({ businessId: 'c2', country: 'ISR', currency: 'ILS' as Currency, amountLocal: 1000 }),
      record({ businessId: 'c3', country: 'USA', currency: 'USD' as Currency, amountLocal: 500 }),
    ];
    expect(findLikelyMisclassifiedIsraeliCustomers(records, 'ILS')).toEqual([
      { businessId: 'c1', currencies: ['EUR', 'USD'], recordCount: 2, amountLocal: 4000 },
    ]);
  });

  it('ignores records with no customer', () => {
    const records = [
      record({ businessId: null, country: null, currency: 'USD' as Currency, amountLocal: 5 }),
    ];
    expect(findLikelyMisclassifiedIsraeliCustomers(records, 'ILS')).toEqual([]);
  });

  it('raises a warning naming the customer', () => {
    const table = buildForm901aMarketsTable({
      year: 2024,
      records: [
        record({ businessId: 'c1', country: 'ISR', currency: 'USD' as Currency, amountLocal: 3600 }),
        record({ businessId: 'c2', country: 'USA', amountLocal: 1000 }),
      ],
      localCurrency: 'ILS',
      customerNames: new Map([['c1', 'Acme Inc.']]),
    });
    const issue = table.issues.find(item => item.code === 'LIKELY_MISCLASSIFIED_ISRAELI_CUSTOMER');
    expect(issue?.severity).toBe('WARNING');
    expect(issue?.message).toContain('Acme Inc.');
    expect(issue?.message).toContain('USD');
  });

  it('raises nothing for an Israeli customer in shekels', () => {
    const table = build(revenueByCountry({ ISR: 100, USA: 100 }));
    expect(codes(table)).not.toContain('LIKELY_MISCLASSIFIED_ISRAELI_CUSTOMER');
  });
});

let nextRegimeId = 0;
function regime(overrides: Partial<TaxIncentiveRegimeProto> = {}): TaxIncentiveRegimeProto {
  nextRegimeId += 1;
  return {
    id: `regime-${nextRegimeId}`,
    ownerId: 'owner-1',
    regime: 'PREFERRED_ENTERPRISE',
    isIndustrial: true,
    developmentArea: 'AREA_A',
    fromYear: 2020,
    toYear: null,
    electionYear: null,
    form908FiledOn: null,
    noticeDate: null,
    taxRulingReference: null,
    ...overrides,
  };
}

const fullHeader: Form901aHeader = {
  companyName: 'Acme Ltd',
  taxFileNumber: '514000000',
  address: 'Herzl 1, Tel Aviv',
  activityDomain: 'Software',
  assessingOffice: 'Tel Aviv 3',
  form908FiledOn: '2020-05-01',
  developmentArea: 'AREA_A',
};

describe('gate', () => {
  it('has no issue when an industrial preferred enterprise is in force', () => {
    const incentives = taxIncentivesForYear([regime()], 2024);
    expect(incentives.requiresForm901a).toBe(true);
    expect(form901aGateIssues(incentives, 2024)).toEqual([]);
  });

  it('raises an INFO when the form is not required, with no regime', () => {
    const issues = form901aGateIssues(taxIncentivesForYear([], 2024), 2024);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ code: 'FORM_NOT_REQUIRED', severity: 'INFO' });
  });

  it('raises an INFO for a regime that does not require it', () => {
    const incentives = taxIncentivesForYear([regime({ isIndustrial: false })], 2024);
    expect(incentives.requiresForm901a).toBe(false);
    expect(form901aGateIssues(incentives, 2024)[0].severity).toBe('INFO');
  });
});

describe('header issues', () => {
  const issueCodes = (header: Form901aHeader, regimes: TaxIncentiveRegimeProto[], year = 2024) =>
    form901aHeaderIssues(header, taxIncentivesForYear(regimes, year), year).map(i => i.code);

  it('has no issue for a complete header', () => {
    expect(issueCodes(fullHeader, [regime({ electionYear: 2020, form908FiledOn: '2020-05-01' })])).toEqual([]);
  });

  it('warns when no regime is in force', () => {
    expect(issueCodes(fullHeader, [])).toEqual(['NO_ACTIVE_REGIME']);
  });

  it('warns about a missing development area', () => {
    expect(issueCodes(fullHeader, [regime({ developmentArea: null })])).toEqual([
      'NO_DEVELOPMENT_AREA',
    ]);
  });

  it('warns about a missing 908 date only when the regime has an election year', () => {
    const header = { ...fullHeader, form908FiledOn: null };
    expect(issueCodes(header, [regime({ electionYear: null })])).toEqual([]);
    expect(issueCodes(header, [regime({ electionYear: 2020 })])).toEqual(['NO_FORM_908_DATE']);
  });

  it('warns about the other missing header data', () => {
    expect(
      issueCodes(
        { ...fullHeader, activityDomain: null, taxFileNumber: null, assessingOffice: null, address: null },
        [regime()],
      ),
    ).toEqual(['NO_ACTIVITY_DOMAIN', 'NO_TAX_FILE_NUMBER', 'NO_ASSESSING_OFFICE', 'NO_ADDRESS']);
  });

  it('takes the 908 date of the first active regime that has one', () => {
    const incentives = taxIncentivesForYear(
      [
        regime({ regime: 'PREFERRED_ENTERPRISE', form908FiledOn: null }),
        regime({ regime: 'SPECIAL_PREFERRED_ENTERPRISE', form908FiledOn: '2021-02-03' }),
        regime({ regime: 'APPROVED_ENTERPRISE', toYear: 2019 }),
      ],
      2024,
    );
    expect(form908FiledOnOf(incentives)).toBe('2021-02-03');
    expect(form908FiledOnOf(taxIncentivesForYear([], 2024))).toBeNull();
  });
});

describe('6111 cross-check', () => {
  it('accepts a difference of up to 1 shekel of rounding', () => {
    expect(compareIsraelRowTo6111(1000, 1000)).toBeNull();
    expect(compareIsraelRowTo6111(1000, 1001)).toBeNull();
    expect(compareIsraelRowTo6111(1001, 1000)).toBeNull();
  });

  it('warns beyond that', () => {
    const issue = compareIsraelRowTo6111(1000, 1002);
    expect(issue).toMatchObject({ code: 'FORM_6111_DOMESTIC_REVENUE_MISMATCH', severity: 'WARNING' });
    expect(issue?.message).toContain('1010 + 1030');
    expect(compareIsraelRowTo6111(1000, 990)?.severity).toBe('WARNING');
  });
});

describe('sortIssuesBySeverity', () => {
  it('puts errors first, then warnings, then info, keeping the order within a severity', () => {
    const issue = (code: string, severity: 'ERROR' | 'WARNING' | 'INFO') => ({
      code,
      severity,
      message: code,
    });
    expect(
      sortIssuesBySeverity([
        issue('a', 'INFO'),
        issue('b', 'WARNING'),
        issue('c', 'ERROR'),
        issue('d', 'WARNING'),
        issue('e', 'ERROR'),
      ]).map(item => item.code),
    ).toEqual(['c', 'e', 'b', 'd', 'a']);
  });
});
