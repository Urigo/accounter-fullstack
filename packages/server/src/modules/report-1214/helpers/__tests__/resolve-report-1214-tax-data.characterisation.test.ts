import { GraphQLError } from 'graphql';
import { describe, expect, it, vi } from 'vitest';
import type { AnnualTaxData } from '../../../reports/helpers/annual-tax-data.helper.js';
import {
  REPORT_1214_AMOUNT_RULES,
  type Report1214CodeSources,
} from '../report-1214-amounts.helper.js';
import { resolveReport1214TaxData } from '../report-1214-input.helper.js';

/**
 * Characterisation of `resolveReport1214TaxData`: the exact warning texts and the order of the
 * steps. The tax computation is owner-scoped, so the helper no longer needs an active-owner guard.
 */

const YEAR = 2024;
const TAX = { year: YEAR, ownerId: 'owner-1' } as unknown as AnnualTaxData;
const codeSources = {
  '011': { label: 'test', specRef: 'p.0', requiresTaxData: true, compute: () => undefined },
} as Report1214CodeSources;

const params = (overrides: Partial<Parameters<typeof resolveReport1214TaxData>[0]> = {}) => ({
  year: YEAR,
  load: vi.fn(async () => TAX),
  codeSources,
  ...overrides,
});

describe('resolveReport1214TaxData', () => {
  it('loads the books of any owner in scope without an active-business check', async () => {
    const p = params();
    expect(await resolveReport1214TaxData(p)).toEqual({ tax: TAX, issues: [] });
    expect(p.load).toHaveBeenCalledOnce();
  });

  it('words the failure warning exactly, passing a GraphQLError message through', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = await resolveReport1214TaxData(
      params({ load: vi.fn(() => Promise.reject(new GraphQLError('No tax rate for year'))) }),
    );
    expect(result).toEqual({
      tax: null,
      issues: [
        {
          ruleId: REPORT_1214_AMOUNT_RULES.computationFailed,
          severity: 'warning',
          path: 'amounts',
          message: `Amounts could not be computed from the books of ${YEAR} (No tax rate for year): set them in the 1214 profile`,
        },
      ],
    });
  });

  it('words the failure warning of an unexpected error generically', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = await resolveReport1214TaxData(
      params({ load: vi.fn(() => Promise.reject(new Error('secret'))) }),
    );
    expect(result.issues[0].message).toBe(
      `Amounts could not be computed from the books of ${YEAR} (The tax computation from the books failed (see server log)): set them in the 1214 profile`,
    );
  });
});
