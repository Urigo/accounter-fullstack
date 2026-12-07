import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TAX_RATE_CONSISTENCY_RULES } from '../../../tax-incentives/helpers/tax-rate-consistency.helper.js';
import { TaxIncentivesProvider } from '../../../tax-incentives/providers/tax-incentives.provider.js';
import { taxRateConsistencyIssues } from '../shaam6111-tax-rate.helper.js';

const isActiveReportOwner = vi.hoisted(() => vi.fn());
vi.mock('../../../auth/helpers/report-owner.helper.js', () => ({ isActiveReportOwner }));

const OWNER_ID = '00000000-0000-0000-0000-0000000000AA';
const YEAR = 2024;

function regimeRow(regime = 'PREFERRED_ENTERPRISE') {
  return {
    id: 'r',
    owner_id: OWNER_ID,
    regime,
    is_industrial: false,
    development_area: null,
    from_year: 2020,
    to_year: null,
    election_year: null,
    form_908_filed_on: null,
    notice_date: null,
    tax_ruling_reference: null,
  };
}

const load = vi.fn();
const injector = {
  get: (token: unknown) => {
    if (token === TaxIncentivesProvider) {
      return { getRegimesByOwnerIdLoader: { load } };
    }
    throw new Error('unexpected provider');
  },
} as unknown as Injector;

const run = (taxRate: number, regularTaxRate: number) =>
  taxRateConsistencyIssues(injector, { ownerId: OWNER_ID, year: YEAR, taxRate, regularTaxRate });

beforeEach(() => {
  isActiveReportOwner.mockReset();
  load.mockReset();
});

describe('taxRateConsistencyIssues', () => {
  describe('for the active business', () => {
    beforeEach(() => isActiveReportOwner.mockResolvedValue(true));

    it('turns findings into WARNING issues with a path and a rule id', async () => {
      load.mockResolvedValue([regimeRow()]);
      // a preferred regime, but the tax rate is the regular 23%
      const issues = await run(0.23, 0.23);
      expect(issues).toEqual([
        {
          severity: 'WARNING',
          path: 'taxAdjustment.taxRate',
          ruleId: TAX_RATE_CONSISTENCY_RULES.regimeWithRegularRate,
          message: expect.stringContaining('regular rate 23%'),
        },
      ]);
      expect(isActiveReportOwner).toHaveBeenCalledWith(injector, OWNER_ID);
      expect(load).toHaveBeenCalledWith(OWNER_ID.toLowerCase());
    });

    it('does not swap the tax rate and the regular rate', async () => {
      // reduced 16% against a regular 23%, with a regime: consistent
      load.mockResolvedValue([regimeRow()]);
      expect(await run(0.16, 0.23)).toEqual([]);
      // swapped, it would read as a rate above the regular one
      load.mockResolvedValue([]);
      const swapped = await run(0.23, 0.16);
      expect(swapped.map(i => i.ruleId)).toEqual([TAX_RATE_CONSISTENCY_RULES.rateAboveRegularRate]);
      // and the reduced rate with no regime reads as such
      const noRegime = await run(0.16, 0.23);
      expect(noRegime.map(i => i.ruleId)).toEqual([
        TAX_RATE_CONSISTENCY_RULES.reducedRateWithoutRegime,
      ]);
      expect(noRegime[0].message).toContain('16%');
      expect(noRegime[0].message).toContain('23%');
    });

    it('is silent when the rate and the regimes agree', async () => {
      load.mockResolvedValue([]);
      expect(await run(0.23, 0.23)).toEqual([]);
    });
  });

  describe('for another business', () => {
    it('adds the "not checked" info note and loads no regimes', async () => {
      isActiveReportOwner.mockResolvedValue(false);
      const issues = await run(0.16, 0.23);
      expect(issues).toEqual([
        {
          severity: 'INFO',
          path: 'taxAdjustment.taxRate',
          ruleId: TAX_RATE_CONSISTENCY_RULES.notChecked,
          message: expect.stringContaining('was not checked'),
        },
      ]);
      expect(load).not.toHaveBeenCalled();
    });

    it('does the same when there is no active business (FORBIDDEN)', async () => {
      isActiveReportOwner.mockRejectedValue(
        new GraphQLError('No active business', { extensions: { code: 'FORBIDDEN' } }),
      );
      const issues = await run(0.16, 0.23);
      expect(issues.map(i => [i.severity, i.ruleId])).toEqual([
        ['INFO', TAX_RATE_CONSISTENCY_RULES.notChecked],
      ]);
      expect(load).not.toHaveBeenCalled();
    });
  });

  it('propagates any other failure of the active-business check', async () => {
    const failure = new Error('auth context unavailable');
    isActiveReportOwner.mockRejectedValue(failure);
    await expect(run(0.16, 0.23)).rejects.toBe(failure);
    const other = new GraphQLError('boom', { extensions: { code: 'INTERNAL_SERVER_ERROR' } });
    isActiveReportOwner.mockRejectedValue(other);
    await expect(run(0.16, 0.23)).rejects.toBe(other);
  });

  it('propagates a failure to load the regimes (nothing is caught or turned into an issue)', async () => {
    isActiveReportOwner.mockResolvedValue(true);
    const failure = new Error('regimes unavailable');
    load.mockRejectedValue(failure);
    await expect(run(0.16, 0.23)).rejects.toBe(failure);
  });
});
