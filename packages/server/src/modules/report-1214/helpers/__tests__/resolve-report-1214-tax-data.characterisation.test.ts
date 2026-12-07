import { GraphQLError } from 'graphql';
import { describe, expect, it, vi } from 'vitest';
import type { AnnualTaxData } from '../../../reports/helpers/annual-tax-data.helper.js';
import {
  REPORT_1214_AMOUNT_RULES,
  type Report1214CodeSources,
} from '../report-1214-amounts.helper.js';
import { resolveReport1214TaxData } from '../report-1214-input.helper.js';

/**
 * Characterisation of the guard around `resolveReport1214TaxData`, in the cases the main test file
 * (`report-1214-amounts.helper.test.ts`) does not pin down: failures of the active-owner check, the
 * exact warning texts and the order of the steps.
 */

const YEAR = 2024;
const OWNER_ID = 'owner-1';
const TAX = { year: YEAR, ownerId: OWNER_ID } as unknown as AnnualTaxData;
const codeSources = {
  '011': { label: 'test', specRef: 'p.0', requiresTaxData: true, compute: () => undefined },
} as Report1214CodeSources;

const params = (overrides: Partial<Parameters<typeof resolveReport1214TaxData>[0]> = {}) => ({
  year: YEAR,
  ownerId: OWNER_ID,
  isActiveOwner: vi.fn(async () => true),
  load: vi.fn(async () => TAX),
  codeSources,
  ...overrides,
});

describe('resolveReport1214TaxData (characterisation of the guard)', () => {
  it('words the skip warning exactly', async () => {
    const result = await resolveReport1214TaxData(params({ isActiveOwner: async () => false }));
    expect(result).toEqual({
      tax: null,
      issues: [
        {
          ruleId: REPORT_1214_AMOUNT_RULES.computationSkipped,
          severity: 'warning',
          path: 'amounts',
          message: `Amounts were not computed from the books: business ${OWNER_ID} is not the active business. Switch to it to compute them, or set them in the 1214 profile`,
        },
      ],
    });
  });

  it('propagates a failing active-owner check, FORBIDDEN included (no active business is not a skip)', async () => {
    const forbidden = new GraphQLError('No active business', {
      extensions: { code: 'FORBIDDEN' },
    });
    const p = params({ isActiveOwner: vi.fn(() => Promise.reject(forbidden)) });
    await expect(resolveReport1214TaxData(p)).rejects.toBe(forbidden);
    expect(p.load).not.toHaveBeenCalled();
    const other = new Error('auth context unavailable');
    await expect(
      resolveReport1214TaxData(params({ isActiveOwner: vi.fn(() => Promise.reject(other)) })),
    ).rejects.toBe(other);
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

  it('checks the owner before loading, and loads once', async () => {
    const calls: string[] = [];
    await resolveReport1214TaxData(
      params({
        isActiveOwner: vi.fn(async () => {
          calls.push('check');
          return true;
        }),
        load: vi.fn(async () => {
          calls.push('load');
          return TAX;
        }),
      }),
    );
    expect(calls).toEqual(['check', 'load']);
  });
});
